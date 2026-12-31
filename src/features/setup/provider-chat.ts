import { randomUuid } from '@hermes/shared'
import { endpointUrl, matchesService, modelRows, savedProvider, type SavedModel } from './provider-catalog'
import { ProviderSetupError, record, text, type NativeSetup, type Row } from './provider-native'

export const greeting = '你好，请用一句话介绍一下你自己。'

export const noReply = () => new ProviderSetupError('暂时没有收到助手的回复。请点「重新发送」。')
const wrongModel = () => new ProviderSetupError('没有用上你选的模型，请重新选择 AI 服务。', 'choose')

function reply(receipt: Row, selection: SavedModel, providers: Row[], expected: Row) {
  const result = record(receipt.result)
  if (receipt.outcome !== 'completed' || result?.completed !== true || result.failed || result.partial ||
      result.interrupted || result.error || !(Number(result.api_calls) > 0) || !text(result.final_response)) {
    // Hermes 1.1 can return its localized context-overflow message instead
    // of the minimum-window exception. This fresh session has no history to
    // shorten. Never display the raw exception or its command-line advice.
    const error = text(result?.error)
    if (/context window of [\d,]+ tokens, which is below the minimum [\d,]+ required by Hermes Agent/i.test(error)
      || /This conversation has grown too long for me to read all at once|这段对话已经太长，我无法一次读完|這段對話已過長，我無法一次讀完/.test(error)) {
      throw new ProviderSetupError('这个模型一次能处理的内容太少，请重新选择 AI 服务。', 'choose')
    }
    throw noReply()
  }
  // A fallback can answer even when the selected service cannot. Do not
  // count its reply as proof that the user's choice worked.
  const provider = text(result.provider)
  // Hermes 1.1 stores the generic adapter name for named endpoints and
  // omits base_url in the durable result. Compare it only when supplied.
  const servedUrl = endpointUrl(result.base_url)
  const expectedUrl = selection.baseUrl || endpointUrl(expected.api_url)
  if (result.fallback_used === true || !matchesService(providers, expected, provider) ||
      (servedUrl && expectedUrl && expectedUrl !== servedUrl) ||
      (result.served_model && result.served_model !== selection.model) ||
      text(result.model) !== selection.model || (result.requested_model && result.requested_model !== selection.model)) {
    throw wrongModel()
  }
  return text(result.final_response)
}

/** One user click, a fresh hidden conversation, and one submission. Only read
 * the matching terminal receipt. Never retry the prompt on a lost response. */
export async function tryGreeting(api: NativeSetup, selection: SavedModel) {
  const providers = await modelRows(api)
  const expected = savedProvider(providers, selection)
  if (!expected || expected.authenticated !== true || expected.reauth_required || expected.free_tier_row ||
      (selection.owner && expected.slug !== selection.owner)) throw wrongModel()
  const runtime = await api.rpc('runtime.describe')
  const sources = record(runtime.session_create)?.sources
  if (!Array.isArray(runtime.capabilities) || !runtime.capabilities.includes('durable-admission-v1') ||
      !Array.isArray(sources) || !sources.includes('oneshot')) {
    throw new ProviderSetupError('这台电脑上的 Hermes 需要更新才能试用对话。', 'help')
  }
  const session = await api.rpc('session.create', {
    request_id: randomUuid(), source: 'oneshot', hidden: true, model: selection.model, provider: selection.provider,
    toolsets: [], ignore_rules: true, max_turns: 1, run_budget: 45,
  })
  const session_id = text(session.session_id)
  const subscription_id = text(session.subscription_id)
  if (!session_id || !subscription_id) throw noReply()
  const submission_id = randomUuid()
  let admission_id = ''
  let pending = false
  let released = false
  const release = () => {
    if (released) return
    released = true
    if (pending) api.release('prompt.cancel', { session_id, ...(admission_id ? { admission_id } : { input_id: submission_id }) })
    api.release('session.detach', { session_id, subscription_id, end_reason: 'setup_check' })
  }
  api.signal.addEventListener('abort', release, { once: true })
  try {
    if (session.authority_epoch !== runtime.authority_epoch || session.running ||
        (Array.isArray(session.messages) && session.messages.length)) throw noReply()
    pending = true
    const accepted = await api.rpc('prompt.submit', { session_id, submission_id, text: greeting, finite: true }, 15_000)
    const matches = (receipt: Row) => {
      const ref = record(receipt.ref)
      return ref?.session_id === session_id && ref.profile_id === runtime.profile_id
        && (!record(receipt.result)?.session_id || record(receipt.result)?.session_id === session_id)
    }
    if (!matches(accepted) || !text(accepted.admission_id)) throw noReply()
    admission_id = text(accepted.admission_id)
    const until = Date.now() + 60_000
    while (Date.now() < until) {
      const receipt = await api.rpc('prompt.receipt', { session_id, admission_id, include_result: true },
        Math.min(10_000, until - Date.now()))
      if (!matches(receipt) || receipt.admission_id !== admission_id) throw noReply()
      if (receipt.status === 'terminal') {
        pending = false
        return reply(receipt, selection, providers, expected)
      }
      if (receipt.status !== 'queued' && receipt.status !== 'started') throw noReply()
      await api.delay(750)
    }
    throw noReply()
  } catch (error) {
    if (pending && error instanceof ProviderSetupError && error.action === 'retry') throw noReply()
    throw error
  } finally {
    api.signal.removeEventListener('abort', release)
    release()
  }
}

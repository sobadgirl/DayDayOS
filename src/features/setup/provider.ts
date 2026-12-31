import type { ModelSelection } from '../chat-composer/model-service'
import {
  accounts, blockedGoogleLogin, catalog, endpointUrl, existingServices, googleLoginHelp, guest, matchesService,
  matchProvider, modelName, modelProvider, modelRows, nameOf, savedProvider, signedIn, usable,
  type Entry, type ExistingService, type ProviderChoice, type SavedModel,
} from './provider-catalog'
import { discoverCustom, type CustomAssignment, type CustomSettings } from './provider-custom'
import { tryGreeting } from './provider-chat'
import { applyImport, importOffers, type ImportChoice, type ImportOffer } from './provider-import'
import { aborted, invalid, nativeSetup, ProviderSetupError, record, text, type NativeSetup, type Row, type SetupOptions } from './provider-native'

export { ProviderSetupError }
export type { ExistingService, ImportChoice, ProviderChoice }

type Service = { provider: string; label: string }
type ServiceStep = Service & (
  | { kind: 'connect'; method: 'oauth' | 'apiKey' | 'custom'; shared?: boolean }
  | { kind: 'waiting'; url: string; code?: string; expiresAt: number }
  | { kind: 'configure'; model: string; models: string[]; keyVerified?: boolean }
  | { kind: 'confirm'; model: string; message: string }
  | { kind: 'ready'; model: string; keyVerified?: boolean }
)
export type ProviderStep = ServiceStep
  | { kind: 'existing'; services: ExistingService[] }
  | { kind: 'choose'; canReturn?: boolean; reconnect?: string }

type PendingLogin = { id: string; expiresAt: number; interval: number }
const changed = () => new ProviderSetupError('助手的设置已变化，请重新检查。')
const uncertain = () => new ProviderSetupError('还不能确认上次保存的结果。请重新检查，暂时不要重复保存。')
const expired = () => new ProviderSetupError('这次授权已经过期，请重新连接模型服务。')
const equal = (a: SavedModel, b: SavedModel) => a.provider === b.provider && a.model === b.model && a.baseUrl === b.baseUrl

async function profile(api: NativeSetup): Promise<SavedModel> {
  const { profiles } = await api.rpc('profiles.list', { include_sessions: false })
  const matches = Array.isArray(profiles) ? profiles.map(record).filter(row => row?.name === api.profile) : []
  const row = matches[0]
  if (!row || matches.length !== 1 || (row.provider != null && typeof row.provider !== 'string') ||
    (row.model != null && typeof row.model !== 'string')) throw invalid()
  const pin = { provider: text(row.provider), model: text(row.model) }
  if (pin.provider !== 'custom') return pin
  const current = record((await api.http('/api/providers/custom-endpoints')).current)
  if (!current || current.provider !== pin.provider || current.model !== pin.model) throw changed()
  return { ...pin, baseUrl: endpointUrl(current.base_url) }
}

async function activeModel(api: NativeSetup, pin: SavedModel) {
  const explicit = pin.provider && pin.provider !== 'auto'
  const check = await api.rpc('setup.runtime_check', explicit ? { provider: pin.provider } : {})
  // Hermes 1.1's session authority validates the requested profile before
  // probing but omits it from the result. Legacy gateways echo the name.
  if (typeof check.ok !== 'boolean' || (check.profile != null && check.profile !== api.profile)) throw invalid()
  if (check.ok === false || check.free_tier_route === true || check.fallback_used === true) return
  const active = { provider: modelProvider(check.provider), model: modelName(check.model) }
  if (!active.provider || !active.model || guest(active)) return
  if (!explicit && !pin.model) return
  if (pin.model && pin.model !== active.model) return
  const rows = await modelRows(api)
  const row = savedProvider(rows, explicit ? pin : active)
  if (api.profile !== 'default' && check.profile == null && row?.is_current !== true) return
  if (row?.authenticated !== true || row.reauth_required || row.free_tier_row ||
    (Array.isArray(row.unavailable_models) && row.unavailable_models.includes(active.model))) return
  // Some named endpoints resolve to the custom adapter. The explicit probe
  // above does not walk the fallback chain.
  if (!matchesService(rows, row, active.provider) ||
    (check.base_url && row.api_url && endpointUrl(check.base_url) !== endpointUrl(row.api_url))) return
  if (!equal(await profile(api), pin)) throw changed()
  return { ...pin, provider: explicit ? pin.provider : active.provider, model: active.model, owner: text(row.slug) }
}

function browserLogin(data: Row, service: Entry, session: PendingLogin): ProviderStep {
  const device = service.flow === 'device_code'
  const code = device ? text(data.user_code) : undefined
  if (data.flow !== service.flow || device && !/^[A-Za-z0-9 _-]{2,40}$/.test(code ?? '')) throw invalid()
  let url: URL
  try { url = new URL(text(device ? data.verification_url : data.auth_url)) } catch { throw invalid() }
  if (url.protocol !== 'https:' || url.username || url.password ||
    (service.provider === 'openai-codex' && url.origin !== 'https://auth.openai.com')) throw invalid()
  return { kind: 'waiting', provider: service.provider, label: service.label, url: url.href, code, expiresAt: session.expiresAt }
}

/** Installation uses the default profile. Bot settings pin a named profile for
 * the lifetime of the operation. A lost write is checked, never replayed. */
export function createProviderSetup(options: SetupOptions) {
  let running: AbortController | undefined
  let entries = new Map<string, Entry>()
  let baseline: SavedModel | undefined
  let existing: ExistingService[] = []
  let selected: Entry | (ExistingService & { method: 'existing' }) | undefined
  let session: PendingLogin | undefined
  let offered: string[] = []
  let preferred = ''
  let confirmation: ModelSelection | undefined
  let endpoint: CustomAssignment | undefined
  let pendingWrite: SavedModel | 'key' | undefined
  let imports: { source: string; offers: ImportOffer[] } | undefined
  let pendingImport: { source: string; offer: ImportOffer } | undefined
  let keyVerified: boolean | undefined
  let authorized = false

  function run<T>(signal: AbortSignal | undefined, work: (api: NativeSetup) => Promise<T>): Promise<T> {
    if (running) return Promise.reject(new ProviderSetupError('正在处理上一步，请稍候。'))
    if (signal?.aborted) return Promise.reject(aborted())
    const controller = new AbortController()
    running = controller
    const stop = () => controller.abort()
    signal?.addEventListener('abort', stop, { once: true })
    const api = nativeSetup(options, controller.signal)
    return (async () => {
      try {
        api.guard()
        const result = await work(api)
        api.guard()
        return result
      } catch (error) {
        if (controller.signal.aborted || !options.isCurrent()) throw aborted()
        if (error instanceof ProviderSetupError) throw error
        throw invalid()
      } finally {
        signal?.removeEventListener('abort', stop)
        if (running === controller) running = undefined
      }
    })()
  }

  async function cancelSession() {
    const previous = session
    session = undefined
    if (!previous || !options.isCurrent()) return
    const api = nativeSetup(options, new AbortController().signal)
    try { await api.http('/api/providers/oauth/sessions/' + previous.id, 'DELETE', undefined, 4_000) }
    catch { /* Sessions also expire server-side. Never delete the account itself. */ }
  }

  function resetSelection() {
    imports = undefined
    selected = undefined
    offered = []
    preferred = ''
    confirmation = endpoint = undefined
    authorized = false
    keyVerified = undefined
  }

  async function unchanged(api: NativeSetup) {
    const current = await profile(api)
    if (!baseline || !equal(current, baseline)) throw changed()
    return current
  }

  async function checkModel(api: NativeSetup, choice: ModelSelection) {
    if (!baseline || baseline.provider !== choice.provider || baseline.model !== choice.model || !equal(await profile(api), baseline)) {
      throw new ProviderSetupError('助手的设置已变化，请重新选择 AI 服务。', 'choose')
    }
    return baseline
  }

  async function chat(api: NativeSetup, choice: ModelSelection) {
    const saved = await checkModel(api, choice)
    const answer = await tryGreeting(api, saved)
    await checkModel(api, choice)
    return answer
  }

  function ready(model: SavedModel): ProviderStep {
    const label = selected?.method === 'existing' || selected?.provider === model.provider ? selected.label : nameOf(model.provider)
    baseline = model
    pendingWrite = undefined
    const step: ProviderStep = { kind: 'ready', provider: model.provider, model: model.model, label, keyVerified }
    resetSelection()
    return step
  }

  async function picker(api: NativeSetup): Promise<ProviderStep> {
    await cancelSession()
    const pin = await profile(api)
    const services = await existingServices(api, pin)
    resetSelection()
    entries.clear()
    existing = services
    baseline = pin
    pendingWrite = undefined
    pendingImport = undefined
    return services.length ? { kind: 'existing', services } : { kind: 'choose' }
  }

  async function inspect(api: NativeSetup): Promise<ProviderStep> {
    if (pendingImport) {
      const { source, offer } = pendingImport
      await unchanged(api)
      const actual = await importOffers(api, source)
      if (!actual.some(row => row.provider === offer.provider && row.method === 'reuse' && row.model === offer.model)) throw uncertain()
      return importedModels(api, offer)
    }
    if (!pendingWrite) return picker(api)
    if (pendingWrite === 'key') return checkKey(api)
    options.onVerify?.()
    const pin = await profile(api)
    if (!equal(pin, pendingWrite)) throw uncertain()
    const active = await activeModel(api, pin)
    if (!active) throw uncertain()
    return ready(active)
  }

  async function list(api: NativeSetup) {
    await cancelSession()
    // A deliberate return to the picker abandons the prior intent only after reading
    // the current pin and credential metadata. It never resubmits a lost write.
    const pin = existing.length ? await unchanged(api) : await profile(api)
    const choices = await catalog(api)
    resetSelection()
    pendingWrite = undefined
    pendingImport = undefined
    baseline = pin
    entries = choices
    return Array.from(entries.values(), ({ key: _key, flow: _flow, ...choice }): ProviderChoice => choice)
  }

  async function models(api: NativeSetup, suggested?: string): Promise<ProviderStep> {
    if (!selected || !baseline) throw invalid()
    const { provider, label } = selected
    const pin = await profile(api)
    if (!equal(pin, baseline)) {
      // A successful Nous sign-in can itself replace the welcome model. Accept that
      // narrow, verified result without overwriting any other concurrent change.
      if (!authorized || pin.provider !== provider || (baseline.model && !guest(baseline))) throw changed()
      baseline = pin
    }
    const row = matchProvider(await modelRows(api, true), provider)
    if (row?.authenticated !== true || !Array.isArray(row.models)) throw invalid()
    offered = [...new Set(row.models.map(modelName).filter(model => !!model && usable(row, model) && !guest({ provider, model })))]
    if (!offered.length) throw new ProviderSetupError('没有找到这个账号可用的模型，请检查服务权限。', 'help')
    if (pin.provider === provider && offered.includes(pin.model) && (!suggested || suggested === pin.model)) {
      options.onVerify?.()
      const active = await activeModel(api, pin)
      if (active) return ready(active)
      throw new ProviderSetupError('已保留原来的模型设置，暂时无法确认它能否使用。')
    }
    if (suggested && offered.includes(suggested)) preferred = suggested
    else if (offered.length === 1) preferred = offered[0]
    else {
      const recommendation = await api.http('/api/model/recommended-default?provider=' + encodeURIComponent(provider))
      if (recommendation.provider !== provider) throw invalid()
      const model = modelName(recommendation.model)
      preferred = offered.includes(model) ? model : ''
    }
    return { kind: 'configure', provider, label, model: preferred, models: [...offered], keyVerified }
  }

  async function importChoices(api: NativeSetup, source: string): Promise<ImportChoice[]> {
    await cancelSession()
    const pin = await profile(api)
    const offers = await importOffers(api, source)
    resetSelection()
    entries.clear()
    baseline = pin
    imports = { source, offers }
    pendingWrite = pendingImport = undefined
    return offers.map(({ provider: _provider, ...choice }) => choice)
  }

  async function importedModels(api: NativeSetup, offer: ImportOffer): Promise<ProviderStep> {
    pendingImport = undefined
    selected = { provider: offer.provider, label: offer.label, method: 'existing', current: false, needsLogin: false }
    return models(api, offer.model)
  }

  async function importProvider(api: NativeSetup, source: string, id: string): Promise<ProviderStep> {
    if (pendingImport || pendingWrite) throw uncertain()
    const offer = imports?.source === source && imports.offers.find(row => row.id === id)
    if (!offer || offer.method === 'unavailable') throw invalid()
    await unchanged(api)
    resetSelection()
    if (offer.method === 'login') {
      entries = await catalog(api)
      const login = entries.get('oauth:' + offer.provider)
      if (!login || login.connected) throw changed()
      return select(api, login.id)
    }
    if (offer.method === 'import') pendingImport = { source, offer }
    if (!await applyImport(api, source, offer)) throw uncertain()
    return importedModels(api, offer)
  }

  async function useExisting(api: NativeSetup, provider: string): Promise<ProviderStep> {
    if (pendingWrite) throw uncertain()
    const service = existing.find(item => item.provider === provider)
    if (!service) throw invalid()
    const pin = await unchanged(api)
    resetSelection()
    if (service.needsLogin) return { kind: 'choose', reconnect: provider, canReturn: true }
    selected = { ...service, method: 'existing' }
    if (!service.current || !pin.model) return models(api)
    options.onVerify?.()
    const active = await activeModel(api, pin)
    if (!active || active.owner !== provider) throw new ProviderSetupError('暂时无法使用当前的 AI 服务，请重新连接或选择其他服务。', 'choose')
    return ready(active)
  }

  async function select(api: NativeSetup, id: string): Promise<ProviderStep> {
    if (pendingWrite) throw uncertain()
    await cancelSession()
    const entry = entries.get(id)
    if (!entry) throw invalid()
    if (entry.method === 'unsupported') throw new ProviderSetupError(entry.reason ?? '请先选择其他 AI 服务。', 'choose')
    await unchanged(api)
    resetSelection()
    selected = entry
    if (entry.connected) return models(api)
    return { kind: 'connect', provider: entry.provider, label: entry.label, method: entry.method, shared: entry.shared }
  }

  async function checkKey(api: NativeSetup) {
    const key = selected?.method === 'apiKey' ? selected.key : undefined
    if (!key || record((await api.http('/api/env'))[key])?.is_set !== true) throw uncertain()
    pendingWrite = undefined
    authorized = true
    return models(api)
  }

  async function start(api: NativeSetup, key?: string): Promise<ProviderStep> {
    if (pendingWrite) throw uncertain()
    if (!selected || session || authorized || selected.method === 'existing' || selected.connected) throw invalid()
    const entry = selected
    await unchanged(api)
    if (entry.method === 'apiKey' && entry.key) {
      const value = key?.trim()
      if (!value || /[\r\n\0]/.test(value)) throw new ProviderSetupError('请输入服务提供的 API Key。')
      const body = { key: entry.key, value }
      // Google can register either alias as primary. The validation route accepts
      // GEMINI_API_KEY only. The save still targets the actual catalog binding.
      const probeKey = entry.provider === 'gemini' && entry.key === 'GOOGLE_API_KEY' ? 'GEMINI_API_KEY' : entry.key
      const probe = await api.http('/api/providers/validate', 'POST', { key: probeKey, value })
      if (probe.ok !== true || typeof probe.reachable !== 'boolean') {
        throw new ProviderSetupError(probe.reachable === true ? '服务没有接受这个 API Key，请检查后再试。' : '暂时无法连接模型服务，密钥还没有保存。')
      }
      keyVerified = probe.reachable
      await unchanged(api)
      pendingWrite = 'key'
      const receipt = await api.http('/api/env', 'PUT', { ...body, provider_setup: true })
      if (receipt.ok !== true || receipt.key !== entry.key) throw uncertain()
      return checkKey(api)
    }
    if (entry.method !== 'oauth' || !entry.flow) throw invalid()
    if (await blockedGoogleLogin(entry.provider)) throw new ProviderSetupError(googleLoginHelp, 'choose')
    const data = await api.http('/api/providers/oauth/' + entry.provider + '/start', 'POST', {})
    const id = text(data.session_id)
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || typeof data.expires_in !== 'number' || !(data.expires_in > 0)) throw invalid()
    session = {
      id, expiresAt: Date.now() + Math.min(900, data.expires_in) * 1000,
      interval: typeof data.poll_interval === 'number' ? Math.max(1000, Math.min(25_000, data.poll_interval * 1000)) : 5000,
    }
    try { return browserLogin(data, entry, session) }
    catch (error) { await cancelSession(); throw error }
  }

  async function poll(api: NativeSetup): Promise<ProviderStep> {
    if (!session || !selected) throw invalid()
    const { id, expiresAt, interval } = session
    const { provider } = selected
    try {
      while (Date.now() < expiresAt) {
        const before = Date.now()
        const response = await api.http('/api/providers/oauth/' + provider + '/poll/' + id + '?wait=25',
          'GET', undefined, Math.min(35_000, expiresAt - before))
        if (response.session_id !== id || session?.id !== id) throw invalid()
        if (Date.now() >= expiresAt || response.status === 'expired') throw expired()
        if (response.status === 'approved') {
          session = undefined
          if (!signedIn((await accounts(api)).find(row => row.id === provider))) throw invalid()
          authorized = true
          return models(api)
        }
        if (response.status !== 'pending') throw new ProviderSetupError('授权没有完成，请重新连接模型服务。')
        const wait = Math.min(before + interval, expiresAt) - Date.now()
        if (wait > 0) await api.delay(wait)
      }
      throw expired()
    } catch (error) {
      if (session?.id === id) await cancelSession()
      if (Date.now() >= expiresAt) throw expired()
      throw error
    }
  }

  async function save(api: NativeSetup, choice: ModelSelection, confirm: boolean): Promise<ProviderStep> {
    if (!selected || pendingWrite) throw uncertain()
    const { label } = selected
    if (confirm !== !!confirmation || (confirmation && !equal(choice, confirmation))) throw changed()
    if (!endpoint && !usable(matchProvider(await modelRows(api), choice.provider), choice.model)) throw changed()
    await unchanged(api)
    pendingWrite = { ...choice, baseUrl: endpoint?.base_url }
    const ack = confirm ? { confirm_expensive_model: true } : {}
    const custom = endpoint
    endpoint = confirmation = undefined
    const result = custom
      ? await api.http('/api/model/set', 'POST', { scope: 'main', ...custom, ...ack })
      : await api.rpc('profiles.configure', { name: api.profile, ...choice, ...ack })
    if (custom && (result.scope !== 'main' || result.model !== choice.model || result.provider !== choice.provider)) throw uncertain()
    if (result.confirm_required === true && !confirm && !record(result.applied)?.model) {
      pendingWrite = undefined
      confirmation = choice
      endpoint = custom
      return { kind: 'confirm', ...choice, label,
        message: '这个模型可能费用较高，或允许服务商使用对话内容训练模型。确认使用它吗？' }
    }
    if (result.ok !== true || result.confirm_required === true ||
      (custom ? result.base_url !== custom.base_url : record(result.applied)?.model !== true)) throw uncertain()
    return inspect(api)
  }

  async function finish(api: NativeSetup, confirm: boolean, model?: string): Promise<ProviderStep> {
    if (!selected) throw invalid()
    const choice = { provider: selected.provider, model: model ?? confirmation?.model ?? preferred }
    if (!choice.model || (!endpoint && !offered.includes(choice.model))) throw new ProviderSetupError('请从这个服务提供的模型中选择一个。')
    return save(api, choice, confirm)
  }

  async function custom(api: NativeSetup, input: CustomSettings) {
    if (pendingWrite) throw uncertain()
    if (selected?.method !== 'custom' || confirmation) throw invalid()
    await unchanged(api)
    const discovered = await discoverCustom(api, input)
    endpoint = discovered
    try { return await save(api, { provider: 'custom', model: discovered.model }, false) }
    finally { if (!confirmation) endpoint = undefined }
  }

  return {
    inspect: (signal?: AbortSignal) => run(signal, inspect),
    retry: (signal?: AbortSignal) => run(signal, inspect),
    reselect: (signal?: AbortSignal) => run(signal, picker),
    importChoices: (source: string, signal?: AbortSignal) => run(signal, api => importChoices(api, source)),
    importProvider: (source: string, id: string, signal?: AbortSignal) => run(signal, api => importProvider(api, source, id)),
    useExisting: (provider: string, signal?: AbortSignal) => run(signal, api => useExisting(api, provider)),
    list: (signal?: AbortSignal) => run(signal, list),
    select: (id: string, signal?: AbortSignal) => run(signal, api => select(api, id)),
    start: (apiKey?: string, signal?: AbortSignal) => run(signal, api => start(api, apiKey)),
    poll: (signal?: AbortSignal) => run(signal, poll),
    finish: (confirm = false, signal?: AbortSignal, model?: string) => run(signal, api => finish(api, confirm, model)),
    custom: (input: CustomSettings, signal?: AbortSignal) => run(signal, api => custom(api, input)),
    chat: (choice: ModelSelection) => run(undefined, api => chat(api, choice)),
    checkModel: (choice: ModelSelection) => run(undefined, async api => { await checkModel(api, choice) }),
    async cancel() {
      running?.abort()
      running = undefined
      entries.clear()
      if (pendingWrite !== 'key') resetSelection()
      await cancelSession()
    },
  }
}

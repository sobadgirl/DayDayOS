import { randomUuid, REASONING_EFFORT_VALUES } from '@hermes/shared'
import { parseModelCommandArg } from './completion'

export type NativeModelRequest = <T>(method: string, params: Record<string, unknown>) => Promise<T>
export type ModelSelection = { provider: string; model: string }
export type ModelOption = ModelSelection & { providerName: string; current: boolean; unavailable: boolean; warning?: string
  fast?: boolean; ultrafast?: boolean; reasoning?: boolean; canDisableReasoning?: boolean }
export type ModelCatalog = { options: ModelOption[]; current?: ModelSelection }
export type ModelApplyResult = { deferred: boolean; note?: string }
export type ModelSwitchOutcome =
  | { type: 'confirmation'; message: string }
  | { type: 'applied'; selection: ModelSelection; result: ModelApplyResult }

type RecordValue = Record<string, unknown>
const record = (value: unknown): RecordValue | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const cancelled = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('已离开模型选择器', 'AbortError') }

export async function loadModelCatalog(request: NativeModelRequest, profile: string, sessionId?: string, refresh = false): Promise<ModelCatalog> {
  const result = record(await request('model.options', { profile, ...(sessionId ? { session_id: sessionId } : {}), explicit_only: true, ...(refresh ? { refresh: true } : {}) }))
  if (!result || !Array.isArray(result.providers)) throw new Error('暂时无法读取模型列表。')
  const current = typeof result.model === 'string' && typeof result.provider === 'string' ? { model: result.model, provider: result.provider } : undefined
  const options: ModelOption[] = []
  const seen = new Set<string>()
  for (const item of result.providers) {
    const provider = record(item)
    if (!provider || typeof provider.slug !== 'string' || !provider.slug || !Array.isArray(provider.models)) continue
    // Desktop catalogProviderMatches uses the native alias set (including custom:<key>).
    // This is a display match only: picks still carry the catalog's exact slug on the wire.
    const currentProvider = Boolean(current?.provider && (current.provider === provider.slug || current.provider === provider.name ||
      Array.isArray(provider.aliases) && provider.aliases.includes(current.provider)))
    for (const model of provider.models) {
      if (typeof model !== 'string' || !model || seen.has(JSON.stringify([provider.slug, model]))) continue
      seen.add(JSON.stringify([provider.slug, model]))
      const capability = record(record(provider.capabilities)?.[model])
      const flag = (value: unknown) => typeof value === 'boolean' ? value : undefined
      options.push({ fast: flag(capability?.fast), ultrafast: flag(capability?.ultrafast), reasoning: flag(capability?.reasoning), canDisableReasoning: flag(capability?.can_disable_reasoning),
        provider: provider.slug, model, providerName: typeof provider.name === 'string' ? provider.name : provider.slug,
        current: currentProvider && current?.model === model,
        unavailable: provider.authenticated === false || Array.isArray(provider.unavailable_models) && provider.unavailable_models.includes(model),
        warning: typeof provider.warning === 'string' ? provider.warning : undefined })
    }
  }
  return { options, current }
}

export class ModelSwitchError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message); this.name = 'ModelSwitchError' }
}

/** A sent command must name one exact native option; search text never becomes a model ID. */
export function resolveModelCommand(query: string, catalog: ModelCatalog): ModelSelection {
  let parsed: ReturnType<typeof parseModelCommandArg>
  try { parsed = parseModelCommandArg(query) } catch (cause) { throw new ModelSwitchError(cause instanceof Error ? cause.message : '请从输入建议中选择具体模型后发送命令。') }
  const matches = catalog.options.filter(option => option.model === parsed.model && (!parsed.provider || option.provider === parsed.provider))
  if (!matches.length) throw new ModelSwitchError('没有找到这个模型，请从输入建议中重新选择。')
  if (matches.length > 1) throw new ModelSwitchError('这个模型属于多个服务商，请从输入建议中选择一项，或指定 --provider。')
  if (matches[0].unavailable) throw new ModelSwitchError('这个模型当前不可用，请检查服务商授权或选择其他模型。')
  return { model: matches[0].model, provider: matches[0].provider }
}

export function parseReasoningCommand(value: string): string {
  const parsed = value.trim().toLowerCase()
  const effort = ['false', 'disabled'].includes(parsed) ? 'none' : parsed
  if (!(REASONING_EFFORT_VALUES as readonly string[]).includes(effort)) throw new ModelSwitchError('请指定一个原生推理档位或显示选项。普通档位默认只作用于当前会话。')
  return effort
}

const reasoningDisplayAliases = new Map([
  ['show', 'show'], ['on', 'show'], ['hide', 'hide'], ['off', 'hide'],
  ['full', 'full'], ['all', 'full'], ['clamp', 'clamp'], ['collapse', 'clamp'], ['short', 'clamp'],
])

/** Desktop accepts scope flags before or after a value. Do not let a stray
 * extra flag silently widen the scope of an otherwise session-only write. */
export function parseReasoningSlash(query: string) {
  const words: string[] = []
  let scope: 'session' | 'global' | undefined
  for (const word of query.toLowerCase().trim().split(/\s+/).filter(Boolean)) {
    const flag = ['--global', '-g', 'global'].includes(word) ? 'global'
      : ['--session', '-s', 'session'].includes(word) ? 'session' : undefined
    if (!flag) { words.push(word); continue }
    if (scope && scope !== flag) throw new ModelSwitchError('请只指定一个范围：--session 或 --global。')
    scope = flag
  }
  if (!words.length) return { kind: 'query' as const, text: '' }
  if (words.length !== 1) throw new ModelSwitchError('请一次设置一项思考强度或显示方式。')
  const display = reasoningDisplayAliases.get(words[0])
  const value = display || parseReasoningCommand(words[0])
  return { kind: display ? 'display' as const : 'effort' as const, value, scope, text: scope ? `${value} --${scope}` : value }
}

/** Hermes writes the display preference in the owning profile. An effort without
 * a session id would also persist, so only an explicit --global may take that path. */
export async function runReasoningConfig(request: NativeModelRequest, profile: string, sessionId: string | undefined,
  command: ReturnType<typeof parseReasoningSlash>, staged?: string) {
  if (!profile.trim()) throw new ModelSwitchError('请先选择一个明确的 BOT。')
  const owner = { profile, key: 'reasoning', ...(sessionId && { session_id: sessionId }) }
  if (command.kind === 'query') {
    const response = record(await request('config.get', owner))
    if (typeof response?.value !== 'string' || !response.value.trim() || !['show', 'hide'].includes(String(response.display))) {
      throw new ModelSwitchError('无法读取思考强度和显示设置，请检查连接后重试。')
    }
    const effort = staged ?? response.value
    const visible = response.display === 'show'
    return { visible, notice: `${staged ? '新会话已选' : sessionId ? '当前会话' : '助手默认'}思考强度：${effort} · ${visible ? '显示' : '隐藏'}思考过程。` }
  }
  if (command.kind === 'effort' && command.scope !== 'global') throw new ModelSwitchError('请在当前会话中设置思考强度。')
  const result = record(await request('config.set', { ...owner, value: command.value, ...(command.scope && { scope: command.scope }) }))
  if (result?.value !== command.value || (result.key !== undefined && result.key !== 'reasoning')) {
    throw new ModelSwitchError('未确认思考设置的结果，请先发送 /reasoning 核对。')
  }
  if (command.kind === 'display') {
    const visible = command.value === 'show' ? true : command.value === 'hide' ? false : undefined
    const label = visible === undefined ? command.value === 'full' ? '完整' : '精简' : visible ? '显示' : '隐藏'
    return { visible, notice: `当前助手的思考过程显示设置：${label}。` }
  }
  const deferred = result.status === 'deferred' ? '当前会话将在下一轮生效。' : ''
  return { visible: undefined, notice: `助手默认思考强度：${command.value}。${deferred}` }
}

export type ReasoningSwitchOutcome = { type: 'applied'; effort: string; result: ModelApplyResult }

/** Same canonical receipt/CAS discipline as model selection, without a global config write. */
export function createReasoningSwitch(request: NativeModelRequest, profile: string, sessionId: string, requestedEffort: string) {
  const effort = parseReasoningCommand(requestedEffort)
  let retained: RecordValue | undefined
  let running = false
  return {
    async apply(_confirm = false, signal?: AbortSignal): Promise<ReasoningSwitchOutcome> {
      if (running) throw new ModelSwitchError('推理设置正在处理，请稍候。')
      running = true
      try {
        cancelled(signal)
        if (!retained) {
          const snapshot = record(await request('session.resume', { profile, session_id: sessionId, source: 'desktop', omit_messages: true }))
          cancelled(signal)
          if (snapshot?.session_id !== sessionId || !integer(snapshot.revision) || !integer(snapshot.execution_generation)) throw new ModelSwitchError('当前会话缺少推理设置所需的版本信息，请重新连接后再试。')
          retained = { profile, session_id: sessionId, request_id: randomUuid(), expected_revision: snapshot.revision, expected_generation: snapshot.execution_generation, operation: 'reasoning', payload: { effort } }
        }
        let value: unknown
        try { value = await request('session.mutate', retained) }
        catch (cause) {
          cancelled(signal)
          const reason = record(record(cause)?.data)?.reason
          if (typeof reason === 'string') {
            retained = undefined
            throw new ModelSwitchError(reason === 'revision_conflict' || reason === 'stale_generation' ? '会话已发生变化，推理设置尚未修改。请重试。' : 'Hermes 拒绝了本次推理设置，请检查连接或权限后重试。')
          }
          throw new ModelSwitchError('尚未确认推理设置是否修改。重试会核对同一次请求。', true)
        }
        cancelled(signal)
        const result = record(value)
        if (result?.session_id !== sessionId || result.operation !== 'reasoning' ||
          !(['applied', 'noop', 'deferred'].includes(String(result.status)) || result.status === undefined && integer(result.revision))) throw new ModelSwitchError('Hermes 尚未确认当前会话的推理设置结果，请重试核对。', true)
        retained = undefined
        return { type: 'applied', effort: typeof result.effort === 'string' ? result.effort : effort,
          result: { deferred: result.status === 'deferred', ...(typeof result.note === 'string' ? { note: result.note } : {}) } }
      } finally { running = false }
    }
  }
}

/** One user intent. Retain its exact mutation on a lost reply; a retry must not create a new write. */
export function createModelSwitch(request: NativeModelRequest, profile: string, sessionId: string, selection: ModelSelection) {
  let retained: RecordValue | undefined
  let confirmation: string | undefined
  let running = false
  return {
    async apply(confirm = false, signal?: AbortSignal): Promise<ModelSwitchOutcome> {
      if (running) throw new ModelSwitchError('模型切换正在处理，请稍候。')
      running = true
      try {
        cancelled(signal)
        if (!retained) {
          // The canonical owner supplies both CAS fences. Do not derive them from a stored row or a different BOT.
          const snapshot = record(await request('session.resume', { profile, session_id: sessionId, source: 'desktop', omit_messages: true }))
          cancelled(signal)
          if (snapshot?.session_id !== sessionId || !integer(snapshot.revision) || !integer(snapshot.execution_generation)) {
            throw new ModelSwitchError('当前会话缺少模型切换所需的版本信息，请重新连接后再试。')
          }
          retained = { profile, session_id: sessionId, request_id: randomUuid(), expected_revision: snapshot.revision,
            expected_generation: snapshot.execution_generation, operation: 'model',
            payload: { model: selection.model, provider: selection.provider, ...(confirm && confirmation ? { confirm: confirmation } : {}) } }
        }
        let value: unknown
        try { value = await request('session.mutate', retained) }
        catch (error) {
          cancelled(signal)
          const reason = record(record(error)?.data)?.reason
          if (typeof reason === 'string') {
            retained = undefined
            confirmation = undefined
            const message = reason === 'revision_conflict' || reason === 'stale_generation'
              ? '会话已发生变化，模型尚未切换。请重新选择或重试。'
              : reason === 'permission_denied' ? '当前账号没有切换此会话模型的权限。'
              : reason === 'model_resolution_failed' ? '这个助手暂时无法使用该模型，请选择其他模型。'
              : 'Hermes 拒绝了本次模型切换，请检查连接或模型配置后重试。'
            throw new ModelSwitchError(message)
          }
          throw new ModelSwitchError('尚未确认模型是否切换。重试会核对同一次请求，不会重复创建切换。', true)
        }
        cancelled(signal)
        const result = record(value)
        if (result?.session_id !== sessionId || result.operation !== 'model') {
          throw new ModelSwitchError('Hermes 返回的模型切换结果与当前会话不一致，请重试核对。', true)
        }
        if (result.status === 'confirmation_required') {
          retained = undefined
          if (typeof result.confirm !== 'string' || !result.confirm || typeof result.confirm_message !== 'string') {
            confirmation = undefined
            throw new ModelSwitchError('未能完成确认。已保留原来的模型。')
          }
          confirmation = result.confirm
          return { type: 'confirmation', message: result.confirm_message }
        }
        if (result.status !== 'deferred' && result.status !== 'noop' && result.status !== 'applied' && !(result.status === undefined && integer(result.revision))) {
          throw new ModelSwitchError('Hermes 尚未确认模型切换结果，请重试核对。', true)
        }
        retained = undefined
        confirmation = undefined
        return { type: 'applied', selection: {
          model: typeof result.model === 'string' && result.model ? result.model : selection.model,
          provider: typeof result.provider === 'string' && result.provider ? result.provider : selection.provider
        }, result: { deferred: result.status === 'deferred', ...(typeof result.note === 'string' ? { note: result.note } : {}) } }
      } finally { running = false }
    }
  }
}

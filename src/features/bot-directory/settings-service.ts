import { loadModelCatalog, type ModelCatalog, type ModelSelection, type NativeModelRequest } from '../chat-composer/model-service'

const NS = 'hermes-bots'
const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const text = (value: unknown) => typeof value === 'string' ? value : ''
const aborted = (signal?: AbortSignal) => signal?.throwIfAborted()
const sameModel = (left?: ModelSelection, right?: ModelSelection) => left?.model === right?.model && left?.provider === right?.provider

export type BotSettingsDraft = { displayName: string; description: string; model?: ModelSelection }
export type BotSettingsSnapshot = BotSettingsDraft & {
  profile: string
  catalog: ModelCatalog
  /** Original field values used to detect external edits. No raw config or credentials leave the service. */
  nativeTitle: string | null
  modelPin: { model: string; provider: string }
}
export type BotSettingsOutcome = { type: 'confirmation'; message: string } | { type: 'saved'; snapshot: BotSettingsSnapshot }
export class BotSettingsError extends Error {
  constructor(message: string, readonly requiresRefresh = false, readonly uncertain = false) { super(message); this.name = 'BotSettingsError' }
}

function rowState(row: Record<string, unknown>, profile: string) {
  const container = record(row.ui_meta), rawMeta = container?.[NS]
  if (row.ui_meta != null && !container || rawMeta != null && !record(rawMeta)) throw new BotSettingsError('这个 BOT 的界面资料格式异常，已停止编辑以保留原数据。', true)
  const meta = record(rawMeta) ?? {}
  if (meta.title != null && typeof meta.title !== 'string' || typeof row.description !== 'string' || row.model != null && typeof row.model !== 'string' || row.provider != null && typeof row.provider !== 'string') {
    throw new BotSettingsError('Hermes 返回的 BOT 资料格式无效，请刷新后重试。', true)
  }
  const revisions = record(row.ui_meta_revisions)
  const value = revisions && Object.hasOwn(revisions, NS) ? revisions[NS] : revisions ? 0 : undefined
  const revision = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
  return {
    profile, meta, revision, nativeTitle: typeof meta.title === 'string' ? meta.title : null,
    displayName: text(meta.title).trim() || text(row.display_name).trim() || profile,
    description: row.description as string,
    modelPin: { model: text(row.model), provider: text(row.provider) },
  }
}

async function readState(request: NativeModelRequest, profile: string, signal?: AbortSignal) {
  aborted(signal)
  let reply: unknown
  try { reply = await request('profiles.list', { profile, include_sessions: false }) }
  catch { aborted(signal); throw new BotSettingsError('无法读取 BOT 资料，请检查连接后重试。') }
  aborted(signal)
  const rows = record(reply)?.profiles
  if (!Array.isArray(rows)) throw new BotSettingsError('Hermes 未返回有效的 BOT 列表，请刷新后重试。')
  const matches = rows.filter(value => record(value)?.name === profile)
  if (matches.length !== 1) throw new BotSettingsError('这个 BOT 已不存在或当前身份无法访问。', true)
  return rowState(record(matches[0])!, profile)
}

async function readCatalog(request: NativeModelRequest, profile: string, signal?: AbortSignal) {
  aborted(signal)
  let catalog: ModelCatalog
  try { catalog = await loadModelCatalog(request, profile) }
  catch { aborted(signal); throw new BotSettingsError('无法读取这个 BOT 的模型目录，请检查连接后重试。') }
  aborted(signal)
  return catalog
}

export async function loadBotSettings(request: NativeModelRequest, profile: string, signal?: AbortSignal): Promise<BotSettingsSnapshot> {
  if (!profile.trim() || profile !== profile.trim()) throw new BotSettingsError('请选择明确的 BOT。')
  const [state, catalog] = await Promise.all([readState(request, profile, signal), readCatalog(request, profile, signal)])
  aborted(signal)
  const current = catalog.options.find(option => option.current)
  return {
    profile, displayName: state.displayName, description: state.description,
    nativeTitle: state.nativeTitle, modelPin: state.modelPin, catalog,
    model: current ? { model: current.model, provider: current.provider } : catalog.current,
  }
}

export const botSettingsDraft = (snapshot: BotSettingsSnapshot): BotSettingsDraft => ({ displayName: snapshot.displayName, description: snapshot.description, model: snapshot.model && { ...snapshot.model } })

/** One explicit save intent. Metadata has native CAS; description/model do not.
 * For those fields, compare a fresh native snapshot immediately before a narrow write,
 * then read back. Native model writing validates the selection and RMW-merges config
 * under its mutation lock. This is not a cross-field or cross-client transaction.
 */
export function createBotSettingsAttempt(request: NativeModelRequest, baseline: BotSettingsSnapshot, input: BotSettingsDraft) {
  const draft: BotSettingsDraft = { displayName: input.displayName.trim(), description: input.description === baseline.description ? baseline.description : input.description.trim(), model: input.model && { model: input.model.model, provider: input.model.provider } }
  const changes = {
    title: draft.displayName !== baseline.displayName,
    description: draft.description !== baseline.description,
    model: !sameModel(draft.model, baseline.model),
  }
  if (!draft.displayName) throw new BotSettingsError('请填写显示名称。')
  if (changes.title && draft.displayName.length > 120) throw new BotSettingsError('显示名称不能超过 120 个字符。')
  if (changes.description && draft.description.length > 1000) throw new BotSettingsError('简介不能超过 1000 个字符。')
  if (changes.model && (!draft.model?.model || !draft.model.provider)) throw new BotSettingsError('请选择完整的默认模型和服务商。')
  const profile = baseline.profile
  const done = { title: false, description: false, model: false }
  let running = false, locked = false, confirmation = false, saved: BotSettingsSnapshot | undefined

  function assertUnchanged(state: Awaited<ReturnType<typeof readState>>) {
    if (changes.title && !done.title && (state.nativeTitle !== baseline.nativeTitle || state.displayName !== baseline.displayName) && state.displayName !== draft.displayName ||
        changes.description && !done.description && state.description !== baseline.description && state.description !== draft.description ||
        changes.model && !done.model && !sameModel(state.modelPin, baseline.modelPin) && !sameModel(state.modelPin, draft.model)) {
      throw new BotSettingsError('这些资料已被其他操作修改。请重新读取最新资料，再决定如何修改。', true)
    }
    if (changes.title && !done.title && state.displayName !== draft.displayName && state.revision === undefined) {
      throw new BotSettingsError('当前 Hermes 未提供显示名版本校验，已停止保存以避免覆盖分组等资料。', true)
    }
  }

  async function configure(params: Record<string, unknown>, signal?: AbortSignal) {
    aborted(signal)
    let reply: unknown
    try { reply = await request('profiles.configure', { profile, name: profile, ...params }) }
    catch { locked = true; aborted(signal); throw new BotSettingsError('保存回执尚未确认。请先重新读取核对，避免重复保存。', true, true) }
    if (signal?.aborted) locked = true
    aborted(signal)
    const result = record(reply)
    if (!result || !record(result.applied)) throw new BotSettingsError('Hermes 未返回明确的保存结果。请重新读取核对。', true, true)
    return { result, applied: record(result.applied)! }
  }

  return {
    async apply(confirm = false, signal?: AbortSignal): Promise<BotSettingsOutcome> {
      if (saved) return { type: 'saved', snapshot: saved }
      if (running) throw new BotSettingsError('资料正在保存，请稍候。')
      if (locked) throw new BotSettingsError('请先重新读取资料，核对上次保存的结果。', true)
      running = true
      try {
        let state = await readState(request, profile, signal)
        assertUnchanged(state)
        // Run the model guard before any other field is saved, so cancelling it is zero-write.
        if (changes.model && !done.model) {
          const catalog = await readCatalog(request, profile, signal)
          const option = catalog.options.find(value => sameModel(value, draft.model))
          if (!option || option.unavailable) throw new BotSettingsError('所选模型当前不可用，请重新读取后选择可用模型。', true)
          state = await readState(request, profile, signal)
          assertUnchanged(state)
          if (!sameModel(state.modelPin, draft.model)) {
            const { result, applied } = await configure({ model: draft.model!.model, provider: draft.model!.provider, ...(confirm && confirmation ? { confirm_expensive_model: true } : {}) }, signal)
            if (result.confirm_required === true) {
              if (typeof result.confirm_message !== 'string' || !result.confirm_message.trim() || applied.model === true) throw new BotSettingsError('模型确认信息无效，请重新读取核对。', true)
              confirmation = true
              return { type: 'confirmation', message: result.confirm_message }
            }
            if (applied.model !== true) throw new BotSettingsError('Hermes 未保存默认模型，请检查服务商配置或权限后重试。')
            done.model = true
            const actual = await readState(request, profile, signal)
            // Provider aliases are resolved by the native catalog. Do not guess normalization.
            if (!sameModel(actual.modelPin, draft.model)) {
              const verified = await readCatalog(request, profile, signal)
              if (!verified.options.some(value => value.current && sameModel(value, draft.model))) throw new BotSettingsError('默认模型已提交，但原生返回的模型与选择尚未一致。请重新读取核对。', true)
            }
          } else done.model = true
        }

        if (changes.title && !done.title) {
          for (let retry = 0; retry < 3; retry++) {
            state = await readState(request, profile, signal)
            assertUnchanged(state)
            if (state.displayName === draft.displayName) { done.title = true; break }
            const { applied } = await configure({ ui_meta: { [NS]: { ...state.meta, title: draft.displayName } }, ui_meta_expected_revisions: { [NS]: state.revision } }, signal)
            if (record(applied.ui_meta_conflicts) && Object.hasOwn(record(applied.ui_meta_conflicts)!, NS)) continue
            if (applied.ui_meta !== true) throw new BotSettingsError('Hermes 未保存显示名称，请检查连接后重试。')
            done.title = true
            break
          }
          if (!done.title) throw new BotSettingsError('BOT 资料正在被其他客户端修改，请重新读取后再试。', true)
        }

        if (changes.description && !done.description) {
          state = await readState(request, profile, signal)
          assertUnchanged(state)
          if (state.description !== draft.description) {
            const { applied } = await configure({ description: draft.description }, signal)
            if (applied.description !== true) throw new BotSettingsError('Hermes 未保存简介，请检查连接后重试。')
          }
          done.description = true
        }

        const actual = await loadBotSettings(request, profile, signal)
        if (changes.title && actual.displayName !== draft.displayName || changes.description && actual.description !== draft.description || changes.model && !sameModel(actual.model, draft.model)) {
          throw new BotSettingsError('保存后资料又发生变化，尚未确认全部结果。请重新读取核对。', true)
        }
        saved = actual
        return { type: 'saved', snapshot: actual }
      } catch (cause) {
        aborted(signal)
        const error = cause instanceof BotSettingsError ? cause : new BotSettingsError('资料保存未完成，请重新读取后核对。', true)
        const partial = done.title || done.description || done.model
        locked = error.requiresRefresh || partial
        if (partial) throw new BotSettingsError(`部分资料已经提交。${error.message}`, true, error.uncertain)
        throw error
      } finally { running = false }
    },
  }
}

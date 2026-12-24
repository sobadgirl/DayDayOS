import { loadModelCatalog, type ModelCatalog, type ModelSelection, type NativeModelRequest } from '../chat-composer/model-service'

export type CreateBotDraft = { name: string; displayName: string; description: string; model: ModelSelection }
export type CreatedBot = { profileId: string; warning?: string }
export class CreateBotError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message); this.name = 'CreateBotError' }
}
const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const aborted = (signal?: AbortSignal) => signal?.throwIfAborted()
const NS = 'hermes-bots'
const reserved = new Set(['default', 'hermes', 'test', 'tmp', 'root', 'sudo'])

export function validateBotName(value: string): string {
  const name = value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)) throw new CreateBotError('BOT 标识需以字母或数字开头，只能包含英文小写字母、数字、短横线或下划线，最多 64 个字符。')
  if (reserved.has(name)) throw new CreateBotError('这个 BOT 标识由 Hermes 保留，请换一个名称。')
  return name
}

export async function loadCreateBotModels(request: NativeModelRequest, signal?: AbortSignal): Promise<ModelCatalog> {
  aborted(signal)
  let catalog: ModelCatalog
  try { catalog = await loadModelCatalog(request, 'default') }
  catch { aborted(signal); throw new CreateBotError('无法读取 default 的模型目录，请检查连接后重试。') }
  aborted(signal)
  return catalog
}

async function roster(request: NativeModelRequest, profile: string, signal?: AbortSignal) {
  aborted(signal)
  let result: unknown
  try { result = await request('profiles.list', { profile, include_sessions: false }) }
  catch { aborted(signal); throw new CreateBotError('无法核对 Hermes 的 BOT 列表，请检查连接后重试。') }
  aborted(signal)
  const rows = record(result)?.profiles
  if (!Array.isArray(rows) || rows.some(row => !record(row) || typeof row.name !== 'string')) throw new CreateBotError('Hermes 返回的 BOT 列表无效，暂时无法核对创建结果。')
  return rows as Record<string, unknown>[]
}

/** One explicit create intent. Native profiles.create has no idempotency key.
 * A lost receipt can only be reconciled through reads; run() never submits it twice.
 */
export function createBotAttempt(request: NativeModelRequest, input: CreateBotDraft) {
  const name = validateBotName(input.name)
  const displayName = input.displayName.trim() || name
  const description = input.description.trim()
  const selected = { model: input.model.model.trim(), provider: input.model.provider.trim() }
  if (!selected.model || !selected.provider) throw new CreateBotError('请选择一个可用的原生模型。')
  let submitted = false, running = false, created: CreatedBot | undefined

  async function setDisplayName(signal?: AbortSignal): Promise<string | undefined> {
    // Metadata writes replace a whole namespace. Preserve unrelated fields and use native CAS.
    let baseline: unknown
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = (await roster(request, name, signal)).find(row => row.name === name)
      if (!row) return 'BOT 已创建，但列表尚未同步，显示名尚未确认。'
      const metaContainer = record(row.ui_meta)
      const existing = metaContainer?.[NS]
      if (row.ui_meta != null && !metaContainer || existing != null && !record(existing)) return 'BOT 已创建，但原生显示资料格式异常，未覆盖已有资料。'
      const meta = record(existing) ?? {}
      if (meta.title === displayName) return
      if (attempt === 0) baseline = meta.title
      else if (meta.title !== baseline) return 'BOT 已创建，但显示名已被其他操作修改，未覆盖该修改。'
      const revisions = record(row.ui_meta_revisions)
      const revision = revisions && Object.hasOwn(revisions, NS) ? revisions[NS] : revisions ? 0 : undefined
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) return 'BOT 已创建，但 Hermes 未提供显示名版本校验，显示名尚未保存。'
      aborted(signal)
      let reply: unknown
      try { reply = await request('profiles.configure', { profile: name, name, ui_meta: { [NS]: { ...meta, title: displayName } }, ui_meta_expected_revisions: { [NS]: revision } }) }
      catch { aborted(signal); return 'BOT 已创建，显示名保存回执未确认；请进入个人资料核对。' }
      aborted(signal)
      const applied = record(record(reply)?.applied)
      if (applied?.ui_meta === true && !applied.ui_meta_conflicts) return
      if (Object.hasOwn(record(applied?.ui_meta_conflicts) ?? {}, NS)) continue
      return 'BOT 已创建，但显示名保存结果未确认；请进入个人资料核对。'
    }
    return 'BOT 已创建，显示名遇到并发修改；请进入个人资料核对。'
  }

  return {
    async run(signal?: AbortSignal): Promise<CreatedBot> {
      if (running) throw new CreateBotError('正在创建，请稍候。')
      if (created) return created
      if (submitted) throw new CreateBotError('创建请求已经发出，请核对结果，不要重复创建。', true)
      running = true
      try {
        aborted(signal)
        const rows = await roster(request, 'default', signal)
        if (rows.some(row => row.name === name)) throw new CreateBotError('这个 BOT 标识已存在，请使用另一个标识。')
        const catalog = await loadCreateBotModels(request, signal)
        const option = catalog.options.find(option => option.model === selected.model && option.provider === selected.provider)
        if (!option || option.unavailable) throw new CreateBotError('所选模型当前不可用，请刷新模型目录后重新选择。')
        aborted(signal)
        submitted = true
        let reply: unknown
        try {
          reply = await request('profiles.create', {
            profile: 'default', name, description, clone_from: 'default', clone_all: false,
            clone_channels: false, share_auth: true, mirror_credentials: true,
            model: selected.model, provider: selected.provider,
            soul: `# ${displayName}\n\n${description || '根据用户的要求提供帮助。'}\n`,
          })
        } catch (cause) {
          aborted(signal)
          // 4061/4062 are native validation/existence rejection BEFORE creation.
          const code = record(cause)?.code
          if (code === 4061 || code === 4062) { submitted = false; throw new CreateBotError('Hermes 拒绝了这个 BOT 标识或创建参数。请核对名称是否已存在，再修改后重试。') }
          throw new CreateBotError('创建回执尚未确认。请核对创建结果，不要再次提交。', true)
        }
        aborted(signal)
        const receipt = record(reply)
        if (receipt?.ok !== true || receipt.name !== name) throw new CreateBotError('Hermes 未返回对应 BOT 的创建凭证，请核对创建结果。', true)
        const warnings: string[] = []
        if (receipt.soul_written !== true) warnings.push('角色说明尚未确认保存。')
        if (receipt.model_set !== true) warnings.push('所选默认模型尚未确认保存。')
        // If the caller leaves after creation, a retained attempt must not later
        // pretend the unfinished post-create checks were acknowledged.
        created = { profileId: name, warning: 'BOT 已创建，显示名与默认模型仍需核对。' }
        try {
          const warning = await setDisplayName(signal)
          if (warning) warnings.push(warning)
          const actual = await loadModelCatalog(request, name)
          aborted(signal)
          if (actual.current?.model !== selected.model || actual.current?.provider !== selected.provider) warnings.push('新 BOT 的模型与选择尚未一致，请在个人资料中核对。')
        } catch { aborted(signal); warnings.push('BOT 已创建，但最新资料未能读取；请进入个人资料核对。') }
        created = { profileId: name, ...(warnings.length ? { warning: warnings.join(' ') } : {}) }
        void fetch(`/api/plugins/daydayos/profiles/${encodeURIComponent(name)}/seed-plugin`, { method: 'POST', credentials: 'include' }).catch(() => undefined)
        return created
      } finally { running = false }
    },
    async verify(signal?: AbortSignal): Promise<{ found: boolean; profileId: string }> {
      if (running) throw new CreateBotError('请求仍在处理中，请稍候。')
      // Existence is not proof that a concurrent creator was us. Never configure a found name.
      const rows = await roster(request, 'default', signal)
      return { found: rows.some(row => row.name === name), profileId: name }
    },
  }
}

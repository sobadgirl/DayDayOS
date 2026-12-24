/*
 * 文档存储层的前端客户端：插件接口 `/api/plugins/daydayos/projects/{id}/docs/*`。
 * 编号、索引、同名跟随、引用都在插件里（plugin/dashboard/doc_store），这里只发请求、整理错误。
 * 归属 BOT 放在请求体里，不能用 `?profile=`（见 plugin_api.py）。
 */

export type DocTarget = { projectId: string; owner: string }

export type PendingItem =
  | { 类型: '重复编号'; id: string; 路径: string[]; 原件: string | null }
  | { 类型: '重复文件夹' | '孤立文件夹'; id: string; 路径: string[] }
  | { 类型: '名称不一致'; id: string; 文档: string; 文件夹: string; 原因: string }

export type DocsReport = { 待处理: number; 版本?: number; 自动改名?: unknown[]; 自动认领?: unknown[]; 新补编号?: unknown[]; 待补编号?: number; [key: string]: unknown }
export type DocsStatus = { report: DocsReport; pending: PendingItem[]; links: { 过期?: number; [key: string]: unknown }; watch: { watching: boolean; last?: DocsReport } }
export type DocsWatch = { watching: boolean; mode?: string; running?: boolean; status?: string; error?: string | null; last?: DocsReport }
export type ReconcileKind = 'index' | 'dbase' | 'trash'
export type ReconcileTaskState = {
  running: boolean
  status: 'idle' | 'running' | 'done' | 'error'
  runs: number
  startedAt?: number | null
  finishedAt?: number | null
  error?: string | null
  last?: DocsReport | null
  deduplicated?: boolean
}
export type ReconcileTriggerResult = ReconcileTaskState & { kind: ReconcileKind; revision?: number; pending?: number }
export type ReconcileStatusResult = {
  running: boolean
  revision: number
  pending: number
  tasks: Record<ReconcileKind, ReconcileTaskState>
}
export type LinkState =
  | { 状态: '正常' | '路径过期' | '未验证'; 路径: string; id?: string | null; 依据?: string }
  | { 状态: '有歧义'; 候选: string[]; id?: string | null }
  | { 状态: '断开'; id?: string | null }

const MISSING = /^(Not Found|Plugin not found|No such API endpoint.*)$/i

async function post<T>(target: DocTarget, route: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(target.projectId)}/docs/${route}`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ owner: target.owner, ...body }),
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
    throw new Error('无法连接 Hermes，请检查连接后重试。')
  }
  const data = await response.json().catch(() => null) as (T & { detail?: unknown }) | null
  if (response.ok && data) return data
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  if (response.status === 405 || MISSING.test(detail) || response.status === 404 && !detail) {
    throw Object.assign(
      new Error('这台 Hermes 的 daydayos 插件版本较旧，没有文档整理接口。请更新插件并重启 Hermes。'),
      { status: response.status, routeMissing: true },
    )
  }
  if (response.status === 422 && route === 'order' && Array.isArray(data?.detail)) {
    throw Object.assign(
      new Error('这台 Hermes 的 daydayos 插件版本较旧，不支持排序/混排选项。请更新插件并重启 Hermes。'),
      { status: response.status },
    )
  }
  throw Object.assign(new Error(detail || `操作未完成（HTTP ${response.status}）。`), { status: response.status })
}

/** 立刻整理一遍并返回还需要人决定的事项。 */
export const docsStatus = (target: DocTarget, signal?: AbortSignal) => post<DocsStatus>(target, 'status', {}, signal)
/** 触发单次文档索引对账（无后端定时器；旧插件兼容入口）。 */
export const watchDocs = (target: DocTarget, signal?: AbortSignal) => post<DocsWatch>(target, 'watch', {}, signal)
/** 客户端按独立节奏触发的三类幂等、单飞后台对账任务。 */
export const triggerReconcile = (target: DocTarget, kind: ReconcileKind, signal?: AbortSignal) =>
  post<ReconcileTriggerResult>(target, `reconcile/${kind}`, {}, signal)
/** 只读查询三类对账任务的当前状态，不启动任何扫描。 */
export const reconcileStatus = (target: DocTarget, signal?: AbortSignal) =>
  post<ReconcileStatusResult>(target, 'reconcile/status', {}, signal)
export const findDocs = async (target: DocTarget, query: { id?: string; name?: string }, signal?: AbortSignal) =>
  (await post<{ documents: { path: string; id: string | null }[] }>(target, 'find', query, signal)).documents
export const resolveDocLink = (target: DocTarget, link: { document: string; path?: string; id?: string; label?: string }, signal?: AbortSignal) =>
  post<LinkState>(target, 'resolve', link, signal)
/** 写给 `source` 的引用：`[标题](相对路径 "id:编号")`；目标还没有编号时会先补上。 */
export const makeDocLink = async (target: DocTarget, source: string, to: string, label?: string, signal?: AbortSignal) =>
  (await post<{ markdown: string }>(target, 'link', { source, target: to, label }, signal)).markdown
/** 处理重复编号：不指定 `keep` 时保留原件，其余重建编号并补齐子文档；分不出原件时返回错误，需要用户指定。 */
export const resolveDuplicate = (target: DocTarget, id: string, keep?: string) =>
  post<{ 处理: unknown[] }>(target, 'duplicates/resolve', { id, keep })

/** 链接标题里的编号：`"id:01ABC…"`。 */
export const linkId = (title: string | null | undefined) => /^id:([A-Za-z0-9_-]{6,64})$/.exec((title ?? '').trim())?.[1]
export const fixStaleLinks = (target: DocTarget, documents?: string[]) => post<{ updated: unknown[]; skipped?: unknown[] }>(target, 'links/fix', documents ? { documents } : {})

/** 文件夹排序方式：与 `.config.yaml` 的 `排序` 对应。 */
export type FolderSortMode = 'name_asc' | 'name_desc' | 'mtime_desc' | 'mtime_asc' | 'type' | 'custom'

/** 文件夹里一项：`子文档` 为真表示它有同名文件夹（文件夹已并入这一项）。 */
export type ChildItem = { 名: string; 类型: '文档' | '文件' | '文件夹'; 路径: string; _id?: string; 修改?: number; 大小?: number; 子文档?: boolean; 仅排序?: boolean; 绑定文档?: boolean }
export type DocChildrenOptions = {
  offset?: number
  limit?: number
  sort?: FolderSortMode
  mix?: boolean
  nestDocFolders?: boolean
  knownSignature?: string
  signal?: AbortSignal
}
export type DocChildrenReply = {
  children: ChildItem[]
  order: string[]
  mix?: boolean
  sort?: FolderSortMode
  total?: number
  offset?: number
  limit?: number
  hasMore?: boolean
  nextOffset?: number | null
  signature?: string
  unchanged?: boolean
}
export const docChildren = async (target: DocTarget, folder: string, signalOrOptions?: AbortSignal | DocChildrenOptions): Promise<DocChildrenReply> => {
  const options: DocChildrenOptions = signalOrOptions instanceof AbortSignal ? { signal: signalOrOptions } : (signalOrOptions ?? {})
  const body: Record<string, unknown> = { folder }
  if (options.offset !== undefined) body.offset = options.offset
  if (options.limit !== undefined) body.limit = options.limit
  if (options.sort !== undefined) body.sort = options.sort
  if (options.mix !== undefined) body.mix = options.mix
  if (options.nestDocFolders !== undefined) body.nestDocFolders = options.nestDocFolders
  if (options.knownSignature !== undefined) body.knownSignature = options.knownSignature
  const reply = await post<Partial<DocChildrenReply>>(target, 'children', body, options.signal)
  return {
    children: reply.children ?? [],
    order: reply.order ?? [],
    mix: reply.mix,
    sort: reply.sort,
    total: reply.total,
    offset: reply.offset,
    limit: reply.limit,
    hasMore: reply.hasMore,
    nextOffset: reply.nextOffset,
    signature: reply.signature,
    unchanged: reply.unchanged,
  }
}
/** 保存文件夹内容的顺序与排序选项：有编号的文档写编号，其他写文件名。 */
export const saveOrder = (target: DocTarget, folder: string, order: string[], extra?: { mix?: boolean; sort?: FolderSortMode }) =>
  post<{ changed: boolean }>(target, 'order', { folder, order, ...extra })
/** 仅更新文件夹的混排或排序方式（保留原有 `顺序`，方便切回自定义）。 */
export const saveFolderSort = (target: DocTarget, folder: string, patch: { order?: string[]; mix?: boolean; sort?: FolderSortMode }) =>
  post<{ changed: boolean }>(target, 'order', { folder, ...patch })
/** 给文档建同名子文档文件夹（已有则返回它）。 */
export const ensureSubfolder = async (target: DocTarget, document: string) => (await post<{ folder: string }>(target, 'subfolder', { document })).folder
export const unbindSubfolder = async (target: DocTarget, document: string) => (await post<{ unbound: boolean }>(target, 'unbind', { document })).unbound
/** 整体复制：文档连同同名文件夹，换新编号。 */
export const copyDoc = (target: DocTarget, source: string, to: string) => post<{ 换编号: number }>(target, 'copy', { source, target: to })
export type TrashReply = { needsConfirm: boolean; referrers: string[]; trashed?: string[]; items?: string[] }
export type TrashEntry = { trashPath: string; trashName: string; name: string; relativePath: string; kind: 'file' | 'folder'; trashedAt: number; hasCompanion?: boolean; docId?: string }
/** 连子文档移入回收站；被其他文档引用时先返回引用者，`force` 才执行。 */
export const trashDoc = (target: DocTarget, path: string, force = false, onlyFolder = false) =>
  post<TrashReply>(target, 'trash', onlyFolder ? { path, force, onlyFolder } : { path, force })
export const listTrash = async (target: DocTarget, signal?: AbortSignal) => (await post<{ items: TrashEntry[] }>(target, 'trash/list', {}, signal)).items
/** 按原路径或文档 `_id` 在回收站中查找缺失文件；插件较旧无 `trash/find` 时自动回退到 `trash/list`。 */
export const findTrashItem = async (
  target: DocTarget,
  path: string,
  options?: { docId?: string; root?: string; signal?: AbortSignal },
): Promise<TrashEntry | null> => {
  try {
    const reply = await post<{ item: TrashEntry | null }>(
      target,
      'trash/find',
      options?.docId ? { path, docId: options.docId } : { path },
      options?.signal,
    )
    return reply.item ?? null
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
    const err = cause as { status?: number; routeMissing?: boolean } | null
    if (!err?.routeMissing && err?.status !== 404 && err?.status !== 405) return null
    try {
      const items = await listTrash(target, options?.signal)
      const files = items.filter(item => item.kind === 'file')
      const cleanRoot = options?.root?.replace(/\/+$/, '')
      const rel = cleanRoot && path.startsWith(`${cleanRoot}/`) ? path.slice(cleanRoot.length + 1) : undefined
      if (rel) {
        const byPath = files.find(item => item.relativePath === rel)
        if (byPath) return byPath
      }
      if (options?.docId) {
        return files.find(item => item.docId === options.docId) ?? null
      }
      return null
    } catch (fallbackCause) {
      if (fallbackCause instanceof DOMException && fallbackCause.name === 'AbortError') throw fallbackCause
      return null
    }
  }
}
export const restoreTrashItem = (target: DocTarget, trashPath: string) => post<{ restored: string; items?: string[] }>(target, 'trash/restore', { trashPath })
export const deleteTrashItem = (target: DocTarget, trashPath?: string) => post<{ deleted: string[] }>(target, 'trash/delete', trashPath ? { trashPath } : {})
export const docBacklinks = async (target: DocTarget, path: string, signal?: AbortSignal) =>
  (await post<{ documents: string[] }>(target, 'backlinks', { path }, signal)).documents
export type OutgoingLink = { 写法: string; id?: string | null; 状态: '正常' | '路径过期' | '未验证' | '有歧义' | '断开'; 路径?: string; 候选?: string[] }
export const docOutgoing = async (target: DocTarget, path: string, signal?: AbortSignal) =>
  (await post<{ links: OutgoingLink[] }>(target, 'outgoing', { path }, signal)).links
export type JournalRecord = { 时间: number; 操作: string; 结果?: string; [key: string]: unknown }
export const docJournal = async (target: DocTarget, limit = 50, signal?: AbortSignal) =>
  (await post<{ records: JournalRecord[] }>(target, 'journal', { limit }, signal)).records

/** 数据库视图的手动顺序：存在 `.dbase` 伴生隐藏目录 `.<stem>_dbase_config/<视图id>_order.jsonl`。 */
export type OrderGroup = { 组: string; 顺序: string[] }
export const readViewOrder = (target: DocTarget, database: string, view: string, records: string[] = [], signal?: AbortSignal) =>
  post<{ groups: OrderGroup[]; ids: Record<string, string> }>(target, 'view-order', { database, view, records }, signal)
export const saveViewOrder = (target: DocTarget, database: string, view: string, groups: OrderGroup[]) =>
  post<{ ok: boolean }>(target, 'view-order/save', { database, view, groups })

/** 确保 `.dbase` 伴生隐藏配置目录 `.<stem>_dbase_config/` 存在且位于同一目录。 */
export type DbConfigEnsureResult = {
  configDir: string
  configRel: string
  id: string
  action: 'ok' | 'claimed' | 'moved' | 'created'
  migratedOrders: string[]
  configKeyUpdated: boolean
  warning?: string
}
export const ensureDbConfig = (target: DocTarget, database: string, signal?: AbortSignal) =>
  post<DbConfigEnsureResult>(target, 'dbase/ensure', { database }, signal)

export type DbTemplateRepeat = 'daily' | 'weekly' | 'monthly'
export type DbTemplateSummary = { name: string; path: string; repeat?: DbTemplateRepeat; last?: string }
export type DbTemplateDetail = DbTemplateSummary & { content: string }

export const listDbTemplates = (target: DocTarget, database: string, signal?: AbortSignal) =>
  post<{ configDir: string; templates: DbTemplateSummary[] }>(target, 'dbase/templates', { database }, signal)
export const readDbTemplate = (target: DocTarget, database: string, name: string, signal?: AbortSignal) =>
  post<DbTemplateDetail>(target, 'dbase/templates/read', { database, name }, signal)
export const saveDbTemplate = (target: DocTarget, database: string, name: string, content: string, createOnly = false) =>
  post<DbTemplateDetail>(target, 'dbase/templates/save', { database, name, content, createOnly })
export const copyDocToDbTemplate = (target: DocTarget, database: string, source: string, name: string, overwrite = true) =>
  post<DbTemplateDetail>(target, 'dbase/templates/copy', { database, source, name, overwrite })
export const renameDbTemplate = (target: DocTarget, database: string, name: string, newName: string) =>
  post<DbTemplateSummary>(target, 'dbase/templates/rename', { database, name, newName })
export const deleteDbTemplate = (target: DocTarget, database: string, name: string) =>
  post<{ deleted: string }>(target, 'dbase/templates/delete', { database, name })
export const updateDbTemplateSchedule = (
  target: DocTarget,
  database: string,
  name: string,
  patch: { repeat?: DbTemplateRepeat; last?: string; clearRepeat?: boolean },
) => post<DbTemplateSummary>(target, 'dbase/templates/schedule', { database, name, ...patch })
export const migrateDbTemplates = (
  target: DocTarget,
  database: string,
  templates: { name: string; properties: Record<string, unknown>; body: string; repeat?: DbTemplateRepeat; last?: string }[],
) => post<{ configDir: string; migrated: string[]; skipped: string[] }>(target, 'dbase/templates/migrate', { database, templates })

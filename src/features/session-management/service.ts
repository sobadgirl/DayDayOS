import { randomUuid } from '@hermes/shared'

export type SessionManagementRequest = <T>(method: string, params: Record<string, unknown>) => Promise<T>
export type SessionManagementAction = 'rename' | 'archive' | 'restore' | 'delete' | 'pin' | 'unpin' | 'unread' | 'read'
export type SessionManagementState = { profile: string; sessionId: string; title: string; archived: boolean; revision: number; generation: number | null }
export type SessionManagementResult = { profile: string; sessionId: string; action: SessionManagementAction; title?: string; archived?: boolean; pinned?: boolean; unread?: boolean; deletedIds?: string[] }
export class SessionManagementError extends Error {
  constructor(message: string, readonly uncertain = false, readonly conflict = false) { super(message); this.name = 'SessionManagementError' }
}
type Json = Record<string, unknown>
const record = (value: unknown): Json | undefined => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : undefined
const counter = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const cancelled = (signal?: AbortSignal) => signal?.throwIfAborted()
const conflict = () => new SessionManagementError('会话状态已变化，尚未执行这次操作。请刷新状态后重新确认。', false, true)

export function sessionTitle(value: string): string {
  const title = value.trim()
  if (!title || [...title].length > 100 || /[\u0000-\u001f\u007f\u2028\u2029]/.test(title)) throw new SessionManagementError('标题应为 1 至 100 个字符的单行文字。')
  return title
}

/** The listed/stored row is the metadata target; never substitute the runtime lineage tip. */
export async function readSessionManagementState(profile: string, sessionId: string, signal?: AbortSignal, fetcher = globalThis.fetch): Promise<SessionManagementState> {
  if (!profile.trim() || !sessionId.trim()) throw new SessionManagementError('请选择明确的 BOT 和会话。')
  cancelled(signal)
  const read = async (suffix: string) => {
    const query = new URLSearchParams({ profile })
    let response: Response
    try { response = await fetcher(`/api/sessions/${encodeURIComponent(sessionId)}${suffix}?${query}`, { credentials: 'include', signal }) }
    catch { cancelled(signal); throw new SessionManagementError('无法读取会话状态，请检查连接后重试。') }
    cancelled(signal)
    if (!response.ok) throw new SessionManagementError(response.status === 401 || response.status === 403 ? '登录已失效或没有会话权限，请重新连接。' : response.status === 404 ? '这个会话已不存在，或当前 BOT 无权访问。' : '会话状态读取失败，尚未执行操作。')
    let value: unknown
    try { value = await response.json() } catch { throw new SessionManagementError('Hermes 返回的会话状态无效，尚未执行操作。') }
    cancelled(signal)
    return record(value)
  }
  const [detail, snapshot] = await Promise.all([read(''), read('/mutation-snapshot')])
  if (detail?.id !== sessionId || detail.profile !== profile || snapshot?.session_id !== sessionId || snapshot.exists !== true) throw new SessionManagementError('返回的会话身份不匹配，尚未执行操作。')
  if (detail.source === 'cron') throw new SessionManagementError('定时任务会话请从运行记录查看，此处不修改任务历史。')
  if (!counter(snapshot.runtime_revision) || !counter(detail.runtime_revision) || !(snapshot.runtime_generation === null || counter(snapshot.runtime_generation)) || !(typeof detail.title === 'string' || detail.title == null) || ![true, false, 0, 1].includes(detail.archived as boolean | number)) throw new SessionManagementError('当前 Hermes 未提供有效的会话版本信息，尚未执行操作。')
  if (detail.runtime_revision !== snapshot.runtime_revision || detail.runtime_generation !== snapshot.runtime_generation) throw conflict()
  return { profile, sessionId, title: typeof detail.title === 'string' ? detail.title : '', archived: Boolean(detail.archived), revision: snapshot.runtime_revision, generation: snapshot.runtime_generation }
}

/** One confirmed user intent. Unknown receipts retain an exact frame for native replay. */
export function createSessionManagementAttempt(request: SessionManagementRequest, state: SessionManagementState, action: SessionManagementAction, title?: string, dependencies: { fetcher?: typeof fetch } = {}) {
  const baseline = { ...state }
  const proposed = action === 'rename' ? sessionTitle(title ?? '') : undefined
  // Desktop's PATCH uses sidebar even for title-only edits. Unlike rename,
  // sidebar is also authorized for a mounted stored-history conversation.
  const operation = action === 'delete' ? 'delete' : 'sidebar'
  const payload = action === 'rename' ? { title: proposed } : action === 'delete' ? {} : action === 'archive' ? { archived: true, pinned: false } : action === 'restore' ? { archived: false }
    : action === 'pin' || action === 'unpin' ? { pinned: action === 'pin' } : { unread: action === 'unread' }
  let frame: Json | undefined, saved: SessionManagementResult | undefined, stopped: SessionManagementError | undefined, running = false
  return {
    async run(signal?: AbortSignal): Promise<SessionManagementResult> {
      cancelled(signal)
      if (saved) return { ...saved }
      if (stopped) throw stopped
      if (running) throw new SessionManagementError('操作正在处理，请稍候。')
      running = true
      try {
        if (!frame) {
          const fresh = await readSessionManagementState(baseline.profile, baseline.sessionId, signal, dependencies.fetcher)
          if (fresh.title !== baseline.title || fresh.archived !== baseline.archived || fresh.revision !== baseline.revision || fresh.generation !== baseline.generation) { stopped = conflict(); throw stopped }
          if (action === 'delete' && fresh.generation === null) throw new SessionManagementError('当前 Hermes 未提供删除会话所需的运行版本，未执行删除。')
          frame = { profile: fresh.profile, session_id: fresh.sessionId, request_id: randomUuid(), expected_revision: fresh.revision,
            ...(fresh.generation === null ? {} : { expected_generation: fresh.generation }), operation, payload }
        }
        cancelled(signal)
        let answer: unknown
        try { answer = await request('session.mutate', frame) }
        catch (cause) {
          cancelled(signal)
          const data = record(record(cause)?.data), reason = data?.reason
          if (reason === 'revision_conflict' || reason === 'stale_generation') stopped = conflict()
          else if (reason === 'session_busy' || reason === 'unknown_execution') stopped = new SessionManagementError(data?.field === 'compression' ? '会话正在压缩，暂时不能删除。请等待完成后刷新状态。' : '会话仍有运行、排队或结果未确认的任务，不能删除。请等待完成后刷新状态。')
          else if (reason === 'session_has_children') stopped = new SessionManagementError('这个历史会话包含关联的子会话，Hermes 当前不允许直接删除。请在官方客户端核对关联记录。')
          else if (reason === 'session_read_only') stopped = new SessionManagementError('这个会话当前只读，Hermes 未执行修改。请刷新状态或在官方客户端处理。')
          else if (typeof reason === 'string' && ['permission_denied', 'invalid_params', 'not_found', 'profile_mismatch', 'runtime_draining', 'runtime_coordination_required', 'session_history_only'].includes(reason)) stopped = new SessionManagementError('Hermes 拒绝了这次操作，请刷新状态并检查会话权限或连接。')
          if (stopped) throw stopped
          throw new SessionManagementError('操作回执尚未确认。请核对同一次操作，不要重复提交新的修改。', true)
        }
        cancelled(signal)
        const result = record(answer)
        if (result?.session_id !== baseline.sessionId || result.operation !== operation || !counter(result.revision)) throw new SessionManagementError('操作回执与当前会话不匹配，请核对同一次操作。', true)
        const next: SessionManagementResult = { profile: baseline.profile, sessionId: baseline.sessionId, action }
        if (action === 'rename') {
          try { next.title = sessionTitle(typeof result.title === 'string' ? result.title : '') } catch { throw new SessionManagementError('Hermes 尚未返回有效的已保存标题，请核对同一次操作。', true) }
        } else if (action === 'delete') {
          if (!Array.isArray(result.deleted_ids) || !result.deleted_ids.includes(baseline.sessionId) || result.deleted_ids.some(id => typeof id !== 'string' || !id)) throw new SessionManagementError('Hermes 尚未返回明确的删除结果，请核对同一次操作。', true)
          next.deletedIds = [...result.deleted_ids] as string[]
        } else if (action === 'pin' || action === 'unpin') {
          if (result.pinned !== (action === 'pin')) throw new SessionManagementError('Hermes 尚未确认置顶状态，请核对同一次操作。', true)
          next.pinned = result.pinned as boolean
        } else if (action === 'unread' || action === 'read') {
          if (result.unread !== (action === 'unread')) throw new SessionManagementError('Hermes 尚未确认已读状态，请核对同一次操作。', true)
          next.unread = result.unread as boolean
        } else {
          if (result.archived !== (action === 'archive') || action === 'archive' && result.pinned !== false) throw new SessionManagementError('Hermes 尚未确认归档状态，请核对同一次操作。', true)
          next.archived = result.archived as boolean
        }
        saved = next
        return { ...next }
      } finally { running = false }
    },
  }
}

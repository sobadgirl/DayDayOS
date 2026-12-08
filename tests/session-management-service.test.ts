import { describe, expect, it, vi } from 'vitest'
import { createSessionManagementAttempt, readSessionManagementState, sessionTitle, type SessionManagementRequest, type SessionManagementState } from '../src/features/session-management/service'

const state: SessionManagementState = { profile: 'designer', sessionId: 'stored-row', title: '原会话', archived: false, revision: 7, generation: 2 }
const detail = () => ({ id: state.sessionId, profile: state.profile, title: state.title, archived: 0, runtime_revision: state.revision, runtime_generation: state.generation, source: 'desktop' })
const snapshot = () => ({ session_id: state.sessionId, exists: true, runtime_revision: state.revision, runtime_generation: state.generation })
function fixture() {
  const fetcher = vi.fn(async (url: RequestInfo | URL) => Response.json(String(url).includes('mutation-snapshot') ? snapshot() : detail()))
  const request = vi.fn(async (_method: string, params: Record<string, unknown>) => ({ session_id: state.sessionId, operation: params.operation, revision: 8, execution_generation: 2,
    ...(params.operation === 'delete' ? { deleted_ids: ['stored-row', 'compression-root', 'delegate-child'] } : params.payload as object) }))
  const attempt = (action: Parameters<typeof createSessionManagementAttempt>[2], title?: string) => createSessionManagementAttempt(request as SessionManagementRequest, state, action, title, { fetcher })
  return { fetcher, request, attempt }
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

describe('canonical ordinary session management', () => {
  it('reads exact listed row + owner profile and uses its CAS fences, never session.resume', async () => {
    const f = fixture()
    expect(await f.attempt('rename', ' 新标题 ').run()).toEqual({ profile: 'designer', sessionId: 'stored-row', action: 'rename', title: '新标题' })
    expect(f.fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/sessions/stored-row?profile=designer', '/api/sessions/stored-row/mutation-snapshot?profile=designer'])
    expect(f.request).toHaveBeenCalledExactlyOnceWith('session.mutate', { profile: 'designer', session_id: 'stored-row', request_id: expect.any(String), expected_revision: 7, expected_generation: 2, operation: 'sidebar', payload: { title: '新标题' } })
  })
  it('archives and unpins atomically, while restoring does not silently re-pin', async () => {
    const f = fixture()
    expect(await f.attempt('archive').run()).toMatchObject({ archived: true, action: 'archive' })
    expect(f.request.mock.calls[0][1]).toMatchObject({ operation: 'sidebar', payload: { archived: true, pinned: false } })
    expect(await f.attempt('restore').run()).toMatchObject({ archived: false, action: 'restore' })
    expect(f.request.mock.calls[1][1]).toMatchObject({ operation: 'sidebar', payload: { archived: false } })
  })
  it('writes only the one sidebar flag for pin and read state, and requires it to be echoed', async () => {
    const f = fixture()
    for (const [action, payload] of [['pin', { pinned: true }], ['unpin', { pinned: false }], ['unread', { unread: true }], ['read', { unread: false }]] as const) {
      expect(await f.attempt(action).run()).toMatchObject({ action, ...payload })
      expect(f.request.mock.lastCall![1]).toMatchObject({ operation: 'sidebar', payload })
      expect(f.request.mock.lastCall![1].payload).toEqual(payload)
    }
    f.request.mockResolvedValueOnce({ session_id: state.sessionId, operation: 'sidebar', revision: 8, execution_generation: 2 })
    await expect(f.attempt('pin').run()).rejects.toMatchObject({ uncertain: true })
  })
  it('returns native lineage deletion IDs and never guesses a different target', async () => {
    const f = fixture(), operation = f.attempt('delete')
    expect(await operation.run()).toMatchObject({ action: 'delete', deletedIds: ['stored-row', 'compression-root', 'delegate-child'] })
    expect(f.request.mock.calls[0][1]).toMatchObject({ operation: 'delete', session_id: 'stored-row', payload: {} })
    await operation.run(); expect(f.request).toHaveBeenCalledOnce()
  })
  it('never writes after a changed revision, changed title, or mismatched profile/row read', async () => {
    for (const patch of [{ runtime_revision: 8 }, { title: '别人改的标题' }, { profile: 'default' }, { id: 'runtime-tip' }]) {
      const f = fixture()
      f.fetcher.mockImplementation(async url => Response.json(String(url).includes('mutation-snapshot') ? snapshot() : { ...detail(), ...patch }))
      await expect(f.attempt('delete').run()).rejects.toThrow()
      expect(f.request).not.toHaveBeenCalled()
    }
  })
  it('does not modify cron history from the ordinary-session action surface', async () => {
    const f = fixture()
    f.fetcher.mockImplementation(async url => Response.json(String(url).includes('mutation-snapshot') ? snapshot() : { ...detail(), source: 'cron' }))
    await expect(f.attempt('delete').run()).rejects.toThrow('定时任务')
    expect(f.request).not.toHaveBeenCalled()
  })
  it('requires a real execution generation for deletion', async () => {
    const f = fixture()
    f.fetcher.mockImplementation(async url => Response.json({ ...(String(url).includes('mutation-snapshot') ? snapshot() : detail()), runtime_generation: null }))
    const attempt = createSessionManagementAttempt(f.request as SessionManagementRequest, { ...state, generation: null }, 'delete', undefined, { fetcher: f.fetcher })
    await expect(attempt.run()).rejects.toThrow('运行版本')
    expect(f.request).not.toHaveBeenCalled()
  })
  it('retains exactly the original deletion frame after an unknown receipt, even if the row is gone', async () => {
    const f = fixture(), operation = f.attempt('delete')
    f.request.mockRejectedValueOnce(new Error('socket disconnected'))
    await expect(operation.run()).rejects.toMatchObject({ uncertain: true })
    const original = structuredClone(f.request.mock.calls[0][1])
    f.fetcher.mockImplementation(async () => new Response(null, { status: 404 }))
    await operation.run()
    expect(f.fetcher).toHaveBeenCalledTimes(2)
    expect(f.request.mock.calls[1][1]).toEqual(original)
  })
  it('stops on native busy/unknown execution rather than cancelling tasks or blind retrying delete', async () => {
    for (const reason of ['session_busy', 'unknown_execution']) {
      const f = fixture(), operation = f.attempt('delete')
      f.request.mockRejectedValueOnce({ data: { reason } })
      await expect(operation.run()).rejects.toMatchObject({ uncertain: false })
      await expect(operation.run()).rejects.toThrow('不能删除')
      expect(f.request).toHaveBeenCalledOnce()
    }
  })
  it.each(['session_has_children', 'session_read_only'])('treats stored-history refusal %s as definitely unwritten, not endless unknown replay', async reason => {
    const f = fixture(), operation = f.attempt('delete')
    f.request.mockRejectedValueOnce({ data: { reason } })
    await expect(operation.run()).rejects.toMatchObject({ uncertain: false })
    await expect(operation.run()).rejects.toMatchObject({ uncertain: false })
    expect(f.request).toHaveBeenCalledOnce()
  })
  it('treats storage failures and malformed receipts as unknown and keeps exact replay identity', async () => {
    const f = fixture(), operation = f.attempt('rename', '新标题')
    f.request.mockRejectedValueOnce({ data: { reason: 'storage_unavailable', secret: 'redacted' } })
    await expect(operation.run()).rejects.toMatchObject({ uncertain: true, message: expect.not.stringContaining('redacted') })
    f.request.mockResolvedValueOnce({ session_id: 'other', operation: 'sidebar', revision: 8, execution_generation: 2, title: '新标题' })
    await expect(operation.run()).rejects.toMatchObject({ uncertain: true })
    expect(f.request.mock.calls[1][1]).toEqual(f.request.mock.calls[0][1])
  })
  it('does not accept a delete receipt that omits the requested row', async () => {
    const f = fixture()
    f.request.mockResolvedValueOnce({ session_id: 'stored-row', operation: 'delete', revision: 8, execution_generation: 2, deleted_ids: ['other'] })
    await expect(f.attempt('delete').run()).rejects.toMatchObject({ uncertain: true })
  })
  it('cancels during reads without sending a mutation', async () => {
    const f = fixture(), pending = deferred<Response>(), controller = new AbortController()
    f.fetcher.mockImplementation(() => pending.promise)
    const run = f.attempt('delete').run(controller.signal), rejected = expect(run).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort(); pending.resolve(Response.json(detail()))
    await rejected; expect(f.request).not.toHaveBeenCalled()
  })
  it('rejects ambiguous title input without truncating it into a different title', () => {
    for (const input of ['', 'x\ny', 'a'.repeat(101)]) expect(() => sessionTitle(input)).toThrow()
    expect(sessionTitle('😀'.repeat(100))).toHaveLength(200)
  })
  it('does not leak HTTP error bodies or accept a missing session as an editable row', async () => {
    const fetcher = vi.fn(async () => Response.json({ secret: 'private credential' }, { status: 401 }))
    await expect(readSessionManagementState('designer', 'stored-row', undefined, fetcher)).rejects.toThrow('登录已失效')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'

function setup() {
  const request = vi.fn(async (_method: string, _params: Record<string, unknown>): Promise<unknown> => ({ project: null }))
  return { request, api: new HermesDomainApi({ request } as unknown as HermesLiteGateway) }
}
afterEach(() => vi.unstubAllGlobals())

describe('native selected session metadata and project attribution', () => {
  // Native sessions.py get_session_detail stamps profile on the exact stored row;
  // it does not require the row to appear in the currently loaded index page.
  it('reads the encoded stored ID and owner with credentials and cancellation, preserving native metadata', async () => {
    const { api, request } = setup(), abort = new AbortController()
    const fetcher = vi.fn(async () => Response.json({ id: 'old/session 空', profile: '设计&research', title: '  真实旧会话  ', cwd: '/不同项目/工作目录', started_at: 1_700_000_001, message_count: 56, git_branch: 'feature', ended_at: null, source: 'gui' }))
    vi.stubGlobal('fetch', fetcher)
    const row = await api.getSessionSummary('设计&research', 'old/session 空', abort.signal)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`/api/sessions/${encodeURIComponent('old/session 空')}?${new URLSearchParams({ profile: '设计&research' })}`, { credentials: 'include', signal: abort.signal })
    expect(row).toMatchObject({ id: 'old/session 空', profile: '设计&research', title: '真实旧会话', cwd: '/不同项目/工作目录', startedAt: 1_700_000_001, messageCount: 56, branch: 'feature', source: 'gui' })
    expect(request).not.toHaveBeenCalled()
  })

  it.each([{ id: 'other', profile: 'owner' }, { id: 'stored', profile: 'other' }, { id: 'stored' }])('rejects a response with a different or missing identity: %j', async identity => {
    const { api } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...identity, title: '不得显示到当前会话' })))
    await expect(api.getSessionSummary('owner', 'stored')).rejects.toThrow('不一致')
  })

  it.each([401, 404, 503])('keeps HTTP %i failures visible instead of returning an empty session', async status => {
    const { api } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status })))
    await expect(api.getSessionSummary('owner', 'stored')).rejects.toThrow(`HTTP ${status}`)
  })

  it('projects the native project lookup even if the cwd does not share its primary-path prefix', async () => {
    const { api, request } = setup()
    request.mockResolvedValue({ cwd: '/canonical/worktree', branch: 'native-branch', project: { id: 'native-project', name: '原生归属', description: '由原生判断', primary_path: '/main/repository', folders: [{ path: '/main/repository' }, { path: '/registered/worktree' }], board_slug: 'native-board', archived: false } })
    const result = await api.getProjectForCwd('designer', '/symlink/worktree/sub')
    expect(request).toHaveBeenCalledExactlyOnceWith('projects.for_cwd', { profile: 'designer', cwd: '/symlink/worktree/sub' })
    expect(result).toMatchObject({ id: 'native-project', ownerProfile: 'designer', name: '原生归属', primaryPath: '/main/repository', folderPaths: ['/main/repository', '/registered/worktree'], folders: 2, boardSlug: 'native-board', archived: false })
  })

  it('does not invent a project for a native null result and does not resolve an empty cwd against a default', async () => {
    const { api, request } = setup()
    expect(await api.getProjectForCwd('owner', '   ')).toBeNull()
    expect(request).not.toHaveBeenCalled()
    expect(await api.getProjectForCwd('owner', '/project-looking/path')).toBeNull()
    expect(request).toHaveBeenCalledOnce()
  })

  it('distinguishes lookup failure from a valid unassociated cwd', async () => {
    const { api, request } = setup()
    request.mockRejectedValue(new Error('native lookup unavailable'))
    await expect(api.getProjectForCwd('owner', '/work')).rejects.toThrow('native lookup unavailable')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'

afterEach(() => vi.unstubAllGlobals())
const setup = (body: unknown, status = 200) => {
  const request = vi.fn()
  const fetcher = vi.fn(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetcher)
  return { api: new HermesDomainApi({ request } as unknown as HermesLiteGateway), request, fetcher }
}
const page = (sessions: unknown[] = [], total = 0) => ({ sessions, total, limit: 100, offset: 0, storage: {} })

describe('native directory conversation pages', () => {
  it('sends an exact profile/root filter and preserves stored identity and native metadata without runtime requests', async () => {
    const { api, request, fetcher } = setup(page([{
      id: 'stored', session_id: 'runtime', resolved_id: 'tip', profile: 'assistant', title: '原生标题',
      cwd: '/工作/my_project%/child', source: 'gui', message_count: 3, last_active: 20,
      pinned: true, archived: false, git_branch: 'main', project: { id: 'own-project', name: 'BOT 自有项目' }
    }], 1))
    const abort = new AbortController()
    const result = await api.listDirectorySessionsPage('assistant', '/工作/my_project%', 0, abort.signal)
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(new URL(url, 'http://localhost').pathname).toBe('/api/sessions')
    expect(Object.fromEntries(new URL(url, 'http://localhost').searchParams)).toEqual({
      profile: 'assistant', cwd_prefix: '/工作/my_project%', limit: '100', offset: '0', min_messages: '0',
      archived: 'exclude', order: 'recent', exclude_sources: 'cron'
    })
    expect(options).toMatchObject({ credentials: 'include', signal: abort.signal })
    expect(result).toMatchObject({ total: 1, sessions: [{ id: 'stored', profile: 'assistant', title: '原生标题',
      cwd: '/工作/my_project%/child', messageCount: 3, lastActive: 20, pinned: true, archived: false,
      branch: 'main', projectId: 'own-project', projectName: 'BOT 自有项目' }] })
    expect(result.nextOffset).toBeUndefined()
    expect(request).not.toHaveBeenCalled()
  })

  it('advances by the requested 100 despite pinned backfill, preserving native archived pins', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: `s-${i}`, profile: 'assistant' }))
    const { api } = setup(page([...rows, { id: 'old-pin', profile: 'assistant', pinned: true, archived: true }, rows[0]], 205))
    const first = await api.listDirectorySessionsPage('assistant', '/work')
    expect(first.nextOffset).toBe(100)
    expect(first.sessions).toHaveLength(101)
    expect(first.sessions.find(row => row.id === 'old-pin')).toMatchObject({ pinned: true, archived: true })
  })

  it.each([401, 403, 404, 405, 503])('exposes HTTP %i without an unfiltered RPC fallback', async status => {
    const { api, request } = setup({ detail: '原生目录查询不可用' }, status)
    await expect(api.listDirectorySessionsPage('assistant', '/work')).rejects.toThrow('原生目录查询不可用')
    expect(request).not.toHaveBeenCalled()
  })

  it.each([
    { why: 'foreign profile', body: page([{ id: 'same', profile: 'default' }], 1) },
    { why: 'missing profile', body: page([{ id: 'same' }], 1) },
    { why: 'runtime-only identity', body: page([{ session_id: 'runtime', profile: 'assistant' }], 1) },
    { why: 'corrupt store', body: { ...page(), storage: { assistant: 'corrupt' } } },
    { why: 'missing sessions', body: { total: 0 } },
    { why: 'missing total', body: { sessions: [] } },
    { why: 'invalid total', body: page([], -1) },
    { why: 'wrong page offset', body: { ...page(), offset: 100 } },
    { why: 'wrong page limit', body: { ...page(), limit: 200 } },
    { why: 'empty page contradicting count', body: page([], 5) },
    { why: 'malformed title', body: page([{ id: 's', profile: 'assistant', title: {} }], 1) }
  ])('rejects $why instead of reporting an empty or misowned success', async ({ body }) => {
    const { api, request } = setup(body)
    await expect(api.listDirectorySessionsPage('assistant', '/work')).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  })

  it('cancels before the request and after a delayed response without publishing that page', async () => {
    const { api, fetcher } = setup(page())
    const canceled = new AbortController(); canceled.abort()
    await expect(api.listDirectorySessionsPage('assistant', '/work', 0, canceled.signal)).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
    const abort = new AbortController()
    fetcher.mockImplementationOnce(async () => { abort.abort(); return Response.json(page()) })
    await expect(api.listDirectorySessionsPage('assistant', '/work', 0, abort.signal)).rejects.toThrow()
  })

  it('rejects unknown locations and invalid offsets before any request', async () => {
    const { api, fetcher } = setup(page())
    for (const root of ['', '   ', '/', '\\']) await expect(api.listDirectorySessionsPage('assistant', root)).rejects.toThrow()
    await expect(api.listDirectorySessionsPage('', '/work')).rejects.toThrow()
    await expect(api.listDirectorySessionsPage('assistant', '/work', -1)).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
  })
})

// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProjectDirectoryConversations } from '../src/app/hooks/useProjectDirectoryConversations'
import type { SessionPage } from '../src/services/gateway/domain-api'

afterEach(cleanup)
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const row = (profile: string, id: string, title = id) => ({ profile, id, title, preview: '', cwd: '/work', lastActive: 1 })
const options = { enabled: true, connected: true, identity: 1, projectKey: 'default/project', profiles: ['assistant'], roots: ['/work'] }
const resolvedPage = (profile: string, id: string): SessionPage => ({ sessions: [row(profile, id)], total: 1 })

describe('explicit project directory conversation discovery', () => {
  it('does not read on mount, focus, or before explicit start and refuses absent roots/profiles', async () => {
    const api = { listDirectorySessionsPage: vi.fn(async () => resolvedPage('assistant', 'native')) }
    const { result, rerender } = renderHook(props => useProjectDirectoryConversations(api, props), { initialProps: options })
    act(() => window.dispatchEvent(new Event('focus')))
    expect(result.current.started).toBe(false)
    expect(api.listDirectorySessionsPage).not.toHaveBeenCalled()
    rerender({ ...options, roots: [] }); act(() => result.current.start())
    expect(result.current.unavailable).toBeTruthy()
    expect(result.current.started).toBe(false)
    rerender({ ...options, profiles: [] }); act(() => result.current.start())
    expect(result.current.unavailable).toBeTruthy()
    expect(api.listDirectorySessionsPage).not.toHaveBeenCalled()
    rerender(options); act(() => result.current.start())
    await waitFor(() => expect(result.current.sessions.map(item => item.id)).toEqual(['native']))
    act(() => result.current.start())
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(1)
  })

  it('caps active reads at two via the shared background queue while covering each distinct profile/root only once', async () => {
    const pending: ReturnType<typeof deferred<SessionPage>>[] = []
    let active = 0, maximum = 0
    const api = { listDirectorySessionsPage: vi.fn((_profile: string, _root: string, _offset = 0, _signal?: AbortSignal) => {
      const task = deferred<SessionPage>(); pending.push(task); active++; maximum = Math.max(maximum, active)
      return task.promise.finally(() => { active-- })
    }) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, { ...options,
      profiles: ['assistant', 'designer', 'assistant'], roots: ['/work', '/docs', '/work'] }))
    act(() => result.current.start())
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)
    await act(async () => pending[0].resolve({ sessions: [], total: 0 }))
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(3)
    await act(async () => pending[1].resolve({ sessions: [], total: 0 }))
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(4)
    await act(async () => { for (const task of pending) task.resolve({ sessions: [], total: 0 }) })
    expect(maximum).toBe(2)
    expect(result.current.loading).toBe(false)
    expect(api.listDirectorySessionsPage.mock.calls.map(([profile, root]) => [profile, root])).toEqual([
      ['assistant', '/docs'], ['assistant', '/work'], ['designer', '/docs'], ['designer', '/work']
    ])
  })

  it('deduplicates overlapping roots by profile and stored ID, then advances each cursor separately', async () => {
    const api = { listDirectorySessionsPage: vi.fn(async (profile: string, root: string, offset = 0): Promise<SessionPage> =>
      ({ sessions: [row(profile, offset ? 'older' : 'same')], total: root === '/work' ? 101 : 1,
        ...(root === '/work' && offset === 0 ? { nextOffset: 100 } : {}) })) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, { ...options,
      profiles: ['assistant', 'designer'], roots: ['/work', '/work/nested'] }))
    act(() => result.current.start())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.sessions.map(item => [item.profile, item.id])).toEqual([['assistant', 'same'], ['designer', 'same']])
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.listDirectorySessionsPage.mock.calls.slice(4).map(([profile, root, offset]) => [profile, root, offset]))
      .toEqual([['assistant', '/work', 100], ['designer', '/work', 100]])
    expect(result.current.sessions).toHaveLength(4)
    expect(result.current.hasMore).toBe(false)
  })

  it('retains successful sources and retries only the failed page, not successful roots', async () => {
    let failures = 0
    const api = { listDirectorySessionsPage: vi.fn(async (profile: string, root: string, offset = 0): Promise<SessionPage> => {
      if (root === '/work' && offset === 100 && failures++ === 0) throw new Error('目录离线')
      return { sessions: [row(profile, `${root}-${offset}`)], total: root === '/work' ? 101 : 1,
        ...(root === '/work' && offset === 0 ? { nextOffset: 100 } : {}) }
    }) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, { ...options, roots: ['/work', '/docs'] }))
    act(() => result.current.start()); await waitFor(() => expect(result.current.loading).toBe(false))
    act(() => result.current.loadMore()); await waitFor(() => expect(result.current.issues).toEqual([{ profile: 'assistant', root: '/work', message: '目录离线' }]))
    expect(result.current.sessions).toHaveLength(2)
    act(() => result.current.retry()); await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.listDirectorySessionsPage.mock.calls.map(([, root, offset]) => [root, offset])).toEqual([
      ['/docs', 0], ['/work', 0], ['/work', 100], ['/work', 100]
    ])
    expect(result.current.sessions).toHaveLength(3)
    expect(result.current.issues).toEqual([])
  })

  it('does not refresh before start and preserves rows on a failed first-page refresh', async () => {
    const api = { listDirectorySessionsPage: vi.fn(async () => resolvedPage('assistant', 'original')) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, options))
    act(() => result.current.refresh()); expect(api.listDirectorySessionsPage).not.toHaveBeenCalled()
    act(() => result.current.start()); await waitFor(() => expect(result.current.sessions).toHaveLength(1))
    api.listDirectorySessionsPage.mockRejectedValueOnce(new Error('刷新失败'))
    act(() => result.current.refresh()); await waitFor(() => expect(result.current.issues).toHaveLength(1))
    expect(result.current.sessions[0].id).toBe('original')
    api.listDirectorySessionsPage.mockResolvedValueOnce(resolvedPage('assistant', 'replacement'))
    act(() => result.current.retry()); await waitFor(() => expect(result.current.sessions[0].id).toBe('replacement'))
  })

  it('ignores late results after A to B to A, resets intent, and isolates authentication changes', async () => {
    const old = deferred<SessionPage>()
    const api = { listDirectorySessionsPage: vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(resolvedPage('assistant', 'new')) }
    const { result, rerender } = renderHook(props => useProjectDirectoryConversations(api, props), { initialProps: options })
    act(() => result.current.start())
    const signal = api.listDirectorySessionsPage.mock.calls[0][3] as AbortSignal
    rerender({ ...options, projectKey: 'default/other' }); rerender(options)
    expect(signal.aborted).toBe(true)
    expect(result.current.started).toBe(false)
    await act(async () => old.resolve(resolvedPage('assistant', 'old')))
    expect(result.current.sessions).toEqual([])
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(1)
    act(() => result.current.start()); await waitFor(() => expect(result.current.sessions[0]?.id).toBe('new'))
    rerender({ ...options, identity: 2 })
    expect(result.current.sessions).toEqual([])
    expect(result.current.started).toBe(false)
  })

  it('keeps equivalent sets stable but cancels the old queue when the project roots or available BOTs change', async () => {
    const pending: ReturnType<typeof deferred<SessionPage>>[] = []
    const api = { listDirectorySessionsPage: vi.fn((_profile: string, _root: string, _offset = 0, _signal?: AbortSignal) => {
      const task = deferred<SessionPage>(); pending.push(task); return task.promise
    }) }
    const initial = { ...options, profiles: ['assistant', 'designer'], roots: ['/work', '/docs'] }
    const { result, rerender } = renderHook(props => useProjectDirectoryConversations(api, props), { initialProps: initial })
    act(() => result.current.start())
    rerender({ ...initial, profiles: ['designer', 'assistant', 'assistant'], roots: ['/docs', '/work'] })
    expect(result.current.started).toBe(true)
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)
    rerender({ ...initial, roots: ['/other'] })
    expect(result.current.started).toBe(false)
    expect(api.listDirectorySessionsPage.mock.calls.every(([, , , signal]) => signal?.aborted)).toBe(true)
    await act(async () => { for (const task of pending) task.resolve(resolvedPage('assistant', 'late')) })
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)
    expect(result.current.sessions).toEqual([])
    act(() => result.current.start())
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(4)
    rerender({ ...initial, roots: ['/other'], profiles: ['designer'] })
    expect(result.current.started).toBe(false)
    expect(result.current.sessions).toEqual([])
  })

  it.each(['connected', 'enabled'] as const)('cancels %s changes, keeps same-scope values and resumes only explicitly', async flag => {
    const pending = deferred<SessionPage>()
    const api = { listDirectorySessionsPage: vi.fn().mockResolvedValueOnce(resolvedPage('assistant', 'kept')).mockReturnValueOnce(pending.promise)
      .mockResolvedValue(resolvedPage('assistant', 'retried')) }
    const { result, rerender } = renderHook(props => useProjectDirectoryConversations(api, props), { initialProps: options })
    act(() => result.current.start()); await waitFor(() => expect(result.current.sessions).toHaveLength(1))
    act(() => result.current.refresh())
    const signal = api.listDirectorySessionsPage.mock.calls[1][3] as AbortSignal
    rerender({ ...options, [flag]: false })
    expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve(resolvedPage('assistant', 'late')))
    rerender(options)
    expect(result.current.sessions[0].id).toBe('kept')
    expect(result.current.loading).toBe(false)
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)
    act(() => result.current.retry()); await waitFor(() => expect(result.current.sessions[0].id).toBe('retried'))
  })

  it('preserves acknowledged titles against late responses but permits a later fresh native read', async () => {
    const pending = deferred<SessionPage>()
    const api = { listDirectorySessionsPage: vi.fn().mockResolvedValueOnce(resolvedPage('assistant', 'same')).mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ sessions: [row('assistant', 'same', '后来原生改名')], total: 1 }) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, options))
    act(() => result.current.start()); await waitFor(() => expect(result.current.sessions).toHaveLength(1))
    act(() => result.current.refresh())
    act(() => result.current.updateTitle('assistant', 'same', '已确认新标题'))
    await act(async () => pending.resolve({ sessions: [row('assistant', 'same', '旧标题')], total: 1 }))
    expect(result.current.sessions[0].title).toBe('已确认新标题')
    act(() => result.current.refresh()); await waitFor(() => expect(result.current.sessions[0].title).toBe('后来原生改名'))
  })

  it('does not resurrect a confirmed deletion through late pages or refresh while keeping another profile with the same ID', async () => {
    const pending = deferred<SessionPage>()
    const api = { listDirectorySessionsPage: vi.fn(async (profile: string): Promise<SessionPage> => resolvedPage(profile, 'same')) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, { ...options, profiles: ['assistant', 'designer'] }))
    act(() => result.current.start()); await waitFor(() => expect(result.current.sessions).toHaveLength(2))
    api.listDirectorySessionsPage.mockImplementationOnce(() => pending.promise)
    act(() => result.current.refresh())
    act(() => result.current.removeSessions('assistant', ['same']))
    await act(async () => pending.resolve(resolvedPage('assistant', 'same')))
    expect(result.current.sessions.map(item => [item.profile, item.id])).toEqual([['designer', 'same']])
    act(() => result.current.refresh()); await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.sessions.map(item => [item.profile, item.id])).toEqual([['designer', 'same']])
  })

  it('rejects foreign rows and nonadvancing cursors from a failed source without losing other sources', async () => {
    const api = { listDirectorySessionsPage: vi.fn(async (_profile: string, root: string): Promise<SessionPage> =>
      root === '/docs' ? { sessions: [row('default', 'foreign')], total: 1 }
        : { sessions: [row('assistant', 'same')], total: 2, nextOffset: 0 }) }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, { ...options, roots: ['/docs', '/work'] }))
    act(() => result.current.start()); await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.issues).toHaveLength(2)
    expect(result.current.sessions).toEqual([])
    expect(result.current.hasMore).toBe(false)
  })

  it('uses a single aggregated project sessions request when available and paginates via offset', async () => {
    const getAggregatedProjectSessionsPage = vi.fn(async (_owner: string, _projectId: string, opts?: { offset?: number }) => (
      opts?.offset === 100
        ? { sessions: [row('designer', 'older')], total: 101, hasMore: false }
        : { sessions: [row('assistant', 'latest')], total: 101, hasMore: true, nextOffset: 100 }
    ))
    const listDirectorySessionsPage = vi.fn(async () => resolvedPage('assistant', 'legacy'))
    const api = { listDirectorySessionsPage, getAggregatedProjectSessionsPage }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, {
      ...options, owner: 'default', projectId: 'proj-1', profiles: ['assistant', 'designer', 'research'],
    }))
    act(() => result.current.start())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(getAggregatedProjectSessionsPage).toHaveBeenCalledTimes(1)
    expect(listDirectorySessionsPage).not.toHaveBeenCalled()
    expect(result.current.sessions.map(item => item.id)).toEqual(['latest'])
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(getAggregatedProjectSessionsPage).toHaveBeenCalledTimes(2)
    expect(getAggregatedProjectSessionsPage.mock.calls[1]?.[2]?.offset).toBe(100)
    expect(result.current.sessions.map(item => item.id)).toEqual(['latest', 'older'])
    expect(result.current.hasMore).toBe(false)
  })

  it('falls back to legacy per-profile directory queries when the aggregated route returns null', async () => {
    const getAggregatedProjectSessionsPage = vi.fn(async () => null)
    const listDirectorySessionsPage = vi.fn(async (profile: string) => resolvedPage(profile, `legacy-${profile}`))
    const api = { listDirectorySessionsPage, getAggregatedProjectSessionsPage }
    const { result } = renderHook(() => useProjectDirectoryConversations(api, {
      ...options, owner: 'default', projectId: 'proj-1', profiles: ['assistant'],
    }))
    act(() => result.current.start())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(getAggregatedProjectSessionsPage).toHaveBeenCalledTimes(1)
    expect(listDirectorySessionsPage).toHaveBeenCalledTimes(1)
    expect(result.current.sessions.map(item => item.id)).toEqual(['legacy-assistant'])
  })
})

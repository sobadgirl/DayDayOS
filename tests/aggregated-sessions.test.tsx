// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAggregatedSessions, type AggregatedSessionsOptions } from '../src/app/hooks/useAggregatedSessions'
import type { AggregatedSessionPage } from '../src/services/gateway/domain-api'

const row = (profile: string, id: string, lastActive = 1, title = `${profile}:${id}`) => ({
  id,
  profile,
  title,
  preview: '',
  lastActive,
})

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useAggregatedSessions', () => {
  it('fetches once, groups sessionsByProfile, handles ETag/304 without dropping rows, and paginates loadMore', async () => {
    const listAggregatedSessionsPage = vi.fn(async (opts?: { offset?: number; ifNoneMatch?: string }): Promise<AggregatedSessionPage> => {
      if (opts?.offset === 100) {
        return {
          etag: '"v1"',
          sessions: [row('bot-b', 'old-1', 50)],
          total: 2,
          profileTotals: { 'bot-a': 1, 'bot-b': 1 },
          hasMore: false,
          nextOffset: undefined,
        }
      }
      if (opts?.ifNoneMatch === '"v1"') {
        return { unchanged: true, etag: '"v1"', sessions: [] }
      }
      return {
        etag: '"v1"',
        sessions: [row('bot-a', 'new-1', 200)],
        total: 2,
        profileTotals: { 'bot-a': 1, 'bot-b': 1 },
        hasMore: true,
        nextOffset: 100,
      }
    })

    const api = { listAggregatedSessionsPage }
    const { result } = renderHook(() => useAggregatedSessions(api, { enabled: true, identityKey: 1 }))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(listAggregatedSessionsPage).toHaveBeenCalledTimes(1)
    expect(result.current.sessions.map(s => `${s.profile}:${s.id}`)).toEqual(['bot-a:new-1'])
    expect(result.current.sessionsByProfile['bot-a']).toHaveLength(1)
    expect(result.current.total).toBe(2)
    expect(result.current.hasMore).toBe(true)

    await act(async () => { await result.current.loadMore() })
    expect(result.current.sessions.map(s => `${s.profile}:${s.id}`)).toEqual(['bot-a:new-1', 'bot-b:old-1'])
    expect(result.current.hasMore).toBe(false)

    // Conditional refresh receives 304 and preserves loaded pages untouched
    await act(async () => { await result.current.refresh() })
    expect(listAggregatedSessionsPage).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0, ifNoneMatch: '"v1"' }))
    expect(result.current.sessions.map(s => `${s.profile}:${s.id}`)).toEqual(['bot-a:new-1', 'bot-b:old-1'])
  })

  it('coalesces burst invalidate calls with ~250ms debounce into one request', async () => {
    vi.useFakeTimers()
    let calls = 0
    const listAggregatedSessionsPage = vi.fn(async (): Promise<AggregatedSessionPage> => ({
      etag: `"v${++calls}"`,
      sessions: [row('a', `s-${calls}`, 100 + calls)],
      total: 1,
      hasMore: false,
    }))

    const api = { listAggregatedSessionsPage }
    const { result } = renderHook(() => useAggregatedSessions(api, { enabled: true, identityKey: 1 }))
    await act(async () => {})
    expect(listAggregatedSessionsPage).toHaveBeenCalledTimes(1)

    let p1!: Promise<void>
    let p2!: Promise<void>
    let p3!: Promise<void>
    act(() => {
      p1 = result.current.invalidate('a')
      p2 = result.current.invalidate('b')
      p3 = result.current.invalidate('c')
    })
    expect(listAggregatedSessionsPage).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(249)
    })
    expect(listAggregatedSessionsPage).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
      await Promise.all([p1, p2, p3])
    })
    expect(listAggregatedSessionsPage).toHaveBeenCalledTimes(2)
    expect(result.current.sessions[0].id).toBe('s-2')
  })

  it('marks unavailable when plugin endpoint returns unavailable (404/405) or method is missing', async () => {
    const missingApi = {}
    const missing = renderHook(() => useAggregatedSessions(missingApi, { enabled: true, identityKey: 1 }))
    expect(missing.result.current.unavailable).toBe(true)
    expect(missing.result.current.loading).toBe(false)

    const listAggregatedSessionsPage = vi.fn(async (): Promise<AggregatedSessionPage> => ({ unavailable: true, sessions: [] }))
    const fallbackApi = { listAggregatedSessionsPage }
    const fallback = renderHook(() => useAggregatedSessions(fallbackApi, { enabled: true, identityKey: 1 }))
    await waitFor(() => expect(fallback.result.current.unavailable).toBe(true))
    expect(fallback.result.current.loading).toBe(false)
    expect(fallback.result.current.loaded).toBe(false)
  })

  it('aborts stale requests when switching profileFilter or identityKey', async () => {
    const stale = deferred<AggregatedSessionPage>()
    const fresh = deferred<AggregatedSessionPage>()
    const listAggregatedSessionsPage = vi.fn()
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise)

    const api = { listAggregatedSessionsPage }
    const { result, rerender } = renderHook(
      (props: AggregatedSessionsOptions) => useAggregatedSessions(api, props),
      { initialProps: { enabled: true, identityKey: 1, profileFilter: 'a' } },
    )
    const firstSignal = listAggregatedSessionsPage.mock.calls[0][0].signal as AbortSignal
    expect(firstSignal.aborted).toBe(false)

    rerender({ enabled: true, identityKey: 1, profileFilter: 'b' })
    expect(firstSignal.aborted).toBe(true)

    await act(async () => { stale.resolve({ sessions: [row('a', 'stale', 999)], total: 1, hasMore: false }) })
    expect(result.current.sessions).toEqual([])

    await act(async () => { fresh.resolve({ sessions: [row('b', 'fresh', 50)], total: 1, hasMore: false }) })
    expect(result.current.sessions.map(s => `${s.profile}:${s.id}`)).toEqual(['b:fresh'])
  })

  it('optimistically updates title, flags, and removed sessions while aborting stale in-flight fetches', async () => {
    const staleRefresh = deferred<AggregatedSessionPage>()
    const listAggregatedSessionsPage = vi.fn()
      .mockResolvedValueOnce({
        etag: '"v1"',
        sessions: [row('a', 's1', 100, '旧标题'), row('a', 's2', 90, '待删除')],
        total: 2,
        hasMore: false,
      })
      .mockReturnValueOnce(staleRefresh.promise)

    const api = { listAggregatedSessionsPage }
    const { result } = renderHook(() => useAggregatedSessions(api, { enabled: true, identityKey: 1 }))
    await waitFor(() => expect(result.current.loaded).toBe(true))

    act(() => { void result.current.refresh() })
    const refreshSignal = listAggregatedSessionsPage.mock.calls[1][0].signal as AbortSignal
    act(() => {
      result.current.updateTitle('a', 's1', '新标题')
      result.current.updateFlags('a', 's1', { pinned: true, unread: true })
      result.current.removeSessions('a', ['s2'])
    })
    expect(refreshSignal.aborted).toBe(true)
    await act(async () => { staleRefresh.resolve({ sessions: [row('a', 's1', 100, '旧标题'), row('a', 's2', 90, '待删除')], total: 2, hasMore: false }) })

    expect(result.current.sessions).toHaveLength(1)
    expect(result.current.sessions[0]).toMatchObject({ id: 's1', title: '新标题', pinned: true, unread: true })
  })
})

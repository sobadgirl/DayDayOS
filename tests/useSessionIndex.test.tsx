// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSessionIndex, type SessionIndexOptions } from '../src/app/hooks/useSessionIndex'
import type { SessionPage } from '../src/services/gateway/domain-api'

const row = (id: string, lastActive = 1, title = id) => ({ id, title, preview: '', lastActive })
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('progressive native session index', () => {
  it('invalidates every cached page for only the changed profile and restarts its native cursor', async () => {
    let invalidated = false
    const api = { listSessionPage: vi.fn(async (profile: string, offset = 0) => ({
      sessions: [row(profile === 'b' ? 'same-id' : invalidated ? 'remaining' : offset ? 'deleted-from-old-page' : 'first')],
      total: invalidated && profile === 'a' ? 399 : 400, nextOffset: offset + 100,
    })) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['a', 'b'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.b.loaded).toBe(true))
    await act(async () => result.current.loadMore('a'))
    expect(result.current.sessionsByProfile.a.map(row => row.id).sort()).toEqual(['deleted-from-old-page', 'first'])
    invalidated = true
    await act(async () => result.current.invalidate('a'))
    expect(result.current.sessionsByProfile.a.map(row => row.id)).toEqual(['remaining'])
    expect(result.current.statesByProfile.a).toMatchObject({ total: 399, nextOffset: 100, loaded: true })
    expect(result.current.sessionsByProfile.b.map(row => row.id)).toEqual(['same-id'])
    expect(api.listSessionPage.mock.calls.filter(([profile]) => profile === 'a').map(([, offset]) => offset)).toEqual([0, 100, 0])
    expect(api.listSessionPage.mock.calls.filter(([profile]) => profile === 'b')).toHaveLength(1)
  })
  it.each(['stale-first', 'fresh-first'])('does not resurrect deleted rows or unlock a replacement request when invalidate races pagination: %s', async order => {
    const stale = deferred<SessionPage>(), fresh = deferred<SessionPage>()
    const api = { listSessionPage: vi.fn<(_profile: string, offset?: number, signal?: AbortSignal) => Promise<SessionPage>>()
      .mockResolvedValueOnce({ sessions: [row('deleted-first')], total: 300, nextOffset: 100 })
      .mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['a'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.a.loaded).toBe(true))
    act(() => { void result.current.loadMore('a') })
    const oldSignal = api.listSessionPage.mock.calls[1][2]!
    act(() => { void result.current.invalidate('a') })
    expect(oldSignal.aborted).toBe(true)
    expect(result.current.sessionsByProfile.a).toEqual([])
    const resolveStale = async () => { await act(async () => stale.resolve({ sessions: [row('deleted-older')], total: 300, nextOffset: 200 })) }
    const resolveFresh = async () => { await act(async () => fresh.resolve({ sessions: [row('remaining')], total: 299, nextOffset: 100 })) }
    if (order === 'stale-first') {
      await resolveStale()
      expect(result.current.statesByProfile.a.loading).toBe(true)
      act(() => { void result.current.refresh('a') })
      expect(api.listSessionPage).toHaveBeenCalledTimes(3)
      await resolveFresh()
    } else { await resolveFresh(); await resolveStale() }
    expect(result.current.sessionsByProfile.a.map(row => row.id)).toEqual(['remaining'])
    expect(result.current.statesByProfile.a).toMatchObject({ total: 299, nextOffset: 100, loaded: true, loading: false })
    expect(result.current.statesByProfile.a.error).toBeUndefined()
  })
  it('publishes each BOT first page independently and never scans its remaining archive on mount', async () => {
    const slow = deferred<SessionPage>()
    const api = { listSessionPage: vi.fn((profile: string) => profile === 'slow' ? slow.promise : Promise.resolve({ sessions: [row('fast')], total: 11884, nextOffset: 100 })) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['slow', 'fast'], enabled: true }))
    await waitFor(() => expect(result.current.sessionsByProfile.fast).toHaveLength(1))
    expect(result.current.statesByProfile.slow.loading).toBe(true)
    expect(result.current.statesByProfile.fast).toMatchObject({ total: 11884, nextOffset: 100, loaded: true })
    expect(api.listSessionPage.mock.calls.map(call => call[0]).sort()).toEqual(['fast', 'slow'])
    await act(async () => { slow.resolve({ sessions: [row('slow')], total: 1 }) })
    expect(result.current.sessionsByProfile.slow[0].id).toBe('slow')
    expect(api.listSessionPage).toHaveBeenCalledTimes(2)
  })

  it('loads only the requested next page and merges pinned overlap without losing prior history', async () => {
    const api = { listSessionPage: vi.fn(async (_profile: string, offset = 0) => offset === 0
      ? { sessions: [row('new', 20), row('pin', 1)], total: 300, nextOffset: 100 }
      : { sessions: [row('old', 10), row('pin', 1)], total: 300, nextOffset: 200 }) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['dev'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.dev.loaded).toBe(true))
    await act(async () => result.current.loadMore('dev'))
    expect(api.listSessionPage.mock.calls.map(call => call[1])).toEqual([0, 100])
    expect(result.current.sessionsByProfile.dev.map(session => session.id)).toEqual(['new', 'old', 'pin'])
    expect(result.current.statesByProfile.dev.nextOffset).toBe(200)
  })

  it('polls only the recent page and keeps loaded older pages plus their next cursor', async () => {
    vi.useFakeTimers()
    let refreshed = false
    const api = { listSessionPage: vi.fn(async (_profile: string, offset = 0) => offset > 0
      ? { sessions: [row('old', 1)], total: 500, nextOffset: 200 }
      : { sessions: [row('new', 20, refreshed ? 'updated title' : 'original')], total: 500, nextOffset: 100 }) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['dev'], enabled: true, pollIntervalMs: 10000 }))
    await act(async () => {})
    await act(async () => result.current.loadMore('dev'))
    refreshed = true
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.listSessionPage.mock.calls.map(call => call[1])).toEqual([0, 100, 0])
    expect(result.current.sessionsByProfile.dev.map(session => session.id)).toEqual(['new', 'old'])
    expect(result.current.sessionsByProfile.dev[0].title).toBe('updated title')
    expect(result.current.statesByProfile.dev.nextOffset).toBe(200)
  })

  it('deduplicates load-more and refresh while a page request is in flight', async () => {
    const pending = deferred<SessionPage>()
    const api = { listSessionPage: vi.fn(async (_profile: string, offset = 0) => offset === 0 ? { sessions: [row('first')], nextOffset: 100, total: 201 } : pending.promise) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['dev'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.dev.loaded).toBe(true))
    act(() => { void result.current.loadMore('dev'); void result.current.loadMore('dev'); void result.current.refresh('dev') })
    expect(api.listSessionPage).toHaveBeenCalledTimes(2)
    expect(result.current.statesByProfile.dev.loadingMore).toBe(true)
    await act(async () => { pending.resolve({ sessions: [row('second')], total: 201, nextOffset: 200 }) })
    expect(result.current.statesByProfile.dev.loadingMore).toBe(false)
  })

  it('aborts old identity reads and cannot mix same-named BOT sessions into a new login', async () => {
    const oldRead = deferred<SessionPage>()
    const api = { listSessionPage: vi.fn<(_profile: string, offset?: number, signal?: AbortSignal) => Promise<SessionPage>>()
      .mockReturnValueOnce(oldRead.promise).mockResolvedValue({ sessions: [row('new-account')], total: 1 }) }
    const { result, rerender, unmount } = renderHook((options: SessionIndexOptions) => useSessionIndex(api, options), { initialProps: { profiles: ['same'], enabled: true, identityKey: 'old' } })
    const oldSignal = api.listSessionPage.mock.calls[0][2]!
    rerender({ profiles: ['same'], enabled: true, identityKey: 'new' })
    expect(oldSignal.aborted).toBe(true)
    await waitFor(() => expect(result.current.sessionsByProfile.same[0]?.id).toBe('new-account'))
    await act(async () => oldRead.resolve({ sessions: [row('old-account')], total: 1 }))
    expect(result.current.sessionsByProfile.same.map(session => session.id)).toEqual(['new-account'])
    unmount()
  })

  it('isolates profile failures and retains a failed older-page cursor for explicit retry', async () => {
    let fail = true
    const api = { listSessionPage: vi.fn(async (profile: string, offset = 0) => {
      if (profile === 'broken' || offset > 0 && fail) throw new Error('没有读取权限')
      return offset === 0 ? { sessions: [row('first')], total: 101, nextOffset: 100 } : { sessions: [row('last')], total: 101 }
    }) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['good', 'broken'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.good.loaded).toBe(true))
    expect(result.current.statesByProfile.broken.error).toContain('没有读取权限')
    await act(async () => result.current.loadMore('good'))
    expect(result.current.sessionsByProfile.good).toHaveLength(1)
    expect(result.current.statesByProfile.good).toMatchObject({ error: '没有读取权限', nextOffset: 100 })
    fail = false
    await act(async () => result.current.loadMore('good'))
    expect(result.current.sessionsByProfile.good).toHaveLength(2)
    expect(result.current.statesByProfile.good.error).toBeUndefined()
    expect(result.current.statesByProfile.good.nextOffset).toBeUndefined()
  })

  it('clears and cancels reads when disabled; explicit reset cannot be undone by a late response', async () => {
    const pending = deferred<SessionPage>()
    const api = { listSessionPage: vi.fn<(_profile: string, offset?: number, signal?: AbortSignal) => Promise<SessionPage>>().mockReturnValue(pending.promise) }
    const { result, rerender } = renderHook((options: SessionIndexOptions) => useSessionIndex(api, options), { initialProps: { profiles: ['dev'], enabled: true } })
    const signal = api.listSessionPage.mock.calls[0][2]!
    act(() => result.current.reset())
    expect(signal.aborted).toBe(true)
    rerender({ profiles: ['dev'], enabled: false })
    await act(async () => pending.resolve({ sessions: [row('late')], total: 1 }))
    expect(result.current.sessionsByProfile).toEqual({})
    expect(result.current.statesByProfile).toEqual({})
  })

  it('retains compatibility notices and does not offer fictitious pagination', async () => {
    const api = { listSessionPage: vi.fn(async () => ({ sessions: [row('legacy')], notice: '当前兼容接口最多提供 200 条会话' })) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['dev'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.dev.loaded).toBe(true))
    await act(async () => result.current.loadMore())
    expect(api.listSessionPage).toHaveBeenCalledOnce()
    expect(result.current.statesByProfile.dev.notice).toContain('200')
    expect(result.current.statesByProfile.dev.total).toBeUndefined()
  })

  it('keeps identical stored IDs in separate profiles and discards a removed profile late response', async () => {
    const late = deferred<SessionPage>()
    let refreshing = false
    const api = { listSessionPage: vi.fn((profile: string, _offset = 0, _signal?: AbortSignal) => refreshing && profile === 'a'
      ? late.promise : Promise.resolve({ sessions: [row('same-id', 1, profile)], total: 1 })) }
    const { result, rerender } = renderHook((profiles: string[]) => useSessionIndex(api, { profiles, enabled: true }), { initialProps: ['a', 'b'] })
    await waitFor(() => expect(result.current.sessionsByProfile.b[0].title).toBe('b'))
    expect(result.current.sessionsByProfile.a[0].title).toBe('a')
    refreshing = true
    act(() => { void result.current.refresh('a') })
    const signal = api.listSessionPage.mock.calls.at(-1)![2]!
    rerender(['b'])
    expect(signal.aborted).toBe(true)
    await act(async () => late.resolve({ sessions: [row('same-id', 2, 'late-a')], total: 1 }))
    expect(Object.keys(result.current.sessionsByProfile)).toEqual(['b'])
    expect(result.current.sessionsByProfile.b[0].title).toBe('b')
  })

  it('publishes an acknowledged title only for its owner and rejects stale in-flight page titles', async () => {
    const stale = deferred<SessionPage>()
    const api = { listSessionPage: vi.fn<(_profile: string, offset?: number, signal?: AbortSignal) => Promise<SessionPage>>()
      .mockImplementation(async profile => ({ sessions: [row('same', 1, `${profile} old`)], total: 201, nextOffset: 100 })) }
    const { result } = renderHook(() => useSessionIndex(api, { profiles: ['a', 'b'], enabled: true }))
    await waitFor(() => expect(result.current.statesByProfile.b.loaded).toBe(true))
    api.listSessionPage.mockReturnValueOnce(stale.promise)
    act(() => { void result.current.refresh('a') })
    const oldSignal = api.listSessionPage.mock.calls.at(-1)![2]!
    act(() => result.current.updateTitle('a', 'same', 'Native generated title'))
    expect(oldSignal.aborted).toBe(true)
    expect(result.current.sessionsByProfile.a[0].title).toBe('Native generated title')
    expect(result.current.sessionsByProfile.b[0].title).toBe('b old')
    expect(result.current.statesByProfile.a).toMatchObject({ refreshing: false, nextOffset: 100, total: 201 })
    await act(async () => stale.resolve({ sessions: [row('same', 1, 'stale title')], total: 201, nextOffset: 100 }))
    expect(result.current.sessionsByProfile.a[0].title).toBe('Native generated title')
    act(() => result.current.updateTitle('a', 'deep-link', 'Older title', { ...row('deep-link'), profile: 'a' }))
    expect(result.current.sessionsByProfile.a.find(session => session.id === 'deep-link')?.title).toBe('Older title')
    act(() => result.current.updateTitle('a', 'foreign', 'Wrong owner', { ...row('foreign'), profile: 'b' }))
    expect(result.current.sessionsByProfile.a.some(session => session.id === 'foreign')).toBe(false)
  })
})

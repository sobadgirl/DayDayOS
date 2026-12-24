import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionSummary } from '../../domain/types'
import type { AggregatedSessionPage } from '../../services/gateway/domain-api'

export type AggregatedSessionsApi = {
  listAggregatedSessionsPage?: (options?: {
    profiles?: string
    limit?: number
    offset?: number
    archived?: 'exclude' | 'only' | 'include'
    minMessages?: number
    excludeSources?: string
    order?: 'recent' | 'created'
    search?: string
    cwdPrefix?: string
    ifNoneMatch?: string
    signal?: AbortSignal
  }) => Promise<AggregatedSessionPage>
}

export type AggregatedSessionsOptions = {
  enabled: boolean
  identityKey?: string | number
  profileFilter?: string
  archived?: 'exclude' | 'only'
  search?: string
  limit?: number
}

const DEFAULT_LIMIT = 100
const INVALIDATE_DEBOUNCE_MS = 250

type ScopeState = {
  scopeKey: string
  sessions: SessionSummary[]
  profileTotals: Record<string, number>
  total?: number
  hasMore: boolean
  nextOffset?: number
  notice?: string
  error?: string
  loaded: boolean
  loading: boolean
  refreshing: boolean
  loadingMore: boolean
  unavailable: boolean
  etag?: string
}

const emptyState = (scopeKey: string, unavailable = false): ScopeState => ({
  scopeKey,
  sessions: [],
  profileTotals: {},
  hasMore: false,
  loaded: false,
  loading: false,
  refreshing: false,
  loadingMore: false,
  unavailable,
})

function sessionRowKey(session: SessionSummary): string {
  return JSON.stringify([session.profile ?? '', session.id])
}

function mergeSessions(previous: SessionSummary[], page: SessionSummary[]): SessionSummary[] {
  const byKey = new Map(previous.map(session => [sessionRowKey(session), session]))
  for (const session of page) {
    if (session.id) byKey.set(sessionRowKey(session), session)
  }
  return [...byKey.values()].sort((a, b) => (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0))
}

/**
 * Single aggregated HTTP session index powering both the Conversations tab and global Quick Access.
 * Avoids 49-profile fan-out and 10-second polling; uses ETag/304 conditional refreshes and coalesced invalidation.
 */
export function useAggregatedSessions(api: AggregatedSessionsApi, options: AggregatedSessionsOptions) {
  const { enabled, identityKey = '', profileFilter, archived = 'exclude', search, limit = DEFAULT_LIMIT } = options
  const fetchFn = api.listAggregatedSessionsPage
  const hasMethod = typeof fetchFn === 'function'
  const normalizedProfiles = profileFilter?.trim() || 'all'
  const normalizedSearch = search?.trim() || ''
  const scopeKey = JSON.stringify([identityKey, normalizedProfiles, archived, normalizedSearch, limit])

  const [state, setState] = useState<ScopeState>(() => emptyState(scopeKey, !hasMethod))
  const stateRef = useRef(state)
  const scopeRef = useRef<{ fetchFn: typeof fetchFn; scopeKey: string } | null>(null)
  const activeRef = useRef(false)
  const epochRef = useRef(0)
  const inFlightRef = useRef<{ controller: AbortController; promise: Promise<void>; more: boolean; bypassEtag: boolean } | null>(null)
  const debounceTimerRef = useRef<number | null>(null)
  const debounceWaitersRef = useRef<Array<() => void>>([])
  const paramsRef = useRef({ api, enabled, scopeKey, normalizedProfiles, archived, normalizedSearch, limit })
  paramsRef.current = { api, enabled, scopeKey, normalizedProfiles, archived, normalizedSearch, limit }

  const publish = useCallback((next: ScopeState) => {
    stateRef.current = next
    setState(next)
  }, [])

  const clearDebounce = useCallback((resolveWaiters = true) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    if (resolveWaiters && debounceWaitersRef.current.length) {
      const waiters = debounceWaitersRef.current.splice(0)
      for (const resolve of waiters) resolve()
    }
  }, [])

  const abortInFlight = useCallback(() => {
    if (inFlightRef.current) {
      inFlightRef.current.controller.abort()
      inFlightRef.current = null
    }
  }, [])

  const fetchPage = useCallback((more: boolean, bypassEtag = false): Promise<void> => {
    const { api: currentApi, scopeKey: currentScopeKey, normalizedProfiles: profiles, archived: arch, normalizedSearch: q, limit: pageLimit } = paramsRef.current
    const fn = currentApi.listAggregatedSessionsPage
    if (!activeRef.current || typeof fn !== 'function') return Promise.resolve()

    const pending = inFlightRef.current
    if (pending) {
      if (more || (!bypassEtag && !pending.more) || (bypassEtag && !pending.more && pending.bypassEtag)) {
        return pending.promise
      }
      abortInFlight()
    }

    const before = stateRef.current.scopeKey === currentScopeKey ? stateRef.current : emptyState(currentScopeKey)
    if (more && (!before.loaded || !before.hasMore || before.nextOffset === undefined)) {
      return Promise.resolve()
    }
    const offset = more ? before.nextOffset! : 0
    const ifNoneMatch = !more && !bypassEtag && before.etag ? before.etag : undefined
    const currentEpoch = epochRef.current
    const controller = new AbortController()
    const valid = () => activeRef.current && epochRef.current === currentEpoch && !controller.signal.aborted && paramsRef.current.scopeKey === currentScopeKey

    publish({
      ...before,
      loading: !before.loaded,
      refreshing: before.loaded && !more,
      loadingMore: more,
      error: undefined,
    })

    const task = { controller, promise: Promise.resolve(), more, bypassEtag }
    inFlightRef.current = task
    task.promise = (async () => {
      try {
        const page = await fn.call(currentApi, {
          profiles,
          limit: pageLimit,
          offset,
          archived: arch,
          minMessages: 0,
          excludeSources: 'cron',
          order: 'recent',
          ...(q ? { search: q } : {}),
          ...(ifNoneMatch ? { ifNoneMatch } : {}),
          signal: controller.signal,
        })
        if (!valid()) return
        const current = stateRef.current.scopeKey === currentScopeKey ? stateRef.current : emptyState(currentScopeKey)
        if (page.unavailable) {
          publish(emptyState(currentScopeKey, true))
          return
        }
        if (page.unchanged) {
          publish({
            ...current,
            etag: page.etag ?? current.etag,
            loading: false,
            refreshing: false,
            loadingMore: false,
            error: undefined,
          })
          return
        }
        if (more && page.nextOffset !== undefined && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset)) {
          throw new Error('Hermes 会话分页没有推进，请重试')
        }
        const completeFirstPage = !more && !page.hasMore && !page.notice
        const replaceAll = !more && (!current.loaded || completeFirstPage || current.sessions.length <= pageLimit)
        const sessions = mergeSessions(replaceAll ? [] : current.sessions, page.sessions)
        const nextOffset = !more && current.loaded && !completeFirstPage
          ? (current.nextOffset !== undefined && current.nextOffset > (page.nextOffset ?? 0) ? current.nextOffset : page.nextOffset)
          : page.nextOffset
        const hasMore = !more && current.loaded && !completeFirstPage
          ? (current.hasMore || Boolean(page.hasMore))
          : Boolean(page.hasMore)
        publish({
          scopeKey: currentScopeKey,
          sessions,
          profileTotals: page.profileTotals ?? current.profileTotals,
          total: page.total,
          hasMore,
          nextOffset,
          notice: page.notice,
          error: undefined,
          loaded: true,
          loading: false,
          refreshing: false,
          loadingMore: false,
          unavailable: false,
          etag: more ? current.etag : (page.etag ?? (bypassEtag ? undefined : current.etag)),
        })
      } catch (cause) {
        if (!valid()) return
        const current = stateRef.current.scopeKey === currentScopeKey ? stateRef.current : emptyState(currentScopeKey)
        publish({
          ...current,
          loading: false,
          refreshing: false,
          loadingMore: false,
          error: cause instanceof Error ? cause.message : '无法读取会话列表，请重试',
        })
      } finally {
        if (inFlightRef.current === task) inFlightRef.current = null
      }
    })()
    return task.promise
  }, [abortInFlight, publish])

  useEffect(() => {
    ++epochRef.current
    clearDebounce()
    abortInFlight()
    activeRef.current = enabled
    const sameScope = scopeRef.current?.fetchFn === fetchFn && scopeRef.current?.scopeKey === scopeKey
    scopeRef.current = { fetchFn, scopeKey }
    if (!hasMethod) {
      publish(emptyState(scopeKey, true))
      return () => { activeRef.current = false; ++epochRef.current; clearDebounce(); abortInFlight() }
    }
    if (!enabled) {
      publish(emptyState(scopeKey, false))
      return () => { activeRef.current = false; ++epochRef.current; clearDebounce(); abortInFlight() }
    }
    if (!sameScope || !stateRef.current.loaded) {
      publish(emptyState(scopeKey, false))
    }
    void fetchPage(false, false)
    return () => { activeRef.current = false; ++epochRef.current; clearDebounce(); abortInFlight() }
  }, [fetchFn, enabled, hasMethod, scopeKey, abortInFlight, clearDebounce, fetchPage, publish])

  const refresh = useCallback((_profile?: string, opts?: { bypassEtag?: boolean }): Promise<void> => {
    clearDebounce()
    return fetchPage(false, Boolean(opts?.bypassEtag))
  }, [clearDebounce, fetchPage])

  const loadMore = useCallback((): Promise<void> => fetchPage(true, false), [fetchPage])

  const invalidate = useCallback((_profile?: string): Promise<void> => {
    if (!activeRef.current || typeof paramsRef.current.api.listAggregatedSessionsPage !== 'function') {
      return Promise.resolve()
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
    }
    return new Promise<void>(resolve => {
      debounceWaitersRef.current.push(resolve)
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null
        const waiters = debounceWaitersRef.current.splice(0)
        void fetchPage(false, false).finally(() => {
          for (const done of waiters) done()
        })
      }, INVALIDATE_DEBOUNCE_MS)
    })
  }, [fetchPage])

  const reset = useCallback(() => {
    ++epochRef.current
    clearDebounce()
    abortInFlight()
    scopeRef.current = null
    publish(emptyState(paramsRef.current.scopeKey, typeof paramsRef.current.api.listAggregatedSessionsPage !== 'function'))
  }, [abortInFlight, clearDebounce, publish])

  const updateTitle = useCallback((profile: string, id: string, title: string, fallback?: SessionSummary) => {
    if (!activeRef.current || !id || !title.trim()) return
    const current = stateRef.current
    if (current.scopeKey !== paramsRef.current.scopeKey) return
    const existing = current.sessions.find(session => session.profile === profile && session.id === id)
    if (!existing && (!fallback || fallback.id !== id || (fallback.profile && fallback.profile !== profile))) return
    ++epochRef.current
    clearDebounce()
    abortInFlight()
    const sessions = mergeSessions(current.sessions, [{ ...(existing ?? fallback!), id, profile, title }])
    publish({ ...current, sessions, etag: undefined, loading: false, refreshing: false, loadingMore: false })
  }, [abortInFlight, clearDebounce, publish])

  const updateFlags = useCallback((profile: string, id: string, flags: { pinned?: boolean; unread?: boolean }) => {
    const current = stateRef.current
    if (!activeRef.current || current.scopeKey !== paramsRef.current.scopeKey) return
    if (!current.sessions.some(session => session.profile === profile && session.id === id)) return
    ++epochRef.current
    clearDebounce()
    abortInFlight()
    const sessions = current.sessions.map(session => session.profile === profile && session.id === id ? { ...session, ...flags } : session)
    publish({ ...current, sessions, etag: undefined, loading: false, refreshing: false, loadingMore: false })
  }, [abortInFlight, clearDebounce, publish])

  const removeSessions = useCallback((profile: string, ids: string[]) => {
    const current = stateRef.current
    if (!activeRef.current || current.scopeKey !== paramsRef.current.scopeKey || !ids.length) return
    const doomed = new Set(ids)
    const sessions = current.sessions.filter(session => !(session.profile === profile && doomed.has(session.id)))
    if (sessions.length === current.sessions.length) return
    ++epochRef.current
    clearDebounce()
    abortInFlight()
    publish({ ...current, sessions, etag: undefined, loading: false, refreshing: false, loadingMore: false })
  }, [abortInFlight, clearDebounce, publish])

  const isCurrentScope = hasMethod && enabled && state.scopeKey === scopeKey
  const visible = isCurrentScope ? state : emptyState(scopeKey, !hasMethod)
  const sessionsByProfile = useMemo<Record<string, SessionSummary[]>>(() => {
    const grouped: Record<string, SessionSummary[]> = {}
    for (const session of visible.sessions) {
      const owner = session.profile
      if (!owner) continue
      ;(grouped[owner] ??= []).push(session)
    }
    return grouped
  }, [visible.sessions])

  return {
    sessions: visible.sessions,
    sessionsByProfile,
    profileTotals: visible.profileTotals,
    total: visible.total,
    loading: !hasMethod ? false : enabled && !visible.unavailable && !visible.loaded && !visible.error,
    refreshing: visible.refreshing,
    loadingMore: visible.loadingMore,
    hasMore: visible.hasMore,
    nextOffset: visible.nextOffset,
    notice: visible.notice,
    error: visible.error,
    loaded: visible.loaded,
    unavailable: !hasMethod || visible.unavailable,
    refresh,
    loadMore,
    invalidate,
    reset,
    updateTitle,
    updateFlags,
    removeSessions,
  }
}

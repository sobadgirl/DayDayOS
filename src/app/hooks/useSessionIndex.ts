import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionSummary } from '../../domain/types'
import type { SessionPage } from '../../services/gateway/domain-api'
import { sharedBackgroundSessionQueue } from '../../services/gateway/background-session-queue'

export type SessionIndexApi = {
  listSessionPage: (profile: string, offset?: number, signal?: AbortSignal) => Promise<SessionPage>
}

export type SessionIndexOptions = {
  profiles: string[]
  enabled: boolean
  /** Change on login identity or backend changes, even when profile names are identical. */
  identityKey?: string | number
  /** Zero disables polling/focus refresh; manual refresh remains available. */
  pollIntervalMs?: number
  pollProfiles?: string[]
  /** 当前正在查看的 BOT 排在共享后台队列前面。 */
  priorityProfiles?: string[]
}

export type SessionIndexStatus = {
  loaded: boolean
  loading: boolean
  refreshing: boolean
  loadingMore: boolean
  total?: number
  nextOffset?: number
  notice?: string
  error?: string
}

type Entry = SessionIndexStatus & { sessions: SessionSummary[] }
type Task = { controller: AbortController; promise: Promise<void> }
const emptyEntry = (): Entry => ({ sessions: [], loaded: false, loading: false, refreshing: false, loadingMore: false })

function mergeSessions(previous: SessionSummary[], page: SessionSummary[]): SessionSummary[] {
  const byId = new Map(previous.map(session => [session.id, session]))
  for (const session of page) if (session.id) byId.set(session.id, session)
  return [...byId.values()].sort((a, b) => (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0))
}

/** An in-memory index of loaded native pages. It never preloads the full archive. */
export function useSessionIndex(api: SessionIndexApi, options: SessionIndexOptions) {
  const { enabled, identityKey = '', pollIntervalMs = 0 } = options
  const profilesKey = JSON.stringify([...new Set(options.profiles.filter(Boolean))].sort())
  const pollProfilesKey = JSON.stringify([...new Set((options.pollProfiles ?? options.profiles).filter(Boolean))].sort())
  const priorityProfilesRef = useRef<Set<string>>(new Set())
  priorityProfilesRef.current = new Set((options.priorityProfiles ?? []).filter(Boolean))
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const entriesRef = useRef(entries)
  const allowedProfiles = useRef(new Set<string>())
  const active = useRef(false)
  const epoch = useRef(0)
  const tasks = useRef(new Map<string, Task>())
  const scope = useRef<{ api: SessionIndexApi; identityKey: string | number } | null>(null)

  const publish = useCallback((next: Record<string, Entry>) => {
    entriesRef.current = next
    setEntries(next)
  }, [])
  const cancel = useCallback(() => {
    ++epoch.current
    for (const task of tasks.current.values()) task.controller.abort()
    tasks.current.clear()
  }, [])

  const read = useCallback((profile: string, more = false, explicitPriority?: number): Promise<void> => {
    if (!active.current || !allowedProfiles.current.has(profile)) return Promise.resolve()
    const pending = tasks.current.get(profile)
    if (pending) return pending.promise
    const before = entriesRef.current[profile] ?? emptyEntry()
    if (more && (before.nextOffset === undefined || !before.loaded)) return Promise.resolve()
    const offset = more ? before.nextOffset! : 0
    const currentEpoch = epoch.current
    const task: Task = { controller: new AbortController(), promise: Promise.resolve() }
    tasks.current.set(profile, task)
    const valid = () => active.current && epoch.current === currentEpoch && !task.controller.signal.aborted && allowedProfiles.current.has(profile)
    const priority = explicitPriority ?? (more ? 20 : priorityProfilesRef.current.has(profile) ? 10 : 0)
    publish({ ...entriesRef.current, [profile]: {
      ...before, loading: !before.loaded, refreshing: before.loaded && !more, loadingMore: more, error: undefined
    } })
    task.promise = (async () => {
      try {
        const page = await sharedBackgroundSessionQueue.enqueue(
          signal => api.listSessionPage(profile, offset, signal),
          { signal: task.controller.signal, priority },
        )
        if (!valid()) return
        const current = entriesRef.current[profile] ?? emptyEntry()
        if (page.nextOffset !== undefined && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset)) {
          throw new Error('Hermes 会话分页没有推进，请重试')
        }
        const completeFirstPage = !more && page.nextOffset === undefined && !page.notice && page.total !== undefined
        const sessions = mergeSessions(completeFirstPage || !current.loaded ? [] : current.sessions, page.sessions)
        if (more && page.total === undefined && page.nextOffset !== undefined && sessions.length === current.sessions.length) {
          throw new Error('Hermes 会话分页没有推进，请重试')
        }
        let nextOffset = !more && current.loaded && !completeFirstPage
          ? current.nextOffset ?? (page.total !== undefined && page.total > sessions.length ? page.nextOffset : undefined)
          : page.nextOffset
        if (page.notice) nextOffset = undefined
        publish({ ...entriesRef.current, [profile]: {
          sessions, loaded: true, loading: false, refreshing: false, loadingMore: false,
          total: page.total, nextOffset, notice: page.notice
        } })
      } catch (cause) {
        if (!valid()) return
        publish({ ...entriesRef.current, [profile]: {
          ...(entriesRef.current[profile] ?? emptyEntry()), loading: false, refreshing: false, loadingMore: false,
          error: cause instanceof Error ? cause.message : '无法读取会话列表，请重试'
        } })
      } finally {
        if (tasks.current.get(profile) === task) tasks.current.delete(profile)
      }
    })()
    return task.promise
  }, [api, publish])

  useEffect(() => {
    cancel()
    active.current = enabled
    allowedProfiles.current = new Set(JSON.parse(profilesKey) as string[])
    const sameScope = scope.current?.api === api && scope.current.identityKey === identityKey
    scope.current = { api, identityKey }
    const retained: Record<string, Entry> = enabled && sameScope ? Object.fromEntries([...allowedProfiles.current].flatMap(profile => {
      const entry = entriesRef.current[profile]
      return entry ? [[profile, { ...entry, loading: false, refreshing: false, loadingMore: false }]] : []
    })) : {}
    publish(retained)
    if (enabled) {
      const ordered = [...allowedProfiles.current].sort((a, b) =>
        (priorityProfilesRef.current.has(a) ? -1 : 0) - (priorityProfilesRef.current.has(b) ? -1 : 0),
      )
      for (const profile of ordered) if (!retained[profile]?.loaded) void read(profile)
    }
    return () => { active.current = false; cancel() }
  }, [api, enabled, identityKey, profilesKey, cancel, publish, read])

  const refresh = useCallback(async (profile?: string) => {
    await Promise.all((profile ? [profile] : [...allowedProfiles.current]).map(id => read(id, false, profile ? 20 : undefined)))
  }, [read])
  const loadMore = useCallback(async (profile?: string) => {
    await Promise.all((profile ? [profile] : [...allowedProfiles.current]).map(id => read(id, true, 20)))
  }, [read])
  const reset = useCallback(() => { cancel(); publish({}) }, [cancel, publish])
  const invalidate = useCallback(async (profile: string) => {
    tasks.current.get(profile)?.controller.abort()
    tasks.current.delete(profile)
    const next = { ...entriesRef.current }
    delete next[profile]
    publish(next)
    await read(profile, false, 20)
  }, [publish, read])
  const updateTitle = useCallback((profile: string, id: string, title: string, fallback?: SessionSummary) => {
    if (!active.current || !allowedProfiles.current.has(profile) || !id || !title.trim()) return
    const entry = entriesRef.current[profile] ?? emptyEntry()
    const existing = entry.sessions.find(session => session.id === id)
    if (!existing && (!fallback || fallback.id !== id || fallback.profile && fallback.profile !== profile)) return
    // A page captured before the native rename must not replace the acknowledged title.
    tasks.current.get(profile)?.controller.abort()
    tasks.current.delete(profile)
    const sessions = mergeSessions(entry.sessions, [{ ...(existing ?? fallback!), id, profile, title }])
    publish({ ...entriesRef.current, [profile]: { ...entry, sessions, loading: false, refreshing: false, loadingMore: false } })
  }, [publish])

  /** Apply an acknowledged native flag to a loaded row; a later page merge would not clear it. */
  const updateFlags = useCallback((profile: string, id: string, flags: { pinned?: boolean; unread?: boolean }) => {
    const entry = entriesRef.current[profile]
    if (!active.current || !entry?.sessions.some(session => session.id === id)) return
    tasks.current.get(profile)?.controller.abort()
    tasks.current.delete(profile)
    const sessions = entry.sessions.map(session => session.id === id ? { ...session, ...flags } : session)
    publish({ ...entriesRef.current, [profile]: { ...entry, sessions, loading: false, refreshing: false, loadingMore: false } })
  }, [publish])

  useEffect(() => {
    if (!enabled || pollIntervalMs <= 0) return
    const pollProfiles = JSON.parse(pollProfilesKey) as string[]
    let lastFocusAt = 0
    const update = () => { for (const profile of pollProfiles) void read(profile) }
    const onFocus = () => {
      if (Date.now() - lastFocusAt < pollIntervalMs) return
      lastFocusAt = Date.now()
      update()
    }
    const timer = window.setInterval(update, pollIntervalMs)
    window.addEventListener('focus', onFocus)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [enabled, identityKey, pollIntervalMs, pollProfilesKey, read])

  // A new identity never renders the previous account's rows while effects catch up.
  const visibleEntries = enabled && scope.current?.api === api && scope.current.identityKey === identityKey ? entries : {}
  const sessionsByProfile = useMemo<Record<string, SessionSummary[]>>(() => Object.fromEntries((JSON.parse(profilesKey) as string[])
    .flatMap(profile => visibleEntries[profile] ? [[profile, visibleEntries[profile].sessions]] : [])), [profilesKey, visibleEntries])
  const statesByProfile = useMemo<Record<string, SessionIndexStatus>>(() => Object.fromEntries((JSON.parse(profilesKey) as string[]).flatMap(profile => {
    const entry = visibleEntries[profile]
    if (!entry) return []
    const { sessions: _sessions, ...status } = entry
    return [[profile, status]]
  })), [profilesKey, visibleEntries])

  return { sessionsByProfile, statesByProfile, refresh, loadMore, reset, invalidate, updateTitle, updateFlags }
}

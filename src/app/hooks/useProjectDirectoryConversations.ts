import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { SessionSummary } from '../../domain/types'
import type { HermesDomainApi, SessionPage } from '../../services/gateway/domain-api'
import { invalidateDirectorySessionCache, readDirectorySessionsCached } from '../../services/gateway/background-session-queue'

type DirectoryApi = Pick<HermesDomainApi, 'listDirectorySessionsPage'> & Partial<Pick<HermesDomainApi, 'getAggregatedProjectSessionsPage'>>
export type ProjectDirectoryConversationOptions = {
  enabled: boolean
  connected: boolean
  identity: number
  projectKey: string
  owner?: string
  projectId?: string
  profiles: string[]
  roots: string[]
  /** 当前项目负责人或正在聊天的 BOT 排在队列前面。 */
  priorityProfiles?: string[]
}
export type DirectoryConversationIssue = { profile: string; root: string; message: string }
type Snapshot = { started: boolean; sessions: SessionSummary[]; loading: boolean; hasMore: boolean; issues: DirectoryConversationIssue[]; unavailable?: string }
type Query = {
  profile: string; root: string; sessions: SessionSummary[]; revision: number
  nextOffset?: number; failure?: { offset: number; message: string }; pending?: Job
}
type Job = { query: Query; offset: number; abort: AbortController; titleVersion: number; bypassCache: boolean; priority: number }
type AggregatedState = {
  sessions: SessionSummary[]; revision: number; nextOffset?: number
  failure?: { offset: number; message: string }; pending?: { offset: number; abort: AbortController; titleVersion: number }
}
const AGGREGATED_PAGE_LIMIT = 100
const sessionKey = (profile: string, id: string) => JSON.stringify([profile, id])
const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : '无法读取目录对话，请重试。'

/**
 * One disposable, nonpersistent discovery scope.
 * Uses the plugin's single aggregated `/projects/{id}/sessions` endpoint when available,
 * and falls back transparently to the 2-slot legacy per-profile/root background queue on 404/405.
 */
class DirectoryConversations {
  private listeners = new Set<() => void>()
  private queries: Query[]
  private prioritySet: Set<string>
  private active = false
  private started = false
  private revision = 0
  private titleVersion = 0
  private titles = new Map<string, { version: number; title: string }>()
  private removed = new Set<string>()
  private aggregated: AggregatedState = { sessions: [], revision: 0 }
  private aggregatedFallback = false
  private snapshot: Snapshot

  constructor(
    private api: DirectoryApi,
    private identity: number,
    profiles: string[],
    roots: string[],
    priorityProfiles: string[] = [],
    private owner?: string,
    private projectId?: string,
  ) {
    this.prioritySet = new Set(priorityProfiles.filter(Boolean))
    this.queries = profiles.flatMap(profile => roots.map(root => ({ profile, root, sessions: [], revision: 0 })))
    const unavailable = !roots.length ? '项目没有可用于查找对话的工作目录。'
      : !profiles.length ? '目前没有其他可查找的 BOT。' : undefined
    this.snapshot = { started: false, sessions: [], loading: false, hasMore: false, issues: [], unavailable }
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getSnapshot = () => this.snapshot

  private useAggregated() {
    return !this.aggregatedFallback
      && Boolean(this.owner && this.projectId)
      && typeof this.api.getAggregatedProjectSessionsPage === 'function'
  }

  private publish() {
    const rows = new Map<string, { session: SessionSummary; revision: number }>()
    if (this.useAggregated()) {
      for (const session of this.aggregated.sessions) {
        const key = sessionKey(session.profile ?? this.owner ?? '', session.id)
        if (this.removed.has(key)) continue
        rows.set(key, { session, revision: this.aggregated.revision })
      }
      this.snapshot = {
        ...this.snapshot,
        started: this.started,
        sessions: [...rows.values()].map(row => row.session).sort((a, b) =>
          (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0)),
        loading: Boolean(this.aggregated.pending),
        hasMore: this.aggregated.nextOffset !== undefined && !this.aggregated.failure,
        issues: this.aggregated.failure ? [{ profile: this.owner ?? '', root: '*', message: this.aggregated.failure.message }] : [],
      }
    } else {
      for (const query of this.queries) for (const session of query.sessions) {
        const key = sessionKey(query.profile, session.id)
        if (this.removed.has(key)) continue
        if (!rows.has(key) || rows.get(key)!.revision <= query.revision) rows.set(key, { session, revision: query.revision })
      }
      this.snapshot = { ...this.snapshot, started: this.started,
        sessions: [...rows.values()].map(row => row.session).sort((a, b) =>
          (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0)),
        loading: this.queries.some(query => Boolean(query.pending)),
        hasMore: this.queries.some(query => query.nextOffset !== undefined && !query.failure),
        issues: this.queries.flatMap(query => query.failure ? [{ profile: query.profile, root: query.root, message: query.failure.message }] : []) }
    }
    for (const listener of this.listeners) listener()
  }

  setActive(active: boolean) {
    this.active = active
    if (!active) this.cancel(true)
  }
  private cancel(interrupted: boolean) {
    if (this.aggregated.pending) {
      this.aggregated.pending.abort.abort()
      if (interrupted) this.aggregated.failure = { offset: this.aggregated.pending.offset, message: '读取已暂停，请连接后重试。' }
      this.aggregated.pending = undefined
    }
    for (const query of this.queries) if (query.pending) {
      query.pending.abort.abort()
      if (interrupted) query.failure = { offset: query.pending.offset, message: '读取已暂停，请连接后重试。' }
      query.pending = undefined
    }
    this.publish()
  }
  private scheduleAggregated(offset: number) {
    if (!this.active || this.snapshot.unavailable || !this.useAggregated()) return
    if (this.aggregated.pending) return
    const job = { offset, abort: new AbortController(), titleVersion: this.titleVersion }
    this.aggregated.pending = job
    this.aggregated.failure = undefined
    this.publish()
    void this.readAggregated(job)
  }
  private async readAggregated(job: { offset: number; abort: AbortController; titleVersion: number }) {
    const { offset, abort } = job
    const current = () => this.active && !abort.signal.aborted && this.aggregated.pending === job
    try {
      const page = await this.api.getAggregatedProjectSessionsPage!(this.owner!, this.projectId!, {
        offset,
        limit: AGGREGATED_PAGE_LIMIT,
        includeDirectory: true,
        minMessages: 0,
        excludeSources: ['cron'],
        signal: abort.signal,
      })
      if (!current()) return
      if (page === null) {
        this.aggregated.pending = undefined
        this.aggregatedFallback = true
        this.schedule(this.queries.map(query => ({ query, offset: 0 })))
        return
      }
      if (!Array.isArray(page.sessions)) throw new Error('Hermes 返回的目录对话身份不一致，请重试。')
      const nextOffset = page.hasMore ? (page.nextOffset ?? undefined) : undefined
      if (nextOffset !== undefined && (!Number.isSafeInteger(nextOffset) || nextOffset <= offset)) {
        throw new Error('Hermes 目录对话分页没有推进，请重试。')
      }
      const rows = new Map((offset === 0 ? [] : this.aggregated.sessions).map(row => [sessionKey(row.profile ?? this.owner ?? '', row.id), row]))
      for (const row of page.sessions) {
        if (!row.id) continue
        const profile = row.profile || this.owner || ''
        const key = sessionKey(profile, row.id)
        if (this.removed.has(key)) continue
        const title = this.titles.get(key)
        const normalized = { ...row, profile }
        rows.set(key, title && title.version > job.titleVersion ? { ...normalized, title: title.title } : normalized)
      }
      this.aggregated.sessions = [...rows.values()]
      this.aggregated.revision = ++this.revision
      this.aggregated.nextOffset = nextOffset
      this.aggregated.failure = undefined
    } catch (cause) {
      if (current()) this.aggregated.failure = { offset, message: messageOf(cause) }
    } finally {
      if (this.aggregated.pending === job) { this.aggregated.pending = undefined; this.publish() }
    }
  }
  private schedule(entries: { query: Query; offset: number; bypassCache?: boolean; priority?: number }[]) {
    if (!this.active || this.snapshot.unavailable) return
    const jobs: Job[] = []
    for (const { query, offset, bypassCache = false, priority } of entries) {
      if (query.pending) continue
      const basePriority = priority ?? (this.prioritySet.has(query.profile) ? 12 : 10)
      const job: Job = { query, offset, abort: new AbortController(), titleVersion: this.titleVersion, bypassCache, priority: basePriority }
      query.pending = job
      query.failure = undefined
      jobs.push(job)
    }
    this.publish()
    for (const job of jobs) void this.read(job)
  }
  private async read(job: Job) {
    const { query, offset, abort, bypassCache, priority } = job
    const current = () => this.active && !abort.signal.aborted && query.pending === job
    try {
      const page: SessionPage = await readDirectorySessionsCached(this.api, query.profile, query.root, offset, {
        identity: this.identity,
        signal: abort.signal,
        priority,
        bypassCache,
      })
      if (!current()) return
      if (!Array.isArray(page.sessions) || page.sessions.some(row => row.profile !== query.profile || !row.id)) {
        throw new Error('Hermes 返回的目录对话身份不一致，请重试。')
      }
      if (page.nextOffset !== undefined && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset)) {
        throw new Error('Hermes 目录对话分页没有推进，请重试。')
      }
      if (page.notice) throw new Error(page.notice)
      const rows = new Map((offset === 0 ? [] : query.sessions).map(row => [row.id, row]))
      for (const row of page.sessions) {
        const key = sessionKey(query.profile, row.id)
        if (this.removed.has(key)) continue
        const title = this.titles.get(key)
        rows.set(row.id, title && title.version > job.titleVersion ? { ...row, title: title.title } : row)
      }
      query.sessions = [...rows.values()]
      query.revision = ++this.revision
      query.nextOffset = page.nextOffset
      query.failure = undefined
    } catch (cause) {
      if (current()) query.failure = { offset, message: messageOf(cause) }
    } finally {
      if (query.pending === job) { query.pending = undefined; this.publish() }
    }
  }
  start = () => {
    if (!this.active || this.started || this.snapshot.unavailable) return
    this.started = true
    if (this.useAggregated()) this.scheduleAggregated(0)
    else this.schedule(this.queries.map(query => ({ query, offset: 0 })))
  }
  loadMore = () => {
    if (!this.started) return
    if (this.useAggregated()) {
      if (this.aggregated.nextOffset !== undefined && !this.aggregated.failure) this.scheduleAggregated(this.aggregated.nextOffset)
      return
    }
    this.schedule(this.queries.flatMap(query => query.nextOffset !== undefined && !query.failure ? [{ query, offset: query.nextOffset, priority: 20 }] : []))
  }
  retry = () => {
    if (!this.started) return
    if (this.useAggregated()) {
      if (this.aggregated.failure) this.scheduleAggregated(this.aggregated.failure.offset)
      return
    }
    this.schedule(this.queries.flatMap(query => query.failure ? [{ query, offset: query.failure.offset, bypassCache: true, priority: 20 }] : []))
  }
  refresh = () => {
    if (!this.active || !this.started) return
    this.cancel(false)
    if (this.useAggregated()) this.scheduleAggregated(0)
    else this.schedule(this.queries.map(query => ({ query, offset: 0, bypassCache: true, priority: 15 })))
  }
  updateTitle = (profile: string, id: string, title: string) => {
    if (!id || !title.trim()) return
    invalidateDirectorySessionCache(this.api, { identity: this.identity, profile })
    if (!this.started) return
    if (this.useAggregated()) {
      const key = sessionKey(profile, id)
      if (!this.aggregated.sessions.some(row => sessionKey(row.profile ?? this.owner ?? '', row.id) === key)) return
      this.titles.set(key, { version: ++this.titleVersion, title })
      this.aggregated.sessions = this.aggregated.sessions.map(row =>
        sessionKey(row.profile ?? this.owner ?? '', row.id) === key ? { ...row, title } : row)
      this.publish()
      return
    }
    if (!this.queries.some(query => query.profile === profile)) return
    this.titles.set(sessionKey(profile, id), { version: ++this.titleVersion, title })
    for (const query of this.queries) if (query.profile === profile) {
      query.sessions = query.sessions.map(row => row.id === id ? { ...row, title } : row)
    }
    this.publish()
  }
  removeSessions = (profile: string, ids: string[]) => {
    if (ids.some(Boolean)) invalidateDirectorySessionCache(this.api, { identity: this.identity, profile })
    if (!this.started) return
    if (this.useAggregated()) {
      for (const id of ids) if (id) this.removed.add(sessionKey(profile, id))
      this.aggregated.sessions = this.aggregated.sessions.filter(row => !this.removed.has(sessionKey(row.profile ?? this.owner ?? '', row.id)))
      this.publish()
      return
    }
    if (!this.queries.some(query => query.profile === profile)) return
    for (const id of ids) if (id) this.removed.add(sessionKey(profile, id))
    for (const query of this.queries) if (query.profile === profile) {
      query.sessions = query.sessions.filter(row => !this.removed.has(sessionKey(query.profile, row.id)))
    }
    this.publish()
  }
}

/** Explicit discovery only: no mount reads, polling, focus refresh, or persisted associations. */
export function useProjectDirectoryConversations(api: DirectoryApi, options: ProjectDirectoryConversationOptions) {
  const profilesKey = JSON.stringify([...new Set(options.profiles.filter(value => value.trim()))].sort())
  const rootsKey = JSON.stringify([...new Set(options.roots.filter(value => value.trim()))].sort())
  const priorityProfilesKey = JSON.stringify([...new Set((options.priorityProfiles ?? []).filter(value => value.trim()))].sort())
  const key = JSON.stringify([options.identity, options.projectKey, options.owner ?? '', options.projectId ?? '', profilesKey, rootsKey])
  const scope = useMemo(
    () => new DirectoryConversations(api, options.identity, JSON.parse(profilesKey), JSON.parse(rootsKey), JSON.parse(priorityProfilesKey), options.owner, options.projectId),
    // priorityProfiles 仅影响当前项目首次排队顺序，不重建已有会话发现作用域。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key],
  )
  const snapshot = useSyncExternalStore(scope.subscribe, scope.getSnapshot, scope.getSnapshot)
  useEffect(() => {
    scope.setActive(options.enabled && options.connected)
    return () => scope.setActive(false)
  }, [scope, options.enabled, options.connected])
  return { ...snapshot, start: scope.start, loadMore: scope.loadMore, retry: scope.retry, refresh: scope.refresh,
    updateTitle: scope.updateTitle, removeSessions: scope.removeSessions }
}

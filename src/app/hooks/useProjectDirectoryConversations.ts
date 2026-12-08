import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { SessionSummary } from '../../domain/types'
import type { HermesDomainApi, SessionPage } from '../../services/gateway/domain-api'

type DirectoryApi = Pick<HermesDomainApi, 'listDirectorySessionsPage'>
export type ProjectDirectoryConversationOptions = {
  enabled: boolean
  connected: boolean
  identity: number
  projectKey: string
  profiles: string[]
  roots: string[]
}
export type DirectoryConversationIssue = { profile: string; root: string; message: string }
type Snapshot = { started: boolean; sessions: SessionSummary[]; loading: boolean; hasMore: boolean; issues: DirectoryConversationIssue[]; unavailable?: string }
type Query = {
  profile: string; root: string; sessions: SessionSummary[]; revision: number
  nextOffset?: number; failure?: { offset: number; message: string }; pending?: Job
}
type Job = { query: Query; offset: number; abort: AbortController; titleVersion: number }
const sessionKey = (profile: string, id: string) => JSON.stringify([profile, id])
const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : '无法读取目录对话，请重试。'

/** One disposable, nonpersistent discovery scope. Queue and snapshots share this single owner. */
class DirectoryConversations {
  private listeners = new Set<() => void>()
  private queries: Query[]
  private queue: Job[] = []
  private running = new Set<Job>()
  private active = false
  private started = false
  private revision = 0
  private titleVersion = 0
  private titles = new Map<string, { version: number; title: string }>()
  private removed = new Set<string>()
  private snapshot: Snapshot

  constructor(private api: DirectoryApi, profiles: string[], roots: string[]) {
    this.queries = profiles.flatMap(profile => roots.map(root => ({ profile, root, sessions: [], revision: 0 })))
    const unavailable = !roots.length ? '项目没有可用于查找对话的工作目录。'
      : !profiles.length ? '目前没有其他可查找的 BOT。' : undefined
    this.snapshot = { started: false, sessions: [], loading: false, hasMore: false, issues: [], unavailable }
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getSnapshot = () => this.snapshot

  private publish() {
    const rows = new Map<string, { session: SessionSummary; revision: number }>()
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
    for (const listener of this.listeners) listener()
  }

  setActive(active: boolean) {
    this.active = active
    if (!active) this.cancel(true)
  }
  private cancel(interrupted: boolean) {
    for (const query of this.queries) if (query.pending) {
      query.pending.abort.abort()
      if (interrupted) query.failure = { offset: query.pending.offset, message: '读取已暂停，请连接后重试。' }
      query.pending = undefined
    }
    this.queue = []
    this.running.clear()
    this.publish()
  }
  private schedule(entries: { query: Query; offset: number }[]) {
    if (!this.active || this.snapshot.unavailable) return
    for (const { query, offset } of entries) {
      if (query.pending) continue
      const job: Job = { query, offset, abort: new AbortController(), titleVersion: this.titleVersion }
      query.pending = job
      query.failure = undefined
      this.queue.push(job)
    }
    this.publish()
    this.pump()
  }
  private pump() {
    while (this.active && this.running.size < 3 && this.queue.length) {
      const job = this.queue.shift()!
      this.running.add(job)
      // Acknowledged title updates before a queued request starts need no fence.
      job.titleVersion = this.titleVersion
      void this.read(job)
    }
  }
  private async read(job: Job) {
    const { query, offset, abort } = job
    const current = () => this.active && !abort.signal.aborted && query.pending === job
    try {
      const page: SessionPage = await this.api.listDirectorySessionsPage(query.profile, query.root, offset, abort.signal)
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
      this.running.delete(job)
      if (query.pending === job) { query.pending = undefined; this.publish() }
      this.pump()
    }
  }
  start = () => {
    if (!this.active || this.started || this.snapshot.unavailable) return
    this.started = true
    this.schedule(this.queries.map(query => ({ query, offset: 0 })))
  }
  loadMore = () => {
    if (!this.started) return
    this.schedule(this.queries.flatMap(query => query.nextOffset !== undefined && !query.failure ? [{ query, offset: query.nextOffset }] : []))
  }
  retry = () => {
    if (!this.started) return
    this.schedule(this.queries.flatMap(query => query.failure ? [{ query, offset: query.failure.offset }] : []))
  }
  refresh = () => {
    if (!this.active || !this.started) return
    this.cancel(false)
    this.schedule(this.queries.map(query => ({ query, offset: 0 })))
  }
  updateTitle = (profile: string, id: string, title: string) => {
    if (!this.started || !id || !title.trim() || !this.queries.some(query => query.profile === profile)) return
    this.titles.set(sessionKey(profile, id), { version: ++this.titleVersion, title })
    for (const query of this.queries) if (query.profile === profile) {
      query.sessions = query.sessions.map(row => row.id === id ? { ...row, title } : row)
    }
    this.publish()
  }
  removeSessions = (profile: string, ids: string[]) => {
    if (!this.started || !this.queries.some(query => query.profile === profile)) return
    for (const id of ids) if (id) this.removed.add(sessionKey(profile, id))
    for (const query of this.queries) if (query.profile === profile) {
      query.sessions = query.sessions.filter(row => !this.removed.has(sessionKey(profile, row.id)))
    }
    this.publish()
  }
}

/** Explicit discovery only: no mount reads, polling, focus refresh, or persisted associations. */
export function useProjectDirectoryConversations(api: DirectoryApi, options: ProjectDirectoryConversationOptions) {
  const profilesKey = JSON.stringify([...new Set(options.profiles.filter(value => value.trim()))].sort())
  const rootsKey = JSON.stringify([...new Set(options.roots.filter(value => value.trim()))].sort())
  const key = JSON.stringify([options.identity, options.projectKey, profilesKey, rootsKey])
  const scope = useMemo(() => new DirectoryConversations(api, JSON.parse(profilesKey), JSON.parse(rootsKey)), [api, key])
  const snapshot = useSyncExternalStore(scope.subscribe, scope.getSnapshot, scope.getSnapshot)
  useEffect(() => {
    scope.setActive(options.enabled && options.connected)
    return () => scope.setActive(false)
  }, [scope, options.enabled, options.connected])
  return { ...snapshot, start: scope.start, loadMore: scope.loadMore, retry: scope.retry, refresh: scope.refresh,
    updateTitle: scope.updateTitle, removeSessions: scope.removeSessions }
}

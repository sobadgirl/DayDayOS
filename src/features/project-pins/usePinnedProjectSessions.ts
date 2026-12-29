import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RecentConversation } from '../../app/hooks/useRecentConversations'
import type { Bot, ProjectItem, SessionSummary } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import { invalidateDirectorySessionCache, readDirectorySessionsCached } from '../../services/gateway/background-session-queue'
import { readProjectSnapshot } from '../../app/hooks/useProjectSessions'
import { projectPinKey } from './index'

export const PINNED_PROJECT_PAGE_SIZE = 5
export const PINNED_FOCUS_MIN_INTERVAL_MS = 30_000

export type PinnedProjectSessionsEntry = {
  items: RecentConversation[]
  hasMore: boolean
  loading: boolean
  error: string
}

type Api = Pick<HermesDomainApi, 'getProjectBoard'>
  & Partial<Pick<HermesDomainApi, 'getProjectSessionsPage' | 'listDirectorySessionsPage' | 'getAggregatedProjectSessionsPage'>>

type Options = {
  projects: ProjectItem[]
  pins?: Set<string>
  bots: Bot[]
  sessionsByBot: Record<string, SessionSummary[]>
  enabled: boolean
  identity: number | string
  revision?: number
  /** Only fetch sessions for pinned projects in this set when provided. Omitted = all pinned projects. */
  expandedKeys?: Set<string>
  /** 当前正在查看的固定项目键（`profile:id`），后台目录补查时排在前面。 */
  priorityProjectKey?: string
}

type ProjectTarget = [string, string, string, number, string[], string[]?]

type CombinedSession = {
  id: string
  title: string
  preview: string
  startedAt?: number
  lastActive?: number
  messageCount?: number
  source?: string
  cwd?: string | null
  profile: string
  pinned?: boolean
  unread?: boolean
  archived?: boolean
}

function resumableProjectSession(session: { id: string; messageCount?: number; source?: string; lastActive?: number; startedAt?: number; archived?: boolean }) {
  const time = session.lastActive || session.startedAt
  return Boolean(session.id && time && Number.isFinite(time) && !session.archived
    && session.messageCount !== 0 && !['cron', 'kanban', 'oneshot'].includes(session.source ?? ''))
}

function buildEntry(
  key: string,
  owner: string,
  limit: number,
  combined: Map<string, CombinedSession>,
  remoteHasMore: boolean,
  currentBots: Map<string, Bot>,
  currentIndex: Map<string, SessionSummary>,
  currentProjects: ProjectItem[],
): PinnedProjectSessionsEntry {
  const sessions = [...combined.values()].sort((a, b) => (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0))
  const project = currentProjects.find(p => projectPinKey(p) === key)
  const filtered = sessions.filter(session => {
    const profile = session.profile || owner
    const indexed = currentIndex.get(`${profile}:${session.id}`)
    return resumableProjectSession({ ...session, archived: indexed?.archived ?? session.archived })
  })
  const hasMore = remoteHasMore || filtered.length > limit
  const visible = filtered.slice(0, limit).map((session): RecentConversation => {
    const profile = session.profile || owner
    const indexed = currentIndex.get(`${profile}:${session.id}`)
    const bot: Bot = currentBots.get(profile) ?? {
      id: profile, name: profile, group: '', subtitle: '', description: '', emoji: 'B', accent: '', online: true, lastSeen: ''
    }
    return {
      kind: 'session',
      bot,
      project,
      session: {
        id: session.id,
        title: indexed?.title || session.title || '未命名会话',
        preview: indexed?.preview ?? session.preview ?? '',
        startedAt: session.startedAt,
        lastActive: session.lastActive,
        messageCount: session.messageCount,
        source: session.source,
        cwd: session.cwd ?? undefined,
        profile,
        pinned: indexed?.pinned ?? session.pinned,
        unread: indexed?.unread ?? session.unread,
        archived: indexed?.archived ?? session.archived,
      }
    }
  })
  return { items: visible, hasMore, loading: false, error: '' }
}

/**
 * Loads each expanded pinned project's own recent sessions.
 * Prefers the single aggregated HTTP endpoint `/api/plugins/daydayos/projects/{id}/sessions`
 * (zero 49-profile fan-out). When `expandedKeys` is provided, collapsed projects fire 0 requests.
 */
export function usePinnedProjectSessions(api: Api, { projects, pins, bots, sessionsByBot, enabled, identity, revision = 0, expandedKeys, priorityProjectKey }: Options) {
  const [limits, setLimits] = useState<Record<string, number>>({})
  const [entries, setEntries] = useState<Record<string, PinnedProjectSessionsEntry>>({})
  const [attempt, setAttempt] = useState(0)
  const botMap = useMemo(() => new Map(bots.map(bot => [bot.id, bot])), [bots])
  const indexMap = useMemo(() => {
    const map = new Map<string, SessionSummary>()
    for (const [profile, rows] of Object.entries(sessionsByBot)) {
      for (const row of rows) map.set(`${profile}:${row.id}`, row)
    }
    return map
  }, [sessionsByBot])
  const pinnedProjects = useMemo(() => {
    if (!pins?.size) return []
    return projects.filter(project => project.ownerProfile && !project.archived && pins.has(projectPinKey(project)))
  }, [projects, pins])
  const pinnedKeyList = useMemo(() => pinnedProjects.map(project => projectPinKey(project)), [pinnedProjects])
  const expandedKeySignature = useMemo(() => {
    if (!expandedKeys) return '__all__'
    return JSON.stringify([...expandedKeys].sort())
  }, [expandedKeys])
  const activePinnedProjects = useMemo(() => {
    if (!expandedKeys) return pinnedProjects
    return pinnedProjects.filter(project => expandedKeys.has(projectPinKey(project)))
  }, [pinnedProjects, expandedKeys])
  const requestSpec = useMemo(() => JSON.stringify(
    activePinnedProjects.map(project => {
      const key = projectPinKey(project)
      const roots = [...new Set([project.primaryPath, ...(project.folderPaths ?? [])].filter((p): p is string => Boolean(p)))]
      return [key, project.ownerProfile, project.id, limits[key] ?? PINNED_PROJECT_PAGE_SIZE, roots, project.nativeAgents]
    })
  ), [activePinnedProjects, limits, expandedKeySignature])
  const botIdsKey = useMemo(() => JSON.stringify(bots.map(bot => bot.id)), [bots])

  const sequence = useRef(0)
  const currentIdentity = useRef(identity)
  currentIdentity.current = identity
  const apiRef = useRef(api)
  apiRef.current = api
  const botMapRef = useRef(botMap)
  botMapRef.current = botMap
  const indexMapRef = useRef(indexMap)
  indexMapRef.current = indexMap
  const pinnedProjectsRef = useRef(pinnedProjects)
  pinnedProjectsRef.current = pinnedProjects
  const priorityProjectKeyRef = useRef(priorityProjectKey)
  priorityProjectKeyRef.current = priorityProjectKey
  const requestSpecRef = useRef(requestSpec)
  requestSpecRef.current = requestSpec
  const botIdsKeyRef = useRef(botIdsKey)
  botIdsKeyRef.current = botIdsKey
  const lastAttemptRef = useRef(attempt)
  const lastRevisionRef = useRef(revision)
  const lastBotIdsKeyRef = useRef(botIdsKey)
  const fetchedLimitRef = useRef<Map<string, number>>(new Map())
  const fetchedAgentRef = useRef<Map<string, string>>(new Map())
  const controllersRef = useRef<Map<string, AbortController>>(new Map())
  const tokensRef = useRef<Map<string, number>>(new Map())
  const lastCompletedAtRef = useRef(0)

  const abortAll = useCallback(() => {
    for (const controller of controllersRef.current.values()) controller.abort()
    controllersRef.current.clear()
    tokensRef.current.clear()
  }, [])

  useEffect(() => {
    abortAll()
    setLimits({})
    setEntries({})
    fetchedLimitRef.current.clear()
    lastCompletedAtRef.current = 0
  }, [identity, abortAll])

  useEffect(() => () => { abortAll() }, [abortAll])

  useEffect(() => {
    const allowed = new Set(pinnedKeyList)
    for (const key of [...fetchedLimitRef.current.keys()]) {
      if (!allowed.has(key)) fetchedLimitRef.current.delete(key)
    }
    for (const [key, controller] of [...controllersRef.current.entries()]) {
      if (!allowed.has(key)) {
        controller.abort()
        controllersRef.current.delete(key)
        tokensRef.current.delete(key)
      }
    }
    setEntries(prev => {
      const nextKeys = Object.keys(prev).filter(key => allowed.has(key))
      if (nextKeys.length === Object.keys(prev).length) return prev
      return Object.fromEntries(nextKeys.map(key => [key, prev[key]]))
    })
  }, [pinnedKeyList])

  const runTargets = useCallback((targets: ProjectTarget[], bypassCache: boolean) => {
    if (!targets.length) return
    const botIds = JSON.parse(botIdsKeyRef.current) as string[]
    const activePriorityKey = priorityProjectKeyRef.current
    const orderedTargets = [...targets].sort(([a], [b]) => (a === activePriorityKey ? -1 : b === activePriorityKey ? 1 : 0))

    setEntries(prev => {
      const next = { ...prev }
      for (const [key] of orderedTargets) {
        const existing = prev[key]
        next[key] = existing
          ? { ...existing, loading: true, error: '' }
          : { items: [], hasMore: false, loading: true, error: '' }
      }
      return next
    })

    for (const [key, owner, projectId, limit, roots, nativeAgents] of orderedTargets) {
      controllersRef.current.get(key)?.abort()
      const controller = new AbortController()
      const token = ++sequence.current
      controllersRef.current.set(key, controller)
      tokensRef.current.set(key, token)
      fetchedLimitRef.current.set(key, limit)
      fetchedAgentRef.current.set(key, JSON.stringify(nativeAgents ?? null))
      const isValid = () => !controller.signal.aborted && tokensRef.current.get(key) === token && currentIdentity.current === identity

      const publishEntry = (combined: Map<string, CombinedSession>, remoteHasMore: boolean) => {
        if (!isValid()) return
        const nextEntry = buildEntry(
          key, owner, limit, combined, remoteHasMore,
          botMapRef.current, indexMapRef.current, pinnedProjectsRef.current,
        )
        setEntries(prev => ({ ...prev, [key]: nextEntry }))
      }

      const publishError = (cause: unknown) => {
        if (!isValid()) return
        setEntries(prev => {
          const existing = prev[key]
          return {
            ...prev,
            [key]: {
              items: existing?.items ?? [],
              hasMore: existing?.hasMore ?? false,
              loading: false,
              error: cause instanceof Error ? cause.message : '暂时无法读取项目对话。',
            },
          }
        })
      }

      const runLegacy = async () => {
        const combined = new Map<string, CombinedSession>()
        let remoteHasMore = false
        let nativeError: unknown = null
        let nativeDone = false

        const nativePromise = (apiRef.current.getProjectSessionsPage
          ? apiRef.current.getProjectSessionsPage(owner, projectId, limit).then(page => {
            if (!page) throw new Error('暂时无法读取这个项目的会话。')
            return { sessions: page.sessions, hasMore: page.hasMore }
          })
          : readProjectSnapshot(apiRef.current, owner, projectId, limit + 1).then(({ sessions }) => ({
            sessions, hasMore: false,
          })))
          .then(result => {
            nativeDone = true
            if (!isValid()) return
            if (result.hasMore) remoteHasMore = true
            for (const s of result.sessions) {
              const p = s.profile || owner
              combined.set(`${p}:${s.id}`, { ...s, profile: p })
            }
            publishEntry(combined, remoteHasMore)
          })
          .catch(cause => {
            nativeDone = true
            nativeError = cause
          })

        const dirFn = apiRef.current.listDirectorySessionsPage
        const dirApi = dirFn ? apiRef.current as Api & { listDirectorySessionsPage: NonNullable<Api['listDirectorySessionsPage']> } : null
        const dirProfiles = botIds.length
          ? [owner, ...botIds.filter(id => id !== owner)]
          : [owner]
        const basePriority = key === activePriorityKey ? 5 : 0

        const dirPromise = dirApi && roots.length
          ? Promise.allSettled(
            dirProfiles.flatMap((profile, profileIndex) =>
              roots.map(root =>
                readDirectorySessionsCached(dirApi, profile, root, 0, {
                  identity,
                  signal: controller.signal,
                  priority: profileIndex === 0 ? basePriority + 1 : basePriority,
                  bypassCache,
                }).then(page => {
                  if (!isValid() || !page || !Array.isArray(page.sessions)) return
                  let changed = false
                  if (page.nextOffset !== undefined && !remoteHasMore) {
                    remoteHasMore = true
                    changed = true
                  }
                  for (const s of page.sessions) {
                    const p = s.profile || owner
                    const k = `${p}:${s.id}`
                    if (!combined.has(k)) {
                      combined.set(k, {
                        id: s.id, title: s.title, preview: s.preview,
                        startedAt: s.startedAt, lastActive: s.lastActive,
                        messageCount: s.messageCount, source: s.source, cwd: s.cwd ?? null, profile: p,
                        pinned: s.pinned, unread: s.unread, archived: s.archived,
                      })
                      changed = true
                    }
                  }
                  if (changed) publishEntry(combined, remoteHasMore)
                }),
              ),
            ),
          )
          : Promise.resolve()

        await Promise.all([nativePromise, dirPromise])
        if (!isValid()) return
        if (nativeDone && nativeError && combined.size === 0) {
          publishError(nativeError)
        } else if (nativeError && combined.size > 0) {
          publishEntry(combined, remoteHasMore)
        }
      }

      const task = (async () => {
        try {
          if (nativeAgents) {
            // Official Desktop's project grouping is authoritative per attached profile.
            // Non-attached same-directory chats remain accessible in the existing directory picker.
            const pages = await Promise.all(nativeAgents.map(profile => apiRef.current.getProjectSessionsPage
              ? apiRef.current.getProjectSessionsPage(profile, projectId, limit).then(page => {
                  if (!page) throw new Error('暂时无法读取这个项目的会话。')
                  return { profile, sessions: page.sessions, hasMore: page.hasMore }
                })
              : readProjectSnapshot(apiRef.current, profile, projectId, limit + 1).then(page => ({ profile, sessions: page.sessions, hasMore: page.summary.sessionCount > limit }))))
            if (!isValid()) return
            const combined = new Map<string, CombinedSession>()
            for (const page of pages) for (const session of page.sessions) {
              const profile = session.profile || page.profile
              combined.set(`${profile}:${session.id}`, { ...session, profile })
            }
            publishEntry(combined, pages.some(page => page.hasMore) || combined.size > limit)
            return
          }
          const aggregatedFn = apiRef.current.getAggregatedProjectSessionsPage
          if (typeof aggregatedFn === 'function') {
            const page = await aggregatedFn.call(apiRef.current, owner, projectId, {
              offset: 0,
              limit,
              includeDirectory: true,
              minMessages: 1,
              excludeSources: ['cron', 'kanban', 'oneshot'],
              signal: controller.signal,
            })
            if (!isValid()) return
            if (page !== null) {
              const combined = new Map<string, CombinedSession>()
              for (const s of page.sessions) {
                const p = s.profile || owner
                combined.set(`${p}:${s.id}`, { ...s, cwd: s.cwd ?? null, profile: p })
              }
              publishEntry(combined, page.hasMore)
              return
            }
          }
          await runLegacy()
        } catch (cause) {
          if (!isValid()) return
          publishError(cause)
        } finally {
          if (tokensRef.current.get(key) === token) {
            controllersRef.current.delete(key)
            tokensRef.current.delete(key)
            if (controllersRef.current.size === 0 && currentIdentity.current === identity) {
              lastCompletedAtRef.current = Date.now()
            }
          }
        }
      })()
      void task
    }
  }, [identity])

  useEffect(() => {
    if (!enabled) {
      abortAll()
      return
    }
    const targets = JSON.parse(requestSpec) as ProjectTarget[]
    if (!targets.length) return
    const isRetry = attempt !== lastAttemptRef.current
    const isRevisionChange = revision !== lastRevisionRef.current
    const isBotListChange = botIdsKey !== lastBotIdsKeyRef.current
    lastAttemptRef.current = attempt
    lastRevisionRef.current = revision
    lastBotIdsKeyRef.current = botIdsKey
    const forceAll = isRetry || isRevisionChange
    if (forceAll) {
      invalidateDirectorySessionCache(apiRef.current, { identity })
      fetchedLimitRef.current.clear()
    }
    const useLegacyDir = typeof apiRef.current.getAggregatedProjectSessionsPage !== 'function'
    const toFetch = forceAll || (isBotListChange && useLegacyDir)
      ? targets
      : targets.filter(([key, , , limit, , agents]) => fetchedLimitRef.current.get(key) !== limit || fetchedAgentRef.current.get(key) !== JSON.stringify(agents ?? null))
    if (!toFetch.length) return
    runTargets(toFetch, forceAll)
  }, [enabled, identity, revision, attempt, requestSpec, botIdsKey, abortAll, runTargets])

  useEffect(() => {
    if (!enabled) return
    const onFocus = () => {
      if (controllersRef.current.size > 0) return
      if (Date.now() - lastCompletedAtRef.current < PINNED_FOCUS_MIN_INTERVAL_MS) return
      const targets = JSON.parse(requestSpecRef.current) as ProjectTarget[]
      if (!targets.length) return
      runTargets(targets, false)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [enabled, runTargets])

  const loadMore = useCallback((projectKey: string) => {
    setLimits(prev => ({
      ...prev,
      [projectKey]: (prev[projectKey] ?? PINNED_PROJECT_PAGE_SIZE) + PINNED_PROJECT_PAGE_SIZE
    }))
  }, [])

  const retry = useCallback(() => setAttempt(value => value + 1), [])

  const byKey = useMemo(() => {
    const map = new Map<string, PinnedProjectSessionsEntry>()
    for (const key of pinnedKeyList) {
      if (entries[key]) map.set(key, entries[key])
    }
    return map
  }, [pinnedKeyList, entries])

  return { byKey, loadMore, retry }
}

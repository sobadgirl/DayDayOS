import { projectProfiles } from '../../services/state/native-projects'
import { useEffect, useMemo, useState } from 'react'
import type { Bot, BotGroup, ProjectItem, SessionSummary } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import type { SessionIndexStatus } from './useSessionIndex'

type SessionItem = { bot: Bot; session: SessionSummary }
export type RecentConversation = (({ kind: 'session' } & SessionItem) | { kind: 'group'; group: BotGroup }) & {
  /** Set on pinned rows, which leave their project group but keep its context. */
  project?: ProjectItem
}
export type RecentConversationGroup = {
  key: string
  label: string
  project?: ProjectItem
  pinned?: boolean
  quickAccess?: boolean
  hasMore?: boolean
  loadingMore?: boolean
  error?: string
  items: RecentConversation[]
}

type Options = {
  sessions: SessionItem[]
  bots?: Bot[]
  groups: BotGroup[]
  projects: ProjectItem[]
  projectErrors?: Record<string, string>
  sessionStates?: Record<string, SessionIndexStatus>
  enabled: boolean
  identityKey: number | string
  revision?: number
  skipWindowBackfill?: boolean
  skipProjectLookup?: boolean
}
type Api = Pick<HermesDomainApi, 'getRecentSessionProjects' | 'getRecentSessionWindow'>
const limit = 8

function canResume({ bot, session }: SessionItem) {
  const time = session.lastActive || session.startedAt
  return Boolean(session.id && (!session.profile || session.profile === bot.id) && time && Number.isFinite(time)
    && !session.archived && session.messageCount !== 0 && !['cron', 'kanban', 'oneshot'].includes(session.source ?? ''))
}

function latestConversations(sessions: SessionItem[], groups: BotGroup[]) {
  const candidates: Array<{ key: string; time: number; item: RecentConversation }> = []
  for (const row of sessions) {
    if (!canResume(row)) continue
    const { bot, session } = row
    candidates.push({ key: JSON.stringify(['session', bot.id, session.id]), time: (session.lastActive || session.startedAt)!, item: { kind: 'session', bot, session } })
  }
  for (const group of groups) {
    if (!group.roomId || !group.ownerProfile || !group.updatedAt || !Number.isFinite(group.updatedAt)) continue
    candidates.push({ key: JSON.stringify(['group', group.ownerProfile, group.roomId]), time: group.updatedAt, item: { kind: 'group', group } })
  }
  candidates.sort((a, b) => b.time - a.time || a.key.localeCompare(b.key))
  // Like Desktop, native pins form their own section and do not use up the recent quota.
  const pinned = new Map<string, RecentConversation>()
  const latest = new Map<string, RecentConversation>()
  for (const { key, item } of candidates) {
    if (item.kind === 'session' && item.session.pinned) pinned.set(key, item)
    else if (latest.size < limit && !latest.has(key)) latest.set(key, item)
  }
  return [...pinned.values(), ...latest.values()]
}

function useIncompleteRecentWindows(api: Api, { sessions, bots, sessionStates, enabled, identityKey, revision, skipWindowBackfill = false }: Options, attempt: number) {
  const roster = useMemo(() => new Map((bots ?? sessions.map(row => row.bot)).map(bot => [bot.id, bot])), [bots, sessions])
  const [result, setResult] = useState<{ api: Api; key: string; windows: Map<string, SessionSummary[]>; failed: boolean }>()
  const needsWindow = useMemo(() => {
    if (skipWindowBackfill) return []
    const incomplete: Array<[string, string | undefined, number | undefined]> = []
    for (const [profile, status] of Object.entries(sessionStates ?? {})) {
      if (!status.loaded || (status.nextOffset === undefined && !status.notice)) continue
      const rows = sessions.filter(row => row.bot.id === profile).slice(0, 100)
      // Native pins may be appended from anywhere in the archive, outside the loaded window.
      if (rows.filter(row => canResume(row) && !row.session.pinned).length < limit) {
        incomplete.push([profile, rows[0]?.session.id, rows[0]?.session.lastActive])
      }
    }
    return incomplete
  }, [sessionStates, sessions, skipWindowBackfill])
  const requestKey = JSON.stringify(needsWindow)
  const key = JSON.stringify([identityKey, revision, attempt, requestKey])
  useEffect(() => {
    if (!enabled) { setResult(undefined); return }
    const pending = JSON.parse(requestKey) as [string][]
    if (!pending.length) return
    const controller = new AbortController()
    let reading = false
    const read = async () => {
      if (reading) return
      reading = true
      const responses = await Promise.allSettled(pending.map(async ([profile]) => api.getRecentSessionWindow(profile, controller.signal)))
      reading = false
      if (!controller.signal.aborted) setResult({ api, key, windows: new Map(responses.flatMap((row, i) =>
        row.status === 'fulfilled' ? [[pending[i][0], row.value] as const] : [])),
        failed: responses.some(row => row.status === 'rejected') })
    }
    void read()
    window.addEventListener('focus', read)
    return () => { window.removeEventListener('focus', read); controller.abort() }
  }, [api, enabled, key, requestKey])
  const current = enabled && result?.key === key && result.api === api ? result : undefined
  const candidates = useMemo(() => {
    if (!current) return sessions
    return [...sessions.filter(row => !current.windows.has(row.bot.id)), ...Array.from(current.windows).flatMap(([profile, rows]) => {
      const bot = roster.get(profile)
      return bot ? rows.map(session => ({ bot, session })) : []
    })]
  }, [current, roster, sessions])
  return { candidates, loading: enabled && needsWindow.length > 0 && !current, failed: Boolean(current?.failed) }
}

/** The flat native indexes define recency. The project tree supplies identity, never a locally guessed cwd. */
export function useRecentConversations(api: Api, options: Options) {
  const { groups, projects, projectErrors, enabled, identityKey, revision = 0, skipProjectLookup = false } = options
  const [attempt, retry] = useState(0)
  const windows = useIncompleteRecentWindows(api, options, attempt)
  const latest = useMemo(() => latestConversations(windows.candidates, groups), [windows.candidates, groups])
  const [result, setResult] = useState<{
    api: Api; key: string; byProfile: Map<string, Map<string, string | null>>; error: string
  }>()
  const registry = useMemo(() => {
    const byOwner = new Map<string, Map<string, ProjectItem>>()
    for (const project of projects) {
      if (!project.ownerProfile || project.archived) continue
      for (const profile of projectProfiles(project)) {
        const owned = byOwner.get(profile) ?? new Map<string, ProjectItem>()
        owned.set(project.id, project)
        byOwner.set(profile, owned)
      }
    }
    return byOwner
  }, [projects])
  // Titles, timestamps and fresh instances of unchanged rows need no new tree request.
  const lookups = skipProjectLookup ? [] : latest.flatMap(item => {
    if (item.kind === 'group') return []
    const { bot, session } = item
    const owned = registry.get(bot.id)
    if (session.projectId && owned?.has(session.projectId)) return []
    return owned || projectErrors?.[bot.id] || session.projectId ? [[bot.id, session.id, session.cwd ?? '', session.projectId ?? '']] : []
  })
  const lookupKey = JSON.stringify(lookups.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])))
  const catalogKey = JSON.stringify(projects.map(project => [project.ownerProfile, project.id, project.archived, project.folderPaths, project.nativeAgents]))
  const key = JSON.stringify([identityKey, revision, attempt, lookupKey, catalogKey])
  useEffect(() => {
    if (!enabled) { setResult(undefined); return }
    const ids = JSON.parse(lookupKey) as string[][]
    if (!ids.length) return
    let active = true
    const profiles = [...new Set(ids.map(([owner]) => owner))]
    void Promise.allSettled(profiles.map(async owner => api.getRecentSessionProjects(owner))).then(responses => {
      if (!active) return
      const byProfile = new Map<string, Map<string, string | null>>()
      const failed: string[] = []
      responses.forEach((response, i) => {
        if (response.status === 'fulfilled') byProfile.set(profiles[i], response.value)
        else failed.push(profiles[i])
      })
      setResult({ api, key, byProfile, error: failed.length ? `未能读取 ${failed.join('、')} 的会话归属。` : '' })
    })
    return () => { active = false }
  }, [api, enabled, key, lookupKey])

  const current = enabled && result?.key === key && result.api === api ? result : undefined
  const grouped = new Map<string, RecentConversationGroup>()
  let unconfirmed = false
  for (const item of enabled ? latest : []) {
    let project: ProjectItem | undefined
    let pending = false
    if (item.kind === 'session') {
      const { bot, session } = item
      const owned = registry.get(bot.id)
      project = session.projectId ? owned?.get(session.projectId) : undefined
      if (!skipProjectLookup && !project && (owned || projectErrors?.[bot.id] || session.projectId)) {
        const projectedId = current?.byProfile.get(bot.id)?.get(session.id)
        if (projectedId) project = owned?.get(projectedId)
        pending = projectedId !== null && !project
      }
    }
    const isPinned = item.kind === 'session' && Boolean(item.session.pinned)
    const groupKey = isPinned ? 'pinned' : project ? JSON.stringify([project.ownerProfile, project.id]) : pending ? 'pending' : 'other'
    const label = isPinned ? '已置顶' : project?.name ?? (pending ? '归属待确认' : '其他对话')
    const group = grouped.get(groupKey) ?? { key: groupKey, label, project: isPinned ? undefined : project, pinned: isPinned || undefined, items: [] as RecentConversation[] }
    group.items.push(isPinned && project ? { ...item, project } : item)
    grouped.set(groupKey, group)
    unconfirmed ||= pending
  }
  const loading = windows.loading || (enabled && lookups.length > 0 && !current)
  const error = current?.error || (windows.failed ? '部分快速访问暂未载入。' : '') || (unconfirmed && !loading ? '部分对话的项目归属尚未确认。' : '')
  return { groups: [...grouped.values()], loading, error, retry: () => retry(previous => previous + 1) }
}

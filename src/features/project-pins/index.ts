import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RecentConversation, RecentConversationGroup } from '../../app/hooks/useRecentConversations'
import type { ProjectItem } from '../../domain/types'
import { projectIdentityKey, normalizeNativeProjectKeys } from '../../services/state/native-projects'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import type { PinnedProjectSessionsEntry } from './usePinnedProjectSessions'

export { PINNED_PROJECT_PAGE_SIZE, usePinnedProjectSessions, type PinnedProjectSessionsEntry } from './usePinnedProjectSessions'

export const projectPinKey = projectIdentityKey

type PinApi = Pick<HermesDomainApi, 'listPinnedProjects' | 'setProjectPinned'>
  & Partial<Pick<HermesDomainApi, 'listPinnedProjectState' | 'setPinnedProjectOrder'>>

const PIN_FOCUS_THROTTLE_MS = 60_000
const NO_PROJECTS: ProjectItem[] = []

/** Pinned projects of the whole Hermes machine; Hermes' UI preference store is the only copy. */
export function useProjectPins(api: PinApi, { enabled, identity, projects = NO_PROJECTS }: { enabled: boolean; identity: number | string; projects?: ProjectItem[] }) {
  const [state, setState] = useState<{ identity: number | string; pins: Set<string>; order: string[] }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<Set<string>>(() => new Set())
  const [attempt, setAttempt] = useState(0)
  // A read that started before a newer read or write must not overwrite its result.
  const sequence = useRef(0)
  const current = useRef(identity)
  current.current = identity
  const readState = useCallback(async () => {
    if (api.listPinnedProjectState) return api.listPinnedProjectState()
    return { pins: await api.listPinnedProjects(), order: [] }
  }, [api])
  const accept = useCallback((token: number, owner: number | string, next: { pins?: Set<string>; order?: string[] }) => {
    if (token !== sequence.current || owner !== current.current) return
    setState(prev => ({
      identity: owner,
      pins: next.pins ?? (prev?.identity === owner ? prev.pins : new Set()),
      order: next.order ?? (prev?.identity === owner ? prev.order : [])
    }))
    setError('')
  }, [])
  useEffect(() => { setBusy(new Set()); setError('') }, [identity])
  useEffect(() => {
    if (!enabled) return
    let lastReadAt = Date.now()
    const read = async () => {
      lastReadAt = Date.now()
      const token = ++sequence.current
      try { accept(token, identity, await readState()) }
      catch { if (token === sequence.current) setError('项目固定状态暂未读取。') }
    }
    void read()
    // Another browser or device may have changed the pins; throttle focus refreshes so switching windows/DevTools does not spam /api/ui-preferences.
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastReadAt < PIN_FOCUS_THROTTLE_MS) return
      void read()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [readState, enabled, identity, attempt, accept])
  const setPinned = useCallback(async (project: ProjectItem, pinned: boolean) => {
    const owner = project.ownerProfile, key = projectPinKey(project), startedBy = current.current
    if (!owner) return
    setBusy(rows => new Set(rows).add(key)); setError('')
    const token = ++sequence.current
    try {
      accept(token, startedBy, { pins: await (project.nativeAgents ? api.setProjectPinned(owner, project.id, pinned, project.nativeAgents) : api.setProjectPinned(owner, project.id, pinned)) })
    } catch (cause) {
      // The receipt may be lost after the write: read the store before reporting.
      const reread = ++sequence.current
      const latest = await readState().catch(() => undefined)
      if (latest) accept(reread, startedBy, latest)
      if (startedBy === current.current && (!latest || latest.pins.has(key) !== pinned)) {
        setError(`${pinned ? '固定' : '取消固定'}“${project.name}”未确认完成：${cause instanceof Error ? cause.message : '请稍后重试。'}`)
      }
    } finally {
      if (startedBy === current.current) setBusy(rows => { const next = new Set(rows); next.delete(key); return next })
    }
  }, [api, readState, accept])
  const reorder = useCallback(async (order: string[]) => {
    const startedBy = current.current
    setError('')
    const token = ++sequence.current
    // Optimistically apply the new order so drag-and-drop feels immediate.
    setState(prev => prev?.identity === startedBy ? { ...prev, order } : { identity: startedBy, pins: new Set(), order })
    if (!api.setPinnedProjectOrder) return
    try {
      const saved = await api.setPinnedProjectOrder(order)
      accept(token, startedBy, { order: saved })
    } catch (cause) {
      const reread = ++sequence.current
      const latest = await readState().catch(() => undefined)
      if (latest) accept(reread, startedBy, latest)
      if (startedBy === current.current) {
        setError(`保存快速访问排序失败：${cause instanceof Error ? cause.message : '请稍后重试。'}`)
      }
    }
  }, [api, readState, accept])
  const pins = useMemo(() => state?.identity === identity ? new Set(normalizeNativeProjectKeys(state.pins, projects)) : undefined, [state, identity, projects])
  const order = useMemo(() => state?.identity === identity ? normalizeNativeProjectKeys(state.order, projects) : [], [state, identity, projects])
  return {
    pins, order,
    error, busy, setPinned, reorder, retry: useCallback(() => setAttempt(value => value + 1), [])
  }
}

const activity = (item: RecentConversation) => item.kind === 'group' ? item.group.updatedAt ?? 0 : item.session.lastActive || item.session.startedAt || 0
const itemKey = (item: RecentConversation) => item.kind === 'group'
  ? `group:${item.group.ownerProfile}:${item.group.roomId}`
  : `session:${item.bot.id}:${item.session.id}`

function normalizePathPrefix(value: string | null | undefined): string {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  if (raw === '/') return '/'
  return raw.replace(/[/\\]+$/, '')
}

function cwdMatchesPrefix(cwd: string | null | undefined, prefix: string): boolean {
  if (!prefix || !cwd) return false
  const normCwd = normalizePathPrefix(cwd)
  if (!normCwd) return false
  if (prefix === '/') return normCwd.startsWith('/')
  return normCwd === prefix || normCwd.startsWith(`${prefix}/`) || normCwd.startsWith(`${prefix}\\`)
}

function projectRoots(project: ProjectItem): string[] {
  const seen = new Set<string>()
  const roots: string[] = []
  for (const raw of [project.primaryPath, ...(project.folderPaths ?? [])]) {
    const norm = normalizePathPrefix(raw)
    if (norm && !seen.has(norm)) {
      seen.add(norm)
      roots.push(norm)
    }
  }
  return roots
}

function matchPinnedProjectByCwd(
  cwd: string | null | undefined,
  pinnedTargets: Array<{ key: string; group: RecentConversationGroup; roots: string[] }>
): { key: string; group: RecentConversationGroup } | undefined {
  let best: { key: string; group: RecentConversationGroup; length: number } | undefined
  for (const target of pinnedTargets) {
    for (const root of target.roots) {
      if (!cwdMatchesPrefix(cwd, root)) continue
      if (!best || root.length > best.length) {
        best = { key: target.key, group: target.group, length: root.length }
      }
    }
  }
  return best ? { key: best.key, group: best.group } : undefined
}

/**
 * Returns true when `cwd` falls inside a strictly more specific folder owned by
 * another non-archived project (e.g. a nested child project inside a workspace root).
 */
export function belongsToOtherChildProject(
  cwd: string | null | undefined,
  project: ProjectItem,
  allProjects: ProjectItem[],
): boolean {
  if (!cwd) return false
  const selfKey = projectIdentityKey(project)
  const selfRoots = projectRoots(project)
  const bestSelf = Math.max(0, ...selfRoots.filter(root => cwdMatchesPrefix(cwd, root)).map(root => root.length))
  for (const other of allProjects) {
    if (other.archived || projectIdentityKey(other) === selfKey) continue
    for (const root of projectRoots(other)) {
      if (cwdMatchesPrefix(cwd, root) && root.length > bestSelf) return true
    }
  }
  return false
}

/**
 * Only pinned projects get their own sidebar section; other projects' talks stay reachable under 其他对话.
 * Cross-bot sessions without a native `project_id` whose `cwd` sits inside a pinned project's registered
 * folder path are aligned with that project even while collapsed or paged past the first 5 rows, matching
 * backend `query_project_sessions`.
 */
export function quickAccessGroups(
  groups: RecentConversationGroup[],
  projects: ProjectItem[],
  pins: Set<string>,
  pinOrder: string[] = [],
  pinnedProjectData?: Map<string, PinnedProjectSessionsEntry>
): RecentConversationGroup[] {
  const nonProjectLeading: RecentConversationGroup[] = [], pinnedProjects: RecentConversationGroup[] = [], pending: RecentConversationGroup[] = []
  const other: RecentConversation[] = []
  const present = new Set<string>()
  const applyProjectData = (key: string, group: RecentConversationGroup): RecentConversationGroup => {
    const entry = pinnedProjectData?.get(key)
    if (!entry) return { ...group, quickAccess: true, items: [...group.items].sort((a, b) => activity(b) - activity(a)) }
    const merged = [...entry.items]
    if (!entry.hasMore && group.items.length) {
      const seen = new Set(merged.map(itemKey))
      for (const item of group.items) {
        if (!seen.has(itemKey(item))) merged.push(item)
      }
    }
    return {
      ...group,
      quickAccess: true,
      items: merged,
      hasMore: entry.hasMore,
      loadingMore: entry.loading,
      error: entry.error || undefined
    }
  }
  for (const group of groups) {
    const project = group.project
    if (project && pins.has(projectPinKey(project))) {
      const key = projectPinKey(project)
      present.add(key)
      pinnedProjects.push({ ...group, items: [...group.items] })
    }
    else if (project) other.push(...group.items.map(item => ({ ...item, project })))
    else if (group.key === 'other') other.push(...group.items)
    else if (group.key === 'pending') pending.push(group)
    else nonProjectLeading.push(group)
  }
  const quiet = projects.filter(project => project.ownerProfile && !project.archived && pins.has(projectPinKey(project)) && !present.has(projectPinKey(project)))
    .map(project => ({
      key: JSON.stringify([project.ownerProfile, project.id]),
      label: project.name,
      project,
      quickAccess: true,
      items: [] as RecentConversation[]
    }))
  const rawPinned = [...pinnedProjects, ...quiet]
  const pinnedTargets = rawPinned.flatMap(group => {
    if (!group.project || group.project.nativeAgents) return []
    const roots = projectRoots(group.project)
    return roots.length ? [{ key: projectPinKey(group.project), group, roots }] : []
  })
  const remainingOther: RecentConversation[] = []
  const groupKeysByProject = new Map(rawPinned.filter(group => group.project).map(group => [projectPinKey(group.project!), new Set(group.items.map(itemKey))]))
  for (const item of other) {
    if (item.kind === 'session' && !item.project && item.session.cwd && pinnedTargets.length) {
      const matched = matchPinnedProjectByCwd(item.session.cwd, pinnedTargets)
      if (matched) {
        const seen = groupKeysByProject.get(matched.key)
        const key = itemKey(item)
        if (!seen?.has(key)) {
          seen?.add(key)
          matched.group.items.push({ ...item, project: matched.group.project })
        }
        continue
      }
    }
    remainingOther.push(item)
  }
  const allPinned = rawPinned.map(group => group.project ? applyProjectData(projectPinKey(group.project), group) : { ...group, quickAccess: true })
  if (pinOrder.length) {
    const rank = new Map(pinOrder.map((key, index) => [key, index]))
    allPinned.sort((a, b) => {
      const ra = a.project ? rank.get(projectPinKey(a.project)) : undefined
      const rb = b.project ? rank.get(projectPinKey(b.project)) : undefined
      if (ra !== undefined && rb !== undefined) return ra - rb
      if (ra !== undefined) return -1
      if (rb !== undefined) return 1
      return 0
    })
  }
  const pinnedItemKeys = new Set<string>()
  for (const group of allPinned) {
    for (const item of group.items) pinnedItemKeys.add(itemKey(item))
  }
  const seenOtherKeys = new Set<string>()
  const uniqueOther = remainingOther.filter(item => {
    const key = itemKey(item)
    if (pinnedItemKeys.has(key) || seenOtherKeys.has(key)) return false
    seenOtherKeys.add(key)
    return true
  })
  const rest = uniqueOther.length ? [{ key: 'other', label: '其他对话', items: [...uniqueOther].sort((a, b) => activity(b) - activity(a)) }] : []
  return [...nonProjectLeading, ...allPinned, ...pending, ...rest]
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecentConversation, RecentConversationGroup } from '../../app/hooks/useRecentConversations'
import type { ProjectItem } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import type { PinnedProjectSessionsEntry } from './usePinnedProjectSessions'

export { PINNED_PROJECT_PAGE_SIZE, usePinnedProjectSessions, type PinnedProjectSessionsEntry } from './usePinnedProjectSessions'

export const projectPinKey = (project: Pick<ProjectItem, 'ownerProfile' | 'id'>) => `${project.ownerProfile ?? ''}:${project.id}`

type PinApi = Pick<HermesDomainApi, 'listPinnedProjects' | 'setProjectPinned'>
  & Partial<Pick<HermesDomainApi, 'listPinnedProjectState' | 'setPinnedProjectOrder'>>

/** Pinned projects of the whole Hermes machine; Hermes' UI preference store is the only copy. */
export function useProjectPins(api: PinApi, { enabled, identity }: { enabled: boolean; identity: number | string }) {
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
    const read = async () => {
      const token = ++sequence.current
      try { accept(token, identity, await readState()) }
      catch { if (token === sequence.current) setError('项目固定状态暂未读取。') }
    }
    void read()
    // Another browser or device may have changed the pins.
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [readState, enabled, identity, attempt, accept])
  const setPinned = useCallback(async (project: ProjectItem, pinned: boolean) => {
    const owner = project.ownerProfile, key = projectPinKey(project), startedBy = current.current
    if (!owner) return
    setBusy(rows => new Set(rows).add(key)); setError('')
    const token = ++sequence.current
    try {
      accept(token, startedBy, { pins: await api.setProjectPinned(owner, project.id, pinned) })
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
  return {
    pins: state?.identity === identity ? state.pins : undefined,
    order: state?.identity === identity ? state.order : [],
    error, busy, setPinned, reorder, retry: useCallback(() => setAttempt(value => value + 1), [])
  }
}

const activity = (item: RecentConversation) => item.kind === 'group' ? item.group.updatedAt ?? 0 : item.session.lastActive || item.session.startedAt || 0

/** Only pinned projects get their own sidebar section; other projects' talks stay reachable under 其他对话. */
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
    if (!entry) return { ...group, quickAccess: true }
    const itemKey = (item: RecentConversation) => item.kind === 'group'
      ? `group:${item.group.ownerProfile}:${item.group.roomId}`
      : `session:${item.bot.id}:${item.session.id}`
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
      pinnedProjects.push(applyProjectData(key, group))
    }
    else if (project) other.push(...group.items.map(item => ({ ...item, project })))
    else if (group.key === 'other') other.push(...group.items)
    else if (group.key === 'pending') pending.push(group)
    else nonProjectLeading.push(group)
  }
  const quiet = projects.filter(project => project.ownerProfile && !project.archived && pins.has(projectPinKey(project)) && !present.has(projectPinKey(project)))
    .map(project => applyProjectData(projectPinKey(project), {
      key: JSON.stringify([project.ownerProfile, project.id]),
      label: project.name,
      project,
      quickAccess: true,
      items: [] as RecentConversation[]
    }))
  const allPinned = [...pinnedProjects, ...quiet]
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
  const itemKey = (item: RecentConversation) => item.kind === 'group'
    ? `group:${item.group.ownerProfile}:${item.group.roomId}`
    : `session:${item.bot.id}:${item.session.id}`
  const pinnedItemKeys = new Set<string>()
  for (const group of allPinned) {
    for (const item of group.items) pinnedItemKeys.add(itemKey(item))
  }
  const seenOtherKeys = new Set<string>()
  const uniqueOther = other.filter(item => {
    const key = itemKey(item)
    if (pinnedItemKeys.has(key) || seenOtherKeys.has(key)) return false
    seenOtherKeys.add(key)
    return true
  })
  const rest = uniqueOther.length ? [{ key: 'other', label: '其他对话', items: [...uniqueOther].sort((a, b) => activity(b) - activity(a)) }] : []
  return [...nonProjectLeading, ...allPinned, ...pending, ...rest]
}

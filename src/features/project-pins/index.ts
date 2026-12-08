import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecentConversation, RecentConversationGroup } from '../../app/hooks/useRecentConversations'
import type { ProjectItem } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'

export const projectPinKey = (project: Pick<ProjectItem, 'ownerProfile' | 'id'>) => `${project.ownerProfile ?? ''}:${project.id}`

/** Pinned projects of the whole Hermes machine; Hermes' UI preference store is the only copy. */
export function useProjectPins(api: Pick<HermesDomainApi, 'listPinnedProjects' | 'setProjectPinned'>, { enabled, identity }: { enabled: boolean; identity: number | string }) {
  const [state, setState] = useState<{ identity: number | string; pins: Set<string> }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<Set<string>>(() => new Set())
  const [attempt, setAttempt] = useState(0)
  // A read that started before a newer read or write must not overwrite its result.
  const sequence = useRef(0)
  const current = useRef(identity)
  current.current = identity
  const accept = useCallback((token: number, owner: number | string, pins: Set<string>) => {
    if (token !== sequence.current || owner !== current.current) return
    setState({ identity: owner, pins }); setError('')
  }, [])
  useEffect(() => { setBusy(new Set()); setError('') }, [identity])
  useEffect(() => {
    if (!enabled) return
    const read = async () => {
      const token = ++sequence.current
      try { accept(token, identity, await api.listPinnedProjects()) }
      catch { if (token === sequence.current) setError('项目固定状态暂未读取。') }
    }
    void read()
    // Another browser or device may have changed the pins.
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [api, enabled, identity, attempt, accept])
  const setPinned = useCallback(async (project: ProjectItem, pinned: boolean) => {
    const owner = project.ownerProfile, key = projectPinKey(project), startedBy = current.current
    if (!owner) return
    setBusy(rows => new Set(rows).add(key)); setError('')
    const token = ++sequence.current
    try {
      accept(token, startedBy, await api.setProjectPinned(owner, project.id, pinned))
    } catch (cause) {
      // The receipt may be lost after the write: read the store before reporting.
      const reread = ++sequence.current
      const pins = await api.listPinnedProjects().catch(() => undefined)
      if (pins) accept(reread, startedBy, pins)
      if (startedBy === current.current && (!pins || pins.has(key) !== pinned)) {
        setError(`${pinned ? '固定' : '取消固定'}“${project.name}”未确认完成：${cause instanceof Error ? cause.message : '请稍后重试。'}`)
      }
    } finally {
      if (startedBy === current.current) setBusy(rows => { const next = new Set(rows); next.delete(key); return next })
    }
  }, [api, accept])
  return {
    pins: state?.identity === identity ? state.pins : undefined,
    error, busy, setPinned, retry: useCallback(() => setAttempt(value => value + 1), [])
  }
}

const activity = (item: RecentConversation) => item.kind === 'group' ? item.group.updatedAt ?? 0 : item.session.lastActive || item.session.startedAt || 0

/** Only pinned projects get their own sidebar section; other projects' talks stay reachable under 其他对话. */
export function quickAccessGroups(groups: RecentConversationGroup[], projects: ProjectItem[], pins: Set<string>): RecentConversationGroup[] {
  const leading: RecentConversationGroup[] = [], pending: RecentConversationGroup[] = []
  const other: RecentConversation[] = []
  const present = new Set<string>()
  for (const group of groups) {
    const project = group.project
    if (project && pins.has(projectPinKey(project))) { present.add(projectPinKey(project)); leading.push({ ...group, quickAccess: true }) }
    else if (project) other.push(...group.items.map(item => ({ ...item, project })))
    else if (group.key === 'other') other.push(...group.items)
    else if (group.key === 'pending') pending.push(group)
    else leading.push(group)
  }
  const quiet = projects.filter(project => project.ownerProfile && !project.archived && pins.has(projectPinKey(project)) && !present.has(projectPinKey(project)))
    .map(project => ({ key: JSON.stringify([project.ownerProfile, project.id]), label: project.name, project, quickAccess: true, items: [] as RecentConversation[] }))
  const rest = other.length ? [{ key: 'other', label: '其他对话', items: [...other].sort((a, b) => activity(b) - activity(a)) }] : []
  return [...leading, ...quiet, ...pending, ...rest]
}

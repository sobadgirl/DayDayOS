import { useEffect, useRef, useState } from 'react'
import type { ProjectSession } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'

/** Native project totals shown in the project header. */
export type ProjectSummary = { sessionCount: number; lastActive?: number; totalTokens?: number; totalCostUsd?: number }

export async function readProjectSnapshot(api: Pick<HermesDomainApi, 'getProjectBoard'>, profile: string, projectId: string, sessionLimit = 5000) {
  const board = await api.getProjectBoard(profile, projectId, sessionLimit)
  if (!board) throw new Error('暂时无法读取这个项目的会话。')
  const rows = [...board.lanes.flatMap(lane => lane.sessions), ...board.previewSessions]
  const sessions = [...new Map(rows.map(session => {
    const owner = session.profile || profile
    return [JSON.stringify([owner, session.id]), { ...session, profile: owner }]
  })).values()].sort((a, b) => (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0))
  const summary: ProjectSummary = {
    sessionCount: typeof board.sessionCount === 'number' ? Math.max(board.sessionCount, sessions.length) : sessions.length,
    lastActive: board.lastActive ?? sessions[0]?.lastActive ?? sessions[0]?.startedAt,
    totalTokens: board.totalTokens,
    totalCostUsd: board.totalCostUsd,
  }
  return { sessions, summary }
}

export async function readProjectSessions(api: Pick<HermesDomainApi, 'getProjectBoard'>, profile: string, projectId: string, sessionLimit = 5000) {
  return (await readProjectSnapshot(api, profile, projectId, sessionLimit)).sessions
}

/** Hermes owns project/worktree attribution; the frontend only flattens native lanes. */
export function useProjectSessions(api: Pick<HermesDomainApi, 'getProjectBoard'>, enabled: boolean, profile: string | undefined, projectId: string | undefined, profileSessionCount = 0, options: { identity?: number; connected?: boolean } = {}) {
  const { identity, connected = true } = options
  const key = JSON.stringify([identity, profile, projectId])
  const activeKey = useRef(key)
  activeKey.current = key
  const [state, setState] = useState<{ key: string; sessions: ProjectSession[]; summary?: ProjectSummary; loading: boolean; error: string } | null>(null)
  const [revision, reload] = useState(0)
  const titleVersion = useRef(0)
  useEffect(() => {
    if (!enabled || !connected || !profile || !projectId) return
    let canceled = false, pending = false
    setState(previous => ({ key, sessions: previous?.key === key ? previous.sessions : [], summary: previous?.key === key ? previous.summary : undefined, loading: true, error: '' }))
    const refresh = async () => {
      if (pending) return
      pending = true
      const readVersion = titleVersion.current
      try {
        const { sessions, summary } = await readProjectSnapshot(api, profile, projectId, Math.max(5000, profileSessionCount + 1))
        if (!canceled && readVersion === titleVersion.current) setState({ key, sessions, summary, loading: false, error: '' })
      } catch (cause) {
        if (!canceled && readVersion === titleVersion.current) setState(current => ({ key, sessions: current?.key === key ? current.sessions : [], loading: false, error: cause instanceof Error ? cause.message : String(cause) }))
      } finally { pending = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 10000)
    window.addEventListener('focus', refresh)
    return () => { canceled = true; window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [api, enabled, connected, profile, projectId, profileSessionCount, key, revision])
  const current = enabled && state?.key === key ? state : null
  const updateTitle = (owner: string, id: string, title: string) => {
    if (!enabled || activeKey.current !== key || !current?.sessions.some(session => session.profile === owner && session.id === id)) return
    ++titleVersion.current
    setState(previous => previous?.key === key ? { ...previous, sessions: previous.sessions.map(session => session.profile === owner && session.id === id ? { ...session, title } : session) } : previous)
  }
  return { sessions: current?.sessions ?? [], summary: current?.summary, loading: enabled && connected && (!current || current.loading), error: current?.error ?? '', retry: () => reload(value => value + 1), updateTitle }
}

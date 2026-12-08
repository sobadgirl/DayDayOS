import { useEffect, useRef, useState } from 'react'
import type { ProjectItem, SessionSummary } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import type { ContextReadPhase } from '../../features/session-context/presentation'

type ContextApi = Pick<HermesDomainApi, 'getSessionSummary' | 'getProjectForCwd'>
type Options = { enabled: boolean; connected?: boolean; profile?: string; sessionId?: string; cwd?: string; running?: boolean; identity?: number; refreshRevision?: number; sourceRevision?: string }
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)
type ReadPhase = Exclude<ContextReadPhase, 'offline' | 'disabled'>
type ReadState = { key: string; request: number; phase: ReadPhase; error?: string }

/** Native metadata, isolated from transcript pagination and from file-browser navigation. */
export function useSessionContext(api: ContextApi, { enabled, connected = true, profile, sessionId, cwd, running, identity, refreshRevision, sourceRevision }: Options) {
  const key = JSON.stringify([identity, profile, sessionId])
  const [detail, setDetail] = useState<ReadState & { session?: SessionSummary }>()
  const [project, setProject] = useState<ReadState & { value?: ProjectItem | null }>()
  const [revision, reload] = useState(0)
  const controller = useRef<{ key: string; request: number; abort: AbortController } | null>(null)
  const sequence = useRef(0)
  useEffect(() => {
    if (!enabled || !connected || !profile || !sessionId) return
    const abort = new AbortController()
    const request = ++sequence.current
    controller.current = { key, request, abort }
    // Preserve previously read metadata while refreshing this same row.
    setDetail(current => ({ key, request, phase: 'pending', session: current?.key === key ? current.session : undefined }))
    void (async () => {
      const session = await api.getSessionSummary(profile, sessionId, abort.signal)
      if (!abort.signal.aborted) setDetail({ key, request, phase: 'ready', session })
    })().catch(error => { if (!abort.signal.aborted) setDetail(current => ({ key, request, phase: 'error', session: current?.key === key ? current.session : undefined, error: messageOf(error) })) })
    return () => {
      abort.abort()
      if (controller.current?.request === request) controller.current = null
      setDetail(current => current?.key === key && current.request === request && current.phase === 'pending' ? { ...current, phase: 'idle' } : current)
    }
  }, [api, enabled, connected, key, profile, sessionId, running, revision, refreshRevision, sourceRevision])
  const session = enabled && detail?.key === key ? detail.session : undefined
  const resolvedCwd = cwd ?? session?.cwd ?? undefined
  const projectKey = JSON.stringify([identity, profile, resolvedCwd])
  useEffect(() => {
    if (!enabled || !connected || !profile || !resolvedCwd) return
    let canceled = false
    const request = ++sequence.current
    setProject(current => ({ key: projectKey, request, phase: 'pending', value: current?.key === projectKey ? current.value : undefined }))
    void (async () => {
      const value = await api.getProjectForCwd(profile, resolvedCwd)
      if (!canceled) setProject({ key: projectKey, request, phase: 'ready', value })
    })().catch(error => { if (!canceled) setProject(current => ({ key: projectKey, request, phase: 'error', value: current?.key === projectKey ? current.value : undefined, error: messageOf(error) })) })
    return () => {
      canceled = true
      setProject(current => current?.key === projectKey && current.request === request && current.phase === 'pending' ? { ...current, phase: 'idle' } : current)
    }
  }, [api, enabled, connected, profile, resolvedCwd, projectKey, revision, refreshRevision])
  const activeProject = enabled && project?.key === projectKey ? project : undefined
  const phase: ContextReadPhase = !enabled ? 'disabled' : !connected ? 'offline' : detail?.key === key ? detail.phase : 'idle'
  const projectPhase: ContextReadPhase = !enabled ? 'disabled' : !connected ? 'offline' : activeProject?.phase ?? 'idle'
  const cancelSummary = () => {
    if (controller.current?.key === key) { controller.current.abort.abort(); controller.current = null }
  }
  return {
    session, cwd: resolvedCwd, project: activeProject?.value,
    phase, projectPhase,
    loading: Boolean(enabled && sessionId && phase === 'pending' && !session),
    error: enabled && detail?.key === key ? detail.error : undefined,
    projectLoading: Boolean(enabled && resolvedCwd && projectPhase === 'pending' && activeProject?.value === undefined), projectError: activeProject?.error,
    retry: () => reload(value => value + 1),
    updateMetadata: (patch: Pick<SessionSummary, 'archived'>) => {
      cancelSummary()
      setDetail(current => current?.key === key ? { ...current, phase: current.phase === 'pending' ? 'idle' : current.phase, session: current.session ? { ...current.session, ...patch } : undefined } : current)
    },
    updateTitle: (title: string) => {
      cancelSummary()
      setDetail(current => current?.key === key ? { ...current, phase: current.phase === 'pending' ? 'idle' : current.phase, session: current.session ? { ...current.session, title } : undefined } : current)
    }
  }
}

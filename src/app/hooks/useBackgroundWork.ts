import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { GatewayEvent } from '@hermes/shared'
import type { BackgroundProcess, LiveWorkRosterEntry } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import { isSessionGoneError } from '../../services/gateway/session-errors'
import type { HermesLiteGateway } from '../../services/gateway/client'
import { SessionGoal, type GoalView, type SendGoal } from '../../features/chat-composer/session-goal'
import { conversationKey, type ConversationThread } from './useConversations'

const BACKGROUND_POLL_MS = 5_000
const ROSTER_POLL_MS = 10_000
const OUTPUT_PROBE_COOLDOWN_MS = 5_000
const OUTPUT_TAIL_MAX_CHARS = 4_000

export type BackgroundSessionState = {
  goalControl?: GoalView
  processes: BackgroundProcess[]
  killingIds: string[]
  error: string
}

export type BackgroundWorkSnapshot = {
  sessions: Record<string, BackgroundSessionState>
  roster: Record<string, LiveWorkRosterEntry>
}

export type ChatBackgroundWork = {
  goalControl?: GoalView
  processes: BackgroundProcess[]
  /** Display-only count from `subagent.roster` while live `process.list` rows have not arrived yet. */
  placeholderBackgroundCount?: number
  subagents: LiveWorkRosterEntry['tasks']
  killingIds: string[]
  error: string
  onStop: (processId: string) => Promise<void>
  onDismiss: (processId: string) => void
}

type BackgroundApi = Pick<HermesDomainApi, 'listProcesses' | 'killProcess' | 'liveWorkRoster'>
type BackgroundGateway = Pick<HermesLiteGateway, 'onEvent' | 'onState'> & Partial<Pick<HermesLiteGateway, 'request'>>
type Binding = { profile: string; storedId: string; runtimeId: string }

const EMPTY_STATE: BackgroundSessionState = { processes: [], killingIds: [], error: '' }
const EMPTY_SNAPSHOT: BackgroundWorkSnapshot = { sessions: {}, roster: {} }

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function isMissingMethodError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false
  const record = cause as { code?: unknown; message?: unknown }
  if (record.code === -32601) return true
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : ''
  return msg.includes('method not found') || msg.includes('unknown method')
}

function looksLikeBackgroundTerminalResult(payload: Record<string, unknown>): boolean {
  if (payload.name !== 'terminal') return false
  const text = typeof payload.result_text === 'string'
    ? payload.result_text
    : typeof payload.result === 'string'
      ? payload.result
      : payload.result && typeof payload.result === 'object'
        ? JSON.stringify(payload.result)
        : typeof payload.summary === 'string'
          ? payload.summary
          : ''
  return text.includes('Background process started') || /\bproc_[a-zA-Z0-9_-]+/.test(text)
}

function sameProcess(a: BackgroundProcess, b: BackgroundProcess): boolean {
  return a.id === b.id
    && a.status === b.status
    && a.command === b.command
    && a.exitCode === b.exitCode
    && a.outputTail === b.outputTail
    && a.pid === b.pid
    && a.uptimeSeconds === b.uptimeSeconds
}

function sameRosterEntry(a: LiveWorkRosterEntry | undefined, b: LiveWorkRosterEntry): boolean {
  if (!a) return false
  if (a.sessionId !== b.sessionId || a.subagents !== b.subagents || a.background !== b.background) return false
  if (a.tasks.length !== b.tasks.length) return false
  return a.tasks.every((task, index) => {
    const other = b.tasks[index]
    return other !== undefined
      && task.subagentId === other.subagentId
      && task.goal === other.goal
      && task.status === other.status
      && task.startedAt === other.startedAt
  })
}

function reconcileProcesses(
  previous: BackgroundProcess[],
  incoming: BackgroundProcess[],
  dismissed: Set<string>,
): { items: BackgroundProcess[]; changed: boolean } {
  const presentIds = new Set(incoming.map(item => item.id))
  for (const id of [...dismissed]) {
    if (!presentIds.has(id)) dismissed.delete(id)
  }
  const fresh = new Map(
    incoming.filter(item => item.id && !dismissed.has(item.id)).map(item => [item.id, item]),
  )
  const next: BackgroundProcess[] = []
  let changed = false
  for (const old of previous) {
    const updated = fresh.get(old.id)
    if (!updated) { changed = true; continue }
    fresh.delete(old.id)
    const merged: BackgroundProcess = updated.outputTail || !old.outputTail
      ? updated
      : { ...updated, outputTail: old.outputTail }
    if (sameProcess(old, merged)) {
      next.push(old)
    } else {
      next.push(merged)
      changed = true
    }
  }
  for (const added of fresh.values()) {
    next.push(added)
    changed = true
  }
  if (!changed && next.length === previous.length) return { items: previous, changed: false }
  return { items: next, changed: true }
}

/**
 * In-memory projection of Hermes background processes (`process.list` / `process.kill`)
 * and app-wide live work roster (`subagent.roster`), scoped by profile + session identity.
 */
export class BackgroundWorkController {
  private snapshot: BackgroundWorkSnapshot = EMPTY_SNAPSHOT
  private readonly listeners = new Set<() => void>()
  private readonly bindings = new Map<string, Binding>()
  private readonly runtimeRoutes = new Map<string, Set<string>>()
  private readonly dismissedByKey = new Map<string, Set<string>>()
  private readonly seqIssued = new Map<string, number>()
  private readonly seqApplied = new Map<string, number>()
  private readonly goneByRuntime = new Set<string>()
  private readonly outputProbeAt = new Map<string, number>()
  private readonly terminalRanInTurn = new Set<string>()
  private readonly rosterInFlight = new Set<string>()
  private readonly rosterUnsupported = new Set<string>()
  private processUnsupported = false
  private epoch = 0
  private cleanup?: () => void

  private readonly goals = new Map<string, SessionGoal>()

  constructor(private readonly api: BackgroundApi, private readonly gateway: BackgroundGateway, private readonly send?: SendGoal) {}

  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }

  private updateSession(key: string, patch: Partial<BackgroundSessionState>) {
    const prev = this.snapshot.sessions[key] ?? EMPTY_STATE
    const next: BackgroundSessionState = { ...prev, ...patch }
    if (next.processes.length === 0 && next.killingIds.length === 0 && !next.error && !next.goalControl) {
      if (!(key in this.snapshot.sessions)) return
      const sessions = { ...this.snapshot.sessions }
      delete sessions[key]
      this.snapshot = { ...this.snapshot, sessions }
    } else {
      this.snapshot = { ...this.snapshot, sessions: { ...this.snapshot.sessions, [key]: next } }
    }
    this.emit()
  }

  start = () => {
    if (this.cleanup) return this.cleanup
    const offEvent = this.gateway.onEvent(this.handleEvent)
    const offState = this.gateway.onState(state => {
      if (state === 'closed' || state === 'error') this.reset()
    })
    this.cleanup = () => { offEvent(); offState(); this.cleanup = undefined }
    return this.cleanup
  }

  reset = () => {
    ++this.epoch
    for (const control of this.goals.values()) control.unbind()
    this.goals.clear()
    this.bindings.clear()
    this.runtimeRoutes.clear()
    this.dismissedByKey.clear()
    this.seqIssued.clear()
    this.seqApplied.clear()
    this.goneByRuntime.clear()
    this.outputProbeAt.clear()
    this.terminalRanInTurn.clear()
    this.rosterInFlight.clear()
    this.rosterUnsupported.clear()
    this.processUnsupported = false
    if (Object.keys(this.snapshot.sessions).length || Object.keys(this.snapshot.roster).length) {
      this.snapshot = EMPTY_SNAPSHOT
      this.emit()
    }
  }

  private resolveEventKey(event: GatewayEvent): string | undefined {
    const sessionId = event.session_id
    if (!sessionId) return undefined
    if (event.profile) {
      const directKey = conversationKey(event.profile, sessionId)
      if (this.bindings.has(directKey)) return directKey
      const candidates = this.runtimeRoutes.get(sessionId)
      if (candidates?.has(directKey)) return directKey
      for (const key of candidates ?? []) {
        if (this.bindings.get(key)?.profile === event.profile) return key
      }
      return undefined
    }
    const candidates = this.runtimeRoutes.get(sessionId)
    if (candidates?.size === 1) return [...candidates][0]
    return undefined
  }

  syncThreads = (threads: Record<string, ConversationThread>) => {
    const newlyBound: Binding[] = []
    const activeKeys = new Set<string>()
    this.runtimeRoutes.clear()
    for (const [key, thread] of Object.entries(threads)) {
      if (!thread.profile || !thread.storedId || !thread.runtimeSessionId || !thread.ready) continue
      activeKeys.add(key)
      const prev = this.bindings.get(key)
      const binding: Binding = { profile: thread.profile, storedId: thread.storedId, runtimeId: thread.runtimeSessionId }
      this.bindings.set(key, binding)
      const addRoute = (id: string) => {
        const set = this.runtimeRoutes.get(id) ?? new Set<string>()
        set.add(key)
        this.runtimeRoutes.set(id, set)
      }
      addRoute(binding.runtimeId)
      addRoute(binding.storedId)
      if (!prev || prev.runtimeId !== binding.runtimeId) {
        if (prev?.runtimeId && prev.runtimeId !== binding.runtimeId) this.goneByRuntime.delete(prev.runtimeId)
        newlyBound.push(binding)
        if (this.gateway.request && this.send) {
          this.goals.get(key)?.unbind()
          const control = new SessionGoal(binding, this.gateway.request.bind(this.gateway), this.send,
            goalControl => this.updateSession(key, { goalControl }))
          this.goals.set(key, control)
          void control.refresh()
        }
      }
      this.goals.get(key)?.setRunning(thread.running)
    }
    for (const key of [...this.bindings.keys()]) {
      if (!activeKeys.has(key)) {
        this.goals.get(key)?.unbind()
        this.goals.delete(key)
        this.bindings.delete(key)
      }
    }
    for (const binding of newlyBound) {
      void this.refreshProcesses(binding.profile, binding.storedId, binding.runtimeId)
    }
  }

  refreshGoal = async (profile: string, runtimeId: string) => {
    for (const control of this.goals.values()) {
      if (control.owner.profile === profile && control.owner.runtimeId === runtimeId) await control.refresh()
    }
  }

  hasRunning = (key: string): boolean => {
    const session = this.snapshot.sessions[key]
    if (session?.processes.some(item => item.status === 'running')) return true
    const entry = this.snapshot.roster[key]
    return Boolean(entry && (entry.background > 0 || entry.subagents > 0))
  }

  hasRunningProcess = (key: string): boolean => {
    return Boolean(this.snapshot.sessions[key]?.processes.some(item => item.status === 'running'))
  }

  refreshProcesses = async (profile: string, storedId: string, runtimeId: string): Promise<void> => {
    if (!profile || !storedId || !runtimeId || this.processUnsupported || this.goneByRuntime.has(runtimeId)) return
    const key = conversationKey(profile, storedId)
    const binding = this.bindings.get(key)
    if (binding && binding.runtimeId !== runtimeId) return
    const epoch = this.epoch
    const seq = (this.seqIssued.get(key) ?? 0) + 1
    this.seqIssued.set(key, seq)
    try {
      const result = await this.api.listProcesses(profile, runtimeId)
      if (epoch !== this.epoch) return
      const currentBinding = this.bindings.get(key)
      if (currentBinding && currentBinding.runtimeId !== runtimeId) return
      if (seq <= (this.seqApplied.get(key) ?? 0)) return
      this.seqApplied.set(key, seq)
      const dismissed = this.dismissedByKey.get(key) ?? new Set<string>()
      const prev = this.snapshot.sessions[key]?.processes ?? []
      const { items, changed } = reconcileProcesses(prev, result, dismissed)
      if (dismissed.size === 0) this.dismissedByKey.delete(key)
      else this.dismissedByKey.set(key, dismissed)
      if (changed) {
        this.updateSession(key, { processes: items })
      }
    } catch (cause) {
      if (epoch !== this.epoch) return
      if (isMissingMethodError(cause)) {
        this.processUnsupported = true
        return
      }
      if (isSessionGoneError(cause) && seq > (this.seqApplied.get(key) ?? 0)) {
        this.seqApplied.set(key, seq)
        this.goneByRuntime.add(runtimeId)
      }
    }
  }

  stopProcess = async (profile: string, storedId: string, runtimeId: string | undefined, processId: string): Promise<void> => {
    if (!profile || !storedId || !processId) return
    const key = conversationKey(profile, storedId)
    const current = this.snapshot.sessions[key] ?? EMPTY_STATE
    if (current.killingIds.includes(processId)) return
    if (!runtimeId || this.goneByRuntime.has(runtimeId)) {
      this.dismissProcess(profile, storedId, processId)
      return
    }
    const epoch = this.epoch
    this.updateSession(key, { killingIds: [...current.killingIds, processId], error: '' })
    try {
      const result = await this.api.killProcess(profile, runtimeId, processId)
      if (epoch !== this.epoch) return
      if (result.status === 'killed' || result.status === 'already_exited' || result.status === 'not_found') {
        this.dismissProcess(profile, storedId, processId)
        if (result.status !== 'killed') {
          void this.refreshProcesses(profile, storedId, runtimeId)
        }
        return
      }
      this.updateSession(key, {
        killingIds: (this.snapshot.sessions[key]?.killingIds ?? []).filter(id => id !== processId),
        error: result.error ? `无法停止后台任务：${result.error}` : '无法停止后台任务，请稍后重试。',
      })
    } catch (cause) {
      if (epoch !== this.epoch) return
      if (isSessionGoneError(cause)) {
        this.goneByRuntime.add(runtimeId)
        this.dismissProcess(profile, storedId, processId)
        return
      }
      this.updateSession(key, {
        killingIds: (this.snapshot.sessions[key]?.killingIds ?? []).filter(id => id !== processId),
        error: `无法停止后台任务：${errorText(cause)}`,
      })
    }
  }

  dismissProcess = (profile: string, storedId: string, processId: string) => {
    if (!profile || !storedId || !processId) return
    const key = conversationKey(profile, storedId)
    const dismissed = this.dismissedByKey.get(key) ?? new Set<string>()
    dismissed.add(processId)
    this.dismissedByKey.set(key, dismissed)
    const current = this.snapshot.sessions[key] ?? EMPTY_STATE
    const remaining = current.processes.filter(item => item.id !== processId)
    const killingIds = current.killingIds.filter(id => id !== processId)
    this.updateSession(key, { processes: remaining, killingIds, error: '' })
  }

  refreshRoster = async (profiles: string[]): Promise<void> => {
    const unique = [...new Set(profiles.filter(Boolean))]
    const epoch = this.epoch
    await Promise.all(unique.map(async profile => {
      if (this.rosterInFlight.has(profile) || this.rosterUnsupported.has(profile)) return
      this.rosterInFlight.add(profile)
      try {
        const entries = await this.api.liveWorkRoster(profile)
        if (epoch !== this.epoch) return
        const prefix = `${profile}:`
        const nextRoster: Record<string, LiveWorkRosterEntry> = {}
        let changed = false
        for (const [key, value] of Object.entries(this.snapshot.roster)) {
          if (!key.startsWith(prefix)) nextRoster[key] = value
        }
        const incomingKeys = new Set<string>()
        const toProbe: Binding[] = []
        for (const entry of entries) {
          if (!entry.sessionId || (entry.background <= 0 && entry.subagents <= 0)) continue
          const key = conversationKey(profile, entry.sessionId)
          incomingKeys.add(key)
          nextRoster[key] = entry
          if (!sameRosterEntry(this.snapshot.roster[key], entry)) changed = true
          if (entry.background > 0 && !this.hasRunningProcess(key)) {
            const binding = this.bindings.get(key)
            if (binding) toProbe.push(binding)
          }
        }
        for (const key of Object.keys(this.snapshot.roster)) {
          if (key.startsWith(prefix) && !incomingKeys.has(key)) changed = true
        }
        if (changed) {
          this.snapshot = { ...this.snapshot, roster: nextRoster }
          this.emit()
        }
        for (const binding of toProbe) {
          void this.refreshProcesses(binding.profile, binding.storedId, binding.runtimeId)
        }
      } catch (cause) {
        if (epoch !== this.epoch) return
        if (isMissingMethodError(cause)) this.rosterUnsupported.add(profile)
      } finally {
        this.rosterInFlight.delete(profile)
      }
    }))
  }

  private handleEvent = (event: GatewayEvent) => {
    const payload = (event.payload ?? {}) as Record<string, unknown>
    if (
      event.type === 'subagent.start'
      || event.type === 'subagent.spawn_requested'
      || event.type === 'subagent.complete'
      || event.type === 'subagent.progress'
    ) {
      const profile = event.profile ?? (this.resolveEventKey(event) ? this.bindings.get(this.resolveEventKey(event)!)?.profile : undefined)
      if (profile) void this.refreshRoster([profile])
      return
    }
    const key = this.resolveEventKey(event)
    if (!key) return
    const binding = this.bindings.get(key)
    if (!binding) return
    if (event.type === 'session.control.update') {
      // Replay and legacy stored-id events are hints. Read the bound runtime
      // instead of publishing a snapshot from a possibly older connection.
      if (event.replayed || event.session_id !== binding.runtimeId) void this.goals.get(key)?.refresh()
      else this.goals.get(key)?.update(payload)
      return
    }
    if (event.type === 'status.update' && payload.kind === 'goal') {
      void this.goals.get(key)?.refresh()
      return
    }
    if (event.type === 'agent.terminal.output') {
      const processId = typeof payload.process_id === 'string' ? payload.process_id : ''
      const chunk = typeof payload.chunk === 'string' ? payload.chunk : ''
      if (!processId) return
      const current = this.snapshot.sessions[key]
      const existing = current?.processes.find(item => item.id === processId)
      if (existing) {
        if (!chunk) return
        const combined = ((existing.outputTail ?? '') + chunk).slice(-OUTPUT_TAIL_MAX_CHARS)
        if (combined === existing.outputTail) return
        const updated = current!.processes.map(item => item.id === processId ? { ...item, outputTail: combined } : item)
        this.updateSession(key, { processes: updated })
        return
      }
      if (this.dismissedByKey.get(key)?.has(processId)) return
      const probeKey = `${key}\0${processId}`
      const now = Date.now()
      const last = this.outputProbeAt.get(probeKey) ?? -Infinity
      if (now - last < OUTPUT_PROBE_COOLDOWN_MS) return
      this.outputProbeAt.set(probeKey, now)
      void this.refreshProcesses(binding.profile, binding.storedId, binding.runtimeId)
      return
    }
    if (event.type === 'terminal.close') {
      void this.refreshProcesses(binding.profile, binding.storedId, binding.runtimeId)
      return
    }
    if (event.type === 'tool.complete') {
      if (payload.name === 'terminal') {
        this.terminalRanInTurn.add(key)
        if (looksLikeBackgroundTerminalResult(payload)) {
          void this.refreshProcesses(binding.profile, binding.storedId, binding.runtimeId)
        }
      }
      return
    }
    if (event.type === 'message.complete') {
      const ranTerminal = this.terminalRanInTurn.delete(key)
      if (ranTerminal || this.hasRunning(key)) {
        void this.refreshProcesses(binding.profile, binding.storedId, binding.runtimeId)
        void this.refreshRoster([binding.profile])
      }
    }
  }
}

export function useBackgroundWork(api: BackgroundApi, gateway: BackgroundGateway, send?: SendGoal) {
  const controller = useMemo(() => new BackgroundWorkController(api, gateway, send), [api, gateway, send])
  useEffect(() => controller.start(), [controller])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)

  const runningKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const [key, session] of Object.entries(snapshot.sessions)) {
      if (session.processes.some(item => item.status === 'running')) keys.add(key)
    }
    for (const [key, entry] of Object.entries(snapshot.roster)) {
      if (entry.background > 0 || entry.subagents > 0) keys.add(key)
    }
    return [...keys]
  }, [snapshot])

  const getForSession = useCallback(
    (profile?: string, storedId?: string, runtimeId?: string): ChatBackgroundWork | undefined => {
      if (!profile || !storedId) return undefined
      const key = conversationKey(profile, storedId)
      const session = snapshot.sessions[key]
      const rosterEntry = snapshot.roster[key]
      const processes = session?.processes ?? []
      const hasRunningRow = processes.some(item => item.status === 'running')
      const placeholderBackgroundCount = !hasRunningRow && (rosterEntry?.background ?? 0) > 0 ? rosterEntry!.background : 0
      const subagents = rosterEntry?.tasks ?? []
      const error = session?.error ?? ''
      const control = session?.goalControl
      const goalControl = control && control.owner.profile === profile && control.owner.storedId === storedId
        && control.owner.runtimeId === runtimeId ? control : undefined
      if (!processes.length && !placeholderBackgroundCount && !subagents.length && !error && !goalControl) return undefined
      return {
        processes,
        placeholderBackgroundCount,
        goalControl,
        subagents,
        killingIds: session?.killingIds ?? [],
        error,
        onStop: (processId: string) => controller.stopProcess(profile, storedId, runtimeId, processId),
        onDismiss: (processId: string) => controller.dismissProcess(profile, storedId, processId),
      }
    },
    [controller, snapshot],
  )

  const hasRunning = useCallback(
    (key: string): boolean => {
      const session = snapshot.sessions[key]
      if (session?.processes.some(item => item.status === 'running')) return true
      const entry = snapshot.roster[key]
      return Boolean(entry && (entry.background > 0 || entry.subagents > 0))
    },
    [snapshot],
  )

  const hasRunningProcess = useCallback(
    (key: string): boolean => Boolean(snapshot.sessions[key]?.processes.some(item => item.status === 'running')),
    [snapshot],
  )

  return {
    snapshot,
    runningKeys,
    syncThreads: controller.syncThreads,
    reset: controller.reset,
    refreshGoal: controller.refreshGoal,
    refreshProcesses: controller.refreshProcesses,
    refreshRoster: controller.refreshRoster,
    getForSession,
    hasRunning,
    hasRunningProcess,
  }
}

/** Keeps the active chat's `process.list` synced (5s safety poll only while a process runs) and polls `subagent.roster` every 10s while visible. */
export function useBackgroundWorkPolling(
  work: Pick<ReturnType<typeof useBackgroundWork>, 'refreshProcesses' | 'refreshRoster' | 'hasRunningProcess'>,
  options: {
    connected: boolean
    activeSession?: { profile: string; storedId: string; runtimeId?: string }
    rosterProfiles: string[]
  },
) {
  const activeProfile = options.activeSession?.profile ?? ''
  const activeStoredId = options.activeSession?.storedId ?? ''
  const activeRuntimeId = options.activeSession?.runtimeId ?? ''
  const activeKey = activeProfile && activeStoredId ? conversationKey(activeProfile, activeStoredId) : ''
  const runningActiveProcess = activeKey ? work.hasRunningProcess(activeKey) : false

  useEffect(() => {
    if (!options.connected || !activeProfile || !activeStoredId || !activeRuntimeId) return
    const sync = () => {
      if (document.visibilityState === 'visible') {
        void work.refreshProcesses(activeProfile, activeStoredId, activeRuntimeId)
      }
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    const timer = runningActiveProcess ? window.setInterval(sync, BACKGROUND_POLL_MS) : undefined
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [work.refreshProcesses, options.connected, activeProfile, activeStoredId, activeRuntimeId, runningActiveProcess])

  const rosterKey = useMemo(
    () => [...new Set(options.rosterProfiles.filter(Boolean))].sort().join('\0'),
    [options.rosterProfiles],
  )
  const rosterRef = useRef<string[]>([])
  rosterRef.current = rosterKey ? rosterKey.split('\0') : []

  useEffect(() => {
    if (!options.connected || !rosterKey) return
    const poll = () => {
      if (document.visibilityState === 'visible') {
        void work.refreshRoster(rosterRef.current)
      }
    }
    poll()
    window.addEventListener('focus', poll)
    document.addEventListener('visibilitychange', poll)
    const timer = window.setInterval(poll, ROSTER_POLL_MS)
    return () => {
      window.removeEventListener('focus', poll)
      document.removeEventListener('visibilitychange', poll)
      window.clearInterval(timer)
    }
  }, [work.refreshRoster, options.connected, rosterKey])
}

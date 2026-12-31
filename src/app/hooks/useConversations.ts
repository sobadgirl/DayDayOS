import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { GatewayEvent } from '@hermes/shared'
import { hasMessageContent, reasoningText } from '../../features/chat-messages/native-transcript'
import type { ChatHistoryPage, ChatToolCall, ChatMessage, QueuedPrompt, SessionResumeState, SessionPendingPrompt, SessionSubmitResult } from '../../domain/types'
import type { CorrectionResult, CorrectionVerb } from '../../features/chat-composer/session-controls'
import { queuedPrompts, type HermesDomainApi } from '../../services/gateway/domain-api'
import { isSessionGoneError } from '../../services/gateway/session-errors'
import type { HermesLiteGateway } from '../../services/gateway/client'

export const conversationKey = (profile: string, id: string) => `${profile}:${id}`
type SubmitOptions = { goalResume?: string; apiText?: string; attachments?: { path: string; mime: string }[]; queued?: boolean }
export type ConversationThread = {
  messages: ChatMessage[]
  loading: boolean
  ready: boolean
  running: boolean
  error: string
  cwd?: string
  runtimeSessionId?: string
  executionGeneration?: number
  profile?: string
  storedId?: string
  pendingPrompts?: SessionPendingPrompt[]
  queued?: boolean
  queue?: QueuedPrompt[]
  hasOlder?: boolean
  loadingOlder?: boolean
  olderError?: string
}
type ConversationApi = Partial<Pick<HermesDomainApi, 'historyPage'>> & Pick<HermesDomainApi, 'resumeSession' | 'createSession' | 'interrupt' | 'history'> & Partial<Pick<HermesDomainApi, 'stopProcesses' | 'correct' | 'cancelQueued' | 'steerQueued' | 'replaceQueued'>> & { submit(profile: string, sessionId: string, text: string, options?: SubmitOptions): Promise<SessionSubmitResult | void> }
type ConversationGateway = Pick<HermesLiteGateway, 'onEvent' | 'onState'>
type Metadata = {
  profile: string
  storedId: string
  runtimeId?: string
  version: number
  hydration?: GatewayEvent[]
  turnId?: string
  segments: Map<string, string>
  lastSeq?: number
  replayEpoch?: string
  nextOffset?: number
  latestRowIds?: number[]
  olderBeforeId?: string
  pageVersion?: number
}
const blank = (): ConversationThread => ({ messages: [], loading: false, ready: false, running: false, error: '' })
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)
const relevant = new Set(['btw.complete', 'background.complete', 'message.start', 'message.delta', 'message.interim', 'message.complete', 'error', 'session.info', 'session.replay_gap', 'reasoning.delta', 'reasoning.available', 'tool.start', 'tool.complete', 'tool.progress'])
const now = () => new Date().toISOString()
const unknownExecution = 'Hermes 已接收请求，但执行结果不明。请先在 Hermes 官方客户端核实或处理该请求，避免重复发送。'
let messageCounter = 0
/** A user row without its image references, which differ between the local echo and the stored row. */
const plainUserText = (text: string) => text.replace(/^@image:.*$/gm, '').replace(/^\[Image attached(?: at)?:[^\n]*\]$/gm, '').replace(/^\[screenshot\]$/gm, '').trim()
const message = (role: ChatMessage['role'], text: string, streaming = false): ChatMessage => ({ id: `live-${++messageCounter}`, role, text, streaming, createdAt: now() })

/** In-memory projection of native Hermes sessions. It never persists transcripts or navigation. */
export class ConversationController {
  private threads: Record<string, ConversationThread> = {}
  private readonly listeners = new Set<() => void>()
  private readonly metadata = new Map<string, Metadata>()
  private readonly aliases = new Map<string, string>()
  private readonly pending = new Map<string, Promise<void>>()
  private readonly forgotten = new Map<string, Set<string>>()
  private orphanEvents: GatewayEvent[] = []
  private epoch = 0
  private cleanup?: () => void
  onChanged: (profile: string) => void | Promise<void>

  constructor(private readonly api: ConversationApi, private readonly gateway: ConversationGateway, onChanged: (profile: string) => void | Promise<void> = () => {}) {
    this.onChanged = onChanged
    this.stop = this.stop.bind(this)
  }
  getSnapshot = () => this.threads
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(key: string, update: Partial<ConversationThread>) {
    if (!this.metadata.has(key)) return
    this.threads = { ...this.threads, [key]: { ...(this.threads[key] ?? blank()), ...update } }
    for (const listener of this.listeners) listener()
  }
  private changed(profile: string) { void Promise.resolve().then(() => this.onChanged(profile)).catch(() => undefined) }
  private meta(profile: string, id: string) {
    if (this.isForgotten(profile, id)) throw new Error('这个会话已删除，请选择其他会话。')
    const key = conversationKey(profile, id)
    let meta = this.metadata.get(key)
    if (!meta) {
      meta = { profile, storedId: id, version: 0, segments: new Map() }
      this.metadata.set(key, meta)
      this.aliases.set(conversationKey(profile, id), key)
    }
    return { key, meta }
  }
  private bind(key: string, meta: Metadata, runtimeId: string, storedId?: string) {
    meta.runtimeId = runtimeId
    this.aliases.set(conversationKey(meta.profile, runtimeId), key)
    if (storedId) this.aliases.set(conversationKey(meta.profile, storedId), key)
    const retained: GatewayEvent[] = []
    for (const event of this.orphanEvents) {
      if (this.eventKey(event) === key) (meta.hydration ??= []).push(event)
      else retained.push(event)
    }
    this.orphanEvents = retained
  }
  start = () => {
    if (this.cleanup) return this.cleanup
    const offEvent = this.gateway.onEvent(this.receive)
    const offState = this.gateway.onState(state => {
      if (state === 'closed' || state === 'error') {
        ++this.epoch
        this.pending.clear(); this.orphanEvents = []; this.aliases.clear()
        for (const [key, meta] of this.metadata) {
          meta.runtimeId = undefined; meta.hydration = undefined; meta.lastSeq = undefined
          this.aliases.set(conversationKey(meta.profile, meta.storedId), key)
          this.publish(key, { ready: false, loading: false, running: false, runtimeSessionId: undefined, error: '连接已断开，请重新连接后恢复会话。', messages: (this.threads[key]?.messages ?? []).map(item => ({ ...item, streaming: false })) })
        }
      }
    })
    this.cleanup = () => { offEvent(); offState(); this.cleanup = undefined }
    return this.cleanup
  }
  reset = () => {
    ++this.epoch; this.pending.clear(); this.metadata.clear(); this.aliases.clear(); this.forgotten.clear(); this.orphanEvents = []
    this.threads = {}
    for (const listener of this.listeners) listener()
  }
  private isForgotten(profile: string, id: string) { return this.forgotten.get(profile)?.has(id) ?? false }
  private owns(key: string, meta: Metadata) { return this.metadata.get(key) === meta }
  private bindSubmittedUserRow(key: string, optimisticId: string, userRowId?: number | null) {
    if (typeof userRowId !== 'number' || !Number.isSafeInteger(userRowId) || userRowId <= 0) return
    const thread = this.threads[key]
    const index = thread?.messages.findIndex(item => item.id === optimisticId && item.role === 'user') ?? -1
    if (!thread || index < 0) return
    const durable = thread.messages.some(item => item.rowId === userRowId)
    this.publish(key, { messages: durable
      ? thread.messages.filter(item => item.id !== optimisticId)
      : thread.messages.map(item => item.id === optimisticId ? { ...item, id: `history-${userRowId}`, rowId: userRowId } : item) })
  }
  private forgottenEvent(event: GatewayEvent) {
    if (!event.session_id) return false
    // An unscoped event for a retired ID must not be reassigned to the one
    // remaining profile that happens to use the same ID.
    return event.profile ? this.isForgotten(event.profile, event.session_id) : [...this.forgotten.values()].some(ids => ids.has(event.session_id!))
  }
  /** Remove only this owner's acknowledged deleted lineage, including cached aliases. */
  forget = (profile: string, ids: string[]): void => {
    const retired = this.forgotten.get(profile) ?? new Set<string>()
    for (const id of ids) if (id) retired.add(id)
    if (!retired.size) return
    this.forgotten.set(profile, retired)
    const keys = new Set<string>()
    let grew = true
    while (grew) {
      grew = false
      for (const [key, meta] of this.metadata) {
        if (meta.profile !== profile || keys.has(key)) continue
        if (!retired.has(meta.storedId) && !(meta.runtimeId && retired.has(meta.runtimeId)) && ![...retired].some(id => this.aliases.get(conversationKey(profile, id)) === key)) continue
        keys.add(key); retired.add(meta.storedId)
        if (meta.runtimeId) retired.add(meta.runtimeId)
        for (const [alias, target] of this.aliases) if (target === key && alias.startsWith(`${profile}:`)) retired.add(alias.slice(profile.length + 1))
        grew = true
      }
    }
    for (const key of keys) { this.metadata.delete(key); this.pending.delete(key) }
    for (const [alias, target] of this.aliases) if (keys.has(target) || [...retired].some(id => alias === conversationKey(profile, id))) this.aliases.delete(alias)
    this.orphanEvents = this.orphanEvents.filter(event => !this.forgottenEvent(event))
    const next = { ...this.threads }
    for (const key of keys) delete next[key]
    this.threads = next
    for (const listener of this.listeners) listener()
  }
  private eventKey(event: GatewayEvent): string | undefined {
    if (!event.session_id) return
    if (event.profile) return this.aliases.get(conversationKey(event.profile, event.session_id))
    const matches = [...this.metadata.entries()].filter(([, meta]) => meta.runtimeId === event.session_id || meta.storedId === event.session_id)
    return matches.length === 1 ? matches[0][0] : undefined
  }
  receive = (event: GatewayEvent) => {
    if (!relevant.has(event.type) || !event.session_id || this.forgottenEvent(event)) return
    const key = this.eventKey(event)
    if (!key) {
      this.orphanEvents.push(event)
      if (this.orphanEvents.length > 1500) this.orphanEvents.splice(0, this.orphanEvents.length - 1500)
      if (event.profile && (event.type === 'message.start' || event.type === 'message.complete')) this.changed(event.profile)
      return
    }
    const meta = this.metadata.get(key)!
    if (meta.hydration) { meta.hydration.push(event); return }
    this.applyEvent(key, meta, event)
  }

  ensure = (profile: string, id: string, force = false): Promise<void> => {
    if (this.isForgotten(profile, id)) return Promise.reject(new Error('这个会话已删除，请选择其他会话。'))
    const { key, meta } = this.meta(profile, id)
    const existing = this.pending.get(key)
    if (existing) return existing
    if (!force && this.threads[key]?.ready && meta.runtimeId) return Promise.resolve()
    const epoch = this.epoch
    // A new snapshot supersedes in-flight submit receipts and history reads.
    // They must not restore pre-resume messages or end a newer execution.
    ++meta.version
    meta.pageVersion = (meta.pageVersion ?? 0) + 1
    meta.hydration = []
    this.publish(key, { loading: true, error: '', profile, storedId: id })
    const task = (async () => {
      try {
        const result = await this.api.resumeSession(profile, id)
        if (epoch !== this.epoch || !this.owns(key, meta)) return
        if (!result.sessionId) throw new Error('Hermes 没有返回运行时会话 ID。')
        if (this.isForgotten(profile, result.sessionId) || result.storedSessionId && this.isForgotten(profile, result.storedSessionId)) {
          this.forget(profile, [id, result.sessionId, ...(result.storedSessionId ? [result.storedSessionId] : [])])
          return
        }
        this.bind(key, meta, result.sessionId, result.storedSessionId)
        const buffered = meta.hydration ?? []
        const queued = this.uncommittedFrames(result, buffered, meta)
        meta.hydration = undefined
        meta.segments.clear(); meta.turnId = undefined
        // A resume snapshot can include a retained in-flight suffix absent from persisted history.
        const messages = this.snapshotMessages(result)
        meta.nextOffset = result.historyPage?.nextOffset
        meta.latestRowIds = result.historyPage?.rowIds
        meta.olderBeforeId = result.historyPage?.messages[0]?.id
        this.publish(key, { messages, hasOlder: meta.nextOffset !== undefined, loadingOlder: false, olderError: '', loading: false, ready: true, running: Boolean(result.running ?? result.inflight?.streaming), error: result.inflight?.error ?? (result.pending?.some(item => item.status === 'unknown') ? unknownExecution : ''), cwd: result.cwd, runtimeSessionId: result.sessionId, executionGeneration: result.executionGeneration, pendingPrompts: result.pendingPrompts ?? [], queued: result.pending?.some(item => item.status === 'queued') ?? false, queue: result.queue ?? [] })
        // Replay only the request's buffered frames; offsets deduplicate frames already in the snapshot.
        for (const event of queued) this.applyEvent(key, meta, event, true)
        if (queued.length < buffered.length && !this.threads[key]?.running) void this.reconcile(key, meta)
      } catch (cause) {
        if (epoch === this.epoch && this.owns(key, meta)) {
          meta.hydration = undefined
          this.publish(key, { loading: false, ready: false, error: errorText(cause) })
        }
        throw cause
      }
    })().finally(() => { if (this.pending.get(key) === task) this.pending.delete(key) })
    this.pending.set(key, task)
    return task
  }
  private uncommittedFrames(result: SessionResumeState, frames: GatewayEvent[], meta: Metadata): GatewayEvent[] {
    // The snapshot may already contain the terminal turn whose frames arrived while resume
    // was pending. Replaying that turn would create a duplicate assistant bubble forever.
    let terminal = -1
    for (let index = frames.length - 1; index >= 0; index--) if (frames[index].type === 'message.complete') { terminal = index; break }
    if (terminal < 0) return frames
    const payload = (frames[terminal].payload ?? {}) as Record<string, unknown>
    if (payload.error || payload.status === 'error') return frames
    const persisted = payload.persisted_turn as { final_assistant_row_id?: number } | undefined
    const lastStored = [...result.messages].reverse().find(item => item.role === 'assistant')
    let finalText = typeof payload.text === 'string' ? payload.text : ''
    let streamed = '', hasTextFrame = false
    if (!finalText) {
      let start = terminal - 1
      while (start >= 0 && frames[start].type !== 'message.start' && frames[start].type !== 'message.complete') start--
      for (const frame of frames.slice(start + 1, terminal)) {
        const data = (frame.payload ?? {}) as Record<string, unknown>
        if (frame.type === 'message.interim') hasTextFrame ||= typeof data.text === 'string' && Boolean(data.text)
        if (frame.type === 'message.interim' || frame.type === 'message.delta' && data.text === null) streamed = ''
        if (frame.type === 'message.delta' && typeof data.text === 'string') { streamed += data.text; hasTextFrame ||= Boolean(data.text) }
      }
      finalText = streamed
    }
    const committedRow = persisted?.final_assistant_row_id !== undefined && result.messages.some(item => item.id === `history-${persisted.final_assistant_row_id}`)
    const committedText = Boolean(finalText && lastStored?.text === finalText)
    const emptyTerminalOnly = !result.running && !finalText && !hasTextFrame && !frames.slice(0, terminal).some(frame => frame.type.startsWith('tool.') || frame.type.startsWith('reasoning.'))
    if (!committedRow && !committedText && !emptyTerminalOnly) return frames
    const skipped = frames.slice(0, terminal)
    for (const frame of skipped) {
      const epoch = frame.replay_epoch ?? frame.replayEpoch
      if (epoch && epoch !== meta.replayEpoch) { meta.replayEpoch = epoch; meta.lastSeq = undefined }
      if (frame.seq !== undefined) meta.lastSeq = Math.max(meta.lastSeq ?? -1, frame.seq)
    }
    // The body is already durable, but the completion still carries execution
    // settlement. REST may finish after the earlier resume snapshot said running.
    return [{ ...frames[terminal], payload: { ...payload, text: undefined, response_reused: true } } as GatewayEvent, ...frames.slice(terminal + 1)]
  }
  private snapshotMessages(result: SessionResumeState): ChatMessage[] {
    const messages: ChatMessage[] = result.messages.map(item => ({ ...item, streaming: false }))
    const inflight = result.inflight
    if (inflight?.user) {
      const lastUser = [...messages].reverse().find(item => item.role === 'user')
      if (!lastUser || lastUser.text !== inflight.user) messages.push(message('user', inflight.user))
    }
    if (inflight?.assistant) {
      const last = messages.at(-1)
      if (last?.role === 'assistant' && last.text === inflight.assistant) messages[messages.length - 1] = { ...last, streaming: Boolean(result.running ?? inflight.streaming) }
      else messages.push(message('assistant', inflight.assistant, Boolean(result.running ?? inflight.streaming)))
    }
    return messages
  }
  create = async (profile: string, cwd?: string, options?: { title?: string; model?: string; provider?: string; reasoning?: string; serviceTier?: string }): Promise<{ id: string; runtimeSessionId?: string }> => {
    const epoch = this.epoch
    const created = await this.api.createSession(profile, { cwd, ...options })
    if (epoch !== this.epoch) throw new Error('连接已变化，请重新创建会话。')
    const id = created.storedSessionId || created.sessionId
    if (!id || !created.sessionId) throw new Error('Hermes 没有返回会话 ID。')
    if (this.isForgotten(profile, id) || this.isForgotten(profile, created.sessionId)) {
      this.forget(profile, [id, created.sessionId])
      throw new Error('这个会话已删除，请创建新的会话。')
    }
    const { key, meta } = this.meta(profile, id)
    this.bind(key, meta, created.sessionId, id)
    const queued = meta.hydration ?? []; meta.hydration = undefined
    this.publish(key, { ...blank(), ready: true, runtimeSessionId: created.sessionId, cwd, profile, storedId: id, pendingPrompts: [] })
    for (const event of queued) this.applyEvent(key, meta, event)
    this.changed(profile)
    return { id, runtimeSessionId: created.sessionId }
  }
  send = async (profile: string, id: string, text: string, options?: Omit<SubmitOptions, 'queued'> & { displayText?: string }): Promise<void> => {
    const { key, meta } = this.meta(profile, id)
    const current = this.threads[key]
    if (!text.trim()) return
    if (!current?.ready || current.loading || !meta.runtimeId) throw new Error('请等待会话恢复完成后再发送。')
    if (current.running) throw new Error('这个会话正在回复，请等待完成或停止回复。')
    const epoch = this.epoch
    const version = ++meta.version
    meta.turnId = undefined; meta.segments.clear()
    const optimisticUser = message('user', options?.displayText ?? text)
    this.publish(key, { running: true, error: '', messages: [...current.messages, optimisticUser, message('assistant', '', true)] })
    try {
      const receipt = options?.attachments?.length || options?.apiText || options?.goalResume
        ? await this.api.submit(profile, meta.runtimeId, text, {
          ...(options.attachments?.length && { attachments: options.attachments }),
          ...(options.goalResume && { goalResume: options.goalResume }),
          ...(options.apiText && { apiText: options.apiText })
        })
        : await this.api.submit(profile, meta.runtimeId, text)
      if (epoch === this.epoch && this.owns(key, meta)) {
        this.bindSubmittedUserRow(key, optimisticUser.id, receipt?.userRowId)
        const currentReceipt = meta.version === version && !(typeof receipt?.executionGeneration === 'number' && receipt.executionGeneration < (this.threads[key]?.executionGeneration ?? -1))
        if (typeof receipt?.executionGeneration === 'number' && receipt.executionGeneration >= (this.threads[key]?.executionGeneration ?? -1)) this.publish(key, { executionGeneration: receipt.executionGeneration })
        if (currentReceipt && receipt?.voiceStopped) {
          // A typed stop phrase intentionally ends native voice mode and admits
          // no turn. It is successful, and must not invite the user to retry it.
          this.publish(key, { running: false, queued: false, messages: current.messages, error: '' })
        }
        if (currentReceipt && receipt?.status === 'unknown') {
          // Native unknown admissions will not emit a future completion. Keep
          // their accepted input, disclose uncertainty, and never replay it.
          this.publish(key, { running: false, queued: false, error: unknownExecution, messages: (this.threads[key]?.messages ?? []).filter(hasMessageContent).map(item => ({ ...item, streaming: false })) })
        } else if (currentReceipt && receipt?.status === 'terminal') {
          const failure = receipt.outcome && !['completed', 'success', 'succeeded'].includes(receipt.outcome) ? `本次请求已结束：${receipt.outcome}` : ''
          this.publish(key, { running: false, queued: false, error: failure, messages: (this.threads[key]?.messages ?? []).map(item => ({ ...item, streaming: false })) })
          void this.reconcile(key, meta)
        } else if (currentReceipt && receipt?.status === 'queued') this.publish(key, { queued: true })
        this.changed(profile)
      }
    } catch (cause) {
      if (epoch === this.epoch && this.owns(key, meta) && meta.version === version) this.publish(key, { running: false, error: errorText(cause), messages: current.messages })
      throw cause
    }
  }
  appendNotice = (profile: string, id: string, text: string): void => {
    const body = text.trim()
    if (!body) return
    const { key } = this.meta(profile, id)
    const current = this.threads[key]
    if (!current) return
    this.publish(key, { messages: [...current.messages, { ...message('system', body), notice: 'command' }] })
  }
  private live(profile: string, id: string) {
    const { key, meta } = this.meta(profile, id)
    const thread = this.threads[key]
    if (!thread?.ready || thread.loading || !meta.runtimeId) throw new Error('请等待会话恢复完成后再试。')
    return { key, meta, thread, runtimeId: meta.runtimeId, epoch: this.epoch }
  }
  /** Add the next turn to Hermes' FIFO while the current one keeps running. */
  enqueue = async (profile: string, id: string, text: string, options?: Omit<SubmitOptions, 'queued'>): Promise<void> => {
    const { key, meta, runtimeId, epoch } = this.live(profile, id)
    const receipt = await this.api.submit(profile, runtimeId, text, { queued: true, ...(options?.apiText && { apiText: options.apiText }), ...(options?.attachments?.length ? { attachments: options.attachments } : {}) })
    if (epoch !== this.epoch || !this.owns(key, meta)) return
    const queue = this.threads[key]?.queue ?? []
    const admissionId = receipt?.admissionId
    // The owner's pending frame usually arrives first and also carries the row's controls.
    if (receipt?.status === 'queued') this.publish(key, { queued: true, queue: !admissionId || queue.some(item => item.admissionId === admissionId) ? queue : [...queue, { admissionId, text, controls: [] }] })
    // The turn can finish before the submit lands; show what Hermes then stored.
    else void this.reconcile(key, meta)
    this.changed(profile)
  }
  correct = async (profile: string, id: string, verb: CorrectionVerb, text: string): Promise<CorrectionResult> => {
    const { key, meta, thread, runtimeId, epoch } = this.live(profile, id)
    if (!this.api.correct || thread.executionGeneration === undefined) throw new Error('当前回复无法引导，请改用排队。')
    const result = await this.api.correct(profile, runtimeId, verb, text, thread.executionGeneration)
    // Like Desktop, an accepted correction appears as a user message at once. What was streaming is
    // closed, so the continuation starts a fresh reply below it instead of appending above.
    if (epoch === this.epoch && this.owns(key, meta) && (result.status === 'queued' || result.status === 'redirected')) {
      const current = this.threads[key]?.messages ?? []
      const settled = current.map((item, index) => index === current.length - 1 && item.streaming ? { ...item, streaming: false } : item)
      meta.segments.clear()
      this.publish(key, { messages: [...settled, message('user', text)] })
    }
    return result
  }
  private dropQueued(key: string, admissionId: string) {
    const queue = (this.threads[key]?.queue ?? []).filter(item => item.admissionId !== admissionId)
    this.publish(key, { queue, queued: queue.length > 0 })
  }
  cancelQueued = async (profile: string, id: string, admissionId: string): Promise<void> => {
    const { key, runtimeId } = this.live(profile, id)
    if (!this.api.cancelQueued) throw new Error('当前连接不支持管理队列。')
    await this.api.cancelQueued(profile, runtimeId, admissionId)
    this.dropQueued(key, admissionId)
  }
  steerQueued = async (profile: string, id: string, admissionId: string): Promise<void> => {
    const { runtimeId } = this.live(profile, id)
    if (!this.api.steerQueued) throw new Error('当前连接不支持管理队列。')
    await this.api.steerQueued(profile, runtimeId, admissionId)
  }
  replaceQueued = async (profile: string, id: string, admissionId: string, text: string, requestId: string): Promise<void> => {
    const { key, runtimeId } = this.live(profile, id)
    if (!this.api.replaceQueued) throw new Error('当前连接不支持管理队列。')
    await this.api.replaceQueued(profile, runtimeId, admissionId, text, requestId)
    this.dropQueued(key, admissionId)
  }
  stop(profile: string, id: string): Promise<void>
  stop(profile: string, id: string, intent: 'slash'): Promise<string>
  async stop(profile: string, id: string, intent?: 'slash'): Promise<void | string> {
    if (intent === 'slash') return this.stopFromCommand(profile, id)
    const { key, meta } = this.meta(profile, id)
    const thread = this.threads[key]
    if (!thread?.ready || !meta.runtimeId) throw new Error('会话尚未恢复，无法停止。')
    const epoch = this.epoch
    try {
      await this.api.interrupt(profile, meta.runtimeId, thread.executionGeneration)
      // An accepted interrupt can still be settling. Only a native terminal event ends the turn.
    } catch (cause) {
      if (epoch === this.epoch && this.owns(key, meta)) this.publish(key, { error: errorText(cause) })
      throw cause
    }
  }

  /** Desktop's /stop also stops the session's background work, independently of the turn. */
  private async stopFromCommand(profile: string, id: string): Promise<string> {
    const { key, meta, thread, runtimeId, epoch } = this.live(profile, id)
    const current = () => epoch === this.epoch && this.owns(key, meta)
    const generation = thread.executionGeneration
    let sessionId = runtimeId
    let turn: string
    try {
      const receipt = await this.api.interrupt(profile, sessionId, generation, 'slash').catch(async cause => {
        // Only an explicit missing runtime permits a single recovery. Never replay an uncertain write.
        if (!current() || !isSessionGoneError(cause)) throw cause
        await this.ensure(profile, id, true)
        if (!current() || !meta.runtimeId) throw cause
        sessionId = meta.runtimeId
        const recovered = this.threads[key]
        if (generation !== undefined && recovered.executionGeneration !== generation) throw new Error('会话已进入另一轮回复。')
        return this.api.interrupt(profile, sessionId, recovered.executionGeneration, 'slash')
      })
      sessionId = receipt.runtimeId ?? sessionId
      if (receipt.status === 'idle' || receipt.executionState === 'idle') turn = '当前没有正在生成的回复。'
      else if (receipt.interrupted === false || receipt.status === 'not_interrupted') turn = '当前回复未被中断。'
      else if (receipt.interrupted || receipt.status === 'interrupted' || receipt.status === 'accepted' || receipt.executionState === 'running' || receipt.executionState === 'waiting') {
        turn = '已请求停止当前回复。'
      } else turn = '当前回复的停止结果未确认。'
    } catch (cause) {
      turn = '停止当前回复失败：' + errorText(cause)
    }
    if (!current() || !meta.runtimeId || (meta.runtimeId !== runtimeId && meta.runtimeId !== sessionId)) {
      return turn + '\n会话连接已变化，已取消后续后台操作。'
    }
    if (!this.api.stopProcesses) return turn + '\n当前连接不支持停止后台任务。'
    try {
      const stopped = await this.api.stopProcesses(profile, sessionId)
      const delegated = stopped.delegations === undefined ? '' : `，已中断 ${stopped.delegations} 个后台委派任务`
      return `${turn}\n已停止 ${stopped.killed} 个后台进程${delegated}。`
    } catch (cause) {
      return turn + '\n停止后台任务失败：' + errorText(cause)
    }
  }

  private applyEvent(key: string, meta: Metadata, event: GatewayEvent, hydrating = false) {
    if (!this.owns(key, meta)) return
    const replayEpoch = event.replay_epoch ?? event.replayEpoch
    if (replayEpoch && replayEpoch !== meta.replayEpoch) { meta.replayEpoch = replayEpoch; meta.lastSeq = undefined }
    if (event.seq !== undefined) {
      if (meta.lastSeq !== undefined && event.seq <= meta.lastSeq) return
      meta.lastSeq = event.seq
    }
    if (event.type === 'session.replay_gap') { void this.ensure(meta.profile, meta.storedId, true).catch(() => undefined); return }
    const payload = (event.payload ?? {}) as Record<string, unknown>
    const current = this.threads[key] ?? blank()
    const generation = event.execution_generation ?? (typeof payload.execution_generation === 'number' ? payload.execution_generation : undefined)
    if (generation !== undefined && current.executionGeneration !== undefined && generation < current.executionGeneration) return
    const executionGeneration = generation ?? current.executionGeneration
    if (event.type === 'btw.complete' || event.type === 'background.complete') {
      if (typeof payload.text !== 'string' || !payload.text.trim()) return
      const label = event.type === 'btw.complete' ? '旁支回答' : '后台任务结果'
      const task = typeof payload.task_id === 'string' ? payload.task_id : ''
      this.appendNotice(meta.profile, meta.storedId, [label, task].filter(Boolean).join(' · ') + '\n' + payload.text)
      return
    }
    if (event.type === 'session.info') {
      const info = (payload.info && typeof payload.info === 'object' ? payload.info : payload) as Record<string, unknown>
      if (info.running === true || generation !== undefined && generation > (current.executionGeneration ?? -1)) ++meta.version
      const queue = Array.isArray(info.pending) ? queuedPrompts(info.pending as Parameters<typeof queuedPrompts>[0]) : undefined
      this.publish(key, { executionGeneration, ...(typeof info.cwd === 'string' ? { cwd: info.cwd } : {}), ...(typeof info.running === 'boolean' ? { running: info.running } : {}),
        ...(queue ? { queue, queued: queue.length > 0 } : {}) })
      return
    }
    ++meta.version
    let messages = [...current.messages]
    const turnId = typeof payload.turn_id === 'string' ? payload.turn_id : undefined
    if (turnId && meta.turnId && turnId !== meta.turnId) meta.segments.clear()
    if (turnId) meta.turnId = turnId
    const segmentKey = `${turnId ?? meta.turnId ?? ''}:${typeof payload.segment === 'number' ? payload.segment : 'current'}`
    const assistantIndex = () => {
      const known = meta.segments.get(segmentKey)
      let index = known ? messages.findIndex(item => item.id === known) : -1
      if (index < 0 && messages.at(-1)?.role === 'assistant' && messages.at(-1)?.streaming) index = messages.length - 1
      if (index < 0) { messages.push(message('assistant', '', true)); index = messages.length - 1 }
      meta.segments.set(segmentKey, messages[index].id)
      return index
    }
    if (event.type === 'reasoning.delta' || event.type === 'reasoning.available') {
      const text = typeof payload.text === 'string' ? payload.text : reasoningText(payload.text)
      if (!text) return
      const index = assistantIndex(), last = messages[index]
      const reasoning = event.type === 'reasoning.available' ? text
        : hydrating && last.reasoning?.includes(text) ? last.reasoning : (last.reasoning ?? '') + text
      messages[index] = { ...last, reasoning, streaming: true }
      this.publish(key, { messages, running: true, executionGeneration })
    } else if (event.type.startsWith('tool.')) {
      if (typeof payload.tool_id !== 'string') return
      const id = payload.tool_id
      let index = messages.findIndex(item => item.toolCalls?.some(tool => tool.id === id))
      if (index < 0 && event.type === 'tool.progress') return
      if (index < 0) {
        messages = messages.map(item => ({ ...item, streaming: false }))
        meta.segments.clear()
        messages.push(message('assistant', ''))
        index = messages.length - 1
      }
      const previous = messages[index].toolCalls?.find(tool => tool.id === id)
      const tool: ChatToolCall = { ...previous, id, name: typeof payload.name === 'string' ? payload.name : previous?.name ?? '工具', status: event.type === 'tool.complete' ? 'complete' : previous?.status ?? 'running',
        ...(payload.args !== undefined ? { args: payload.args } : typeof payload.args_text === 'string' ? { args: payload.args_text } : {}),
        ...(event.type === 'tool.complete' ? { result: payload.result_text ?? payload.result ?? payload.summary, duration: typeof payload.duration_s === 'number' ? payload.duration_s : undefined } : {}),
        ...(typeof payload.message === 'string' ? { progress: payload.message } : {}) }
      messages[index] = { ...messages[index], toolCalls: [...(messages[index].toolCalls ?? []).filter(item => item.id !== id), tool] }
      this.publish(key, { messages, running: true, executionGeneration })
    } else if (event.type === 'message.start') {
      if (!current.running) meta.segments.clear()
      assistantIndex()
      this.publish(key, { messages, running: true, queued: false, error: '', executionGeneration })
      this.changed(meta.profile)
    } else if (event.type === 'message.delta') {
      if (payload.text === null) {
        const last = messages.at(-1)
        if (last?.role === 'assistant') messages[messages.length - 1] = { ...last, streaming: false }
        meta.segments.delete(segmentKey)
        this.publish(key, { messages, running: true, executionGeneration })
        return
      }
      if (typeof payload.text !== 'string' || !payload.text) return
      const index = assistantIndex(), last = messages[index]
      const offset = typeof payload.offset === 'number' ? payload.offset : undefined
      let text = last.text
      if (offset !== undefined) {
        if (offset <= text.length) text += payload.text.slice(Math.max(0, text.length - offset))
        else { text += payload.text; /* A later resume can recover a missing prefix. */ }
      } else if (!(hydrating && text.includes(payload.text))) text += payload.text
      messages[index] = { ...last, text, streaming: true }
      this.publish(key, { messages, running: true, executionGeneration })
    } else if (event.type === 'message.interim') {
      if (typeof payload.text === 'string' && payload.text) {
        const last = messages.at(-1)
        const index = last?.role === 'assistant' && last.text === payload.text ? messages.length - 1 : assistantIndex()
        meta.segments.set(segmentKey, messages[index].id)
        messages[index] = { ...messages[index], text: payload.text, streaming: false }
        if (typeof payload.segment !== 'number') meta.segments.delete(segmentKey)
      }
      this.publish(key, { messages, running: true, executionGeneration })
    } else if (event.type === 'message.complete') {
      if (!payload.response_reused && typeof payload.text === 'string' && payload.text) {
        const last = messages.at(-1)
        if (last?.role === 'assistant' && (last.streaming || last.text === payload.text)) messages[messages.length - 1] = { ...last, text: payload.text, streaming: false }
        else messages.push(message('assistant', payload.text))
      }
      messages = messages.filter(hasMessageContent).map(item => ({ ...item, streaming: false, toolCalls: item.toolCalls?.map(tool => tool.status === 'running' ? { ...tool, status: 'interrupted' } : tool) }))
      const failure = typeof payload.error === 'string' ? payload.error : payload.status === 'error' && typeof payload.failure_reason === 'string' ? payload.failure_reason : ''
      this.publish(key, { messages, running: false, queued: false, error: failure, executionGeneration })
      this.changed(meta.profile)
      void this.reconcile(key, meta)
    } else if (event.type === 'error') {
      this.publish(key, { messages: messages.map(item => ({ ...item, streaming: false })), running: false, error: typeof payload.message === 'string' ? payload.message : 'Hermes 返回了一个错误。', executionGeneration })
      void this.reconcile(key, meta)
    }
  }
  loadOlder = async (profile: string, id: string): Promise<void> => {
    const { key, meta } = this.meta(profile, id)
    if (!this.api.historyPage || meta.nextOffset === undefined || this.threads[key]?.loadingOlder) return
    const epoch = this.epoch, pageVersion = meta.pageVersion, offset = meta.nextOffset, beforeId = meta.olderBeforeId
    this.publish(key, { loadingOlder: true, olderError: '' })
    try {
      const page = await this.api.historyPage(profile, meta.storedId, offset)
      if (epoch !== this.epoch || !this.owns(key, meta) || pageVersion !== meta.pageVersion) return
      meta.nextOffset = page.nextOffset
      if (page.messages.length) meta.olderBeforeId = page.messages[0].id
      this.publish(key, { messages: this.mergeDurable(this.threads[key]?.messages ?? [], page.messages, 'older', beforeId), hasOlder: meta.nextOffset !== undefined })
    } catch (cause) {
      if (epoch === this.epoch && this.owns(key, meta) && pageVersion === meta.pageVersion) this.publish(key, { olderError: errorText(cause) })
    } finally {
      if (epoch === this.epoch && this.owns(key, meta) && pageVersion === meta.pageVersion) this.publish(key, { loadingOlder: false })
    }
  }
  private mergeDurable(current: ChatMessage[], page: ChatMessage[], direction: 'older' | 'latest', beforeId?: string) {
    // Native compaction representatives can have newer DB IDs but older display_order.
    // Preserve REST order; numeric IDs are identities, not a frontend sort key.
    const durable = current.filter(item => item.rowId !== undefined)
    const incomingIds = new Set(page.map(item => item.id))
    const overlap = durable.findIndex(item => incomingIds.has(item.id))
    let merged: ChatMessage[]
    if (direction === 'latest') merged = [...(overlap < 0 ? durable : durable.slice(0, overlap)), ...page]
    else {
      const anchor = beforeId ? durable.findIndex(item => item.id === beforeId) : -1
      const index = anchor >= 0 ? anchor : overlap >= 0 ? overlap : 0
      merged = [...durable.slice(0, index).filter(item => !incomingIds.has(item.id)), ...page, ...durable.slice(index).filter(item => !incomingIds.has(item.id))]
    }
    return merged.concat(current.filter(item => item.rowId === undefined))
  }
  private updateCursor(meta: Metadata, page: ChatHistoryPage) {
    const oldNewest = meta.latestRowIds?.at(-1)
    const anchor = oldNewest === undefined ? -1 : page.rowIds.indexOf(oldNewest)
    if (anchor >= 0) {
      const additions = page.rowIds.length - anchor - 1
      if (meta.nextOffset !== undefined) meta.nextOffset += additions
    } else if (page.rowIds.length) {
      // More than a page arrived: restart the cursor and retain loaded rows.
      // Subsequent older reads fill the gap, deduplicating by durable ID.
      meta.nextOffset = page.nextOffset
      meta.olderBeforeId = page.messages[0]?.id
    }
    meta.latestRowIds = page.rowIds
    meta.pageVersion = (meta.pageVersion ?? 0) + 1
  }
  private async reconcile(key: string, meta: Metadata) {
    if (!meta.runtimeId) return
    const epoch = this.epoch, version = meta.version
    try {
      const page = this.api.historyPage ? await this.api.historyPage(meta.profile, meta.storedId) : undefined
      const history = page?.messages ?? await this.api.history(meta.profile, meta.runtimeId)
      if (epoch !== this.epoch || !this.owns(key, meta) || meta.version !== version || this.threads[key]?.running || !history.length) return
      const current = this.threads[key]?.messages ?? []
      const lastLocal = [...current].reverse().find(item => item.role === 'assistant' && item.text), lastStored = [...history].reverse().find(item => item.role === 'assistant' && item.text)
      // A commit can lag the terminal event. Keep the visible suffix until it has been persisted.
      if (!page && history.length < current.filter(item => item.text).length) return
      if (lastLocal && lastStored && lastLocal.text.startsWith(lastStored.text) && lastLocal.text.length > lastStored.text.length) return
      if (page) {
        if (current.some(item => item.rowId === undefined && item.text) && lastLocal?.text !== lastStored?.text) return
        const live = current.filter(item => item.rowId === undefined)
        if (live.some(item => item.toolCalls?.some(tool => !history.some(row => row.toolCalls?.some(saved => saved.id === tool.id))))) return
        if (live.some(item => item.reasoning && !history.some(row => row.reasoning?.includes(item.reasoning!)))) return
        const liveUser = [...live].reverse().find(item => item.role === 'user')
        if (liveUser && !history.some(item => item.role === 'user' && plainUserText(item.text) === plainUserText(liveUser.text))) return
        this.updateCursor(meta, page)
        this.publish(key, { messages: this.mergeDurable(current.filter(item => item.rowId !== undefined), history, 'latest'), hasOlder: meta.nextOffset !== undefined, loadingOlder: false, olderError: '' })
      } else this.publish(key, { messages: history })
    } catch { /* Streaming content stays visible when a background history refresh fails. */ }
  }
}

export function useConversations(api: HermesDomainApi, gateway: HermesLiteGateway, onChanged: (profile: string) => void | Promise<void>) {
  const controller = useMemo(() => new ConversationController(api, gateway, onChanged), [api, gateway])
  controller.onChanged = onChanged
  useEffect(() => controller.start(), [controller])
  const threads = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  return { threads, ensure: controller.ensure, create: controller.create, send: controller.send, appendNotice: controller.appendNotice, enqueue: controller.enqueue, correct: controller.correct, cancelQueued: controller.cancelQueued, steerQueued: controller.steerQueued, replaceQueued: controller.replaceQueued, stop: controller.stop, loadOlder: controller.loadOlder, reset: controller.reset, forget: controller.forget }
}

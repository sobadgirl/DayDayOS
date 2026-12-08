import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { GatewayEvent, ServerRequest } from '@hermes/shared'
import type { HermesLiteGateway } from '../../services/gateway/client'

export type PromptQuestion = { qid: string; question: string; choices: string[]; multiSelect: boolean }
export type PendingRequest = {
  key: string; id: string; sessionId: string; profile?: string
  kind: 'approval' | 'clarify'; canonical: boolean; generation?: number
  description?: string; command?: string; edit?: unknown
  choices: string[]; questions: PromptQuestion[]; answers?: Record<string, string | null>
  sending: boolean; error?: string
}
type NativePrompt = { kind: 'approval' | 'clarify'; prompt_id: string; execution_generation: number; choices: string[]; question?: string | null; command?: string | null; description?: string | null; edit?: unknown; multi_select?: boolean | null }
type Gateway = Pick<HermesLiteGateway, 'onEvent' | 'onState' | 'request'> & Partial<Pick<HermesLiteGateway, 'onRequest'>>
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
const text = (value: unknown) => typeof value === 'string' ? value : undefined
const canonicalKey = (session: string, id: string, profile?: string) => JSON.stringify([profile ?? '', session, id])
const settlementKey = (session: string, id: string, generation: number | undefined, profile?: string) => JSON.stringify([profile ?? '', session, id, generation])

/** Pending actions are held in memory; only an explicit user's answer sends a response. */
export class PendingRequestController {
  private items: PendingRequest[] = []
  private listeners = new Set<() => void>()
  private native = new Map<string, ServerRequest>()
  private hydrated = new Map<string, NativePrompt[]>()
  private routes = new Map<string, Set<string>>()
  private settled = new Set<string>()
  private live = new Set<string>()
  private epoch = 0
  constructor(private gateway: Gateway) {}
  getSnapshot = () => this.items
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private update(items: PendingRequest[]) { this.items = items; for (const listener of this.listeners) listener() }
  private put(item: PendingRequest) { this.update([...this.items.filter(row => row.key !== item.key), item]) }
  private remove(key: string) { this.update(this.items.filter(item => item.key !== key)); this.native.delete(key); this.live.delete(key) }
  reset = () => { ++this.epoch; this.native.clear(); this.hydrated.clear(); this.routes.clear(); this.settled.clear(); this.live.clear(); this.update([]) }
  start = () => {
    const offRequest = this.gateway.onRequest?.(this.receive)
    const offEvent = this.gateway.onEvent(this.event)
    const offState = this.gateway.onState(state => { if (state === 'closed' || state === 'error') this.reset() })
    return () => { offRequest?.(); offEvent(); offState() }
  }
  receive = (request: ServerRequest): boolean => {
    if (request.method !== 'approval' && request.method !== 'clarify') return false
    const p = request.params, sessionId = p.session_id
    if (!sessionId) return false
    const key = `native:${request.id}`
    this.native.set(key, request)
    const existing = this.items.find(item => item.key === key)
    const questions = Array.isArray(p.questions) ? p.questions.flatMap(value => {
      if (!value || typeof value !== 'object') return []
      const q = value as Record<string, unknown>
      return typeof q.qid === 'string' && typeof q.question === 'string' ? [{ qid: q.qid, question: q.question, choices: strings(q.choices), multiSelect: Boolean(q.multi_select) }] : []
    }) : []
    this.put({ key, id: request.id, sessionId, profile: text(p.profile), kind: request.method, canonical: false,
      description: text(p.description), command: text(p.command), edit: p.edit,
      choices: strings(p.choices).length ? strings(p.choices) : ['once', 'deny'], questions,
      answers: p.answers && typeof p.answers === 'object' ? p.answers as Record<string, string | null> : undefined,
      sending: existing?.sending ?? false, error: existing?.error })
    return true
  }
  private canonical(sessionId: string, prompt: NativePrompt, profile?: string, live = false) {
    if (profile) {
      const owners = this.routes.get(sessionId) ?? new Set<string>(); owners.add(profile); this.routes.set(sessionId, owners)
    }
    const key = canonicalKey(sessionId, prompt.prompt_id, profile)
    if (this.settled.has(settlementKey(sessionId, prompt.prompt_id, prompt.execution_generation, profile)) ||
        this.routes.get(sessionId)?.size === 1 && this.settled.has(settlementKey(sessionId, prompt.prompt_id, prompt.execution_generation))) return
    let adopted: PendingRequest | undefined
    if (profile) {
      const unowned = canonicalKey(sessionId, prompt.prompt_id)
      adopted = this.items.find(item => item.key === unowned && item.generation === prompt.execution_generation)
      // Keep the response's exact identity while it is in flight. The now-known
      // route is already available to respond(); a refresh must not enable it twice.
      if (adopted?.sending) return
      if (this.live.delete(unowned)) live = true
      this.items = this.items.filter(item => !(item.canonical && !item.profile && item.sessionId === sessionId && item.id === prompt.prompt_id))
    }
    if (live) this.live.add(key)
    const existing = this.items.find(item => item.key === key)
    // Replay/snapshot duplicates cannot reopen a request currently being answered,
    // erase its failure, or replace a newer execution's card with an older one.
    if (existing && (existing.generation ?? -1) >= prompt.execution_generation) return
    this.put({ key, id: prompt.prompt_id, sessionId, profile, kind: prompt.kind, canonical: true, generation: prompt.execution_generation,
      description: prompt.description ?? undefined, command: prompt.command ?? undefined, edit: prompt.edit,
      choices: prompt.choices, questions: prompt.kind === 'clarify' ? [{ qid: prompt.prompt_id, question: prompt.question ?? '请补充信息', choices: prompt.choices, multiSelect: Boolean(prompt.multi_select) }] : [], sending: false, error: adopted?.error })
  }
  hydrate = (profile: string, sessionId: string, prompts: NativePrompt[]) => {
    const owners = this.routes.get(sessionId) ?? new Set<string>(); owners.add(profile); this.routes.set(sessionId, owners)
    const key = JSON.stringify([profile, sessionId])
    if (this.hydrated.get(key) === prompts) return
    this.hydrated.set(key, prompts)
    const ids = new Set(prompts.map(prompt => prompt.prompt_id))
    // A prompt event can arrive after the snapshot was captured but before its
    // response is hydrated. Absence from that snapshot cannot withdraw live work.
    this.update(this.items.filter(item => !item.canonical || item.sessionId !== sessionId || item.profile !== profile || ids.has(item.id) || this.live.has(item.key)))
    for (const prompt of prompts) this.canonical(sessionId, prompt, profile)
  }
  event = (event: GatewayEvent) => {
    const p = (event.payload ?? {}) as Record<string, unknown>
    if (event.type === 'request.cancel') { this.remove(`native:${String(p.id)}`); return }
    if (event.type === 'approval.cancelled') {
      const ids = strings(p.request_ids)
      for (const item of this.items) if (ids.includes(item.id)) this.remove(item.key)
      return
    }
    if (event.type === 'approval.settled' || event.type === 'clarify.settled') {
      if (!event.session_id || typeof p.prompt_id !== 'string') return
      const owners = this.routes.get(event.session_id)
      const profile = event.profile ?? (owners?.size === 1 ? [...owners][0] : undefined)
      const generation = typeof p.execution_generation === 'number' ? p.execution_generation : event.execution_generation
      // Record settlement even if the stale resume response has not arrived yet.
      if (generation !== undefined) this.settled.add(settlementKey(event.session_id, p.prompt_id, generation, profile))
      for (const item of this.items) if (item.canonical && item.id === p.prompt_id && item.sessionId === event.session_id &&
          (profile ? item.profile === profile || !item.profile && (owners?.size ?? 0) <= 1 : !item.profile) &&
          (generation === undefined || item.generation === generation)) {
        this.settled.add(settlementKey(item.sessionId, item.id, item.generation, item.profile)); this.remove(item.key)
      }
      return
    }
    if ((event.type !== 'approval.request' && event.type !== 'clarify.request') || !event.session_id || typeof p.prompt_id !== 'string') return
    const generation = p.execution_generation ?? event.execution_generation
    if (typeof generation !== 'number') return
    const owners = this.routes.get(event.session_id)
    const profile = event.profile ?? (owners?.size === 1 ? [...owners][0] : undefined)
    this.canonical(event.session_id, { ...p, kind: event.type === 'approval.request' ? 'approval' : 'clarify', prompt_id: p.prompt_id, execution_generation: generation, choices: strings(p.choices) } as NativePrompt, profile, true)
  }
  respond = async (key: string, result: { choice?: string; answers?: Record<string, string | null> }) => {
    const item = this.items.find(row => row.key === key)
    if (!item || item.sending) return
    if (item.kind === 'approval' && (!result.choice || !item.choices.includes(result.choice))) throw new Error('请选择此请求提供的审批选项。')
    const sending = { ...item, sending: true, error: undefined }
    this.put(sending)
    const epoch = this.epoch
    try {
      if (item.canonical) {
        const owners = this.routes.get(item.sessionId)
        const profile = item.profile ?? (owners?.size === 1 ? [...owners][0] : undefined)
        if (!profile) throw new Error('请先打开这个会话，确认所属 BOT 后再回答。')
        const value = item.kind === 'approval' ? { choice: result.choice } : { answer: result.answers?.[item.questions[0]?.qid] ?? '' }
        await this.gateway.request(`${item.kind}.respond`, { profile, session_id: item.sessionId, prompt_id: item.id, execution_generation: item.generation, ...value })
      } else {
        const request = this.native.get(key)
        if (!request) throw new Error('请求已失效，请重新打开会话。')
        request.respond(item.kind === 'approval' ? { choice: result.choice } : { answers: result.answers ?? {}, outcome: 'submitted' })
      }
      if (epoch === this.epoch && this.items.find(row => row.key === key) === sending) {
        if (item.canonical) this.settled.add(settlementKey(item.sessionId, item.id, item.generation, item.profile))
        this.remove(key)
      }
    } catch (cause) {
      if (epoch === this.epoch && this.items.find(row => row.key === key) === sending) this.put({ ...item, sending: false, error: cause instanceof Error ? cause.message : '回答未能送达，请重试。' })
      throw cause
    }
  }
}

export function usePendingRequests(gateway: HermesLiteGateway) {
  const controller = useMemo(() => new PendingRequestController(gateway), [gateway])
  useEffect(() => controller.start(), [controller])
  const prompts = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  return { prompts, respond: controller.respond, reset: controller.reset, hydrate: controller.hydrate }
}

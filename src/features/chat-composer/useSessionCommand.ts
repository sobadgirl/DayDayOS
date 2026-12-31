import { useEffect, useRef, useState } from 'react'
import { createModelSwitch, createReasoningSwitch, loadModelCatalog, ModelSwitchError, parseReasoningSlash, runReasoningConfig, resolveModelCommand, type ModelSelection, type ModelSwitchOutcome, type NativeModelRequest, type ReasoningSwitchOutcome } from './model-service'
import { formatModelCommand } from './completion'
import { setSessionSpeed, type SpeedTier } from './session-controls'

export const speedLabel = (tier: SpeedTier) => tier === 'fast' ? '快速' : tier === 'ultrafast' ? '极速' : '标准'

type Kind = 'model' | 'reasoning' | 'speed'
type CommandState = { busy: boolean; error: string; confirmation: string; uncertain: boolean }
type Attempt = {
  /** Undefined when a composer control started it: the draft is then not part of the intent. */
  kind: Kind; query: string; text?: string; identity: string; revision: number; abort: AbortController
  apply?: (confirm?: boolean, signal?: AbortSignal) => Promise<ModelSwitchOutcome | ReasoningSwitchOutcome>
}
const empty = (): CommandState => ({ busy: false, error: '', confirmation: '', uncertain: false })

/** Submit-time execution shared by every single-chat host. Discovery stays in ChatComposer. */
export function useSessionCommand({ profile, sessionId, scopeKey, draft, onChange, request, running = false, existingSession = false }: {
  profile: string; sessionId?: string; scopeKey: string; draft: string; onChange: (value: string) => void
  request?: NativeModelRequest; running?: boolean; existingSession?: boolean
}) {
  const identity = JSON.stringify([profile, sessionId ?? null, scopeKey, existingSession])
  const current = useRef({ identity, draft, revision: 0, onChange })
  if (current.current.identity !== identity || current.current.draft !== draft) current.current.revision++
  current.current = { ...current.current, identity, draft, onChange }
  const [state, setState] = useState<CommandState>(empty)
  const [notice, setNotice] = useState('')
  const [draftModel, setDraftModel] = useState<ModelSelection>()
  const [visibility, setVisibility] = useState<{ owner: string; visible: boolean }>()
  const [draftReasoning, setDraftReasoning] = useState<string>()
  const [draftSpeed, setDraftSpeed] = useState<SpeedTier>()
  /** Bumped after every applied setting, so the controls re-read Hermes. */
  const [applied, setApplied] = useState(0)
  const pending = useRef<Attempt | undefined>(undefined)
  const lock = useRef<Attempt | undefined>(undefined)
  const stateRef = useRef(state); stateRef.current = state
  const mounted = useRef(true)
  const valid = (attempt: Attempt) => mounted.current && !attempt.abort.signal.aborted && current.current.identity === attempt.identity && pending.current === attempt

  const reset = () => {
    pending.current?.abort.abort(); pending.current = undefined; lock.current = undefined
    setState(empty()); setNotice(''); setDraftModel(undefined); setDraftReasoning(undefined); setDraftSpeed(undefined)
  }
  useEffect(() => { mounted.current = true; reset(); return () => { mounted.current = false; pending.current?.abort.abort() } }, [identity])
  useEffect(() => {
    // A new input withdraws an unconfirmed or definitively failed old command.
    // Unknown receipts retain their original retry identity until reconciled.
    const previous = stateRef.current
    if ((previous.confirmation || previous.error && !previous.uncertain && !previous.busy) && pending.current?.text !== undefined && pending.current.text !== draft) {
      pending.current?.abort.abort(); pending.current = undefined; setState(empty())
    }
    if (draft.trim()) setNotice('')
  }, [draft])

  const execute = async (attempt: Attempt, confirm = false) => {
    if (lock.current || !valid(attempt)) return
    lock.current = attempt; setState({ ...empty(), busy: true }); setNotice('')
    try {
      if (!request) throw new ModelSwitchError('当前连接无法执行会话设置命令，请重新连接。')
      if (existingSession && !sessionId) throw new ModelSwitchError('这个会话尚未恢复，设置未修改。请重新连接并恢复会话后重试。')
      const reasoning = attempt.kind === 'reasoning' ? parseReasoningSlash(attempt.query) : undefined
      if (running && (!reasoning || reasoning.kind === 'effort')) throw new ModelSwitchError('请等待回复完成或停止后再修改会话设置。')
      if (reasoning && (reasoning.kind !== 'effort' || reasoning.scope === 'global')) {
        const confirmed = await runReasoningConfig(request, profile, sessionId, reasoning, draftReasoning)
        if (!valid(attempt)) return
        if (confirmed.visible !== undefined) setVisibility({ owner: identity, visible: confirmed.visible })
        if (reasoning.kind === 'effort') setDraftReasoning(undefined)
        setNotice(confirmed.notice)
        if (current.current.revision === attempt.revision && current.current.draft === attempt.text) current.current.onChange('')
        setApplied(value => value + 1)
        pending.current = undefined; setState(empty())
        return
      }
      if (attempt.kind === 'speed') {
        const tier = attempt.query as SpeedTier
        const confirmed = sessionId ? await setSessionSpeed(request, profile, sessionId, tier) : tier
        if (!valid(attempt)) return
        if (!sessionId) setDraftSpeed(confirmed)
        setNotice(`${sessionId ? '当前会话' : '新会话'}速度：${speedLabel(confirmed)}。`)
        setApplied(value => value + 1)
        pending.current = undefined; setState(empty())
        return
      }
      if (!attempt.apply) {
        if (attempt.kind === 'model') {
          const catalog = await loadModelCatalog(request, profile, sessionId)
          if (!valid(attempt)) return
          const selection = resolveModelCommand(attempt.query, catalog)
          attempt.apply = sessionId ? createModelSwitch(request, profile, sessionId, selection).apply : async () => ({ type: 'applied', selection, result: { deferred: false } })
        } else if (reasoning?.kind === 'effort') {
          const effort = reasoning.value
          attempt.apply = sessionId ? createReasoningSwitch(request, profile, sessionId, effort).apply : async () => ({ type: 'applied', effort, result: { deferred: false } })
        }
      }
      if (!attempt.apply) throw new ModelSwitchError('请选择可用的会话设置。')
      const outcome = await attempt.apply(confirm, attempt.abort.signal)
      if (!valid(attempt)) return
      if (outcome.type === 'confirmation') { setState({ ...empty(), confirmation: outcome.message }); return }
      if ('selection' in outcome) {
        if (!sessionId) setDraftModel(outcome.selection)
        setNotice(outcome.result.note || (sessionId ? outcome.result.deferred ? `已安排切换为 ${outcome.selection.model}，将在下一轮生效。` : `当前会话模型：${outcome.selection.model}。` : `新会话将使用 ${outcome.selection.model}。`))
      } else {
        if (!sessionId) setDraftReasoning(outcome.effort)
        setNotice(outcome.result.note || `${sessionId ? outcome.result.deferred ? '下一轮' : '当前会话' : '新会话'}推理强度：${outcome.effort}（按模型支持生效）。`)
      }
      if (current.current.revision === attempt.revision && current.current.draft === attempt.text) current.current.onChange('')
      setApplied(value => value + 1)
      pending.current = undefined; setState(empty())
    } catch (cause) {
      if (valid(attempt)) setState({ ...empty(), error: cause instanceof ModelSwitchError || cause instanceof Error && cause.message.startsWith('/model') ? cause.message : '会话设置未完成，请检查连接后重试。', uncertain: cause instanceof ModelSwitchError && cause.uncertain })
    } finally {
      if (lock.current === attempt) lock.current = undefined
    }
  }
  const submit = async (kind: Kind, query: string, fromControl = false) => {
    if (lock.current) return
    const old = pending.current
    if (old && valid(old) && (stateRef.current.uncertain || stateRef.current.confirmation)) {
      if (stateRef.current.uncertain && old.kind === kind && old.query === query) await execute(old)
      return
    }
    old?.abort.abort()
    const attempt: Attempt = { kind, query, text: fromControl ? undefined : current.current.draft, identity, revision: current.current.revision, abort: new AbortController() }
    pending.current = attempt
    await execute(attempt)
  }
  return {
    showReasoning: visibility?.owner === identity ? visibility.visible : undefined,
    setReasoningVisibility: (visible: boolean) => {
      if (current.current.identity === identity) setVisibility({ owner: identity, visible })
    },
    ...state, notice, draftModel, draftReasoning, draftSpeed, applied,
    runModel: (query: string) => submit('model', query), runReasoning: (effort: string) => submit('reasoning', effort),
    /** The same settings applied from a composer control: the typed draft stays. */
    pickModel: (selection: ModelSelection) => submit('model', formatModelCommand(selection).slice('/model '.length), true),
    pickReasoning: (effort: string) => submit('reasoning', effort, true),
    pickSpeed: (tier: SpeedTier) => submit('speed', tier, true),
    confirm: () => pending.current && execute(pending.current, true),
    retry: () => pending.current && execute(pending.current),
    cancel: () => { if (!lock.current && !state.uncertain) { pending.current?.abort.abort(); pending.current = undefined; setState(empty()) } },
    reset
  }
}

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, Send } from 'lucide-react'
import { HelpAction } from '../../components/HermesConnectionNotice'
import type { DesktopSetupBridge } from '../../services/desktop'
import type { ModelSelection } from '../chat-composer/model-service'
import { ProviderSetupError, type createProviderSetup, type ProviderStep } from './provider'
import { greeting, noReply } from './provider-chat'
import { SetupAction, SetupBusy, SetupFrame } from './SetupFrame'

type Props = {
  api: ReturnType<typeof createProviderSetup>
  selection: Extract<ProviderStep, { kind: 'ready' }>
  setup: DesktopSetupBridge
  origin: string
  onStop: () => void
  onReselect: () => void
  onReconnect?: () => void
  onComplete: (selection: ModelSelection) => void
}

type Stage = { kind: 'preview' | 'sending' } | { kind: 'failed'; error: ProviderSetupError }
  | { kind: 'saving' | 'unsaved' | 'done'; answer: string }

export function SetupConversation({ api, selection, setup, origin, onStop, onReselect, onReconnect, onComplete }: Props) {
  const [stage, setStage] = useState<Stage>({ kind: 'preview' })
  const active = useRef(true)
  const busy = useRef(false)
  const enter = useRef(onComplete)
  useEffect(() => { enter.current = onComplete }, [onComplete])
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  useEffect(() => {
    if (stage.kind !== 'done') return
    const timer = window.setTimeout(() => enter.current(selection), 3500)
    return () => window.clearTimeout(timer)
  }, [stage.kind, selection])

  async function sendOrSave() {
    if (!active.current || busy.current) return
    busy.current = true
    try {
      let answer: string
      if (stage.kind === 'unsaved') {
        // A failed desktop preference write must never spend a second turn.
        answer = stage.answer
        await api.checkModel(selection)
      } else {
        setStage({ kind: 'sending' })
        answer = await api.chat(selection)
      }
      if (!active.current) return
      setStage({ kind: 'saving', answer })
      const result = await setup.complete(origin).catch(() => ({ ok: false }))
      if (active.current) setStage({ kind: result.ok ? 'done' : 'unsaved', answer })
    } catch (cause) {
      const error = cause instanceof ProviderSetupError ? cause : noReply()
      if (!active.current || (stage.kind === 'unsaved' && error.action === 'retry')) return
      setStage({ kind: 'failed', error: error.action === 'retry' ? noReply() : error })
    } finally {
      busy.current = false
    }
  }

  const done = stage.kind === 'done'
  const saving = stage.kind === 'saving'
  const unsaved = stage.kind === 'unsaved'
  const error = stage.kind === 'failed' ? stage.error : undefined
  const canSend = stage.kind === 'preview' || error?.action === 'retry'
  const back = <button className="setup-link" type="button" onClick={onReselect}>
    <ArrowLeft size={15} aria-hidden />重新选择 AI 服务</button>
  return <SetupFrame step={done ? 'enter' : saving || unsaved ? 'save' : 'verify'}
    title={done ? '设置完成' : saving ? '正在保存设置' : unsaved ? '设置未能保存' : '和助手打个招呼'}
    subtitle={done ? '正在进入工作台…' : stage.kind === 'preview' ? '点击「发送」，收到回复后就会自动进入工作台。' : undefined}
    failed={!!error || unsaved}
    onStop={done || saving ? undefined : () => { active.current = false; onStop() }}
    secondary={stage.kind === 'preview' || (error && error.action !== 'choose') ? back : undefined}
    action={unsaved ? <SetupAction onClick={sendOrSave}>重新保存</SetupAction>
      : error?.action === 'choose' ? <SetupAction onClick={onReselect}>重新选择 AI 服务</SetupAction>
      : error?.action === 'reconnect' ? <SetupAction onClick={onReconnect}>重新连接工作台</SetupAction>
      : error?.action === 'help' ? <HelpAction message={error.message} /> : undefined}>
    <div className="setup-conversation">
      <h2>{selection.label} · {selection.model}</h2>
      <div className="setup-messages" aria-live="polite">
        {!canSend && <p className="setup-greeting">{greeting}</p>}
        {stage.kind === 'sending' && <SetupBusy>正在等助手回复…</SetupBusy>}
        {'answer' in stage && <p className="setup-answer">{stage.answer}</p>}
        {error && <p role="alert">{error.message}</p>}
        {unsaved && <p role="alert">请点「重新保存」，无需再发消息。</p>}
      </div>
      {canSend && <>
        <div className="setup-chat-compose">
          <span>{greeting}</span>
          <button type="button" className="primary-action" onClick={sendOrSave}>
            <Send size={16} aria-hidden />{error ? '重新发送' : '发送'}
          </button>
        </div>
        <p className="setup-chat-cost">发送消息可能会使用少量 AI 额度。</p>
      </>}
      {done && <p className="setup-chat-ok" role="status"><CheckCircle2 size={16} aria-hidden />助手已就绪</p>}
    </div>
  </SetupFrame>
}

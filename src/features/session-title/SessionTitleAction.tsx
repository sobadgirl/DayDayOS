import { LoaderCircle, Pencil, RotateCcw, SquarePen } from 'lucide-react'
import { createContext, useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '../../domain/types'
import type { ComposerRequest } from '../chat-composer/types'
import { createTitleRegeneration, hasTitleSource, TitleRegenerationError } from './service'
import './session-title.css'

export type SessionTitleActionProps = {
  request?: ComposerRequest
  profile: string
  sessionId?: string
  storedId?: string
  title: string
  messages: ChatMessage[]
  disabled?: boolean
  onTitleChanged?: (title: string) => void | Promise<void>
  /** Opens the host's manual title editor. Without it the edit entry stays disabled. */
  onEdit?: () => void
  /** Optional visible feedback host, outside a collapsible details surface. */
  onStatusChange?: (status: SessionTitleStatus) => void
  /** Hides the inline pencil trigger when hosted inside another menu. */
  hideTrigger?: boolean
  /** Incremented by an external menu to trigger title regeneration. */
  regenerateRequest?: number
}
export type SessionTitleStatus = {
  generating: boolean
  error: string
  updated: boolean
  conflict?: boolean
  needsRefreshRetry?: boolean
}

export type SessionTitleMenuState = {
  label: string
  hint: string
  disabled: boolean
  onSelect: () => void
}
export const SessionTitleMenuContext = createContext<SessionTitleMenuState | undefined>(undefined)

/** Ephemeral request state is scoped to both native runtime and stored owner identity. */
export function SessionTitleAction(props: SessionTitleActionProps) {
  return <ScopedTitleAction key={JSON.stringify([props.profile, props.sessionId, props.storedId])} {...props} />
}
function ScopedTitleAction({ request, profile, sessionId, storedId, title, messages, disabled = false, onTitleChanged, onEdit, onStatusChange, hideTrigger = false, regenerateRequest }: SessionTitleActionProps) {
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [updated, setUpdated] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [needsRefreshRetry, setNeedsRefreshRetry] = useState(false)
  // The trigger opens one title menu; it never performs a native action by itself.
  const [menuOpen, setMenuOpen] = useState(false)
  const previousTitle = useRef(title)
  const busy = useRef(false)
  const scope = useRef<symbol | null>(null)
  const abort = useRef<AbortController | null>(null)
  const attempt = useRef<ReturnType<typeof createTitleRegeneration> | null>(null)
  const saved = useRef<{ title: string; storedId: string } | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const callback = useRef(onTitleChanged)
  callback.current = onTitleChanged
  useEffect(() => { onStatusChange?.({ generating, error, updated, conflict, needsRefreshRetry }) }, [generating, error, updated, conflict, needsRefreshRetry, onStatusChange])
  useEffect(() => {
    scope.current = Symbol('session title')
    busy.current = false; attempt.current = null; saved.current = null
    setGenerating(false); setError(''); setUpdated(false); setConflict(false); setNeedsRefreshRetry(false); setMenuOpen(false)
    return () => { scope.current = null; abort.current?.abort() }
  }, [request])

  useEffect(() => {
    if (!menuOpen) return
    const close = () => { setMenuOpen(false); trigger.current?.focus({ preventScroll: true }) }
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && (menu.current?.contains(target) || trigger.current?.contains(target))) return
      setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey) }
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true })
  }, [menuOpen])

  useEffect(() => {
    if (previousTitle.current !== title) {
      previousTitle.current = title
      if (!saved.current) {
        abort.current?.abort(); abort.current = null; busy.current = false
        attempt.current = null; setGenerating(false); setConflict(false); setError('')
      } else if (!busy.current) { attempt.current = null; saved.current = null; setNeedsRefreshRetry(false); setConflict(false); setError('') }
    }
  }, [title])
  const hasSource = hasTitleSource(messages)
  const available = Boolean(request && sessionId && storedId && profile.trim() && hasSource && !disabled && !conflict)
  const runRef = useRef<() => Promise<void>>(async () => {})
  const regenerateSignal = useRef(regenerateRequest ?? 0)
  useEffect(() => {
    const value = regenerateRequest ?? 0
    if (value === regenerateSignal.current) return
    regenerateSignal.current = value
    void runRef.current()
  }, [regenerateRequest])
  const run = async () => {
    if (!available || !request || !sessionId || !storedId || busy.current) return
    const activeScope = scope.current
    const controller = new AbortController()
    abort.current = controller
    busy.current = true; setGenerating(true); setError(''); setUpdated(false)
    try {
      attempt.current ??= createTitleRegeneration(request, { profile, sessionId, storedId, title, messages })
      // A lost rename receipt retries the same service attempt. A failed cache
      // refresh retries only the callback after a confirmed native save.
      const result = saved.current ?? await attempt.current.run(controller.signal)
      if (controller.signal.aborted || scope.current !== activeScope) return
      if (result.storedId !== storedId) throw new Error('Hermes 返回了其它会话的标题，已拒绝更新。')
      saved.current = result
      setNeedsRefreshRetry(true)
      await callback.current?.(result.title)
      if (controller.signal.aborted || scope.current !== activeScope) return
      attempt.current = null; saved.current = null
      setNeedsRefreshRetry(false)
      setUpdated(true)
    } catch (cause) {
      if (!controller.signal.aborted && scope.current === activeScope) {
        if (cause instanceof TitleRegenerationError && cause.conflict) setConflict(true)
        setError(saved.current
        ? '标题已保存，但列表刷新失败。请重试刷新。'
        : cause instanceof Error ? cause.message : '标题生成失败，请重试。')
      }
    } finally {
      if (scope.current === activeScope && abort.current === controller) { busy.current = false; setGenerating(false) }
    }
  }

  runRef.current = run
  if (hideTrigger) return null
  const regenerateHint = needsRefreshRetry ? '重试刷新会话列表' : !sessionId || !storedId ? '恢复会话后可重新生成标题' : !hasSource ? '有对话正文后可重新生成标题' : conflict ? '标题已变化，请刷新会话后重新生成。' : '根据当前对话重新生成标题'
  const editHint = onEdit ? (!sessionId || !storedId ? '恢复会话后可修改标题' : '修改会话标题') : '当前页面没有接入标题编辑'
  const move = (step: 1 | -1) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])]
    if (!items.length) return
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    items[step === 1 ? (index + 1) % items.length : index <= 0 ? items.length - 1 : index - 1]?.focus({ preventScroll: true })
  }
  return <div className="session-title-action">
    <button ref={trigger} type="button" className="session-title-trigger" aria-label="会话标题操作" aria-haspopup="menu" aria-expanded={menuOpen} aria-busy={generating} title={generating ? '正在重新生成会话标题' : '标题操作：重新生成或编辑'} onClick={() => setMenuOpen(open => !open)}>
      {generating ? <LoaderCircle size={13} className="session-title-spinner" aria-hidden="true" /> : <Pencil size={13} aria-hidden="true" />}
    </button>
    {menuOpen && <div ref={menu} className="session-title-menu" role="menu" aria-label="会话标题操作"
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1)
      }}>
      <button type="button" role="menuitem" className="session-title-menu-item" disabled={!available || generating} title={regenerateHint}
        onClick={() => { setMenuOpen(false); void run() }}>
        {generating ? <LoaderCircle size={13} className="session-title-spinner" aria-hidden="true" /> : <RotateCcw size={13} aria-hidden="true" />}
        <span>{generating ? '生成中…' : needsRefreshRetry ? '重试刷新' : '重新生成标题'}</span>
      </button>
      <button type="button" role="menuitem" className="session-title-menu-item" disabled={!onEdit} title={editHint}
        onClick={() => { setMenuOpen(false); onEdit?.() }}>
        <SquarePen size={13} aria-hidden="true" />
        <span>编辑</span>
      </button>
    </div>}
    {error && !onStatusChange && <p className="session-title-feedback error" role="alert">{error}</p>}
    {updated && !onStatusChange && <span className="sr-only" role="status">会话标题已更新</span>}
  </div>
}

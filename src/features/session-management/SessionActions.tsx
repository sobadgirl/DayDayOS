import { useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ChevronDown, Copy, Pencil, RotateCcw, SquarePen, Trash2, X } from 'lucide-react'
import { RowMenu, type MenuAction } from '../../components/SidebarMenu'
import { SessionTitleMenuContext, type SessionTitleMenuState } from '../session-title/SessionTitleAction'
import { createSessionManagementAttempt, readSessionManagementState, SessionManagementError, type SessionManagementAction, type SessionManagementRequest, type SessionManagementResult, type SessionManagementState } from './service'
import './session-management.css'

export type SessionActionsProps = {
  profile: string
  /** Exact persisted/listed row ID, not a resumed runtime or compression tip. */
  sessionId: string
  title: string
  archived?: boolean
  request: SessionManagementRequest
  disabled?: boolean
  deleteDisabledReason?: string
  identityKey?: string | number
  onDirtyChange?: (dirty: boolean) => void
  onChanged?: (result: SessionManagementResult) => Promise<void> | void
  onArchived?: (archived: boolean) => Promise<void> | void
  onDeleted?: (deletedIds: string[]) => Promise<void> | void
  /** Hosted by another menu: open this dialog at once and render no entry of its own. */
  initialAction?: DialogAction
  /** Hosted by the title menu: each new nonce opens the rename dialog once. */
  renameRequest?: number
  /** Hosted by a compact ⋯ menu: each new nonce opens that action's dialog once. */
  actionRequest?: { nonce: number; action: DialogAction }
  /** Optional bridge to trigger title regeneration from the 修改标题 submenu. */
  titleRegenerate?: SessionTitleMenuState
  onClose?: () => void
}
type DialogAction = 'rename' | 'archive' | 'restore' | 'delete'

export function SessionActions(props: SessionActionsProps) {
  return <SessionActionScope key={JSON.stringify([props.identityKey ?? 0, props.profile, props.sessionId])} {...props} />
}
const labels: Record<DialogAction, string> = { rename: '修改会话标题', archive: '归档会话', restore: '恢复会话', delete: '删除会话' }

function SessionActionScope({ profile, sessionId, title, archived = false, request, disabled, deleteDisabledReason, onDirtyChange, onChanged, onArchived, onDeleted, initialAction, renameRequest, actionRequest, titleRegenerate, onClose }: SessionActionsProps) {
  const contextTitleMenu = useContext(SessionTitleMenuContext)
  const titleMenu = titleRegenerate ?? contextTitleMenu
  const [open, setOpen] = useState(false), [action, setAction] = useState<DialogAction>('rename'), [draft, setDraft] = useState(title)
  const [state, setState] = useState<SessionManagementState>(), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false)
  const [error, setError] = useState(''), [copyError, setCopyError] = useState(''), [uncertain, setUncertain] = useState(false), [notice, setNotice] = useState('')
  const [result, setResult] = useState<SessionManagementResult>(), [needsRefresh, setNeedsRefresh] = useState(false)
  const alive = useRef(true), lock = useRef(false), read = useRef<AbortController | null>(null), work = useRef<AbortController | null>(null), inputVersion = useRef(0)
  const attempt = useRef<ReturnType<typeof createSessionManagementAttempt> | null>(null)
  const entry = useRef<HTMLDivElement>(null), returnFocus = useRef(false)
  const callbacks = useRef({ onChanged, onArchived, onDeleted, onDirtyChange }); callbacks.current = { onChanged, onArchived, onDeleted, onDirtyChange }
  const requestRef = useRef(request); requestRef.current = request
  const dirty = open && !result && (uncertain || action === 'rename' && draft !== (state?.title ?? title))
  useEffect(() => { alive.current = true; return () => { alive.current = false; read.current?.abort(); work.current?.abort(); callbacks.current.onDirtyChange?.(false) } }, [])
  useEffect(() => { callbacks.current.onDirtyChange?.(!result && (busy || dirty)) }, [busy, dirty, result])
  useEffect(() => {
    if (open || busy || !returnFocus.current) return
    returnFocus.current = false
    let cancelled = false
    // The dialog restores inert/aria-hidden during its cleanup. Wait until that
    // cleanup has finished and resolve the current entry (unknown receipts may
    // have replaced the original Select), rather than an autoFocused dialog node.
    queueMicrotask(() => {
      const root = entry.current
      if (cancelled || !alive.current || !root?.isConnected || root.closest('[hidden], [inert], [aria-hidden="true"]')) return
      const target = root.querySelector<HTMLButtonElement>('button:not(:disabled)')
      if (!target) return
      for (let node: HTMLElement | null = target; node; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (node.hidden || node.inert || node.getAttribute('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return
      }
      const active = document.activeElement
      // A successful navigation or host callback can already have focused a new
      // object. Closing an old dialog must not pull focus back to its controls.
      if (active instanceof HTMLElement && active !== document.body && active !== document.documentElement && active.isConnected && !root.contains(active)) return
      target.focus({ preventScroll: true })
    })
    return () => { cancelled = true }
  }, [open, busy, disabled, uncertain])

  const refresh = async (resetDraft = false) => {
    if (lock.current || uncertain) return
    read.current?.abort()
    const controller = new AbortController(); read.current = controller
    const version = inputVersion.current
    setLoading(true); setError('')
    try {
      const current = await readSessionManagementState(profile, sessionId, controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setState(current); setNeedsRefresh(false); attempt.current = null
      if (resetDraft && inputVersion.current === version) setDraft(current.title)
    } catch (cause) { if (alive.current && !controller.signal.aborted) { setError(cause instanceof Error ? cause.message : '会话状态读取失败。'); setNeedsRefresh(true) } }
    finally { if (alive.current && !controller.signal.aborted) setLoading(false) }
  }
  const begin = (next: DialogAction) => {
    if (disabled || lock.current || uncertain || next === 'delete' && deleteDisabledReason) return
    read.current?.abort(); setState(undefined); attempt.current = null; setResult(undefined)
    setAction(next); setDraft(title); setError(''); setCopyError(''); setNotice(''); setNeedsRefresh(false); setOpen(true)
    void refresh(true)
  }
  const openActionFromMenu = (next: DialogAction) => {
    window.setTimeout(() => { if (alive.current) begin(next) })
  }
  const copySessionId = () => {
    if (!sessionId) return
    setCopyError(''); setNotice('')
    void Promise.resolve().then(() => {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      return navigator.clipboard.writeText(sessionId)
    }).then(() => {
      if (alive.current) setNotice('已复制会话 ID。')
    }, () => {
      if (alive.current) setCopyError('复制会话 ID 失败，请检查剪贴板权限。')
    })
  }
  const menuGroups: MenuAction[][] = [
    [
      {
        label: '修改标题',
        icon: Pencil,
        disabled: disabled || busy,
        children: [[
          {
            label: titleMenu?.label ?? '重新生成标题',
            icon: RotateCcw,
            disabled: disabled || busy || !titleMenu || titleMenu.disabled,
            title: titleMenu?.hint ?? '当前页面未接入标题重新生成',
            onSelect: () => titleMenu?.onSelect(),
          },
          {
            label: '编辑标题',
            icon: SquarePen,
            opensDialog: true,
            disabled: disabled || busy,
            onSelect: () => openActionFromMenu('rename'),
          },
        ]],
      },
      {
        label: '复制会话 ID',
        icon: Copy,
        disabled: !sessionId,
        onSelect: copySessionId,
      },
    ],
    [
      {
        label: archived ? '恢复会话' : '归档会话',
        icon: Archive,
        opensDialog: true,
        disabled: disabled || busy,
        onSelect: () => openActionFromMenu(archived ? 'restore' : 'archive'),
      },
      {
        label: '删除会话',
        icon: Trash2,
        danger: true,
        opensDialog: true,
        disabled: disabled || busy || Boolean(deleteDisabledReason),
        title: deleteDisabledReason,
        onSelect: () => openActionFromMenu('delete'),
      },
    ],
  ]
  // A title-menu click bumps the nonce; it opens the same guarded rename flow as
  // the toolbar entry, so conflicts and unknown receipts are handled in one place.
  const renameSignal = useRef(renameRequest ?? 0)
  useEffect(() => {
    const value = renameRequest ?? 0
    if (value === renameSignal.current) return
    renameSignal.current = value
    if (open || lock.current || uncertain) return
    begin('rename')
  }, [renameRequest])
  const actionSignal = useRef(actionRequest?.nonce ?? 0)
  useEffect(() => {
    const value = actionRequest?.nonce ?? 0
    if (value === actionSignal.current) return
    // Deferred so the closing menu has released focus and its modal layer first.
    const timer = window.setTimeout(() => {
      actionSignal.current = value
      if (!open && actionRequest) begin(actionRequest.action)
    })
    return () => window.clearTimeout(timer)
  }, [actionRequest?.nonce])
  const close = () => {
    if (lock.current) return
    if (dirty && !window.confirm(uncertain ? '操作结果尚未确认。关闭后仍可核对同一次操作。确定关闭吗？' : '标题还没有保存。确定放弃本次修改吗？')) return
    read.current?.abort(); setLoading(false); returnFocus.current = true; setOpen(false)
    if (!uncertain) { attempt.current = null; setResult(undefined); hostClose.current?.() }
  }
  const publish = async (saved: SessionManagementResult) => {
    await callbacks.current.onChanged?.(saved)
    if (!alive.current) return
    if (saved.archived !== undefined) await callbacks.current.onArchived?.(saved.archived)
    if (!alive.current) return
    if (saved.deletedIds) await callbacks.current.onDeleted?.(saved.deletedIds)
    if (!alive.current) return
    setNotice(saved.action === 'rename' ? '会话标题已更新。' : saved.action === 'archive' ? '会话已归档，可从已归档列表恢复。' : saved.action === 'restore' ? '会话已恢复。' : '会话已删除。')
    returnFocus.current = true; setOpen(false); setResult(undefined); attempt.current = null; setUncertain(false)
    hostClose.current?.()
  }
  const hostClose = useRef(onClose); hostClose.current = onClose
  const started = useRef(false)
  useEffect(() => {
    if (!initialAction || started.current) return
    // Deferred so a closing menu has released focus and its modal layer first.
    const timer = window.setTimeout(() => { started.current = true; begin(initialAction) })
    return () => window.clearTimeout(timer)
  }, [])
  const submit = async () => {
    if (disabled || lock.current || loading || !state || needsRefresh && !result || action === 'delete' && deleteDisabledReason) return
    let current = attempt.current
    if (!result && !current) {
      try { current = createSessionManagementAttempt((method, params) => requestRef.current(method, params), state, action, draft); attempt.current = current }
      catch (cause) { setError(cause instanceof Error ? cause.message : '请检查操作内容。'); return }
    }
    const controller = new AbortController(); work.current = controller
    lock.current = true; setBusy(true); setError('')
    try {
      const saved = result ?? await current!.run(controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setResult(saved); setUncertain(false)
      callbacks.current.onDirtyChange?.(false)
      try { await publish(saved) }
      catch { if (alive.current) setError('操作已保存，但列表刷新未完成。请重试刷新，不会再次修改会话。') }
    } catch (cause) {
      if (!alive.current || controller.signal.aborted) return
      const unknown = cause instanceof SessionManagementError && cause.uncertain
      setUncertain(unknown); setNeedsRefresh(!unknown)
      setError(cause instanceof Error ? cause.message : '会话操作未完成。')
    } finally { if (alive.current && !controller.signal.aborted) { lock.current = false; setBusy(false) } }
  }

  return <div className="session-management" ref={entry}>
    {uncertain ? <button type="button" className="ghost-action" disabled={disabled || busy} onClick={() => setOpen(true)}>核对未确认操作</button>
      : initialAction ? null : <RowMenu label="会话操作" title="会话操作" align="end" className="hl-select-trigger sm-actions-trigger" icon={ChevronDown}
        triggerContent={<><span>会话操作</span><ChevronDown size={14} aria-hidden="true" /></>}
        disabled={busy || !profile || !sessionId} groups={menuGroups} />}
    {copyError && <span role="alert" className="session-management-notice is-error">{copyError}</span>}
    {notice && <span role="status" className="session-management-notice">{notice}</span>}
    {open && <ActionDialog title={labels[action]} busy={busy} onClose={close}>
      <p className="sm-target"><strong>{state?.title || title || '未命名会话'}</strong><small>BOT：{profile}</small></p>
      {action === 'rename' ? <label className="sm-title-field">会话标题<input aria-label="会话标题" autoFocus value={draft} disabled={busy || uncertain || Boolean(result)} onChange={event => { inputVersion.current++; setDraft(event.target.value) }} /><small>{[...draft].length} / 100</small></label>
        : <p>{action === 'delete' ? '将永久删除此会话，以及 Hermes 关联的压缩历史和派生会话记录。此操作无法撤销；BOT、项目和工作目录文件会保留。' : action === 'archive' ? '归档后将从普通会话列表隐藏，并取消置顶。你可以从“已归档”列表恢复；归档不会停止正在执行的任务。' : '恢复后将重新显示在普通会话列表中。'}</p>}
      {loading && <p role="status">正在核对会话状态…</p>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      {uncertain && <p className="sm-note">核对会复用原请求凭证，只查询或完成同一次原生操作。</p>}
      <footer>
        {needsRefresh && !result && !uncertain && <button type="button" className="ghost-action" disabled={busy || loading || disabled} onClick={() => void refresh()}>刷新会话状态</button>}
        <button type="button" className={action === 'delete' ? 'sm-danger-action' : 'primary-action'} disabled={disabled || busy || loading || !state || needsRefresh && !result} onClick={() => void submit()}>{busy ? '正在处理…' : result ? '重试刷新列表' : uncertain ? '核对同一次操作' : action === 'rename' ? '保存标题' : `确认${labels[action]}`}</button>
        <button type="button" className="ghost-action" disabled={busy} onClick={close}>{result ? '关闭' : '取消'}</button>
      </footer>
    </ActionDialog>}
  </div>
}

function ActionDialog({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: React.ReactNode }) {
  const id = useId(), overlay = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const hidden = [...document.body.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node !== overlay.current).map(node => ({ node, inert: node.inert, ariaHidden: node.getAttribute('aria-hidden') }))
    for (const { node } of hidden) { node.inert = true; node.setAttribute('aria-hidden', 'true') }
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'
    content.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = overflow
      for (const { node, inert, ariaHidden } of hidden) { node.inert = inert; if (ariaHidden === null) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', ariaHidden) }
    }
  }, [])
  return createPortal(<div ref={overlay} className="sm-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={content} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} className="sm-dialog" onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
      if (event.key === 'Tab') {
        const items = [...(content.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])]
        const first = items[0], last = items.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }}><header><h2 id={`${id}-title`}>{title}</h2><button type="button" className="icon-button" aria-label="关闭会话操作" disabled={busy} onClick={onClose}><X size={18} /></button></header>{children}</div>
  </div>, document.body)
}

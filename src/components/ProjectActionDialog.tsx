import { useEffect, useRef, useState } from 'react'
import '../features/session-management/session-management.css'

export type ProjectDialogAction = 'rename' | 'delete'

export type ProjectActionDialogProps = {
  action: ProjectDialogAction
  name: string
  shared?: boolean
  onSubmit: (name: string) => Promise<void>
  onClose: () => void
}

/** Rename or delete one native project record. A failure stays in the dialog for the user to decide. */
export function ProjectActionDialog({ action, name, shared, onSubmit, onClose }: ProjectActionDialogProps) {
  const [draft, setDraft] = useState(name), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Deferred so a closing menu has released focus and its modal layer first.
    const timer = window.setTimeout(() => {
      const node = dialog.current
      if (!node) return
      // The native modal element supplies the focus trap and inert background.
      if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
      else node.setAttribute('open', '')
      // A destructive dialog starts on the safe button, so a stray Enter cannot delete.
      if (action === 'delete') cancel.current?.focus()
      else node.querySelector('input')?.select()
    })
    return () => window.clearTimeout(timer)
  }, [action])
  const submit = async () => {
    const next = draft.trim()
    if (busy || action === 'rename' && (!next || next === name)) return
    setBusy(true); setError('')
    try { await onSubmit(next); onClose() }
    catch (cause) { setError(cause instanceof Error ? cause.message : '项目操作未完成。'); setBusy(false) }
  }
  const title = action === 'rename' ? '重命名项目' : '删除项目'
  return <dialog ref={dialog} className="sm-dialog sm-native" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <header><h2>{title}</h2></header>
      {action === 'rename'
        ? <label className="sm-title-field">项目名称<input aria-label="项目名称" value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} /></label>
        : <p>确定删除项目“{name}”？{shared ? "这是 Hermes 原生共享项目，所有参与 BOT 都会失去此项目记录。" : ""}只删除 Hermes 的项目记录和该项目保存的成员名单；目录、文件、会话和看板都会保留。</p>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="submit" className={action === 'delete' ? 'sm-danger-action' : 'primary-action'} disabled={busy || action === 'rename' && (!draft.trim() || draft.trim() === name)}>{busy ? '正在处理…' : action === 'rename' ? '保存' : '确认删除'}</button>
        <button type="button" ref={cancel} className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
      </footer>
    </form>
  </dialog>
}

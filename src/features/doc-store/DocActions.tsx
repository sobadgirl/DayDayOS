import { useEffect, useRef, useState } from 'react'
import { FileText, Folder, RotateCcw, Trash2 } from 'lucide-react'
import { relativePath } from '../file-links/file-links'
import { copyDoc, deleteTrashItem, listTrash, restoreTrashItem, trashDoc, type DocTarget, type TrashEntry, type TrashReply } from './service'
import '../session-management/session-management.css'
import '../file-move/file-move.css'
import './doc-store.css'

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])
  return dialog
}

type Common = { target: DocTarget; root: string; path: string; onDone: () => void; onClose: () => void }
const display = (root: string, path: string) => path.startsWith(`${root}/`) ? relativePath(`${root}/x`, path) : path

/** 默认的副本名：同一位置，名字后加“ 副本”，扩展名不变。 */
export function copyName(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} 副本${name.slice(dot)}` : `${name} 副本`
}

/** 整体复制：文档连同同名文件夹（子文档、附件）一起复制，副本换新编号，副本内部的链接指向副本。 */
export function CopyDialog({ target, root, path, onDone, onClose }: Common) {
  const dialog = useModal()
  const slash = path.lastIndexOf('/')
  const folder = path.slice(0, slash + 1)
  const [name, setName] = useState(copyName(path.slice(slash + 1)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clean = name.trim()
  const invalid = !clean || clean.includes('/') || clean.includes('\\') || clean === '.' || clean === '..' || `${folder}${clean}` === path

  const submit = async () => {
    if (busy || invalid) return
    setBusy(true); setError('')
    try { await copyDoc(target, path, `${folder}${clean}`); onDone(); onClose() }
    catch (cause) { setError(cause instanceof Error ? cause.message : '复制没有完成。') }
    finally { setBusy(false) }
  }
  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label="复制" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <header><h2>复制</h2></header>
      <p className="fm-note">复制的是整体：文档连同它的同名文件夹（子文档、附件）一起复制，副本里的文档会换新编号，副本内部的链接改为指向副本，指向外部的链接保持不变。</p>
      <p className="fm-note">原位置：<code>{display(root, path)}</code></p>
      <label className="sm-title-field">副本名称<input aria-label="副本名称" value={name} disabled={busy} onChange={event => { setName(event.target.value); setError('') }} /></label>
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="submit" className="primary-action" disabled={busy || invalid}>{busy ? '正在复制…' : '复制'}</button>
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
      </footer>
    </form>
  </dialog>
}

/** 移入回收站（项目里的 `.trash`，不永久删除）：删文档时提示连同关联子文件夹移除；删绑定子文件夹时可选“仅移除子文件夹”或“连同文档一起”。 */
export function TrashDialog({ target, root, path, pairKind, onDone, onClose }: Common & { pairKind?: 'doc' | 'folder' }) {
  const dialog = useModal()
  const [asked, setAsked] = useState<TrashReply>()
  const [onlyFolderMode, setOnlyFolderMode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isBoundFolder = pairKind === 'folder'
  const run = async (force: boolean, onlyFolder = onlyFolderMode) => {
    setBusy(true); setError(''); setOnlyFolderMode(onlyFolder)
    try {
      const reply = await trashDoc(target, path, force, onlyFolder)
      if (reply.needsConfirm) setAsked(reply)
      else { onDone(); onClose() }
    } catch (cause) { setError(cause instanceof Error ? cause.message : '操作没有完成。') }
    finally { setBusy(false) }
  }
  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label="移入回收站" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); void run(Boolean(asked), asked ? onlyFolderMode : false) }}>
      <header><h2>移入回收站</h2></header>
      <p className="fm-note">
        {isBoundFolder
          ? <><code>{display(root, path)}</code> 绑定了同名文档，可仅移除子文件夹或连同文档一起移入回收站。</>
          : pairKind === 'doc'
            ? <><code>{display(root, path)}</code> 将连同关联的子文件夹一同移入回收站（可在回收站取回）。</>
            : <>确认将 <code>{display(root, path)}</code> 移入回收站？（可在回收站取回）</>}
      </p>
      {asked && <div role="alert">
        <p>下面 {asked.referrers.length} 篇文档引用了它，移走后这些链接会失效：</p>
        <ul className="fm-list">{asked.referrers.map(item => <li key={item}><code>{display(root, item)}</code></li>)}</ul>
      </div>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        {isBoundFolder && !asked && (
          <button type="button" className="ghost-action" disabled={busy} onClick={() => void run(false, true)}>
            仅移除子文件夹
          </button>
        )}
        <button type="submit" className="primary-action is-danger" disabled={busy}>
          {busy ? '正在处理…' : asked ? '仍然移入回收站' : isBoundFolder ? '连同文档一起' : '移入回收站'}
        </button>
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
      </footer>
    </form>
  </dialog>
}

/** 永久删除二次确认弹窗：明确提示操作不可恢复，默认聚焦「取消」避免误按回车删除。 */
export function ConfirmPermanentDeleteDialog({
  name,
  relativePath,
  trashPath,
  hasCompanion,
  onConfirm,
  onClose,
}: {
  name: string
  relativePath: string
  trashPath: string
  hasCompanion?: boolean
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  const dialog = useModal()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => { cancelRef.current?.focus() })
    return () => window.clearTimeout(timer)
  }, [])

  const submit = async () => {
    if (busy) return
    setBusy(true); setError('')
    try { await onConfirm() }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : '永久删除失败，请重试。')
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label="永久删除"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
    onClick={event => { if (event.target === dialog.current && !busy) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <header><h2>永久删除</h2></header>
      <p>确定要将 <code>{name}</code> 从回收站永久删除吗？{hasCompanion ? '关联的同名文件夹也会一并永久删除。' : ''}</p>
      <p className="fm-note doc-danger-note"><strong>此操作不可恢复</strong>，文件将被彻底清除，无法再找回。</p>
      <p className="fm-note">原路径：<code>{relativePath}</code></p>
      <p className="fm-note">回收站位置：<code>{trashPath}</code></p>
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="submit" className="sm-danger-action" disabled={busy}>{busy ? '正在删除…' : '确认永久删除'}</button>
        <button type="button" ref={cancelRef} className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
      </footer>
    </form>
  </dialog>
}

/** 回收站弹窗：列出已回收的文件与文件夹（含原路径），支持恢复到原位置或彻底删除。 */
export function TrashManagerDialog({ target, onChanged, onClose }: { target: DocTarget; onChanged: () => void; onClose: () => void }) {
  const dialog = useModal()
  const [items, setItems] = useState<TrashEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const reload = async () => {
    setLoading(true); setError('')
    try { setItems(await listTrash(target)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '无法读取回收站。') }
    finally { setLoading(false) }
  }
  useEffect(() => { void reload() }, [target.projectId, target.owner])

  const restore = async (item: TrashEntry) => {
    setBusy(item.trashPath); setError('')
    try {
      await restoreTrashItem(target, item.trashPath)
      setItems(current => current.filter(other => other.trashPath !== item.trashPath))
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '恢复失败。')
    } finally { setBusy('') }
  }

  const remove = async (item?: TrashEntry) => {
    if (!item && !window.confirm(`确定要彻底清空回收站中的全部 ${items.length} 项吗？此操作无法撤销。`)) return
    const key = item ? item.trashPath : '__all__'
    setBusy(key); setError('')
    try {
      await deleteTrashItem(target, item?.trashPath)
      setItems(current => item ? current.filter(other => other.trashPath !== item.trashPath) : [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败。')
    } finally { setBusy('') }
  }

  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog fw-trash-dialog" aria-label="回收站"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
    onClick={event => { if (event.target === dialog.current && !busy) onClose() }}>
    <form method="dialog" onSubmit={event => { event.preventDefault(); if (!busy) onClose() }}>
      <header><h2>回收站</h2><button type="button" className="icon-button" aria-label="关闭回收站" disabled={Boolean(busy)} onClick={onClose}>×</button></header>
      <p className="fm-note">已删除的文件会暂存此处，点“恢复”可放回原位置；彻底删除后无法找回。</p>
      {error && <p role="alert" className="sm-error">{error}</p>}
      {loading
        ? <p className="fm-note">正在读取回收站…</p>
        : !items.length
          ? <p className="fm-note">回收站是空的。</p>
          : <ul className="fw-trash-list">
              {items.map(item => (
                <li key={item.trashPath} className="fw-trash-item">
                  <div className="fw-trash-info">
                    <span className="fw-trash-title">
                      {item.kind === 'folder' ? <Folder size={14} aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}
                      <strong>{item.name}</strong>
                      {item.hasCompanion && <small className="fm-note">（含同名文件夹）</small>}
                    </span>
                    <small className="fw-trash-path" title={item.relativePath}>原路径：{item.relativePath}</small>
                  </div>
                  <div className="fw-trash-actions">
                    <button type="button" className="ghost-action" disabled={Boolean(busy)} onClick={() => void restore(item)}>
                      <RotateCcw size={13} aria-hidden="true" />恢复
                    </button>
                    <button type="button" className="ghost-action" disabled={Boolean(busy)} onClick={() => void remove(item)}>
                      <Trash2 size={13} aria-hidden="true" />彻底删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>}
      <footer style={{ justifyContent: items.length > 0 ? 'space-between' : 'flex-end' }}>
        {items.length > 0 && <button type="button" className="ghost-action is-danger" disabled={Boolean(busy)} onClick={() => void remove()}>清空回收站</button>}
        <button type="submit" className="ghost-action" disabled={Boolean(busy)}>关闭</button>
      </footer>
    </form>
  </dialog>
}

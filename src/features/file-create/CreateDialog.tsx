import { useEffect, useRef, useState } from 'react'
import { newDatabaseText } from '../bases/model/newDatabase'
import type { CreateKind } from './context'
import '../session-management/session-management.css'

const KINDS: Record<CreateKind, { title: string; extension: string; content: string; fieldLabel: string }> = {
  document: { title: '新建文档', extension: '.md', content: '', fieldLabel: '文件名（不写扩展名时为 .md）' },
  // 默认字段与视图，记录是同目录同名文件夹里的笔记。
  base: { title: '新建数据库', extension: '.dbase', content: '', fieldLabel: '名称（保存为 .dbase）' },
  folder: { title: '新建文件夹', extension: '', content: '', fieldLabel: '文件夹名称' },
}

export type CreateDialogProps = {
  kind: CreateKind
  /** 目标文件夹的绝对路径。 */
  folder: string
  /** 同名已存在或写入失败时抛错。 */
  onCreate: (path: string, content: string) => Promise<void>
  onClose: () => void
}

export function CreateDialog({ kind, folder, onCreate, onClose }: CreateDialogProps) {
  const { title, extension, content, fieldLabel } = KINDS[kind]
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
    input.current?.focus()
  }, [])

  const typed = draft.trim()
  const invalid = !typed || typed === '.' || typed === '..' || /[/\\]/.test(typed)
  // 文档没写扩展名时按 Markdown 处理，其他扩展名原样保留；数据库总是 .dbase；文件夹不加扩展名。
  const name = kind === 'folder' ? typed : kind === 'base' ? typed.toLowerCase().endsWith(extension) ? typed : `${typed}${extension}` : typed.includes('.') ? typed : `${typed}${extension}`
  const isDbase = kind === 'base' || /\.dbase$/i.test(name)
  const parent = folder.replace(/\/+$/, '')
  const submit = () => {
    if (busy || invalid) return
    setBusy(true); setError('')
    const text = isDbase ? newDatabaseText(name.replace(/\.dbase$/i, '')) : content
    void onCreate(`${parent}/${name}`, text).then(onClose, cause => {
      setError(cause instanceof Error ? cause.message : '操作未完成。')
      setBusy(false)
    })
  }

  return <dialog ref={dialog} className="sm-dialog sm-native" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); submit() }}>
      <header><h2>{title}</h2></header>
      <p>位置：<code>{folder}</code></p>
      <label className="sm-title-field">{fieldLabel}<input ref={input} aria-label={kind === 'folder' ? '文件夹名称' : '文件名'} value={draft} disabled={busy} onChange={event => { setDraft(event.target.value); setError('') }} /></label>
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="submit" className="primary-action" disabled={busy || invalid}>{busy ? '正在创建…' : '创建'}</button>
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
      </footer>
    </form>
  </dialog>
}

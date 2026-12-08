import { useEffect, useRef, useState } from 'react'
import '../features/session-management/session-management.css'
import type { Bot, NewProjectInput } from '../domain/types'
import { desktopBridge } from '../services/desktop'
import { DirectoryPicker, type DirectoryListing } from './DirectoryPicker'

export type ProjectCreateDialogProps = {
  owners: Bot[]
  defaultOwner?: string
  /** Folders on the Hermes machine as the chosen owner sees them. */
  browseDirectory: (owner: string, path?: string) => Promise<DirectoryListing>
  onSubmit: (input: NewProjectInput) => Promise<void>
  onClose: () => void
}

/** Create one native project record. A failure keeps the draft in the dialog; nothing is resubmitted. */
export function ProjectCreateDialog({ owners, defaultOwner, browseDirectory, onSubmit, onClose }: ProjectCreateDialogProps) {
  const [name, setName] = useState(''), [path, setPath] = useState(''), [description, setDescription] = useState('')
  const [owner, setOwner] = useState(defaultOwner ?? owners[0]?.id ?? '')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [picking, setPicking] = useState(false), [opening, setOpening] = useState(false)
  const [invalid, setInvalid] = useState<{ name?: string; path?: string }>({})
  const dialog = useRef<HTMLDialogElement>(null), nameInput = useRef<HTMLInputElement>(null), pathButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const node = dialog.current
    if (node) {
      // The native modal element supplies the focus trap and inert background.
      if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
      else node.setAttribute('open', '')
      nameInput.current?.focus()
    }
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [])
  const selected = (folder: string) => { setPath(folder); setInvalid(current => ({ ...current, path: undefined })) }
  const closePicker = () => { setPicking(false); pathButton.current?.focus() }
  /** The system dialog in the desktop app; otherwise, or for a remote Hermes, the in-page chooser. */
  const chooseFolder = async () => {
    if (opening) return
    const desktop = desktopBridge()
    if (!desktop) { setPicking(true); return }
    setOpening(true); setError('')
    try {
      const initial = path || await browseDirectory(owner).then(listing => listing.path, () => undefined)
      const result = await desktop.pickFolder(initial)
      if (!result.native) setPicking(true)
      else if (result.path) selected(result.path)
    } catch { setPicking(true) }
    finally { setOpening(false) }
  }
  const submit = async () => {
    if (busy) return
    const next = { owner, name: name.trim(), path, description: description.trim() }
    const problems = {
      name: next.name ? undefined : '请填写项目名称。',
      path: next.path ? undefined : '请选择项目主目录。'
    }
    setInvalid(problems); setError('')
    if (problems.name) { nameInput.current?.focus(); return }
    if (problems.path || !next.owner) { pathButton.current?.focus(); return }
    setBusy(true)
    try { await onSubmit(next); onClose() }
    catch (cause) { setError(cause instanceof Error ? cause.message : '项目没有创建。'); setBusy(false) }
  }
  return <dialog ref={dialog} className="sm-dialog sm-native prj-create" aria-label="新建项目" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form noValidate onSubmit={event => { event.preventDefault(); void submit() }}>
      <header><h2>新建项目</h2></header>
      <label className="sm-title-field">项目名称
        <input ref={nameInput} aria-label="项目名称" required aria-invalid={Boolean(invalid.name)} value={name} disabled={busy} onChange={event => setName(event.target.value)} />
        {invalid.name && <small role="alert" className="prj-create-invalid">{invalid.name}</small>}
      </label>
      <label className="sm-title-field">负责人
        <select aria-label="负责人" value={owner} disabled={busy} onChange={event => setOwner(event.target.value)}>
          {owners.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
        </select>
        <small>项目记录写入这个 BOT 的 Hermes 配置。</small>
      </label>
      <div className="sm-title-field" role="group" aria-label="项目主目录">项目主目录
        <div className="prj-dir-value">
          {path ? <code title={path}>{path}</code> : <span>尚未选择</span>}
          <button ref={pathButton} type="button" className="ghost-action" aria-haspopup="dialog" disabled={busy || opening || !owner} onClick={() => void chooseFolder()}>{path ? '更换文件夹' : '选择文件夹'}</button>
        </div>
        {picking && <DirectoryPicker key={owner} browse={target => browseDirectory(owner, target)} initial={path}
          onSelect={folder => { selected(folder); closePicker() }} onCancel={closePicker} />}
        {invalid.path ? <small role="alert" className="prj-create-invalid">{invalid.path}</small> : <small>Hermes 所在机器上已经存在的目录；不会新建、移动或删除文件。</small>}
      </div>
      <label className="sm-title-field">项目简介（可选）
        <textarea aria-label="项目简介" rows={3} value={description} disabled={busy} onChange={event => setDescription(event.target.value)} />
      </label>
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="submit" className="primary-action" disabled={busy || !owner}>{busy ? '正在创建…' : '创建项目'}</button>
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
      </footer>
    </form>
  </dialog>
}

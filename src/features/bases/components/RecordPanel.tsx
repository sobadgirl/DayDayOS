/* 记录侧栏（对应 Notion 的 side peek）：标题改名、全部属性、打开正文、移到回收站。 */
import { Copy, ExternalLink, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { RowScope } from '@type32/obsidian-bases-parser'
import { FileViewer } from '../../../components/FileViewer'
import { ProjectFileEditorState } from '../../../components/file-editor-state'
import { readBody } from '../data/notes'
import { labelOf } from '../model/properties'
import { NewField } from '../fields/NewField'
import { useBase } from '../session'
import { Popover } from './Popover'
import { BodyEditor } from './BodyEditor'
import { Comments } from './Comments'
import { PropertyCell, RecordTitle } from './PropertyCell'
import { linkedRecords } from '../model/relations'
import { SaveAsTemplate } from './SaveAsTemplate'
import { noteName } from './ValueView'

/** 视图设置了“子项字段”时，列出并新建这条记录的子项。 */
function SubItems({ path }: { path: string }) {
  const { view, vault, editable, create } = useBase()
  const field = typeof view.parent === 'string' ? view.parent.replace(/^note\./, '') : undefined
  if (!field) return null
  const children = vault.paths.filter(item => item.endsWith('.md') && linkedRecords(vault, item, field).includes(path))
  return <section className="base-subitems" aria-label="子项">
    <p className="base-menu-note">子项（{children.length}）</p>
    {children.map(item => <RecordTitle key={item} path={item} />)}
    {editable && <button type="button" className="base-quiet" onClick={() => void create({ [field]: [`[[${noteName(path)}]]`] })}><Plus size={14} aria-hidden="true" />新建子项</button>}
  </section>
}

export function RecordPanel({ path, onClose }: { path: string; onClose: () => void }) {
  const { base, view, catalog, vault, editable, movable, rename, trash, duplicate, openFile, owner } = useBase()
  const record = vault.file(path)
  const [title, setTitle] = useState(noteName(path))
  const [confirming, setConfirming] = useState(false)
  useEffect(() => { setTitle(noteName(path)); setConfirming(false) }, [path])
  const [body, setBody] = useState('')
  const modified = record?.mtime
  useEffect(() => {
    let canceled = false
    if (!editable && path.toLowerCase().endsWith('.md')) void readBody(owner, `${vault.root}/${path}`).then(text => { if (!canceled) setBody(text) }, () => undefined)
    return () => { canceled = true }
  }, [owner, path, vault.root, modified, editable])
  if (!record) return null

  const row = new RowScope({ host: vault.host, now: Date.now(), thisPath: path, formulas: base.formulas ?? {} }, path)
  const note = path.toLowerCase().endsWith('.md')
  const commitTitle = () => {
    const next = title.trim()
    if (!next || next === noteName(path)) { setTitle(noteName(path)); return }
    if (/[/\\]/.test(next) || next === '.' || next === '..') { setTitle(noteName(path)); return }
    void rename(path, next)
  }

  const openAbsolute = (target: string) => openFile(target.startsWith(`${vault.root}/`) ? target.slice(vault.root.length + 1) : target)

  return <aside className="base-panel" data-mode={view.openIn ?? 'side'} aria-label={`记录 ${noteName(path)}`} onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented && !(event.target as HTMLElement).closest('.cm-editor')) onClose() }}>
    <div className="base-panel-bar">
      <button type="button" className="base-icon-button" aria-label="打开正文" title="在编辑器里打开并编辑正文" onClick={() => openFile(path)}><ExternalLink size={15} /></button>
      <button type="button" className="base-icon-button" aria-label="关闭" onClick={onClose}><X size={15} /></button>
    </div>
    {movable && note
      ? <input className="base-panel-title" aria-label="标题" value={title} onChange={event => setTitle(event.target.value)} onBlur={commitTitle}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} />
      : <h3 className="base-panel-title">{noteName(path)}</h3>}
    <dl>{catalog.keys.map(property => <div key={property}>
      <dt title={property}>{labelOf(base, property)}</dt>
      <dd><PropertyCell row={row} property={property} placeholder="空" /></dd>
    </div>)}</dl>
    <SubItems path={path} />
    {note && <Comments path={path} />}
    {editable && <Popover label="新建字段" trigger={<button type="button" className="base-quiet"><Plus size={14} aria-hidden="true" />新建字段</button>}>
      {close => <NewField close={close} />}
    </Popover>}
    {editable && note
      ? <div className="base-panel-body"><ProjectFileEditorState.Provider value={null}><BodyEditor owner={owner} path={`${vault.root}/${path}`} onOpenLink={openAbsolute} /></ProjectFileEditorState.Provider></div>
      : body.trim() && <div className="base-panel-body"><FileViewer text={body} path={`${vault.root}/${path}`} onOpenLink={openAbsolute} /></div>}
    <p className="base-panel-path">{path}</p>
    {editable && note && <button type="button" className="base-quiet" onClick={() => void duplicate(path)}><Copy size={14} aria-hidden="true" />复制记录</button>}
    {editable && note && <SaveAsTemplate path={path} />}
    {movable && note && (confirming
      ? <div className="base-panel-confirm" role="alert">
        <span>移到库里的 .trash 目录？</span>
        <button type="button" className="is-danger" onClick={() => { void trash(path); onClose() }}>移到回收站</button>
        <button type="button" onClick={() => setConfirming(false)}>取消</button>
      </div>
      : <button type="button" className="base-quiet" onClick={() => setConfirming(true)}><Trash2 size={14} aria-hidden="true" />删除</button>)}
  </aside>
}

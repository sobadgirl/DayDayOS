import { ChevronRight, ChevronUp, Folder, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import '../features/session-management/session-management.css'

export type DirectoryListing = { path: string; folders: { name: string; path: string }[] }
/** Lists the folders of one directory on the Hermes machine; without a path, the BOT's working directory. */
export type BrowseDirectory = (path?: string) => Promise<DirectoryListing>

/** The folder above, or null at a filesystem root (`/` or `C:\`). */
export function parentDirectory(path: string): string | null {
  const trimmed = path.replace(/(?<=.)[/\\]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (cut < 0 || /^([/\\]|[A-Za-z]:)$/.test(trimmed)) return null
  const parent = trimmed.slice(0, cut)
  return !parent ? '/' : /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent
}

/** `/a/b` → [`/`, `/a`, `/a/b`], each with the name to show. */
function crumbs(path: string): { name: string; path: string }[] {
  const chain: { name: string; path: string }[] = []
  for (let at: string | null = path; at; at = parentDirectory(at)) {
    const parent = parentDirectory(at)
    chain.unshift({ name: parent ? at.slice(parent.length).replace(/^[/\\]+|[/\\]+$/g, '') : at, path: at })
  }
  return chain
}

/**
 * Folder chooser window for pages that cannot open a system dialog on the Hermes machine: a browser,
 * or the desktop app connected to a remote Hermes. Read-only.
 */
export function DirectoryPicker({ browse, initial, note = '选择这台电脑上的项目文件夹（不会移动原有文件）', onSelect, onCancel }: { browse: BrowseDirectory; initial?: string; note?: string; onSelect: (path: string) => void; onCancel: () => void }) {
  const [target, setTarget] = useState(initial || undefined)
  const [listing, setListing] = useState<DirectoryListing>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [showHidden, setShowHidden] = useState(false)
  const [filter, setFilter] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])
  useEffect(() => {
    let current = true
    setLoading(true); setError('')
    browse(target).then(
      result => { if (current) { setListing(result); setLoading(false) } },
      cause => { if (current) { setError(cause instanceof Error ? cause.message : '读不到这个目录。'); setLoading(false) } })
    return () => { current = false }
  }, [target, attempt])
  const shown = error ? target : listing?.path
  const parent = shown ? parentDirectory(shown) : null
  const term = filter.trim().toLocaleLowerCase()
  const visibleFolders = (listing?.folders ?? []).filter(folder => {
    if (!showHidden && folder.name.startsWith('.')) return false
    if (term && !folder.name.toLocaleLowerCase().includes(term)) return false
    return true
  })
  return <dialog ref={dialog} className="sm-dialog sm-native prj-dir-picker" aria-label="选择文件夹"
    // React bubbles `cancel` through the tree; Esc here must not also close the dialog underneath.
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel() }}>
    <header><h2>选择文件夹</h2><button type="button" className="icon-button" aria-label="关闭选择文件夹" onClick={onCancel}>×</button></header>
    <p className="prj-dir-note">{note}</p>
    <div className="prj-dir-bar">
      <button type="button" className="ghost-action" disabled={loading || !parent} onClick={() => parent && setTarget(parent)}><ChevronUp size={14} />上一级</button>
      <nav aria-label="当前位置" title={shown}>{shown ? crumbs(shown).map((crumb, index, all) => <span key={crumb.path}>
        {index > 0 && <ChevronRight size={12} aria-hidden="true" />}
        <button type="button" aria-current={index === all.length - 1 ? 'location' : undefined} disabled={loading} onClick={() => setTarget(crumb.path)}>{crumb.name}</button>
      </span>) : <span>工作目录</span>}</nav>
    </div>
    <div className="prj-dir-filter">
      <input type="search" aria-label="筛选文件夹" placeholder="输入关键词筛选当前目录…" value={filter} onChange={event => setFilter(event.target.value)} />
      <label className="prj-dir-hidden-toggle"><input type="checkbox" checked={showHidden} onChange={event => setShowHidden(event.target.checked)} />显示隐藏文件夹</label>
    </div>
    <div className="prj-dir-list">
      {loading ? <p role="status">正在读取…</p>
        : error ? <div><p role="alert">{error}</p><button type="button" className="ghost-action" onClick={() => setAttempt(value => value + 1)}><RotateCcw size={13} />重试</button>
          <button type="button" className="ghost-action" onClick={() => { setTarget(undefined); setAttempt(value => value + 1) }}>回到工作目录</button></div>
        : visibleFolders.length ? <ul>{visibleFolders.map(folder => <li key={folder.path}><button type="button" onClick={() => { setFilter(''); setTarget(folder.path) }}><Folder size={16} aria-hidden="true" /><span>{folder.name}</span><ChevronRight size={14} aria-hidden="true" /></button></li>)}</ul>
        : <p>{listing?.folders.length ? '没有符合条件的子文件夹。' : '这个文件夹里没有子文件夹。'}</p>}
    </div>
    <footer>
      <button type="button" className="ghost-action" onClick={onCancel}>取消</button>
      <button type="button" className="primary-action" disabled={loading || Boolean(error) || !listing} onClick={() => listing && onSelect(listing.path)}>选择当前文件夹</button>
    </footer>
  </dialog>
}

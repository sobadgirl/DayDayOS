import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { readTextContent } from '../../services/file-text'
import { previewTooLarge } from '../../domain/file-limits'
import { createPortal } from 'react-dom'
import { WikiScope, type WikiScopeValue } from '../wiki-links/wiki-links'
import { baseName, insideRoot, isImagePath, readLocalImage } from './file-links'
import './link-preview.css'

/** 悬停预览的目标：本地路径或网页地址。 */
// 编辑器里的链接悬停又用到本模块，延迟加载以免成环。
const FileViewer = lazy(() => import('../../components/FileViewer').then(module => ({ default: module.FileViewer })))

export type PreviewTarget = { path: string } | { url: string }

export const HOVER_MS = 350
const TEXT_LIMIT = 3000
/** 预览里的链接不再弹预览。 */
const InPreview = createContext(false)

type Content =
  | { kind: 'loading' | 'missing' | 'unavailable' | 'tooLarge' }
  | { kind: 'markdown' | 'text'; path: string; text: string; clipped: boolean }
  | { kind: 'image'; path: string; source: string }
  | { kind: 'folder'; path: string; names: string[] }

async function load(scope: WikiScopeValue, target: PreviewTarget, signal: AbortSignal): Promise<Content> {
  const path = 'path' in target ? target.path.replace(/\/+$/, '') : undefined
  if (!path) return { kind: 'missing' }
  // 悬停会自动读取，只读工作目录内的内容。
  if (!insideRoot(scope, path)) return { kind: 'unavailable' }
  if (isImagePath(path)) return { kind: 'image', path, source: await readLocalImage(scope, path, signal) }
  const query = `?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(scope.profile)}`
  let status: number | undefined
  try {
    const data = await readTextContent(path, scope.profile, signal)
    if (data.truncated) return { kind: 'tooLarge' }
    if (data.binary) return { kind: 'unavailable' }
    const text = data.text
    return { kind: /\.(md|markdown)$/i.test(path) ? 'markdown' : 'text', path, text: text.slice(0, TEXT_LIMIT), clipped: text.length > TEXT_LIMIT }
  } catch (error) {
    if (signal.aborted) throw error
    status = (error as { status?: number })?.status
    if (status === 413) return { kind: 'tooLarge' }
  }
  // 目录读不成文本，按文件夹列出。
  const listing = await fetch(`/api/fs/list${query}`, { credentials: 'include', signal })
  const data = listing.ok ? await listing.json() as { entries?: { name: string }[]; error?: string } : undefined
  if (data && !data.error) return { kind: 'folder', path, names: (data.entries ?? []).map(entry => entry.name).filter(name => !name.startsWith('.')) }
  return { kind: status === 404 ? 'missing' : 'unavailable' }
}

export function LinkPreview({ scope, target, onEdit }: { scope?: WikiScopeValue; target: PreviewTarget; onEdit?: () => void }) {
  const [content, setContent] = useState<Content>({ kind: 'loading' })
  const key = JSON.stringify([scope?.profile, scope?.root, target])
  useEffect(() => {
    if ('url' in target) return
    if (!scope) { setContent({ kind: 'unavailable' }); return }
    const controller = new AbortController()
    setContent({ kind: 'loading' })
    void load(scope, target, controller.signal)
      .then(next => { if (!controller.signal.aborted) setContent(next) })
      .catch(() => { if (!controller.signal.aborted) setContent({ kind: 'unavailable' }) })
    return () => controller.abort()
  }, [key])

  // 网页只显示地址，不代为访问；提供显式打开入口，方便编辑模式下不跳转落光标也能悬停打开。
  if ('url' in target) return <div className="link-preview">
    <p className="link-preview-url">
      <span>{target.url}</span>
      <span className="link-preview-actions">
        {onEdit && <button type="button" className="link-preview-edit" onMouseDown={event => event.preventDefault()} onClick={onEdit}>编辑</button>}
        <a className="link-preview-open" href={target.url} target="_blank" rel="noopener noreferrer">打开链接 ↗</a>
      </span>
    </p>
  </div>
  const path = 'path' in content ? content.path : target.path
  return <div className="link-preview">
    <header className={onEdit ? 'has-action' : undefined}>
      <div className="link-preview-title"><strong>{baseName(path)}</strong><small>{path}</small></div>
      {onEdit && <button type="button" className="link-preview-edit" onMouseDown={event => event.preventDefault()} onClick={onEdit}>编辑</button>}
    </header>
    <div className="link-preview-body">
      {content.kind === 'loading' && <p className="link-preview-note">正在读取…</p>}
      {content.kind === 'missing' && <p className="link-preview-note">找不到这个文件，可能已移动或改名。</p>}
      {content.kind === 'tooLarge' && <p className="link-preview-note">{previewTooLarge}</p>}
      {content.kind === 'unavailable' && <p className="link-preview-note">无法预览，点击打开查看。</p>}
      {content.kind === 'image' && <img src={content.source} alt={baseName(content.path)} />}
      {content.kind === 'folder' && (content.names.length ? <ul>{content.names.slice(0, 30).map(name => <li key={name}>{name}</li>)}</ul> : <p className="link-preview-note">空文件夹</p>)}
      {(content.kind === 'text' || content.kind === 'markdown') && <InPreview.Provider value={true}><WikiScope.Provider value={scope!}><Suspense fallback={null}><FileViewer text={content.text} path={content.path} /></Suspense></WikiScope.Provider></InPreview.Provider>}
      {'clipped' in content && content.clipped && <p className="link-preview-note">仅显示开头部分</p>}
    </div>
  </div>
}

/** 阅读模式里给链接加悬停预览；移到预览框上可以滚动查看。 */
export function HoverPreview({ target, children }: { target: PreviewTarget; children: ReactNode }) {
  const scope = useContext(WikiScope)
  const nested = useContext(InPreview)
  const anchor = useRef<HTMLSpanElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const [box, setBox] = useState<DOMRect>()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  if (nested) return <>{children}</>
  const later = (action: () => void, delay: number) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(action, delay) }
  const show = () => later(() => setBox(anchor.current?.getBoundingClientRect()), HOVER_MS)
  const hide = () => later(() => setBox(undefined), 150)
  const above = box && box.bottom + 340 > window.innerHeight && box.top > window.innerHeight - box.bottom
  return <span ref={anchor} onMouseEnter={show} onMouseLeave={hide} onMouseDown={() => { window.clearTimeout(timer.current); setBox(undefined) }}>
    {children}
    {box && createPortal(<div className="link-preview-float" onMouseEnter={() => window.clearTimeout(timer.current)} onMouseLeave={hide}
      style={{ left: Math.max(8, Math.min(box.left, window.innerWidth - 392)), ...(above ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }) }}>
      <LinkPreview scope={scope} target={target} />
    </div>, document.body)}
  </span>
}

import { ArrowUp, Folder, LoaderCircle, RotateCcw } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { FileContent } from '../domain/types'
import { hasDecodeLoss } from '../features/live-file/text-format'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { LiveFileSession } from './LiveFileSession'
import { Select } from './ui/Select'
import { BinaryFilePreview, binaryVisualKind } from './FileVisualPreview'
import './file-reading.css'

export type FileRoot = { path: string; label?: string | null }
export type FileEditorProps = {
  file: FileContent | null
  /** 读写通道。提供时编辑自动写盘并同步外部修改；不提供则只读。 */
  live?: LiveFileSource
  onDirtyChange?: (dirty: boolean) => void
  contextKey?: string
  loading?: boolean
  error?: string
  onRetry?: () => void
  className?: string
  headerActions?: ReactNode
  /** Enables image and PDF previews; names the profile that owns the file. */
  previewProfile?: string
  /** Opens a local file linked from a Markdown document. */
  onOpenLink?: (path: string) => void
  /** Markdown 打开时的默认显示，默认阅读。 */
  defaultView?: 'reading' | 'live'
}

/**
 * 全站唯一的文件查看与编辑组件：文本文件一律用 CodeMirror（Markdown 另有阅读模式），
 * 图片和 PDF 走预览。业务页面只提供内容和读写通道。
 */
export function FileEditor({ file, live, onDirtyChange, contextKey = '', loading = false, error, onRetry, className = '', headerActions, previewProfile, onOpenLink, defaultView }: FileEditorProps) {
  const visual = file && previewProfile ? binaryVisualKind(file.path) : null
  // 能否编辑在打开文件时决定一次；之后保存回写的内容不改变这个判断。
  const editable = useMemo(() => Boolean(live && file && !file.truncated && !hasDecodeLoss(file.text)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [contextKey, file?.path, file === null, Boolean(live)])

  return <section className={`file-editor-panel is-live-file ${className}`} aria-label="文件内容" aria-busy={loading}>
    {loading && !file && <div className="hl-chat-loading" role="status"><LoaderCircle size={17} />正在读取文件…</div>}
    {error && <div className="hl-chat-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry}><RotateCcw size={13} />重试</button>}</div>}
    {!file ? !loading && !error && <div className="file-editor-empty">从文件列表选择一个文件。</div>
      : visual || file.binary ? <>
        <header>
          <div><strong title={file.path}>{file.path}</strong><small role="status">文件内容</small></div>
          {headerActions && <div className="file-editor-actions">{headerActions}</div>}
        </header>
        {visual ? <BinaryFilePreview path={file.path} profile={previewProfile!} kind={visual} /> : <div className="file-editor-empty">这是二进制文件，不能直接编辑为文本。</div>}
      </>
      : <LiveFileSession key={`${contextKey}:${file.path}:${editable}`} file={file} source={editable ? live : undefined} headerActions={headerActions} onDirtyChange={onDirtyChange} onOpenLink={onOpenLink} defaultView={defaultView} />}
  </section>
}

function normalizePath(path: string) { return path === '/' ? '/' : path.replace(/\/+$/, '') }
export function FileNavigation({ path = '', roots = [], onNavigatePath, disabled = false, compact = false }: { path?: string; roots?: FileRoot[]; onNavigatePath?: (path: string) => void; disabled?: boolean; compact?: boolean }) {
  const current = normalizePath(path)
  const activeRoot = [...roots].sort((left, right) => right.path.length - left.path.length).find(root => {
    const base = normalizePath(root.path)
    return current === base || current.startsWith(base === '/' ? '/' : `${base}/`)
  })
  const rootPath = activeRoot ? normalizePath(activeRoot.path) : undefined
  const parent = current.slice(0, current.lastIndexOf('/')) || (current.startsWith('/') ? '/' : '')
  const canGoUp = Boolean(onNavigatePath && current && parent && current !== '/' && current !== rootPath)
  // Show the native project root name and its relative directory, keeping the full path available.
  const rootName = activeRoot?.label || rootPath?.split('/').pop() || '/'
  const remaining = rootPath ? current.slice(rootPath.length).replace(/^\/+/, '') : ''
  const displayPath = compact && rootPath ? [rootName, remaining].filter(Boolean).join(rootName === '/' ? '' : ' / ') : path
  return <nav className="file-navigation" aria-label="文件夹导航">
    <div className="file-navigation-actions">
      {(!compact || canGoUp) && <button type="button" className="ghost-action" onClick={() => canGoUp && onNavigatePath?.(parent)} disabled={disabled || !canGoUp}><ArrowUp size={14} />上一级</button>}
      {rootPath && (!compact || rootPath !== current) && <button type="button" className="ghost-action" onClick={() => onNavigatePath?.(rootPath)} disabled={disabled || !onNavigatePath || current === rootPath}><Folder size={14} />根目录</button>}
      {roots.length > 1 && <div className="file-root-select"><span>项目目录</span><Select aria-label="选择项目根目录" value={activeRoot?.path ?? ''} placeholder="选择目录" disabled={disabled || !onNavigatePath} onChange={value => { if (value) onNavigatePath?.(value) }} options={roots.map(root => ({ value: root.path, label: root.label || root.path, description: root.label ? root.path : undefined }))} /></div>}
    </div>
    <div className="path-breadcrumb" title={path}>{compact && <Folder size={14} aria-hidden="true" />}<strong>{displayPath || '工作目录'}</strong></div>
  </nav>
}

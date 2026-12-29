import { ArrowUp, Folder, LoaderCircle, Maximize2, RotateCcw } from 'lucide-react'
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { previewTooLarge } from '../domain/file-limits'
import type { FileContent } from '../domain/types'
import { LaserPointerButton } from '../features/laser-pointer/LaserPointerButton'
import { useLaserAvailabilitySync, useLaserPointer } from '../features/laser-pointer/LaserPointerContext'
import { LASER_POINTER_SHORTCUT, usePointerScopedShortcut } from '../features/laser-pointer/shortcut'
import { hasDecodeLoss } from '../features/live-file/text-format'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { useViewerFullscreen, ViewerFullscreenBar } from '../features/viewers/ViewerFullscreen'
import { LiveFileSession } from './LiveFileSession'
import { Select } from './ui/Select'
import { BinaryFilePreview, binaryVisualKind } from './FileVisualPreview'
import './file-reading.css'

const BINARY_FULLSCREEN_META: Partial<Record<NonNullable<ReturnType<typeof binaryVisualKind>>, { badge: string; label: string }>> = {
  pdf: { badge: 'PDF 全屏', label: '全屏查看 PDF' },
  pptx: { badge: 'PPT 全屏', label: '全屏查看 PPT' },
  image: { badge: '图片全屏', label: '全屏查看图片' },
}

export type FileRoot = { path: string; label?: string | null }
/** 透传当前工作区的文件头路径根目录（供引用弹窗 `FilePeek`、嵌入数据库等下层编辑器复用）。 */
export const FileDisplayRootsContext = createContext<readonly FileRoot[] | undefined>(undefined)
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
  /** 文件所属的 profile，用于读取二进制预览。 */
  previewProfile?: string
  /** 受控的文件预览全屏状态（由 URL 驱动时传入）。 */
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  /** Opens a local file linked from a Markdown document. */
  onOpenLink?: (path: string, options?: { newTab?: boolean }) => void
  /** Markdown 打开时的默认显示，默认阅读。 */
  defaultView?: 'reading' | 'live'
  /** 未打开文件时的空态提示。 */
  emptyMessage?: string
  /** 所属项目的根目录列表；文件位于其中时文件头从项目根目录名开始显示，悬停保留完整路径。 */
  displayRoots?: readonly FileRoot[]
  /** 当前编辑器是否处于可见激活态；后台常驻标签传 false 以暂停副作用请求。 */
  active?: boolean
}

/**
 * 全站唯一的文件查看与编辑组件：文本文件一律用 CodeMirror（Markdown 另有阅读模式），
 * 图片、PDF、Office 等二进制文件走预览。业务页面只提供内容和读写通道。
 */
export function FileEditor({ file, live, onDirtyChange, contextKey = '', loading = false, error, onRetry, className = '', headerActions, previewProfile, previewFullscreen, onPreviewFullscreenChange, onOpenLink, defaultView, emptyMessage = '从文件列表选择一个文件。', displayRoots, active = true }: FileEditorProps) {
  const sectionRef = useRef<HTMLElement>(null)
  const laser = useLaserPointer()
  const inheritedDisplayRoots = useContext(FileDisplayRootsContext)
  const effectiveDisplayRoots = displayRoots ?? inheritedDisplayRoots
  const visual = file && previewProfile ? binaryVisualKind(file.path) : null
  const displayPath = file ? formatProjectFilePath(file.path, effectiveDisplayRoots) : ''
  const name = file ? file.path.split(/[\\/]/).at(-1)! : ''
  const binaryFullscreenMeta = visual ? BINARY_FULLSCREEN_META[visual] : undefined
  const canFullscreenBinary = Boolean(binaryFullscreenMeta)
  const isFullscreenControlled = onPreviewFullscreenChange !== undefined
  const [innerBinaryFullscreen, setInnerBinaryFullscreen] = useState(false)
  const binaryFullscreen = Boolean(canFullscreenBinary && (isFullscreenControlled ? previewFullscreen : innerBinaryFullscreen))
  const setBinaryFullscreen = useCallback((next: boolean) => {
    if (!isFullscreenControlled) setInnerBinaryFullscreen(next)
    onPreviewFullscreenChange?.(next)
  }, [isFullscreenControlled, onPreviewFullscreenChange])
  const { exitBtnRef: binaryExitBtnRef, rememberTrigger: rememberBinaryTrigger } = useViewerFullscreen({
    active: binaryFullscreen,
    blockEscape: laser.active,
    onExit: () => setBinaryFullscreen(false),
  })
  const canUseBinaryLaser = Boolean(visual && laser.available)
  useLaserAvailabilitySync(canUseBinaryLaser, active && Boolean(visual))
  usePointerScopedShortcut({
    enabled: active && canUseBinaryLaser,
    shortcut: LASER_POINTER_SHORTCUT,
    scopeRef: sectionRef,
    onTrigger: laser.startSpacePress,
  })
  // 能否编辑在打开文件时决定一次；之后保存回写的内容不改变这个判断。
  const editable = useMemo(() => Boolean(live && file && !file.truncated && !hasDecodeLoss(file.text)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [contextKey, file?.path, file === null, Boolean(live)])

  return <section ref={sectionRef} className={`file-editor-panel is-live-file${laser.active && canUseBinaryLaser ? ' is-laser-enabled' : ''} ${className}`} aria-label="文件内容" aria-busy={loading}>
    {loading && !file && <div className="hl-chat-loading" role="status"><LoaderCircle size={17} />正在读取文件…</div>}
    {error && <div className="hl-chat-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry}><RotateCcw size={13} />重试</button>}</div>}
    {!file ? !loading && !error && <div className="file-editor-empty">{emptyMessage}</div>
      : file.truncated && !visual ? <>
        <header><div><strong title={file.path}>{displayPath}</strong></div>{headerActions && <div className="file-editor-actions">{headerActions}</div>}</header>
        <div className="file-editor-empty" role="alert">{previewTooLarge}</div>
      </> : visual || file.binary ? <>
        <header>
          <div><strong title={file.path}>{displayPath}</strong><small role="status">文件内容</small></div>
          {headerActions && <div className="file-editor-actions">{headerActions}</div>}
        </header>
        {visual && (canUseBinaryLaser || canFullscreenBinary) && (
          <div className={`file-reading-toolbar${canUseBinaryLaser ? ' has-laser-center' : ''}`}>
            <div className="viewer-toolbar-left" aria-hidden="true" />
            {canUseBinaryLaser && (
              <div className="viewer-toolbar-center">
                <LaserPointerButton active={laser.active} onToggle={laser.toggle} />
              </div>
            )}
            <div className="viewer-toolbar-actions">
              {binaryFullscreenMeta && (
                <button
                  type="button"
                  className="html-preview-toolbar-btn is-fullscreen"
                  aria-label="全屏查看"
                  title={binaryFullscreenMeta.label}
                  onClick={() => {
                    rememberBinaryTrigger()
                    setBinaryFullscreen(true)
                  }}
                >
                  <Maximize2 size={14} aria-hidden="true" />
                  <span>全屏查看</span>
                </button>
              )}
            </div>
          </div>
        )}
        {visual ? (
          <div
            className={binaryFullscreen ? 'file-reading-surface is-binary-preview is-viewer-fullscreen' : 'file-reading-surface is-binary-preview'}
            role={binaryFullscreen ? 'dialog' : 'region'}
            aria-modal={binaryFullscreen || undefined}
            aria-label={binaryFullscreen && binaryFullscreenMeta ? `${name} 全屏视图` : '文件预览'}
            tabIndex={binaryFullscreen ? 0 : undefined}
          >
            {binaryFullscreen && binaryFullscreenMeta && (
              <ViewerFullscreenBar
                name={name}
                path={file.path}
                badge={binaryFullscreenMeta.badge}
                exitBtnRef={binaryExitBtnRef}
                centerActions={canUseBinaryLaser ? <LaserPointerButton active={laser.active} onToggle={laser.toggle} /> : undefined}
                onExit={() => setBinaryFullscreen(false)}
              />
            )}
            <div key="body" className="viewer-fullscreen-body">
              <BinaryFilePreview path={file.path} profile={previewProfile!} kind={visual} onDirtyChange={onDirtyChange} onEscape={binaryFullscreen && !laser.active ? () => setBinaryFullscreen(false) : undefined} />
            </div>
          </div>
        ) : <div className="file-editor-empty">这是二进制文件，不能直接编辑为文本。</div>}
      </>
      : <FileDisplayRootsContext.Provider value={effectiveDisplayRoots}>
        <LiveFileSession key={`${contextKey}:${file.path}:${editable}`} file={file} source={editable ? live : undefined} headerActions={headerActions} onDirtyChange={onDirtyChange} onOpenLink={onOpenLink} defaultView={defaultView} profile={previewProfile} displayPath={displayPath} previewFullscreen={previewFullscreen} onPreviewFullscreenChange={onPreviewFullscreenChange} active={active} scopeRef={sectionRef} />
      </FileDisplayRootsContext.Provider>}
  </section>
}

function normalizePath(path: string) { return path === '/' ? '/' : path.replace(/\/+$/, '') }
function matchFileRoot(path: string, roots: readonly FileRoot[] = []) {
  const current = normalizePath(path)
  if (!current) return undefined
  return [...roots]
    .map(root => ({ root, rootPath: normalizePath(root.path) }))
    .filter(item => item.rootPath && (current === item.rootPath || current.startsWith(item.rootPath === '/' ? '/' : `${item.rootPath}/`)))
    .sort((left, right) => right.rootPath.length - left.rootPath.length)[0]
}
export function formatProjectFilePath(path: string, roots: readonly FileRoot[] = []): string {
  const matched = matchFileRoot(path, roots)
  if (!matched) return path
  const current = normalizePath(path)
  const rootName = matched.root.label || matched.rootPath.split('/').pop() || '/'
  const remaining = current.slice(matched.rootPath.length).replace(/^\/+/, '')
  if (!remaining) return rootName
  return rootName === '/' ? `/${remaining}` : `${rootName}/${remaining}`
}
export function FileNavigation({ path = '', roots = [], onNavigatePath, disabled = false, compact = false }: { path?: string; roots?: FileRoot[]; onNavigatePath?: (path: string) => void; disabled?: boolean; compact?: boolean }) {
  const current = normalizePath(path)
  const matched = matchFileRoot(path, roots)
  const activeRoot = matched?.root
  const rootPath = matched?.rootPath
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

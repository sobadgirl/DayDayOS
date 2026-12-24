import { ArrowLeft, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import type { FileContent, FileItem } from '../domain/types'
import { FileWorkspacePanel } from './FileWorkspacePanel'
import type { SessionArtifact } from '../features/session-artifacts/collect'
import { ConversationSideOverview } from './ConversationSideOverview'
import { useWorkspacePanels, WorkspacePanelTabs, WorkspacePane } from './WorkspacePanels'
import './workspace-layout.css'
import './conversation-workspace.css'

/** One thing at a time: artifacts, the file tree, or one file. `from` is where leaving the file returns to. */
export type ConversationSideState = { open: boolean; view: 'overview' | 'files' | 'file'; from?: 'overview' | 'files'
  /** Dragged width in px, shared by every view. Absent until the user resizes. */
  width?: number }
const SIDE_MIN = 280, CHAT_MIN = 360
export type ConversationSideActions = { onOpenFiles: () => void; sideOpen: boolean; onToggleSide: () => void; onOpenDelivery?: (path: string) => void }

type Props = {
  /** Directory tree root. The app passes the project root, never a plain cwd. */
  filesRoot?: string
  /** Why there is no tree to browse; shown instead of it. */
  filesUnavailable?: string
  previewProfile?: string
  artifacts?: SessionArtifact[]
  artifactsPartial?: boolean
  /** Controlled by the host so the open choice survives conversation switches. */
  side?: ConversationSideState
  onSideChange?: (side: ConversationSideState) => void
  cwd?: string
  path: string
  routePath?: string | null
  files: FileItem[]
  file?: FileContent | null
  filePath?: string
  contextKey: string
  loading: boolean
  error?: string
  fileLoading: boolean
  fileError?: string
  onRetry: () => void
  onRetryFile: () => void
  onNavigate: (path: string) => void | boolean
  onOpenFile: (file: FileItem) => boolean | void
  onCloseFile: () => boolean | void
  loadFolder: (path: string) => Promise<FileItem[]>
  /** 变化时静默重读已展开的子目录。 */
  treeRefreshSignal?: unknown
  fileActions?: (showChat: () => void) => ReactNode
  children: (actions: ConversationSideActions) => ReactNode
}

/** Same native file reader, scoped to the selected conversation's cwd and stored identity. */
export function ConversationWorkspace({ cwd, path, routePath, files, file, filePath, contextKey, loading, error, fileLoading, fileError, onRetry, onRetryFile, onNavigate, onOpenFile, onCloseFile, loadFolder, treeRefreshSignal, fileActions, previewProfile, filesRoot, filesUnavailable, children, artifacts = [], artifactsPartial, side: controlledSide, onSideChange }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const directoryTarget = routePath === undefined ? path : routePath
  const previousRoute = useRef({ directoryTarget, filePath })
  const acceptedDirectory = useRef<string | null>(null)
  const panels = useWorkspacePanels('chat', {
    containerRef, compactWidth: 900, compactQuery: '(max-width: 1100px)',
    continuityKey: JSON.stringify([contextKey, directoryTarget, filePath]),
    availablePanels: ['chat', 'files'],
  })
  const [localSide, setLocalSide] = useState<ConversationSideState>({ open: true, view: 'overview' })
  const side = controlledSide ?? localSide
  const sideRef = useRef(side)
  sideRef.current = side
  const changeSide = (change: Partial<ConversationSideState>) => {
    const next = { ...sideRef.current, ...change }
    sideRef.current = next
    setLocalSide(next)
    onSideChange?.(next)
  }
  const view = side.view === 'file' && !cwd ? 'overview' : side.view
  const noTree = view === 'files' && Boolean(filesUnavailable)
  const treeRoot = filesRoot ?? cwd
  const sideVisible = panels.compact ? panels.active === 'files' : side.open
  const openFiles = () => { changeSide({ open: true, view: 'files' }); panels.show('files') }
  // Leaving a file view drops the opened file, so browsing never starts on the last artifact.
  const dismissing = useRef(false)
  const dismissFile = () => {
    if (!filePath) return
    dismissing.current = true
    acceptedDirectory.current = null
    if (onCloseFile() === false) dismissing.current = false
  }
  const backToOverview = () => { dismissFile(); changeSide({ view: 'overview' }) }
  const browseFiles = () => {
    if (sideRef.current.view !== 'files') dismissFile()
    openFiles()
  }
  const closeSide = () => { changeSide({ open: false }); panels.show('chat') }
  const toggleSide = () => {
    if (sideVisible) closeSide()
    else { changeSide({ open: true }); panels.show('files') }
  }
  const showFile = (from: ConversationSideState['from']) => { changeSide({ open: true, view: 'file', from }); panels.show('files') }
  const backFromFile = () => {
    const target = sideRef.current.from === 'files' ? 'files' : 'overview'
    dismissFile()
    changeSide({ view: target })
  }
  const openArtifact = (artifact: SessionArtifact) => {
    // Navigating to the file already routed is a no-op that reports false; only the view needs to come back.
    if (artifact.path === filePath) { showFile('overview'); return }
    // The host may still refuse the navigation.
    if (onOpenFile({ name: artifact.name, path: artifact.path, kind: 'file', meta: '', color: 'var(--mute)' }) !== false) showFile('overview')
  }
  const openFromTree = (item: FileItem) => {
    const accepted = item.path && item.path === filePath ? true : onOpenFile(item)
    if (accepted !== false) showFile('files')
    return accepted !== false
  }
  useEffect(() => {
    const previous = previousRoute.current
    previousRoute.current = { directoryTarget, filePath }
    const directoryNavigation = previous.directoryTarget !== directoryTarget ||
      previous.filePath !== filePath && acceptedDirectory.current !== null && acceptedDirectory.current === directoryTarget
    acceptedDirectory.current = null
    // Dropping the file on purpose must not also switch the compact pane to the chat.
    const dismissed = dismissing.current && !filePath
    dismissing.current = false
    if (dismissed) return
    // A routed file opens alone; one reached by link or history returns to the tree.
    if (filePath) showFile(sideRef.current.view === 'file' ? sideRef.current.from : 'files')
    else if (directoryNavigation) openFiles()
    else panels.show('chat')
  }, [directoryTarget, filePath, panels.show])
  const bodyRef = useRef<HTMLDivElement>(null)
  // Dragging writes the CSS variable directly; the host only learns the final width.
  const dragWidth = useRef<number | null>(null)
  const applyWidth = (width: number) => {
    const total = bodyRef.current?.getBoundingClientRect().width ?? 0
    const next = Math.round(Math.max(SIDE_MIN, total ? Math.min(width, total - CHAT_MIN) : width))
    containerRef.current?.style.setProperty('--side-width', `${next}px`)
    return next
  }
  const dragSide = (event: PointerEvent<HTMLDivElement>) => {
    const body = bodyRef.current
    if (!body || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    dragWidth.current = applyWidth(body.getBoundingClientRect().right - event.clientX)
  }
  const finishDrag = () => {
    containerRef.current?.removeAttribute('data-resizing')
    if (dragWidth.current !== null) changeSide({ width: dragWidth.current })
    dragWidth.current = null
  }
  const nudgeSide = (delta: number) => {
    const pane = bodyRef.current?.querySelector('.conversation-files-pane')
    if (pane) changeSide({ width: applyWidth(pane.getBoundingClientRect().width + delta) })
  }
  const navigateDirectory = (target: string) => {
    acceptedDirectory.current = null
    // App navigation acknowledges the guard synchronously. A rejected action
    // must not leave an intent for a later close or directory read response.
    const accepted = onNavigate(target) === true
    if (accepted) acceptedDirectory.current = target
    return accepted
  }
  return <div ref={containerRef} className="wl-workspace conversation-workspace" data-compact={panels.compact} data-has-file={Boolean(filePath)} data-has-files={Boolean(cwd)} data-side={side.open ? view : 'closed'}
    style={side.width ? { '--side-width': `${side.width}px` } as CSSProperties : undefined}>
    <WorkspacePanelTabs panels={panels} items={[{ id: 'chat', label: '对话' }, { id: 'files', label: '产物与文件' }]} />
    <div className="conversation-workspace-body" ref={bodyRef}>
      <WorkspacePane panels={panels} id="chat" label="当前会话" heading={false} className="conversation-chat-pane">
        {children({ onOpenFiles: browseFiles, sideOpen: sideVisible, onToggleSide: toggleSide,
          // The file view needs a working directory.
          onOpenDelivery: cwd ? path => openArtifact({ path, name: path.split('/').filter(Boolean).at(-1) ?? path, kind: 'file', absolute: true }) : undefined })}
      </WorkspacePane>
      {!panels.compact && side.open && <div className="conversation-side-resizer" role="separator" aria-orientation="vertical" aria-label="调整侧栏宽度" tabIndex={0}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          containerRef.current?.setAttribute('data-resizing', 'true')
        }}
        onPointerMove={dragSide} onLostPointerCapture={finishDrag}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault(); nudgeSide(event.key === 'ArrowLeft' ? 24 : -24)
        }} />}
      <WorkspacePane panels={panels} id="files" label="会话侧栏" hidden={!panels.compact && !side.open} heading={false} className="conversation-files-pane">
        {view === 'overview' && <ConversationSideOverview artifacts={artifacts} cwd={cwd} partial={artifactsPartial}
          onClose={panels.compact ? undefined : closeSide} onOpenFiles={browseFiles} onOpenArtifact={openArtifact} />}
        {/* Read-only. Stays mounted to keep the reading position across the artifact list. */}
        {noTree && <div className="conversation-side-files">
          <div className="conversation-side-bar">
            <button type="button" className="ghost-action" onClick={backToOverview}><ArrowLeft size={14} />返回产物</button>
            {!panels.compact && <button type="button" className="icon-button" onClick={closeSide} aria-label="关闭侧栏"><X size={16} /></button>}
          </div>
          <p className="conversation-side-note" role="status">{filesUnavailable}</p>
        </div>}
        <div className="conversation-side-files" hidden={view === 'overview' || noTree}>
        <div className="conversation-side-bar">
          <button type="button" className="ghost-action" onClick={view === 'file' ? backFromFile : backToOverview}><ArrowLeft size={14} />{view === 'file' && side.from === 'files' ? '返回文件树' : '返回产物'}</button>
          {!panels.compact && <button type="button" className="icon-button" onClick={closeSide} aria-label="关闭侧栏"><X size={16} /></button>}
        </div>
        <FileWorkspacePanel
          contextKey={contextKey}
          previewProfile={previewProfile}
          surface={view === 'file' ? 'editor' : 'tree'}
          files={files}
          path={path}
          roots={treeRoot ? [{ path: treeRoot }] : []}
          selectedFilePath={filePath ?? null}
          fileContent={file ?? null}
          loadFolder={loadFolder}
          treeRefreshSignal={treeRefreshSignal}
          onOpenFile={openFromTree}
          // A followed link keeps the same way back as the document it came from.
          onOpenLink={item => {
            const accepted = onOpenFile(item)
            if (accepted !== false) showFile(sideRef.current.from)
            return accepted
          }}
          onOpenFolder={item => item.path && navigateDirectory(item.path)}
          onNavigatePath={navigateDirectory}
          loading={loading}
          error={error}
          onRetry={onRetry}
          fileLoading={fileLoading}
          fileError={fileError}
          onRetryFile={onRetryFile}
          fileActions={fileActions?.(() => panels.show('chat'))}
          treeLabel="会话文件目录"
          editorLabel="会话文件"
          emptyMessage="这个目录暂时没有文件。"
          className="conversation-file-workspace"
        />
        </div>
      </WorkspacePane>
    </div>
  </div>
}

import { ArrowLeft, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import type { Bot, ChatMessage, FileContent, FileItem, SessionSummary } from '../domain/types'
import { ChatView, type ChatViewProps } from './ChatView'
import { CollapsedChatRail, type CollapsedRailController } from './CollapsedChatRail'
import { FileWorkspacePanel, type FileRoot } from './FileWorkspacePanel'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { Select } from './ui/Select'
import { PaneResizer, usePaneWidth } from './PaneResizer'
import { useWorkspacePanels, WorkspacePane, WorkspacePanelTabs } from './WorkspacePanels'
import './workspace.css'
import './workspace-layout.css'
import './adaptive-workspace.css'

export type ImmersiveWorkspaceViewProps = {
  title: string
  files: FileItem[]
  loadFolder?: (path: string) => Promise<FileItem[]>
  connectionNotice?: ReactNode
  fileContent: FileContent | null
  selectedFilePath?: string | null
  bot?: Bot | null
  messages: ChatMessage[]
  isStreaming: boolean
  session?: SessionSummary
  sessions: SessionSummary[]
  projectHistory?: ChatViewProps['projectHistory']
  collapsedRail?: CollapsedRailController
  onOpenFile: (file: FileItem) => boolean | void
  onOpenFolder: (file: FileItem) => void | boolean
  /** 实时编辑的读写通道；提供时文件随输入自动保存，并同步外部修改。 */
  liveFile?: LiveFileSource['io'] | null
  /** 静默重读当前目录（外部新建或删除了文件）。 */
  onRefreshFiles?: () => void
  onSend: ChatViewProps['onSend']
  chatOptions?: Pick<ChatViewProps, 'composerApi' | 'request' | 'runtimeSessionId' | 'cwd' | 'hasOlder' | 'loadingOlder' | 'olderError' | 'onLoadOlder' | 'onTitleChanged' | 'projectName' | 'projectLoading' | 'contextError' | 'onRetryContext' | 'onOpenProject' | 'onOpenBot' | 'sessionActions' | 'sessionMenu' | 'onEditTitle' | 'draftScope' | 'focusRequest' | 'workspaceOwner' | 'contextPresentation' | 'draftBotSelection' | 'navigationFocus' | 'onNavigationFocusHandled' | 'busyInput' | 'pendingRequests'>
  onStop: () => void
  onSessionChange: (sessionId: string) => void | boolean
  onNewSession: () => void | boolean
  onExit: () => void
  loading?: boolean
  error?: string
  onRetry?: () => void
  path?: string
  routePath?: string | null
  roots?: FileRoot[]
  onNavigatePath?: (path: string) => void | boolean
  onDirtyChange?: (dirty: boolean) => void
  fileLoading?: boolean
  fileError?: string
  onRetryFile?: () => void
  filesLoading?: boolean
  filesError?: string
  onRetryFiles?: () => void
  fileContextKey?: string
  fileOwnerName?: string
  previewProfile?: string
  fileActions?: (showChat: () => void) => ReactNode
}

function DirectoryHistory({ session, sessions, onSessionChange, onNewSession, interactionProps }: Pick<ImmersiveWorkspaceViewProps, 'session' | 'sessions' | 'onSessionChange' | 'onNewSession'> & { interactionProps?: HTMLAttributes<HTMLDivElement> }) {
  const choices = [{ value: '', label: '新会话' }, ...sessions.map(item => ({ value: item.id, label: item.title }))]
  if (session && !choices.some(row => row.value === session.id)) choices.push({ value: session.id, label: session.title })
  return <div className="workspace-history" {...interactionProps}>
    <Select aria-label="切换工作区会话" value={session?.id ?? ''} options={choices} onChange={id => id ? onSessionChange(id) : onNewSession()} />
    <button type="button" className="ghost-action" onClick={onNewSession} aria-label="新建会话" title="新建会话"><Plus size={15} /></button>
  </div>
}

export function ImmersiveWorkspaceView({ title, files, loadFolder, connectionNotice, fileContent, selectedFilePath, bot, messages, isStreaming, session, sessions, projectHistory, collapsedRail, onOpenFile, onOpenFolder, liveFile, onRefreshFiles, onSend, onStop, onSessionChange, onNewSession, onExit, loading = false, error, onRetry, path, routePath, roots, onNavigatePath, onDirtyChange, fileLoading, fileError, onRetryFile, filesLoading, filesError, onRetryFiles, fileContextKey, fileOwnerName, previewProfile, chatOptions, fileActions }: ImmersiveWorkspaceViewProps) {
  const workspaceRef = useRef<HTMLDivElement>(null)
  const [chatWidth, setChatWidth] = usePaneWidth('chat')
  const routeFile = selectedFilePath === undefined ? fileContent?.path : selectedFilePath
  const directoryTarget = routePath === undefined ? path : routePath
  const previousRoute = useRef({ directoryTarget, routeFile })
  const acceptedDirectory = useRef<string | null>(null)
  const panels = useWorkspacePanels('files', { containerRef: workspaceRef, compactWidth: 900,
    compactQuery: '(max-width: 900px)',
    continuityKey: JSON.stringify([fileContextKey, directoryTarget, routeFile]), availablePanels: ['files', 'chat'],
    storageKey: 'hermes.lite.immersive.panels',
  })
  useEffect(() => {
    const previous = previousRoute.current
    previousRoute.current = { directoryTarget, routeFile }
    const directoryNavigation = previous.directoryTarget !== directoryTarget ||
      previous.routeFile !== routeFile && acceptedDirectory.current !== null && acceptedDirectory.current === directoryTarget
    acceptedDirectory.current = null
    if (routeFile || directoryNavigation) panels.show('files')
  }, [directoryTarget, routeFile, panels.show])
  // 对话里每有一个工具执行完、或回复开始/结束，就立即检查一次打开的文件和目录：
  // Agent 改文件时几乎即时看到，不必等定时检查。
  const agentSignal = useMemo(() => {
    let finished = 0
    for (const message of messages) for (const call of message.toolCalls ?? []) if (call.status !== 'running') finished++
    return `${finished}:${isStreaming ? 1 : 0}`
  }, [messages, isStreaming])
  const live = useMemo(() => liveFile ? { io: liveFile, signal: agentSignal } : undefined, [liveFile, agentSignal])
  const refreshFiles = useRef(onRefreshFiles)
  refreshFiles.current = onRefreshFiles
  const lastSignal = useRef(agentSignal)
  useEffect(() => {
    if (lastSignal.current === agentSignal) return
    lastSignal.current = agentSignal
    refreshFiles.current?.()
  }, [agentSignal])
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') refreshFiles.current?.() }
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => { window.removeEventListener('focus', wake); document.removeEventListener('visibilitychange', wake) }
  }, [])
  const openFile = (file: FileItem) => {
    const accepted = onOpenFile(file)
    if (accepted !== false) panels.show('files')
    return accepted
  }
  const openFolder = (file: FileItem) => { acceptedDirectory.current = null; if (onOpenFolder(file) === true && file.path) acceptedDirectory.current = file.path }
  const navigateDirectory = (target: string) => {
    acceptedDirectory.current = null
    const accepted = onNavigatePath?.(target) === true
    if (accepted) acceptedDirectory.current = target
    return accepted
  }
  const refItem = (path: string) => ({ name: path.split('/').filter(Boolean).at(-1) ?? path, path, meta: '', color: 'var(--mute)' })
  const changeSession = (id: string) => { if (onSessionChange(id) === true) panels.show('chat') }
  const newSession = () => { if (onNewSession() === true) panels.show('chat') }
  const visibleHistory = projectHistory ? { ...projectHistory, onSelect: (nextBot: Bot, nextSession: SessionSummary) => {
    const accepted = projectHistory.onSelect(nextBot, nextSession)
    if (accepted === true) panels.show('chat')
    return accepted
  } } : undefined
  return <div ref={workspaceRef} data-chat-resized={chatWidth !== undefined || undefined} style={chatWidth !== undefined ? { '--wl-chat-width': `${chatWidth}px` } as CSSProperties : undefined} data-compact={panels.compact} className="immersive-workspace wl-workspace wl-immersive-workspace" aria-label={`${title} 沉浸工作区`}>
    {/* Wide layouts keep exit in the file sidebar so the columns start at the very top. */}
    {panels.compact && <header className="wl-mode-toolbar"><button type="button" className="ghost-action" onClick={onExit}><ArrowLeft size={16} aria-hidden="true" />退出沉浸式工作模式</button><strong title={title}>{title}</strong></header>}
    {connectionNotice && <div className="immersive-connection-notice">{connectionNotice}</div>}
    <WorkspacePanelTabs panels={panels} items={[{ id: 'files', label: '文件' }, { id: 'chat', label: '聊天' }]} />
    <div className="wl-columns">
      <WorkspacePane panels={panels} id="files" label="文件工作区" className="wl-immersive-files" heading={false}>
        <FileWorkspacePanel
          lead={!panels.compact && <button type="button" className="wl-pane-toggle wl-exit" onClick={onExit} aria-label="退出沉浸式工作模式" title={`退出沉浸式工作模式 · ${title}`}><ArrowLeft size={14} aria-hidden="true" /><span className="wl-exit-label">退出沉浸式工作模式</span></button>}
          contextKey={fileContextKey ?? bot?.id ?? ''}
          files={files}
          path={path}
          roots={roots}
          selectedFilePath={routeFile ?? null}
          fileContent={fileContent}
          loadFolder={loadFolder}
          onOpenFile={openFile}
          onOpenLink={openFile}
          onOpenFolder={openFolder}
          onNavigatePath={onNavigatePath ? navigateDirectory : undefined}
          live={live}
          defaultView="live"
          previewProfile={previewProfile}
          treeRefreshSignal={agentSignal}
          onDirtyChange={onDirtyChange}
          loading={filesLoading}
          error={filesError}
          onRetry={onRetryFiles}
          fileLoading={fileLoading}
          fileError={fileError}
          onRetryFile={onRetryFile}
          fileActions={fileActions?.(() => panels.show('chat'))}
          treeExtras={fileOwnerName && <p className="wl-file-owner" title={`文件所属 BOT · ${fileOwnerName}`}>文件所属 BOT · {fileOwnerName}</p>}
          treeLabel="文件目录"
          editorLabel="文件预览"
          panelTabsLabel="沉浸文件面板"
          // 手动加宽对话栏后，文件区仍尽量保持目录和编辑器并排。
          compactWidth={chatWidth === undefined ? 850 : 540}
          resizableTree
          className="immersive-file-workspace"
        />
      </WorkspacePane>
      {!panels.compact && !panels.collapsed.chat && <PaneResizer label="调整对话栏宽度" side="after" min={300} reserve={560} onResize={setChatWidth} />}
      <WorkspacePane panels={panels} id="chat" label={projectHistory ? '项目对话' : '工作区对话'} className="wl-chat" collapsible heading={!projectHistory || !bot || (!panels.compact && Boolean(panels.collapsed.chat))}
        collapsedContent={projectHistory ? <CollapsedChatRail
          items={projectHistory.sessions}
          currentBot={bot}
          currentSession={session}
          projectHistory={visibleHistory}
          rail={collapsedRail}
          chatOptions={chatOptions}
          onOpenFiles={() => panels.show('files')}
          onOpenDelivery={path => openFile({ ...refItem(path), kind: 'file' })}
          onOpenFolderRef={path => { openFolder({ ...refItem(path), kind: 'folder' }); panels.show('files') }}
          onExpandSession={(targetBot, targetSession) => {
            if (projectHistory.onSelect(targetBot, targetSession) !== false) panels.show('chat')
          }}
          onExpandDefault={() => panels.show('chat')}
        /> : undefined}
        actions={
        !projectHistory && <DirectoryHistory session={session} sessions={sessions} onSessionChange={changeSession} onNewSession={newSession} interactionProps={panels.interactionProps('chat')} />
      }>
        <div className="wl-chat-slot hl-immersive-chat">{bot ? <ChatView key={JSON.stringify([bot.id, session?.id])} bot={bot} {...chatOptions} workspace onOpenDelivery={path => { openFile({ ...refItem(path), kind: 'file' }) }} onOpenFolderRef={path => { openFolder({ ...refItem(path), kind: 'folder' }); panels.show('files') }} onCollapse={projectHistory && !panels.compact ? () => panels.toggle('chat') : undefined} projectHistory={visibleHistory} onOpenFiles={() => panels.show('files')} messages={messages} isStreaming={isStreaming} session={session} sessions={sessions} onSessionChange={changeSession} onNewSession={newSession} onSend={onSend} onStop={onStop} loading={loading} error={error} onRetry={onRetry} /> : <div className="immersive-empty"><span>选择一个 BOT 后开始对话。</span></div>}</div>
      </WorkspacePane>
    </div>
  </div>
}

import { ArrowLeft, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import type { Bot, ChatMessage, FileContent, FileItem, SessionSummary } from '../domain/types'
import {
  activateFileTab,
  applyFileTabMove,
  closeFileTab,
  closeFileTabs,
  getActiveFileTab,
  navigateFileTabHistory,
  openBlankFileTab,
  openFileTab,
  readFileTabs,
  reorderFileTab,
  syncExternalFile,
  writeFileTabs,
  type CloseFileTabsMode,
  type FileTabsState,
  type FileTabSource,
} from '../features/file-tabs/file-tabs'
import { ImmersiveLaserProvider } from '../features/laser-pointer/LaserPointerContext'
import { ChatView, type ChatViewProps } from './ChatView'
import { CollapsedChatRail, type CollapsedRailController } from './CollapsedChatRail'
import { FileTabBar } from './FileTabBar'
import { FileWorkspacePanel, type FileRoot } from './FileWorkspacePanel'
import { ResidentTabEditors, type FileTabsIo } from './ResidentTabEditors'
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
  onClearFile?: () => boolean | void
  onOpenFolder: (file: FileItem) => void | boolean
  /** 当前打开的文件是否处于冲突、保存失败或文件被删等异常态。 */
  fileDirty?: boolean
  /** 沉浸多标签的独立文件读写通道；提供时每个已打开标签常驻内存、切换不重载。 */
  fileTabsIo?: FileTabsIo
  /** 按每个常驻标签的文件动态生成右侧操作按钮（如「加入对话」）。 */
  renderFileActions?: (file: FileContent, options: { unavailable: boolean; dirty: boolean }, showChat: () => void) => ReactNode
  /** 本机记忆文件标签列表的存储键；不传时仅保存在内存中。 */
  tabsStorageKey?: string
  /** 项目内重命名或移动文件后同步更新已打开标签与标签历史。 */
  movedFileEvent?: { version: number; mapPath: (path: string) => string }
  /** 实时编辑的读写通道；提供时文件随输入自动保存，并同步外部修改。 */
  liveFile?: LiveFileSource['io'] | null
  /** 静默重读当前目录（外部新建或删除了文件）。 */
  onRefreshFiles?: () => void
  /** 变化时静默重读已展开的子目录。 */
  treeRefreshSignal?: unknown
  onSend: ChatViewProps['onSend']
  chatOptions?: Pick<ChatViewProps, 'composerApi' | 'request' | 'runtimeSessionId' | 'cwd' | 'hasOlder' | 'loadingOlder' | 'olderError' | 'onLoadOlder' | 'onTitleChanged' | 'projectName' | 'projectLoading' | 'contextError' | 'onRetryContext' | 'onOpenProject' | 'onOpenBot' | 'sessionActions' | 'sessionMenu' | 'onEditTitle' | 'draftScope' | 'focusRequest' | 'workspaceOwner' | 'contextPresentation' | 'draftBotSelection' | 'navigationFocus' | 'onNavigationFocusHandled' | 'busyInput' | 'pendingRequests' | 'backgroundWork'>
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
  /** 所属项目的根目录列表；仅项目内文件在文件头从项目根目录名开始显示，悬停保留完整路径。 */
  projectRoots?: FileRoot[]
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
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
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

export function ImmersiveWorkspaceView({ title, files, loadFolder, connectionNotice, fileContent, selectedFilePath, bot, messages, isStreaming, session, sessions, projectHistory, collapsedRail, onOpenFile, onClearFile, onOpenFolder, fileDirty = false, fileTabsIo, renderFileActions, tabsStorageKey, movedFileEvent, liveFile, onRefreshFiles, treeRefreshSignal, onSend, onStop, onSessionChange, onNewSession, onExit, loading = false, error, onRetry, path, routePath, roots, projectRoots, onNavigatePath, onDirtyChange, fileLoading, fileError, onRetryFile, filesLoading, filesError, onRetryFiles, fileContextKey, fileOwnerName, previewProfile, previewFullscreen, onPreviewFullscreenChange, chatOptions, fileActions }: ImmersiveWorkspaceViewProps) {
  const workspaceRef = useRef<HTMLDivElement>(null)
  const [chatWidth, setChatWidth] = usePaneWidth('chat')
  const routeFile = selectedFilePath === undefined ? fileContent?.path : selectedFilePath
  const [tabStore, setTabStore] = useState<{ key: string | undefined; state: FileTabsState }>(() => ({
    key: tabsStorageKey,
    state: syncExternalFile(readFileTabs(tabsStorageKey), routeFile),
  }))
  const tabsState = tabStore.key === tabsStorageKey
    ? tabStore.state
    : syncExternalFile(readFileTabs(tabsStorageKey), routeFile)
  const tabsStateRef = useRef(tabsState)
  tabsStateRef.current = tabsState
  const [tabNotice, setTabNotice] = useState('')
  const dirtyPathsRef = useRef<string[]>([])
  const lastSyncedRouteFile = useRef<string | null>(routeFile ?? null)
  const lastMoveVersion = useRef(movedFileEvent?.version ?? 0)
  const directoryTarget = routePath === undefined ? path : routePath
  const previousRoute = useRef({ directoryTarget, routeFile })
  const acceptedDirectory = useRef<string | null>(null)
  const panels = useWorkspacePanels('files', { containerRef: workspaceRef, compactWidth: 1100,
    compactQuery: '(max-width: 1100px)',
    continuityKey: JSON.stringify([fileContextKey, directoryTarget, routeFile]), availablePanels: ['files', 'chat'],
    storageKey: 'hermes.lite.immersive.panels',
  })
  useEffect(() => {
    if (tabStore.key === tabsStorageKey) return
    const next = syncExternalFile(readFileTabs(tabsStorageKey), routeFile)
    lastSyncedRouteFile.current = routeFile ?? null
    setTabStore({ key: tabsStorageKey, state: next })
    setTabNotice('')
  }, [tabStore.key, tabsStorageKey, routeFile])
  useEffect(() => {
    if (tabStore.key !== tabsStorageKey) return
    writeFileTabs(tabsStorageKey, tabStore.state)
  }, [tabsStorageKey, tabStore])
  useEffect(() => {
    if (!movedFileEvent || movedFileEvent.version === lastMoveVersion.current) return
    lastMoveVersion.current = movedFileEvent.version
    if (lastSyncedRouteFile.current) lastSyncedRouteFile.current = movedFileEvent.mapPath(lastSyncedRouteFile.current)
    setTabStore(current => {
      const base = current.key === tabsStorageKey ? current.state : readFileTabs(tabsStorageKey)
      return { key: tabsStorageKey, state: applyFileTabMove(base, movedFileEvent.mapPath) }
    })
  }, [movedFileEvent, tabsStorageKey])
  useEffect(() => {
    const normalized = routeFile ?? null
    if (normalized === lastSyncedRouteFile.current) return
    lastSyncedRouteFile.current = normalized
    setTabStore(current => {
      const base = current.key === tabsStorageKey ? current.state : readFileTabs(tabsStorageKey)
      return { key: tabsStorageKey, state: syncExternalFile(base, normalized) }
    })
  }, [routeFile, tabsStorageKey])
  useEffect(() => {
    if (!tabNotice) return
    const timer = setTimeout(() => setTabNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [tabNotice])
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
  const refItem = (path: string) => ({ name: path.split('/').filter(Boolean).at(-1) ?? path, path, meta: '', color: 'var(--mute)' })
  const commitNavigation = (nextPath: string | null, file?: FileItem) => {
    const previous = lastSyncedRouteFile.current
    const normalized = nextPath ?? null
    if (normalized === previous) return true
    lastSyncedRouteFile.current = normalized
    const accepted = normalized
      ? onOpenFile(file ?? { ...refItem(normalized), kind: 'file' })
      : onClearFile ? onClearFile() : true
    if (accepted === false) {
      lastSyncedRouteFile.current = previous
      return false
    }
    return true
  }
  const openWithTab = (file: FileItem, origin: FileTabSource | 'link', options?: { newTab?: boolean }) => {
    if (!file.path) return false
    const currentActivePath = getActiveFileTab(tabsStateRef.current)?.path
    const activeIsDirty = Boolean(currentActivePath && dirtyPathsRef.current.includes(currentActivePath)) || (!fileTabsIo && fileDirty)
    const result = openFileTab(tabsStateRef.current, file.path, {
      origin,
      newTab: options?.newTab,
      protectActive: activeIsDirty,
    })
    const nextActive = getActiveFileTab(result.state)
    const targetPath = nextActive?.path ?? file.path
    const accepted = commitNavigation(targetPath, targetPath === file.path ? file : undefined)
    if (!accepted) return false
    setTabStore({ key: tabsStorageKey, state: result.state })
    if (result.preservedDirtyTab) {
      setTabNotice('原标签存在冲突或保存异常，已保留原标签及编辑内容，并在新标签打开。')
    } else if (tabNotice) {
      setTabNotice('')
    }
    panels.show('files')
    return true
  }
  const openTreeFile = (file: FileItem, options?: { newTab?: boolean }) => openWithTab(file, 'tree', options)
  const openDocLink = (file: FileItem, options?: { newTab?: boolean }) => openWithTab(file, 'link', options)
  const openDocLinkRef = useRef(openDocLink)
  openDocLinkRef.current = openDocLink
  const stableOpenDocLink = useCallback((file: FileItem, options?: { newTab?: boolean }) => {
    return openDocLinkRef.current(file, options)
  }, [])
  const openChatDelivery = (targetPath: string, options?: { newTab?: boolean }) => openWithTab({ ...refItem(targetPath), kind: 'file' }, 'chat', options)
  const onDirtyChangeRef = useRef(onDirtyChange)
  onDirtyChangeRef.current = onDirtyChange
  const handleDirtyPathsChange = useCallback((paths: string[]) => {
    dirtyPathsRef.current = paths
    onDirtyChangeRef.current?.(paths.length > 0)
  }, [])
  const handleSelectTab = (id: string) => {
    const result = activateFileTab(tabsStateRef.current, id)
    if (!commitNavigation(result.path)) return
    setTabStore({ key: tabsStorageKey, state: result.state })
    panels.show('files')
  }
  const handleCloseTab = (id: string) => {
    const current = tabsStateRef.current
    const target = current.tabs.find(tab => tab.id === id)
    if (target?.path) {
      const shared = current.tabs.some(tab => tab.id !== id && tab.path === target.path)
      if (!shared && dirtyPathsRef.current.includes(target.path)) {
        if (!window.confirm('这个标签页还有未处理的冲突或未保存修改，确定关闭吗？')) return
      }
    }
    const result = closeFileTab(current, id)
    if (id === current.activeId && !commitNavigation(result.nextPath)) return
    setTabStore({ key: tabsStorageKey, state: result.state })
  }
  const handleCloseTabs = (id: string, mode: CloseFileTabsMode) => {
    const current = tabsStateRef.current
    const result = closeFileTabs(current, id, mode)
    if (!result.closedIds.length) return
    const closedSet = new Set(result.closedIds)
    const remainingPaths = new Set(result.state.tabs.map(tab => tab.path).filter((value): value is string => Boolean(value)))
    const dirtyPaths = new Set<string>()
    for (const tab of current.tabs) {
      if (closedSet.has(tab.id) && tab.path && !remainingPaths.has(tab.path) && dirtyPathsRef.current.includes(tab.path)) {
        dirtyPaths.add(tab.path)
      }
    }
    if (dirtyPaths.size > 0) {
      if (!window.confirm(`有 ${dirtyPaths.size} 个待关闭的标签页还有未处理的冲突或未保存修改，确定关闭吗？`)) return
    }
    if (result.state.activeId !== current.activeId && !commitNavigation(result.nextPath)) return
    setTabStore({ key: tabsStorageKey, state: result.state })
  }
  const handleReorderTab = (dragId: string, targetId: string, place: 'before' | 'after') => {
    const current = tabsStateRef.current
    const next = reorderFileTab(current, dragId, targetId, place)
    if (next !== current) setTabStore({ key: tabsStorageKey, state: next })
  }
  const handleNewBlankTab = () => {
    if (!commitNavigation(null)) return
    setTabStore({ key: tabsStorageKey, state: openBlankFileTab(tabsStateRef.current) })
    panels.show('files')
  }
  const handleTabHistory = (direction: 'back' | 'forward') => {
    const result = navigateFileTabHistory(tabsStateRef.current, direction)
    if (!result.changed || !commitNavigation(result.path)) return
    setTabStore({ key: tabsStorageKey, state: result.state })
    panels.show('files')
  }
  const activeTab = getActiveFileTab(tabsState)
  const openPaths = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const tab of tabsState.tabs) {
      if (tab.path && !seen.has(tab.path)) {
        seen.add(tab.path)
        result.push(tab.path)
      }
    }
    return result
  }, [tabsState.tabs])
  const showChatRef = useRef(() => panels.show('chat'))
  showChatRef.current = () => panels.show('chat')
  const renderTabActions = useMemo(() => renderFileActions
    ? (file: FileContent, options: { unavailable: boolean; dirty: boolean }) => renderFileActions(file, options, () => showChatRef.current())
    : undefined, [renderFileActions])
  const emptyFileMessage = activeTab?.path === null
    ? '新标签页 · 从左侧目录或 AI 对话选择文件。'
    : tabsState.tabs.length > 0
      ? '从上方标签、左侧目录或 AI 对话选择文件。'
      : '从左侧目录或 AI 对话选择文件。'
  const openFolder = (file: FileItem) => { acceptedDirectory.current = null; if (onOpenFolder(file) === true && file.path) acceptedDirectory.current = file.path }
  const navigateDirectory = (target: string) => {
    acceptedDirectory.current = null
    const accepted = onNavigatePath?.(target) === true
    if (accepted) acceptedDirectory.current = target
    return accepted
  }
  const changeSession = (id: string) => { if (onSessionChange(id) === true) panels.show('chat') }
  const newSession = () => { if (onNewSession() === true) panels.show('chat') }
  const visibleHistory = projectHistory ? { ...projectHistory, onSelect: (nextBot: Bot, nextSession: SessionSummary) => {
    const accepted = projectHistory.onSelect(nextBot, nextSession)
    if (accepted === true) panels.show('chat')
    return accepted
  } } : undefined
  return <ImmersiveLaserProvider><div ref={workspaceRef} data-chat-resized={chatWidth !== undefined || undefined} style={chatWidth !== undefined ? { '--wl-chat-width': `${chatWidth}px` } as CSSProperties : undefined} data-compact={panels.compact} className="immersive-workspace wl-workspace wl-immersive-workspace" aria-label={`${title} 沉浸工作区`}>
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
          onOpenFile={openTreeFile}
          canOpenInNewTab
          onOpenLink={stableOpenDocLink}
          editorTop={
            <FileTabBar
              state={tabsState}
              notice={tabNotice || undefined}
              onSelect={handleSelectTab}
              onClose={handleCloseTab}
              onCloseTabs={handleCloseTabs}
              onReorder={handleReorderTab}
              onNewTab={handleNewBlankTab}
              onBack={() => handleTabHistory('back')}
              onForward={() => handleTabHistory('forward')}
              onDismissNotice={() => setTabNotice('')}
            />
          }
          editorContent={
            <ResidentTabEditors
              paths={openPaths}
              activePath={activeTab?.path ?? null}
              fileContextKey={fileContextKey ?? bot?.id ?? ''}
              previewProfile={previewProfile}
              previewFullscreen={previewFullscreen}
              onPreviewFullscreenChange={onPreviewFullscreenChange}
              displayRoots={projectRoots}
              emptyMessage={emptyFileMessage}
              agentSignal={agentSignal}
              onOpenLink={stableOpenDocLink}
              onDirtyPathsChange={handleDirtyPathsChange}
              tabIo={fileTabsIo}
              renderFileActions={renderTabActions}
              movedFileEvent={movedFileEvent}
              fallbackFileContent={fileContent}
              fallbackLiveFile={liveFile}
              fallbackLoading={fileLoading}
              fallbackError={fileError}
              fallbackRetry={onRetryFile}
              fallbackFileActions={fileActions?.(() => panels.show('chat'))}
            />
          }
          emptyFileMessage={emptyFileMessage}
          onOpenFolder={openFolder}
          onNavigatePath={onNavigatePath ? navigateDirectory : undefined}
          live={live}
          defaultView="live"
          previewProfile={previewProfile}
          treeRefreshSignal={`${String(treeRefreshSignal ?? '')}:${agentSignal}`}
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
          onOpenDelivery={openChatDelivery}
          onOpenFolderRef={path => { openFolder({ ...refItem(path), kind: 'folder' }); panels.show('files') }}
          onExpandSession={(targetBot, targetSession) => {
            if (projectHistory.onSelect(targetBot, targetSession) !== false) panels.show('chat')
          }}
          onExpandDefault={() => panels.show('chat')}
        /> : undefined}
        actions={
        !projectHistory && <DirectoryHistory session={session} sessions={sessions} onSessionChange={changeSession} onNewSession={newSession} interactionProps={panels.interactionProps('chat')} />
      }>
        <div className="wl-chat-slot hl-immersive-chat">{bot ? <ChatView key={JSON.stringify([bot.id, session?.id])} bot={bot} {...chatOptions} workspace onOpenDelivery={openChatDelivery} onOpenFolderRef={path => { openFolder({ ...refItem(path), kind: 'folder' }); panels.show('files') }} onCollapse={projectHistory && !panels.compact ? () => panels.toggle('chat') : undefined} projectHistory={visibleHistory} onOpenFiles={() => panels.show('files')} messages={messages} isStreaming={isStreaming} session={session} sessions={sessions} onSessionChange={changeSession} onNewSession={newSession} onSend={onSend} onStop={onStop} loading={loading} error={error} onRetry={onRetry} /> : <div className="immersive-empty"><span>选择一个 BOT 后开始对话。</span></div>}</div>
      </WorkspacePane>
    </div>
  </div></ImmersiveLaserProvider>
}

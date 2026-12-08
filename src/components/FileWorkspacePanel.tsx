import { Database, FilePlus, FolderPlus, LoaderCircle, Plus, RotateCcw, Search, X } from 'lucide-react'
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { FileContent, FileItem } from '../domain/types'
import { BaseScope } from '../features/bases/context'
import { FileCreateContext } from '../features/file-create/context'
import { FileEditor, FileNavigation, type FileRoot } from './FileEditor'
import { FileTree } from './FileTree'
import { PaneResizer, usePaneWidth } from './PaneResizer'
import { RowContextMenu, RowMenu, type MenuAction } from './SidebarMenu'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { useWorkspacePanels, WorkspacePane, type WorkspacePanelState } from './WorkspacePanels'
import './workspace-layout.css'
import './file-workspace-panel.css'

export type { FileRoot } from './FileEditor'

export type FileWorkspacePanelProps = {
  contextKey: string
  files: FileItem[]
  path?: string
  roots?: FileRoot[]
  selectedFilePath?: string | null
  fileContent?: FileContent | null
  loadFolder?: (path: string) => Promise<FileItem[]>
  /** Return false when a dirty guard or owner change refuses the selection. */
  onOpenFile: (file: FileItem) => boolean | void
  onOpenFolder?: (file: FileItem) => void
  onNavigatePath?: (path: string) => boolean | void
  /** 打开文件的读写通道；不提供则只读。 */
  live?: LiveFileSource
  /** 变化时静默重读已展开的子目录（外部新建或删除了文件）。 */
  treeRefreshSignal?: unknown
  onDirtyChange?: (dirty: boolean) => void
  onCloseFile?: () => boolean | void
  loading?: boolean
  error?: string
  onRetry?: () => void
  fileLoading?: boolean
  fileError?: string
  onRetryFile?: () => void
  treeExtras?: ReactNode
  /** A host control that must stay reachable: in the directory header, or the tabs when compact. */
  lead?: ReactNode
  /** Project-specific information rendered with the scrollable directory body. */
  treeLead?: ReactNode
  fileActions?: ReactNode
  previewProfile?: string
  /** Markdown 打开时的默认显示，默认阅读；沉浸模式传 live。 */
  defaultView?: 'reading' | 'live'
  /** Opt in to following Markdown links between local files. */
  onOpenLink?: (file: FileItem) => boolean | void
  treeLabel?: string
  editorLabel?: string
  panelTabsLabel?: string
  closeFileLabel?: string
  searchPlaceholder?: string
  searchable?: boolean
  query?: string
  onQueryChange?: (query: string) => void
  treeVisible?: boolean
  /** Host surfaces can keep a routed file dormant while another outer panel is active. */
  autoShowFile?: boolean
  /** Use one active directory/file surface inside an already constrained host pane. */
  forceCompact?: boolean
  /** Host-controlled single surface: only the tree or only the file, without tabs. Both stay mounted. */
  surface?: 'tree' | 'editor'
  emptyMessage?: string
  className?: string
  compactWidth?: number
  /** 目录栏可拖动调宽（沉浸工作区）。 */
  resizableTree?: boolean
  panelState?: WorkspacePanelState
  onPanelStateChange?: (state: WorkspacePanelState) => void
}

/**
 * The single high-level file workspace used by product pages. Business pages own routing,
 * owners and persistence; this component owns browsing, selection, responsive panes and dirty handoff.
 */
export function FileWorkspacePanel({
  contextKey, files, path, roots, selectedFilePath, fileContent, loadFolder,
  onOpenFile, onOpenFolder, onNavigatePath, live, treeRefreshSignal, onDirtyChange, onCloseFile,
  loading = false, error, onRetry, fileLoading = false, fileError, onRetryFile,
  treeExtras, treeLead, fileActions, defaultView, previewProfile, onOpenLink, treeLabel = '文件目录', editorLabel = '文件预览',
  panelTabsLabel = '工作区面板', closeFileLabel = '关闭文件',
  searchPlaceholder = '搜索当前目录', emptyMessage = '这个目录目前没有文件。',
  searchable = true, query: controlledQuery, onQueryChange, treeVisible = true, autoShowFile = true, forceCompact = false, surface,
  className = '', compactWidth = 620, resizableTree = false, panelState, onPanelStateChange, lead,
}: FileWorkspacePanelProps) {
  const [localQuery, setLocalQuery] = useState('')
  const root = useRef<HTMLElement>(null)
  const previousSelectedPath = useRef(selectedFilePath)
  const query = controlledQuery ?? localQuery
  const [treeWidth, setTreeWidth] = usePaneWidth('tree')
  const resized = resizableTree && treeWidth !== undefined
  const setQuery = (value: string) => {
    if (controlledQuery === undefined) setLocalQuery(value)
    onQueryChange?.(value)
  }
  const hasFile = Boolean(selectedFilePath || fileError)
  const panels = useWorkspacePanels(hasFile ? 'editor' : 'tree', {
    state: panelState,
    onChange: onPanelStateChange,
    containerRef: root,
    compactWidth,
    continuityKey: JSON.stringify([contextKey, path, selectedFilePath]),
    availablePanels: treeVisible ? ['tree', 'editor'] : ['editor'],
    storageKey: resizableTree ? 'hermes.lite.immersive.tree' : undefined,
  })
  const effectivePanels = surface
    ? { ...panels, compact: true, active: surface }
    : forceCompact
    ? { ...panels, compact: true, active: panels.active === 'editor' ? 'editor' : 'tree' }
    : panels
  // 以 . 开头的隐藏项默认折叠；搜索时不折叠，避免漏掉匹配。
  const [showHidden, setShowHidden] = useState(false)
  const hiddenCount = useMemo(() => files.filter(file => file.name.startsWith('.')).length, [files])
  const visibleFiles = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    if (needle) return files.filter(file => file.name.toLocaleLowerCase().includes(needle))
    return showHidden ? files : files.filter(file => !file.name.startsWith('.') || file.path === selectedFilePath)
  }, [files, query, showHidden, selectedFilePath])

  useEffect(() => {
    const controlledPanel = panelState?.active
    const previousSelected = previousSelectedPath.current
    previousSelectedPath.current = selectedFilePath
    if (!autoShowFile) return
    if (!controlledPanel) {
      if (selectedFilePath) panels.show('editor')
      else if (previousSelected) panels.show('tree')
      return
    }
    if (controlledPanel === 'editor' && selectedFilePath) panels.show('editor')
    if (controlledPanel === 'tree' && previousSelected && !selectedFilePath) panels.show('tree')
  }, [autoShowFile, panelState?.active, panels.show, selectedFilePath])

  const openFile = (file: FileItem) => {
    if (onOpenFile(file) !== false) panels.show('editor')
  }
  const closeFile = () => {
    const result = onCloseFile?.()
    if (result !== false) panels.show('tree')
  }
  const navigatePath = (target: string) => {
    const result = onNavigatePath?.(target)
    if (result !== false) panels.show('tree')
  }
  const actions = fileActions || onCloseFile
    ? <>{fileActions}{onCloseFile && <button type="button" className="ghost-action" onClick={closeFile}><X size={14} />{closeFileLabel}</button>}</>
    : undefined
  const navigation = (path || roots?.length)
    ? <FileNavigation path={path} roots={roots} onNavigatePath={onNavigatePath ? navigatePath : undefined} disabled={loading} compact />
    : null
  const hasTreeLead = treeLead !== undefined && treeLead !== null && treeLead !== false
  const create = useContext(FileCreateContext)
  const baseAvailable = Boolean(useContext(BaseScope))
  const currentFolderPath = path || roots?.[0]?.path
  const currentFolderItem: FileItem | null = currentFolderPath
    ? { name: currentFolderPath.split('/').filter(Boolean).at(-1) ?? currentFolderPath, path: currentFolderPath, kind: 'folder', meta: '', color: 'var(--mute)' }
    : null
  const createMenuActions: MenuAction[] = create && currentFolderItem ? [
    { label: '新建文档', icon: FilePlus, opensDialog: true, onSelect: () => create.request(currentFolderItem, 'document') },
    ...create.canCreateFolder ? [{ label: '新建文件夹', icon: FolderPlus, opensDialog: true, onSelect: () => create.request(currentFolderItem, 'folder') }] : [],
    ...baseAvailable ? [{ label: '新建数据库', icon: Database, opensDialog: true, onSelect: () => create.request(currentFolderItem, 'base') }] : [],
  ] : []
  const treeCreateButton = createMenuActions.length === 1
    ? <button type="button" className="fw-tree-create" aria-label="新建文档" title="新建文档" onClick={() => create!.request(currentFolderItem!, 'document')}><Plus size={15} aria-hidden="true" /></button>
    : createMenuActions.length > 1
      ? <RowMenu label="新建" title="新建" groups={[createMenuActions]} icon={Plus} className="fw-tree-create" />
      : undefined
  const treeScroll = <div className="wl-scroll">
    {treeLead}
    {hasTreeLead && navigation}
    {loading
      ? <div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在读取文件列表…</div>
      : error
        ? <div className="hl-chat-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry}><RotateCcw size={13} />重试</button>}</div>
        : visibleFiles.length
          ? <FileTree
              files={visibleFiles}
              contextKey={JSON.stringify([contextKey, path])}
              selectedPath={selectedFilePath}
              onOpenFile={openFile}
              onOpenFolder={onOpenFolder}
              loadFolder={loadFolder}
              refreshSignal={treeRefreshSignal}
            />
          : <div className="fw-empty">{query.trim() ? '当前目录没有符合条件的文件。' : emptyMessage}</div>}
    {hiddenCount > 0 && !query.trim() && !loading && !error && <button type="button" className="fw-hidden-toggle" aria-pressed={showHidden} onClick={() => setShowHidden(value => !value)}>{showHidden ? '收起' : '显示'} {hiddenCount} 个隐藏项</button>}
  </div>

  return <section ref={root} data-tree-resized={resized || undefined} style={resized ? { '--wl-tree-width': `${treeWidth}px` } as CSSProperties : undefined} data-compact={effectivePanels.compact} data-tree-visible={treeVisible} className={`file-workspace-panel ${treeVisible ? '' : 'is-editor-only'} ${className}`} aria-label="文件浏览与编辑">
    {treeVisible && !surface && <nav className="wl-panel-tabs" aria-label={panelTabsLabel} hidden={!effectivePanels.compact}>
      {effectivePanels.compact && lead}
      <button type="button" aria-pressed={effectivePanels.active === 'tree'} aria-controls={panels.panelId('tree')} onClick={() => panels.show('tree')}>目录</button>
      <button type="button" aria-pressed={effectivePanels.active === 'editor'} aria-controls={panels.panelId('editor')} onClick={() => panels.show('editor')}>文件</button>
    </nav>}
    <div className="wl-columns">
      {treeVisible && <WorkspacePane panels={effectivePanels} id="tree" label={treeLabel} className="fw-tree" collapsible lead={!effectivePanels.compact && lead} actions={treeCreateButton}>
        {treeExtras}
        {!hasTreeLead && navigation}
        {searchable && <label className="fw-search"><Search size={14} /><input aria-label={searchPlaceholder} value={query} onChange={event => setQuery(event.target.value)} placeholder={searchPlaceholder} /></label>}
        {searchable && query.trim() && <p className="fw-search-note">仅筛选当前列表中的名称。</p>}
        {createMenuActions.length ? <RowContextMenu groups={[createMenuActions]}>{treeScroll}</RowContextMenu> : treeScroll}
      </WorkspacePane>}
      {resizableTree && treeVisible && !effectivePanels.compact && !effectivePanels.collapsed.tree && <PaneResizer label="调整目录栏宽度" side="before" min={160} reserve={320} onResize={setTreeWidth} />}
      <WorkspacePane panels={effectivePanels} id="editor" label={editorLabel} className="fw-editor" heading={false}>
        <FileEditor
          file={fileContent ?? null}
          live={live}
          onDirtyChange={onDirtyChange}
          contextKey={contextKey}
          loading={fileLoading}
          error={fileError}
          onRetry={onRetryFile}
          className="fw-file-editor"
          headerActions={actions}
          previewProfile={previewProfile}
          defaultView={defaultView}
          onOpenLink={onOpenLink && (target => {
            if (onOpenLink({ name: target.split('/').filter(Boolean).at(-1) ?? target, path: target, kind: 'file', meta: '', color: 'var(--mute)' }) !== false) panels.show('editor')
          })}
        />
      </WorkspacePane>
    </div>
  </section>
}

import { ClipboardCopy, Database, FilePlus, Folder, FolderPlus, LoaderCircle, RotateCcw, Search, Settings, Trash2, Type, X } from 'lucide-react'
import { HoverCard } from 'radix-ui'
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { FileContent, FileItem } from '../domain/types'
import { BaseScope } from '../features/bases/context'
import { TrashManagerDialog } from '../features/doc-store/DocActions'
import { EditorAssetContext } from '../features/editor-assets/service'
import { FileCreateContext } from '../features/file-create/context'
import { FileMoveContext } from '../features/file-move/context'
import { FileEditor, FileNavigation, type FileRoot } from './FileEditor'
import { buildFolderSortGroups, FileTree, type FileTreeAnchor } from './FileTree'
import { isHiddenItem, isSystemItem } from '../features/doc-store/arrange'
import type { FolderSortMode } from '../features/doc-store/service'
import { PaneResizer, usePaneWidth } from './PaneResizer'
import { RowContextMenu, type MenuAction } from './SidebarMenu'
import { FontSizeSettingsSection } from './FontSizeSettings'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { useWorkspacePanels, WorkspacePane, type WorkspacePanelState } from './WorkspacePanels'
import './workspace-layout.css'
import './file-workspace-panel.css'
import '../features/session-management/session-management.css'

export type { FileRoot } from './FileEditor'

const DOC_SUBFOLDER_STORAGE_KEY = 'daydayos.tree.nestDocFolders'
const SHOW_HIDDEN_STORAGE_KEY = 'daydayos.tree.showHiddenFiles'
const SHOW_SYSTEM_STORAGE_KEY = 'daydayos.tree.showSystemFiles'

function readBooleanPreference(key: string, fallback: boolean): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(key)
    if (raw === 'true') return true
    if (raw === 'false') return false
    return fallback
  } catch {
    return fallback
  }
}

function writeBooleanPreference(key: string, value: boolean, fallback: boolean) {
  try {
    if (value === fallback) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, String(value))
  } catch { /* ignore */ }
}

function TreeSettingsDialog({
  nestDocFolders,
  showHiddenFiles,
  showSystemFiles,
  onToggleNestDocFolders,
  onToggleShowHiddenFiles,
  onToggleShowSystemFiles,
  onClose,
}: {
  nestDocFolders: boolean
  showHiddenFiles: boolean
  showSystemFiles: boolean
  onToggleNestDocFolders: (enabled: boolean) => void
  onToggleShowHiddenFiles: (enabled: boolean) => void
  onToggleShowSystemFiles: (enabled: boolean) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])
  return (
    <dialog ref={dialog} className="sm-dialog sm-native fw-tree-settings-dialog" aria-label="目录设置"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === dialog.current) onClose() }}>
      <form method="dialog" onSubmit={event => { event.preventDefault(); onClose() }}>
        <header><h2>目录设置</h2><button type="button" className="icon-button" aria-label="关闭目录设置" onClick={onClose}>×</button></header>
        <div className="fw-tree-settings-list">
          <label className="fw-tree-setting-item">
            <input type="checkbox" checked={nestDocFolders} onChange={event => onToggleNestDocFolders(event.target.checked)} />
            <span>
              <strong>文档下挂同名文件夹</strong>
              <small>开启后，与文档同名的文件夹会折叠显示在文档下方；关闭后分开显示，不影响磁盘文件。</small>
            </span>
          </label>
          <label className="fw-tree-setting-item">
            <input type="checkbox" checked={showHiddenFiles} onChange={event => onToggleShowHiddenFiles(event.target.checked)} />
            <span>
              <strong>显示隐藏文件</strong>
              <small>开启后，显示以 . 开头的隐藏文件和文件夹（如 .gitignore、.obsidian）；不影响磁盘文件。</small>
            </span>
          </label>
          <label className="fw-tree-setting-item">
            <input type="checkbox" checked={showSystemFiles} onChange={event => onToggleShowSystemFiles(event.target.checked)} />
            <span>
              <strong>显示系统配置文件</strong>
              <small>开启后，显示应用维护的系统目录与配置文件（如 .trash、.daydayos、.config.yaml、.*_dbase_config、.files.jsonl、.trash.index.jsonl、*_order.jsonl）。</small>
            </span>
          </label>
        </div>
        <FontSizeSettingsSection />
        <footer>
          <button type="submit" className="primary-action">完成</button>
        </footer>
      </form>
    </dialog>
  )
}

export type FileWorkspacePanelProps = {
  contextKey: string
  files: FileItem[]
  path?: string
  roots?: FileRoot[]
  /** 所属项目的根目录列表；传入后文件头从项目根目录名开始显示，悬停保留完整路径。 */
  displayRoots?: readonly FileRoot[]
  selectedFilePath?: string | null
  openPaths?: readonly string[]
  fileContent?: FileContent | null
  loadFolder?: (path: string) => Promise<FileItem[]>
  /** Return false when a dirty guard or owner change refuses the selection. */
  onOpenFile: (file: FileItem, options?: { newTab?: boolean }) => boolean | void
  /** 开启标签栏时，向目录树菜单暴露「在新标签打开」。 */
  canOpenInNewTab?: boolean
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
  /** Omit the default stacked FileNavigation bar (e.g. when treeExtras renders a compact project header). */
  hideNavigation?: boolean
  /** Quiet status row rendered on its own line directly below the tree footer (e.g. background file index). */
  treeFooterBottom?: ReactNode
  /** Extra controls placed in the doc tree footer alongside Settings and Trash. */
  treeFooterExtra?: ReactNode
  /** A host control that must stay reachable: in the directory header, or the tabs when compact. */
  lead?: ReactNode
  /** Project-specific information rendered with the scrollable directory body. */
  treeLead?: ReactNode
  fileActions?: ReactNode
  previewProfile?: string
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  /** Markdown 打开时的默认显示，默认阅读；沉浸模式传 live。 */
  defaultView?: 'reading' | 'live'
  /** Opt in to following Markdown links between local files. */
  onOpenLink?: (file: FileItem, options?: { newTab?: boolean }) => boolean | void
  /** 渲染在编辑区顶部的控件（例如沉浸式文件标签栏）。 */
  editorTop?: ReactNode
  /** 自定义编辑区内容（例如沉浸式常驻多标签编辑容器）；不传时渲染单个 FileEditor。 */
  editorContent?: ReactNode
  /** 编辑区未打开文件时的提示文案。 */
  emptyFileMessage?: string
  treeLabel?: string
  editorLabel?: string
  panelTabsLabel?: string
  closeFileLabel?: string
  searchPlaceholder?: string
  searchable?: boolean
  /** When provided, clicking the search bar triggers this handler (e.g. global Notion-style search modal) instead of inline filtering. */
  onSearchTrigger?: () => void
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
  contextKey, files, path, roots, displayRoots, selectedFilePath, openPaths, fileContent, loadFolder,
  onOpenFile, canOpenInNewTab = false, onOpenFolder, onNavigatePath, live, treeRefreshSignal, onDirtyChange, onCloseFile,
  loading = false, error, onRetry, fileLoading = false, fileError, onRetryFile,
  treeExtras, hideNavigation = false, treeFooterBottom, treeFooterExtra, treeLead, fileActions, defaultView, previewProfile, previewFullscreen, onPreviewFullscreenChange, onOpenLink, editorTop, editorContent, emptyFileMessage, treeLabel = '文件目录', editorLabel = '文件预览',
  panelTabsLabel = '工作区面板', closeFileLabel = '关闭文件',
  searchPlaceholder = '搜索当前目录', emptyMessage = '这个目录目前没有文件。',
  searchable = true, onSearchTrigger, query: controlledQuery, onQueryChange, treeVisible = true, autoShowFile = true, forceCompact = false, surface,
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
  // 普通隐藏项与系统配置文件默认折叠；搜索时不折叠，避免漏掉匹配。
  const [showHidden, setShowHidden] = useState(() => readBooleanPreference(SHOW_HIDDEN_STORAGE_KEY, false))
  const [showSystemFiles, setShowSystemFiles] = useState(() => readBooleanPreference(SHOW_SYSTEM_STORAGE_KEY, false))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [nestDocFolders, setNestDocFolders] = useState(() => readBooleanPreference(DOC_SUBFOLDER_STORAGE_KEY, true))
  const [rootSort, setRootSort] = useState<{ mix: boolean; sort: FolderSortMode }>({ mix: false, sort: 'name_asc' })
  const [treeActionError, setTreeActionError] = useState('')
  const [ancestors, setAncestors] = useState<FileTreeAnchor[]>([])
  const rootSortRef = useRef<((patch: { mix?: boolean; sort?: FolderSortMode }) => void) | null>(null)
  const scrollToAnchorRef = useRef<((path: string) => void) | null>(null)
  const updateNestDocFolders = (enabled: boolean) => {
    setNestDocFolders(enabled)
    writeBooleanPreference(DOC_SUBFOLDER_STORAGE_KEY, enabled, true)
  }
  const updateShowHiddenFiles = (enabled: boolean) => {
    setShowHidden(enabled)
    writeBooleanPreference(SHOW_HIDDEN_STORAGE_KEY, enabled, false)
  }
  const updateShowSystemFiles = (enabled: boolean) => {
    setShowSystemFiles(enabled)
    writeBooleanPreference(SHOW_SYSTEM_STORAGE_KEY, enabled, false)
  }
  const hiddenCount = useMemo(() => files.filter(file => isHiddenItem(file)).length, [files])
  const visibleFiles = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    if (needle) return files.filter(file => file.name.toLocaleLowerCase().includes(needle))
    return files.filter(file => {
      if (file.path === selectedFilePath) return true
      if (isSystemItem(file)) return showSystemFiles
      if (isHiddenItem(file)) return showHidden
      return true
    })
  }, [files, query, showHidden, showSystemFiles, selectedFilePath])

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

  const openFile = (file: FileItem, options?: { newTab?: boolean }) => {
    const accepted = options?.newTab ? onOpenFile(file, options) : onOpenFile(file)
    if (accepted !== false) panels.show('editor')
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
  const navigation = !hideNavigation && (path || roots?.length)
    ? <FileNavigation path={path} roots={roots} onNavigatePath={onNavigatePath ? navigatePath : undefined} disabled={loading} compact />
    : null
  const hasTreeLead = treeLead !== undefined && treeLead !== null && treeLead !== false
  const create = useContext(FileCreateContext)
  const move = useContext(FileMoveContext)
  const baseAvailable = Boolean(useContext(BaseScope))
  const docsContext = useContext(EditorAssetContext)
  const docsTarget = docsContext?.projectId ? { projectId: docsContext.projectId, owner: docsContext.owner } : undefined
  const hasDocTree = Boolean(docsTarget)
  const currentFolderPath = path || roots?.[0]?.path
  const currentFolderItem: FileItem | null = currentFolderPath
    ? { name: currentFolderPath.split('/').filter(Boolean).at(-1) ?? currentFolderPath, path: currentFolderPath, kind: 'folder', meta: '', color: 'var(--mute)' }
    : null
  const copyRoot = (text: string) => {
    setTreeActionError('')
    void Promise.resolve().then(() => navigator.clipboard.writeText(text))
      .catch(() => setTreeActionError('复制失败，请检查浏览器剪贴板权限。'))
  }
  const createMenuActions: MenuAction[] = create && currentFolderItem ? [
    { label: '新建文档', icon: FilePlus, opensDialog: true, onSelect: () => create.request(currentFolderItem, 'document') },
    ...create.canCreateFolder ? [{ label: '新建文件夹', icon: FolderPlus, opensDialog: true, onSelect: () => create.request(currentFolderItem, 'folder') }] : [],
    ...baseAvailable ? [{ label: '新建数据库', icon: Database, opensDialog: true, onSelect: () => create.request(currentFolderItem, 'base') }] : [],
  ] : []
  const rootMenuGroups: MenuAction[][] = [
    createMenuActions,
    hasDocTree && currentFolderItem?.path ? buildFolderSortGroups(rootSort.mix, rootSort.sort, patch => rootSortRef.current?.(patch)) : [],
    currentFolderItem?.path ? [
      { label: '复制路径', icon: ClipboardCopy, onSelect: () => copyRoot(currentFolderItem.path!) },
      { label: '复制名称', icon: Type, onSelect: () => copyRoot(currentFolderItem.name) },
    ] : [],
  ]
  const hasRootMenu = rootMenuGroups.some(group => group.length > 0)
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
              openPaths={openPaths}
              onOpenFile={openFile}
              canOpenInNewTab={canOpenInNewTab}
              onOpenFolder={onOpenFolder}
              loadFolder={loadFolder}
              refreshSignal={treeRefreshSignal}
              nestDocFolders={nestDocFolders}
              showHidden={showHidden}
              showSystem={showSystemFiles}
              onRootSortState={setRootSort}
              rootSortRef={rootSortRef}
              onError={setTreeActionError}
              onAncestorsChange={setAncestors}
              scrollToAnchorRef={scrollToAnchorRef}
            />
          : <div className="fw-empty">{query.trim() ? '当前目录没有符合条件的文件。' : emptyMessage}</div>}
    {!hasDocTree && hiddenCount > 0 && !query.trim() && !loading && !error && <button type="button" className="fw-hidden-toggle" aria-pressed={showHidden} onClick={() => updateShowHiddenFiles(!showHidden)}>{showHidden ? '收起' : '显示'} {hiddenCount} 个隐藏项</button>}
  </div>

  return <section ref={root} data-tree-resized={resized || undefined} style={resized ? { '--wl-tree-width': `${treeWidth}px` } as CSSProperties : undefined} data-compact={effectivePanels.compact} data-tree-visible={treeVisible} className={`file-workspace-panel ${treeVisible ? '' : 'is-editor-only'} ${className}`} aria-label="文件浏览与编辑">
    {treeVisible && !surface && <nav className="wl-panel-tabs" aria-label={panelTabsLabel} hidden={!effectivePanels.compact}>
      {effectivePanels.compact && lead}
      <button type="button" aria-pressed={effectivePanels.active === 'tree'} aria-controls={panels.panelId('tree')} onClick={() => panels.show('tree')}>目录</button>
      <button type="button" aria-pressed={effectivePanels.active === 'editor'} aria-controls={panels.panelId('editor')} onClick={() => panels.show('editor')}>文件</button>
    </nav>}
    <div className="wl-columns">
      {treeVisible && <WorkspacePane panels={effectivePanels} id="tree" label={treeLabel} className="fw-tree" collapsible lead={!effectivePanels.compact && lead}>
        {treeExtras}
        {!hasTreeLead && navigation}
        {searchable && (onSearchTrigger
          ? <button type="button" className="fw-search fw-search-trigger" onClick={onSearchTrigger} aria-label={searchPlaceholder}><Search size={14} aria-hidden="true" /><span>{searchPlaceholder}</span><kbd className="fw-search-kbd">⌘K</kbd></button>
          : <label className="fw-search"><Search size={14} /><input aria-label={searchPlaceholder} value={query} onChange={event => setQuery(event.target.value)} placeholder={searchPlaceholder} /></label>)}
        {searchable && !onSearchTrigger && query.trim() && <p className="fw-search-note">仅筛选当前列表中的名称。</p>}
        {ancestors.length > 0 && (
          <HoverCard.Root openDelay={600} closeDelay={120}>
            <HoverCard.Trigger asChild>
              <nav className="fw-anchor-bar" aria-label="当前目录路径">
                {ancestors.length > 3 && (
                  <span className="fw-anchor-early">
                    {ancestors.slice(0, -3).map(item => (
                      <span key={item.path} className="fw-anchor-seg is-early">
                        <button
                          type="button"
                          className="fw-anchor-btn"
                          title={item.name}
                          onClick={() => scrollToAnchorRef.current?.(item.path)}
                        >
                          {item.name}
                        </button>
                        <span className="fw-anchor-sep" aria-hidden="true">/</span>
                      </span>
                    ))}
                  </span>
                )}
                {ancestors.slice(Math.max(0, ancestors.length - 3), -1).map((item, idx, arr) => {
                  const isLast2 = idx === arr.length - 1
                  return (
                    <span key={item.path} className={`fw-anchor-seg ${isLast2 ? 'is-last2' : 'is-last3'}`}>
                      <button
                        type="button"
                        className="fw-anchor-btn"
                        title={item.name}
                        onClick={() => scrollToAnchorRef.current?.(item.path)}
                      >
                        {item.name}
                      </button>
                      <span className="fw-anchor-sep" aria-hidden="true">/</span>
                    </span>
                  )
                })}
                <button
                  type="button"
                  className="fw-anchor-btn is-current"
                  title={ancestors[ancestors.length - 1].name}
                  onClick={() => scrollToAnchorRef.current?.(ancestors[ancestors.length - 1].path)}
                >
                  {ancestors[ancestors.length - 1].name}
                </button>
              </nav>
            </HoverCard.Trigger>
            <HoverCard.Portal>
              <HoverCard.Content className="fw-anchor-popover" side="bottom" align="start" sideOffset={4} collisionPadding={10}>
                <ul className="fw-anchor-tree" aria-label="完整路径层级">
                  {ancestors.map((item, idx) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        className={'fw-anchor-tree-btn' + (idx === ancestors.length - 1 ? ' is-current' : '')}
                        style={{ paddingLeft: `${8 + idx * 14}px` }}
                        title={item.name}
                        onClick={() => scrollToAnchorRef.current?.(item.path)}
                      >
                        <Folder size={13} aria-hidden="true" />
                        <span>{item.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </HoverCard.Content>
            </HoverCard.Portal>
          </HoverCard.Root>
        )}
        {treeActionError && <div className="fw-tree-error" role="alert">{treeActionError}</div>}
        {hasRootMenu ? <RowContextMenu groups={rootMenuGroups}>{treeScroll}</RowContextMenu> : treeScroll}
        {hasDocTree && <>
          <div className="fw-tree-footer">
            {treeFooterExtra}
            <button type="button" className="fw-tree-settings-btn" onClick={() => setSettingsOpen(true)}>
              <Settings size={13} aria-hidden="true" />
              <span>设置</span>
            </button>
            <button type="button" className="fw-tree-settings-btn" onClick={() => setTrashOpen(true)}>
              <Trash2 size={13} aria-hidden="true" />
              <span>回收站</span>
            </button>
          </div>
          {treeFooterBottom}
        </>}
      </WorkspacePane>}
      {resizableTree && treeVisible && !effectivePanels.compact && !effectivePanels.collapsed.tree && <PaneResizer label="调整目录栏宽度" side="before" min={160} reserve={320} onResize={setTreeWidth} />}
      <WorkspacePane panels={effectivePanels} id="editor" label={editorLabel} className="fw-editor" heading={false}>
        {editorTop}
        {editorContent ?? <FileEditor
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
          previewFullscreen={previewFullscreen}
          onPreviewFullscreenChange={onPreviewFullscreenChange}
          defaultView={defaultView}
          displayRoots={displayRoots}
          emptyMessage={emptyFileMessage}
          onOpenLink={onOpenLink && ((target, options) => {
            const item: FileItem = { name: target.split('/').filter(Boolean).at(-1) ?? target, path: target, kind: 'file', meta: '', color: 'var(--mute)' }
            const accepted = options?.newTab ? onOpenLink(item, options) : onOpenLink(item)
            if (accepted !== false) panels.show('editor')
          })}
        />}
      </WorkspacePane>
    </div>
    {hasDocTree && settingsOpen && (
      <TreeSettingsDialog
        nestDocFolders={nestDocFolders}
        showHiddenFiles={showHidden}
        showSystemFiles={showSystemFiles}
        onToggleNestDocFolders={updateNestDocFolders}
        onToggleShowHiddenFiles={updateShowHiddenFiles}
        onToggleShowSystemFiles={updateShowSystemFiles}
        onClose={() => setSettingsOpen(false)}
      />
    )}
    {docsTarget && trashOpen && (
      <TrashManagerDialog
        target={docsTarget}
        onChanged={() => move?.changed?.()}
        onClose={() => setTrashOpen(false)}
      />
    )}
  </section>
}

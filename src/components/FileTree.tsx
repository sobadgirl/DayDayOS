import { ChevronDown, ChevronRight, ClipboardCopy, Database, FilePlus, FileText, Folder, FolderInput, FolderOpen, FolderPlus, LoaderCircle, MoreHorizontal, PencilLine, Plus, RotateCcw, Type } from 'lucide-react'
import { useContext, useEffect, useReducer, useRef, useState, type DragEvent } from 'react'
import type { FileItem } from '../domain/types'
import { BaseScope } from '../features/bases/context'
import { FileCreateContext, type CreateKind } from '../features/file-create/context'
import { FileMoveContext } from '../features/file-move/context'
import { RowContextMenu, RowMenu, type MenuAction } from './SidebarMenu'
import { fileIconFor } from './file-icon'
import './file-tree.css'

export type FileTreeProps = {
  files: FileItem[]
  /** Include the native owner and root directory; changing it discards the tree cache. */
  contextKey: string
  selectedPath?: string | null
  onOpenFile: (file: FileItem) => void
  onOpenFolder?: (file: FileItem) => void
  loadFolder?: (path: string) => Promise<FileItem[]>
  /** 变化时静默重读已经读过的子目录，不显示加载状态、不改变展开状态。 */
  refreshSignal?: unknown
}
type FolderState = { expanded: boolean; loading: boolean; children?: FileItem[]; error?: string }

const DRAG_TYPE = 'application/x-hermes-file'
/** 拖到收起的文件夹上停留这么久就展开。 */
const HOVER_EXPAND_MS = 700
const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'

function FileTreeSession({ files, selectedPath, onOpenFile, onOpenFolder, loadFolder, refreshSignal }: FileTreeProps) {
  const folders = useRef(new Map<string, FolderState>())
  const mounted = useRef(true)
  const move = useContext(FileMoveContext)
  const create = useContext(FileCreateContext)
  // 数据库视图只在项目里可用，别处只提供新建文档。
  const baseAvailable = Boolean(useContext(BaseScope))
  const [, render] = useReducer(value => value + 1, 0)
  const [copyError, setCopyError] = useState('')
  const dragged = useRef<FileItem | null>(null)
  const [dropFolder, setDropFolder] = useState<string>()
  const hover = useRef<{ path: string; timer: number } | null>(null)
  const clearHover = () => { if (hover.current) window.clearTimeout(hover.current.timer); hover.current = null }
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearHover() }
  }, [])

  // 移动或新建之后，已读过的子目录需要重读。
  const moved = (move?.version ?? 0) + (create?.version ?? 0)
  const lastRefresh = useRef({ refreshSignal, moved })
  useEffect(() => {
    if (Object.is(lastRefresh.current.refreshSignal, refreshSignal) && lastRefresh.current.moved === moved || !loadFolder) return
    lastRefresh.current = { refreshSignal, moved }
    for (const [path, state] of folders.current) {
      if (state.children === undefined || state.loading) continue
      void loadFolder(path).then(children => {
        if (!mounted.current || state.loading) return
        state.children = children
        state.error = undefined
        render()
      }).catch(() => undefined)
    }
  }, [refreshSignal, moved, loadFolder])

  const readFolder = async (path: string, state: FolderState) => {
    if (!loadFolder || state.loading) return
    state.loading = true; state.error = undefined
    render()
    try {
      const children = await loadFolder(path)
      if (mounted.current) state.children = children
    } catch (cause) {
      if (mounted.current) state.error = cause instanceof Error ? cause.message : '无法读取这个目录，请重试。'
    } finally {
      if (mounted.current) { state.loading = false; render() }
    }
  }
  const toggle = (file: FileItem) => {
    if (!loadFolder || !file.path) { onOpenFolder?.(file); return }
    let state = folders.current.get(file.path)
    if (!state) { state = { expanded: false, loading: false }; folders.current.set(file.path, state) }
    state.expanded = !state.expanded
    render()
    if (state.expanded && state.children === undefined && !state.loading) void readFolder(file.path, state)
  }

  const createIn = (file: FileItem, kind: CreateKind) => {
    // 先展开目标文件夹，建好后能直接看到。
    if (loadFolder && file.path && file.path !== rootFolder && !folders.current.get(file.path)?.expanded) toggle(file)
    create?.request(file, kind)
  }
  const createActions = (file: FileItem): MenuAction[] => [
    { label: '新建文档', icon: FilePlus, opensDialog: true, onSelect: () => createIn(file, 'document') },
    ...create?.canCreateFolder ? [{ label: '新建文件夹', icon: FolderPlus, opensDialog: true, onSelect: () => createIn(file, 'folder') }] : [],
    ...baseAvailable ? [{ label: '新建数据库', icon: Database, opensDialog: true, onSelect: () => createIn(file, 'base') }] : [],
  ]

  const copy = (text: string) => {
    setCopyError('')
    void Promise.resolve().then(() => navigator.clipboard.writeText(text))
      .catch(() => { if (mounted.current) setCopyError('复制失败，请检查浏览器剪贴板权限。') })
  }
  const actions = (file: FileItem, expanded: boolean): MenuAction[][] => {
    const isFolder = file.kind === 'folder'
    const targetFolder: FileItem = isFolder
      ? file
      : { ...file, kind: 'folder', path: parentOf(file.path!), name: parentOf(file.path!).split('/').at(-1) ?? '' }
    return [
      [isFolder
        ? { label: expanded ? '收起' : '展开', icon: expanded ? Folder : FolderOpen, onSelect: () => toggle(file) }
        : { label: '打开', icon: FileText, onSelect: () => onOpenFile(file) }],
      create && targetFolder.path ? createActions(targetFolder) : [],
      move ? [
        { label: '重命名', icon: PencilLine, opensDialog: true, onSelect: () => move.request(file, { rename: true }) },
        { label: '移动到…', icon: FolderInput, opensDialog: true, onSelect: () => move.request(file) },
      ] : [],
      [
        { label: '复制路径', icon: ClipboardCopy, onSelect: () => copy(file.path!) },
        { label: '复制名称', icon: Type, onSelect: () => copy(file.name) },
      ],
    ]
  }

  // 根目录就是当前显示的目录。
  const rootFolder = files[0]?.path ? parentOf(files[0].path) : undefined
  /** 能否把正在拖的项放进 folder：不能是原位置、自己或自己的子目录。 */
  const accepts = (folder: string | undefined): folder is string => {
    const source = dragged.current?.path
    return Boolean(move && source && folder && folder !== source && !folder.startsWith(`${source}/`) && folder !== parentOf(source))
  }
  const endDrag = () => { dragged.current = null; clearHover(); setDropFolder(undefined) }
  const dragOver = (event: DragEvent, folder: string | undefined, expand?: FileItem) => {
    if (!dragged.current) return
    event.stopPropagation()
    if (expand?.path !== hover.current?.path) {
      clearHover()
      const state = expand?.path ? folders.current.get(expand.path) : undefined
      if (expand?.path && loadFolder && !state?.expanded && accepts(expand.path)) {
        hover.current = { path: expand.path, timer: window.setTimeout(() => toggle(expand), HOVER_EXPAND_MS) }
      }
    }
    if (!accepts(folder)) { setDropFolder(undefined); return }
    event.preventDefault()
    setDropFolder(folder)
  }
  const drop = (event: DragEvent, folder: string | undefined) => {
    const source = dragged.current
    if (!source) return
    event.preventDefault()
    event.stopPropagation()
    if (accepts(folder)) move!.request(source, { into: folder })
    endDrag()
  }

  const entries = (rows: FileItem[], ancestors: Set<string> = new Set()) => <ul className="hl-file-tree-list">
    {rows.map(file => {
      const isFolder = file.kind === 'folder'
      const expandable = isFolder && Boolean(loadFolder && file.path)
      const cycle = expandable && ancestors.has(file.path!)
      const state = file.path ? folders.current.get(file.path) : undefined
      const expanded = Boolean(expandable && state?.expanded && !cycle)
      const selected = !isFolder && file.path === selectedPath
      // 拖到文件上等于放进它所在的文件夹。
      const destination = file.path ? isFolder ? file.path : parentOf(file.path) : undefined
      const groups = file.path && !cycle ? actions(file, expanded) : null
      const type = isFolder ? null : fileIconFor(file.name)
      const row = <div className={'hl-file-tree-row' + (selected ? ' is-selected' : '') + (isFolder && dropFolder === file.path ? ' is-drop' : '')}
        draggable={Boolean(move && file.path && !cycle)}
        onDragStart={event => {
          if (!move || !file.path) return
          event.stopPropagation()
          dragged.current = file
          event.dataTransfer.setData(DRAG_TYPE, file.path)
          event.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={endDrag}
        onDragOver={event => dragOver(event, destination, isFolder ? file : undefined)}
        onDrop={event => drop(event, destination)}>
        <button type="button" className={'hl-file-tree-entry' + (selected ? ' is-selected' : '')} aria-label={isFolder ? `${file.name} 文件夹` : file.name}
          aria-expanded={expandable ? expanded : undefined} title={cycle ? '这个目录已在上层显示。' : file.path}
          aria-current={selected ? 'page' : undefined}
          disabled={Boolean(cycle || isFolder && !expandable && !onOpenFolder)}
          onClick={() => isFolder ? toggle(file) : onOpenFile(file)}>
          <span className="hl-file-tree-disclosure" aria-hidden="true">{expandable ? expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}</span>
          <span className="hl-file-tree-icon" style={{ color: type ? type.tone : file.color }} aria-hidden="true">{type ? <type.icon size={16} /> : expanded ? <FolderOpen size={16} /> : <Folder size={16} />}</span>
          <span className="hl-file-tree-name">{file.name}</span>
        </button>
        {groups && <span className="hl-file-tree-actions">
          {isFolder && create && ((baseAvailable || create.canCreateFolder)
            ? <RowMenu label="新建" title="新建" groups={[createActions(file)]} icon={Plus} className="hl-file-tree-menu" />
            : <button type="button" className="hl-file-tree-menu" aria-label="新建文档" title="新建文档" onClick={() => createIn(file, 'document')}><Plus aria-hidden="true" /></button>)}
          <RowMenu label="更多操作" title="更多操作" groups={groups} icon={MoreHorizontal} className="hl-file-tree-menu" />
        </span>}
      </div>
      return <li className="hl-file-tree-item" key={file.path ?? file.name}>
        {groups ? <RowContextMenu groups={groups}>{row}</RowContextMenu> : row}
        {expanded && state && <div className="hl-file-tree-children" onDragOver={event => dragOver(event, file.path)} onDrop={event => drop(event, file.path)}>
          {state.loading && <div className="hl-file-tree-status" role="status"><LoaderCircle size={14} className="hl-chat-spinner" aria-hidden="true" />正在读取 {file.name}…</div>}
          {state.error && <div className="hl-file-tree-error" role="alert"><span>{state.error}</span><button type="button" aria-label={`重试读取 ${file.name}`} onClick={() => void readFolder(file.path!, state)}><RotateCcw size={13} aria-hidden="true" />重试</button></div>}
          {state.children && entries(state.children, new Set([...ancestors, file.path!]))}
          {!state.loading && !state.error && state.children?.length === 0 && <div className="hl-file-tree-status">空文件夹</div>}
        </div>}
      </li>
    })}
  </ul>
  return <div className={'hl-file-tree' + (dropFolder && dropFolder === rootFolder ? ' is-drop' : '')}
    onDragOver={event => dragOver(event, rootFolder)} onDrop={event => drop(event, rootFolder)}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { clearHover(); setDropFolder(undefined) } }}>
    {copyError && <div className="hl-file-tree-error" role="alert">{copyError}</div>}
    {files.length ? entries(files) : <div className="hl-file-tree-status">这个目录目前没有文件。</div>}
  </div>
}

/** Plain nested lists and native buttons; expanding never changes the selected file. */
export function FileTree(props: FileTreeProps) {
  return <FileTreeSession key={props.contextKey} {...props} />
}

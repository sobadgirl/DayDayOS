import { ArrowDown, ArrowDownAZ, ArrowUp, ArrowUpDown, ArrowUpZA, ChevronDown, ChevronRight, ClipboardCopy, ClockArrowDown, ClockArrowUp, CopyPlus, Database, ExternalLink, FilePlus, FileText, FileType2, Folder, FolderInput, FolderOpen, FolderPlus, Folders, GripVertical, LoaderCircle, MoreHorizontal, PencilLine, Plus, RotateCcw, Shuffle, Trash2, Type } from 'lucide-react'
import { useContext, useEffect, useMemo, useReducer, useRef, useState, type DragEvent } from 'react'
import type { FileItem } from '../domain/types'
import { BaseScope } from '../features/bases/context'
import { arrangeRows, FOLDER_SORT_OPTIONS, orderCrossesKinds, reorderedKeys, steppedKeys, type FolderInfo, type TreeRow } from '../features/doc-store/arrange'
import { CopyDialog, TrashDialog } from '../features/doc-store/DocActions'
import { docChildren, ensureSubfolder, saveFolderSort, type FolderSortMode } from '../features/doc-store/service'
import { EditorAssetContext } from '../features/editor-assets/service'
import { FileCreateContext, type CreateKind } from '../features/file-create/context'
import { FileMoveContext } from '../features/file-move/context'
import { RowContextMenu, RowMenu, type MenuAction } from './SidebarMenu'
import { fileIconFor } from './file-icon'
import './file-tree.css'

export type FileTreeAnchor = { name: string; path: string; depth: number }

export type FileTreeProps = {
  files: FileItem[]
  /** Include the native owner and root directory; changing it discards the tree cache. */
  contextKey: string
  selectedPath?: string | null
  /** 当前已打开的标签页路径列表；用于 `.dbase` 未手动全展开时只展示已打开的子文档。 */
  openPaths?: readonly string[]
  onOpenFile: (file: FileItem, options?: { newTab?: boolean }) => void
  /** 开启标签栏时，在文件菜单里提供「在新标签打开」。 */
  canOpenInNewTab?: boolean
  onOpenFolder?: (file: FileItem) => void
  loadFolder?: (path: string) => Promise<FileItem[]>
  /** 变化时静默重读已经读过的子目录，不显示加载状态、不改变展开状态。 */
  refreshSignal?: unknown
  /** 是否把文档的同名文件夹折叠并入文档行（默认开启）。 */
  nestDocFolders?: boolean
  /** 是否显示普通隐藏文件/文件夹（以 `.` 开头且非系统配置文件）。 */
  showHidden?: boolean
  /** 是否显示应用自身维护的系统配置、索引与回收站条目（如 `.trash`、`.daydayos`、`.config.yaml`、`.*_dbase_config`）。 */
  showSystem?: boolean
  /** 根目录排序状态变化时通知外层（用于目录栏顶部的排序按钮）。 */
  onRootSortState?: (state: { mix: boolean; sort: FolderSortMode }) => void
  /** 供外层触发根目录排序/混排更新。 */
  rootSortRef?: { current: ((patch: { mix?: boolean; sort?: FolderSortMode }) => void) | null }
  /** 供外层在滚动区域上方统一显示排序/复制错误（避免被横向滚动裁切）。 */
  onError?: (error: string) => void
  /** 滚动位置对应的已展开祖先路径链变化时回调（纯只读，不影响目录树行为）。 */
  onAncestorsChange?: (ancestors: FileTreeAnchor[]) => void
  /** 供外层调用的纯锚点跳转函数：只滚动到目标目录行，绝不折叠或展开。 */
  scrollToAnchorRef?: { current: ((path: string) => void) | null }
}
type FolderState = { expanded: boolean; loading: boolean; closed?: boolean; children?: FileItem[]; error?: string }
type DragMode = 'before' | 'after' | 'into'
type DragTarget = { path: string; mode: DragMode }

const SORT_OPTION_ICONS: Record<FolderSortMode, typeof ArrowUpDown> = {
  name_asc: ArrowDownAZ,
  name_desc: ArrowUpZA,
  mtime_desc: ClockArrowDown,
  mtime_asc: ClockArrowUp,
  type: FileType2,
  custom: GripVertical,
}

/** 生成文件夹的混排开关与排序方式二级菜单。 */
export function buildFolderSortGroups(
  mix: boolean,
  sort: FolderSortMode,
  onUpdate: (patch: { mix?: boolean; sort?: FolderSortMode }) => void,
): MenuAction[] {
  const regular = FOLDER_SORT_OPTIONS.filter(option => option.value !== 'custom')
  const custom = FOLDER_SORT_OPTIONS.find(option => option.value === 'custom')!
  return [
    {
      label: '文件夹和文件混排',
      icon: mix ? Shuffle : Folders,
      checked: mix,
      toggle: true,
      onSelect: () => onUpdate({ mix: !mix }),
    },
    {
      label: '排序方式',
      icon: ArrowUpDown,
      children: [
        regular.map(option => ({
          label: option.label,
          icon: SORT_OPTION_ICONS[option.value],
          checked: sort === option.value,
          onSelect: () => onUpdate({ sort: option.value }),
        })),
        [{
          label: custom.label,
          icon: SORT_OPTION_ICONS[custom.value],
          checked: sort === custom.value,
          onSelect: () => onUpdate({ sort: custom.value }),
        }],
      ],
    },
  ]
}

const DRAG_TYPE = 'application/x-hermes-file'
/** 拖到收起的文件夹上停留这么久就展开。 */
const HOVER_EXPAND_MS = 700
const MAX_REVEAL_DEPTH = 24
/** 单个文件夹分页大小（服务端分页与客户端兜底共用）。 */
const FOLDER_PAGE = 200
/** 展开总行数超过此阈值且存在可测量滚动视口时启用虚拟滚动，避免挂载大量 DOM 节点。 */
const VIRTUAL_THRESHOLD = 80
const VIRTUAL_ROW_HEIGHT = 36
const VIRTUAL_OVERSCAN = 15
const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'
const stemOf = (name: string) => name.replace(/\.[^.]*$/, '')

type ServerPageState = { total: number; hasMore: boolean; nextOffset: number | null; signature?: string; loadingMore: boolean }
type FlatTreeItem =
  | {
    key: string
    kind: 'row'
    depth: number
    file: TreeRow
    folder: string | undefined
    rows: TreeRow[]
    index: number
    expandKey: string | undefined
    expandable: boolean
    expanded: boolean
    partial?: boolean
    hasOpenChildren?: boolean
    isDbaseDoc?: boolean
    cycle: boolean
    state: FolderState | undefined
    meta: { byName: Map<string, FolderInfo['children'][number]>; pairedStems: Set<string> } | undefined
  }
  | { key: string; kind: 'loading'; depth: number; name: string }
  | { key: string; kind: 'error'; depth: number; name: string; error: string; expandKey: string; state: FolderState }
  | { key: string; kind: 'empty'; depth: number }
  | { key: string; kind: 'more'; depth: number; remaining: number; folder: string | undefined; serverPaged: boolean }

function folderInfoEqual(a: FolderInfo | undefined, b: FolderInfo): boolean {
  if (!a) return false
  if (a.mix !== b.mix || a.sort !== b.sort) return false
  if (a.order.length !== b.order.length || a.children.length !== b.children.length) return false
  for (let i = 0; i < a.order.length; i++) if (a.order[i] !== b.order[i]) return false
  for (let i = 0; i < a.children.length; i++) {
    const x = a.children[i], y = b.children[i]
    if (x.名 !== y.名 || x.类型 !== y.类型 || x.路径 !== y.路径 || x._id !== y._id
      || x.修改 !== y.修改 || x.大小 !== y.大小 || x.子文档 !== y.子文档
      || x.仅排序 !== y.仅排序 || x.绑定文档 !== y.绑定文档) return false
  }
  return true
}
/** 文档与同名文件夹合并展示时的右下角类型角标。 */
function isDbaseFileName(name: string): boolean {
  return name.toLowerCase().endsWith('.dbase')
}
function baseNameOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(index + 1) : path
}
function partialChildrenFor(
  subFolder: string,
  paths: readonly string[],
  nestDocFolders: boolean,
  info?: FolderInfo,
  loadedChildren?: readonly FileItem[],
): TreeRow[] {
  const prefix = `${subFolder}/`
  const seen = new Map<string, TreeRow>()
  const docByStem = new Map<string, { name: string; path: string }>()
  const plainFolders = new Set<string>()
  if (info) {
    for (const child of info.children) {
      if (child.类型 === '文档' && (child.子文档 || /\.(md|markdown|mdx)$/i.test(child.名))) {
        docByStem.set(stemOf(child.名), { name: child.名, path: child.路径 })
      } else if (child.类型 === '文件夹' && !child.绑定文档) {
        plainFolders.add(child.名)
      }
    }
  }
  if (loadedChildren) {
    for (const item of loadedChildren) {
      if (item.kind !== 'folder') {
        const stem = stemOf(item.name)
        if (!docByStem.has(stem)) docByStem.set(stem, { name: item.name, path: item.path ?? `${prefix}${item.name}` })
      }
    }
  }
  for (const fullPath of paths) {
    if (!fullPath.startsWith(prefix)) continue
    const rest = fullPath.slice(prefix.length)
    if (!rest) continue
    const slash = rest.indexOf('/')
    const name = slash >= 0 ? rest.slice(0, slash) : rest
    if (!name) continue
    const childPath = `${prefix}${name}`
    if (slash >= 0) {
      const matchedDoc = nestDocFolders ? docByStem.get(name) : undefined
      const assumeDocFolder = nestDocFolders && !plainFolders.has(name)
      if (matchedDoc || assumeDocFolder) {
        const docName = matchedDoc?.name ?? `${name}.md`
        const docPath = matchedDoc?.path ?? `${childPath}.md`
        seen.set(docPath, { name: docName, path: docPath, kind: 'file', subFolder: childPath, meta: '', color: 'var(--mute)' })
      } else if (!seen.has(childPath) || seen.get(childPath)?.kind !== 'folder') {
        seen.set(childPath, { name, path: childPath, kind: 'folder', meta: '文件夹', color: 'var(--accent)' })
      }
    } else if (!seen.has(childPath)) {
      const matchedDoc = info?.children.find(child => child.类型 === '文档' && child.名 === name)
      const pairedSub = nestDocFolders && matchedDoc?.子文档 ? `${prefix}${stemOf(name)}` : undefined
      seen.set(childPath, { name, path: childPath, kind: 'file', ...(pairedSub ? { subFolder: pairedSub } : {}), meta: '', color: 'var(--mute)' })
    }
  }
  return [...seen.values()]
}
function docFolderBadge(name: string): { label: string; tone: string } | null {
  const lower = name.toLowerCase()
  if (lower.endsWith('.dbase')) return { label: 'db', tone: 'var(--code-keyword)' }
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdx')) return { label: 'md', tone: 'var(--code-type)' }
  const dot = lower.lastIndexOf('.')
  if (dot > 0 && dot < lower.length - 1) {
    const ext = lower.slice(dot + 1)
    if (ext.length <= 3) return { label: ext, tone: fileIconFor(name).tone }
  }
  return null
}
const fileListSignature = (items: FileItem[]) => JSON.stringify(items.map(item => [item.path, item.kind, item.meta]))
const ancestorFolders = (root: string, target: string): string[] => {
  if (!target.startsWith(`${root}/`)) return []
  const parts = target.slice(root.length + 1).split('/').slice(0, -1).slice(0, MAX_REVEAL_DEPTH)
  const out: string[] = []
  let current = root
  for (const part of parts) {
    if (!part) continue
    current = `${current}/${part}`
    out.push(current)
  }
  return out
}

function FileTreeSession({ files, selectedPath, openPaths, onOpenFile, canOpenInNewTab = false, onOpenFolder, loadFolder, refreshSignal, nestDocFolders = true, showHidden, showSystem, onRootSortState, rootSortRef, onError, onAncestorsChange, scrollToAnchorRef }: FileTreeProps) {
  const treeRef = useRef<HTMLDivElement>(null)
  const folders = useRef(new Map<string, FolderState>())
  const folderLimits = useRef(new Map<string, number>())
  const refreshing = useRef(new Set<string>())
  const refreshingInfo = useRef(new Set<string>())
  const mounted = useRef(true)
  const move = useContext(FileMoveContext)
  const create = useContext(FileCreateContext)
  // 项目里才有文档编号、顺序和子文档；别处按 Hermes 给的列表原样显示。
  const docsContext = useContext(EditorAssetContext)
  const docs = useMemo(() => docsContext?.projectId ? { projectId: docsContext.projectId, owner: docsContext.owner } : undefined, [docsContext?.projectId, docsContext?.owner])
  const infos = useRef(new Map<string, FolderInfo>())
  const folderPages = useRef(new Map<string, ServerPageState>())
  const partialInfoRequested = useRef(new Set<string>())
  const [scrollViewport, setScrollViewport] = useState<{ top: number; height: number }>({ top: 0, height: 0 })
  const [docDialog, setDocDialog] = useState<{ kind: 'copy' | 'trash'; path: string; pairKind?: 'doc' | 'folder' }>()
  const [orderError, setOrderError] = useState('')
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const reportError = (kind: 'order' | 'copy', message: string) => {
    if (onErrorRef.current) onErrorRef.current(message)
    if (kind === 'order') setOrderError(message)
    else setCopyError(message)
  }
  // 数据库视图只在项目里可用，别处只提供新建文档。
  const baseAvailable = Boolean(useContext(BaseScope))
  const [, render] = useReducer(value => value + 1, 0)
  const [copyError, setCopyError] = useState('')
  const dragged = useRef<FileItem | null>(null)
  const [draggingPath, setDraggingPath] = useState<string>()
  const [dropFolder, setDropFolder] = useState<string>()
  const [dragTarget, setDragTarget] = useState<DragTarget>()
  const hover = useRef<{ path: string; timer: number } | null>(null)
  const lastRevealed = useRef<string | null>(null)
  const pendingScrollPath = useRef<string | null>(null)
  const rootSortStateRef = useRef(onRootSortState)
  rootSortStateRef.current = onRootSortState
  const clearHover = () => { if (hover.current) window.clearTimeout(hover.current.timer); hover.current = null }
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearHover() }
  }, [])
  useEffect(() => {
    const scroller = treeRef.current?.closest('.wl-scroll') as HTMLElement | null
    if (!scroller) return
    let raf = 0
    const measure = () => {
      raf = 0
      const top = scroller.scrollTop
      const height = scroller.clientHeight
      setScrollViewport(current => current.top === top && current.height === height ? current : { top, height })
    }
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(measure)
    }
    measure()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(scroller)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      scroller.removeEventListener('scroll', schedule)
      observer?.disconnect()
    }
  }, [])

  const sortStateOf = (folder: string | undefined): { mix: boolean; sort: FolderSortMode } => {
    const info = folder ? infos.current.get(folder) : undefined
    return { mix: Boolean(info?.mix), sort: info?.sort ?? (info?.order.length ? 'custom' : 'name_asc') }
  }

  /** 读这个文件夹的顺序、混排、排序方式与同名文件夹配对（支持签名短路与服务端分页）；失败时保持 Hermes 原列表。 */
  const rootPath = files[0]?.path ? parentOf(files[0].path) : undefined
  const readInfo = async (path: string, force = false) => {
    if (!docs) return
    if (!force && refreshingInfo.current.has(path)) return
    refreshingInfo.current.add(path)
    try {
      const previous = infos.current.get(path)
      const prevPage = folderPages.current.get(path)
      const canUseServerPaging = !showHidden && !showSystem
      const needsPageParams = canUseServerPaging && (force || !prevPage?.signature || prevPage.hasMore)
      const pageLimit = prevPage?.hasMore && previous ? Math.max(FOLDER_PAGE, previous.children.length) : FOLDER_PAGE
      const info = await docChildren(docs, path, canUseServerPaging ? {
        offset: needsPageParams ? 0 : undefined,
        limit: needsPageParams ? pageLimit : undefined,
        nestDocFolders,
        knownSignature: !force && !prevPage?.hasMore ? prevPage?.signature : undefined,
      } : {
        knownSignature: !force ? prevPage?.signature : undefined,
      })
      if (!mounted.current) return
      if (info.unchanged && previous) return
      const nextPage: ServerPageState | undefined = info.total !== undefined
        ? {
          total: info.total,
          hasMore: Boolean(info.hasMore),
          nextOffset: info.nextOffset ?? null,
          signature: info.signature,
          loadingMore: false,
        }
        : (info.signature ? { total: info.children.length, hasMore: false, nextOffset: null, signature: info.signature, loadingMore: false } : undefined)
      if (nextPage) folderPages.current.set(path, nextPage)
      const merged: FolderInfo = { children: info.children, order: info.order, mix: info.mix, sort: info.sort }
      const changed = !folderInfoEqual(previous, merged)
      if (changed) infos.current.set(path, merged)
      if (path === rootPath && (!previous || previous.mix !== merged.mix || previous.sort !== merged.sort || (previous.order.length > 0) !== (merged.order.length > 0))) {
        rootSortStateRef.current?.({ mix: Boolean(merged.mix), sort: merged.sort ?? (merged.order.length ? 'custom' : 'name_asc') })
      }
      if (changed) render()
    } catch { /* 插件缺失或过旧：保持原列表 */ }
    finally { refreshingInfo.current.delete(path) }
  }
  const loadMoreFolder = async (folder: string) => {
    if (!docs) return
    const page = folderPages.current.get(folder)
    const previous = infos.current.get(folder)
    if (!page?.hasMore || page.nextOffset === null || page.loadingMore || !previous) return
    folderPages.current.set(folder, { ...page, loadingMore: true })
    render()
    try {
      const reply = await docChildren(docs, folder, {
        offset: page.nextOffset,
        limit: FOLDER_PAGE,
        nestDocFolders,
      })
      if (!mounted.current) return
      const seen = new Set(previous.children.map(item => item.名))
      const appended = [...previous.children, ...reply.children.filter(item => !seen.has(item.名))]
      infos.current.set(folder, { children: appended, order: reply.order, mix: reply.mix, sort: reply.sort })
      folderPages.current.set(folder, {
        total: reply.total ?? appended.length,
        hasMore: Boolean(reply.hasMore),
        nextOffset: reply.nextOffset ?? null,
        signature: reply.signature ?? page.signature,
        loadingMore: false,
      })
      render()
    } catch {
      if (mounted.current) {
        folderPages.current.set(folder, { ...page, loadingMore: false })
        render()
      }
    }
  }
  useEffect(() => {
    if (rootPath) void readInfo(rootPath)
    // 目录、项目、嵌套模式或刷新信号变化时重读。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootPath, docs, nestDocFolders, showHidden, showSystem, refreshSignal, (move?.version ?? 0) + (create?.version ?? 0)])

  // 移动、新建或目录刷新信号变化后，已展开的子目录静默重读；收起的子目录清除缓存。
  const moved = (move?.version ?? 0) + (create?.version ?? 0)
  const lastRefresh = useRef({ refreshSignal, moved })
  useEffect(() => {
    if (Object.is(lastRefresh.current.refreshSignal, refreshSignal) && lastRefresh.current.moved === moved || !loadFolder) return
    lastRefresh.current = { refreshSignal, moved }
    for (const [path, state] of folders.current) {
      if (state.loading) continue
      if (!state.expanded) {
        state.children = undefined
        state.error = undefined
        continue
      }
      if (state.children === undefined || refreshing.current.has(path)) continue
      refreshing.current.add(path)
      if (path !== rootPath) void readInfo(path)
      void loadFolder(path).then(children => {
        if (!mounted.current || state.loading) return
        if (state.children && !state.error && fileListSignature(state.children) === fileListSignature(children)) return
        state.children = children
        state.error = undefined
        render()
      }).catch(() => undefined).finally(() => {
        refreshing.current.delete(path)
      })
    }
  }, [refreshSignal, moved, loadFolder, rootPath])

  const readFolder = async (path: string, state: FolderState) => {
    if (!loadFolder || state.loading) return
    state.loading = true; state.error = undefined
    render()
    // 排序/同名配对信息异步补齐，绝不阻塞目录列表展示。
    void readInfo(path)
    try {
      const children = await loadFolder(path)
      if (mounted.current) state.children = children
    } catch (cause) {
      if (mounted.current) state.error = cause instanceof Error ? cause.message : '无法读取这个目录，请重试。'
    } finally {
      if (mounted.current) { state.loading = false; render() }
    }
  }
  /** `key` 是要展开的文件夹路径：普通文件夹是自己，带子文档的文档是它的同名文件夹。
   * `.dbase` 且有已打开子项时在三种状态间循环：当前浏览的展开 (partial) → 完全展开 (expanded) → 完全关闭 (closed) → partial。 */
  const toggle = (file: FileItem, key = file.path, isDbase = false, hasOpenChildren = false) => {
    if (!loadFolder || !key) { onOpenFolder?.(file); return }
    let state = folders.current.get(key)
    if (!state) { state = { expanded: false, loading: false }; folders.current.set(key, state) }
    if (isDbase && hasOpenChildren) {
      if (state.expanded) {
        state.expanded = false
        state.closed = true
      } else if (state.closed) {
        state.closed = false
      } else {
        state.expanded = true
        state.closed = false
      }
    } else {
      state.expanded = !state.expanded
      if (state.expanded) state.closed = false
    }
    render()
    if (state.expanded && state.children === undefined && !state.loading) void readFolder(key, state)
  }
  const expand = (key: string) => {
    const state = folders.current.get(key)
    if (!state?.expanded) {
      if (state) state.closed = false
      toggle({ name: '', path: key, kind: 'folder', meta: '', color: '' }, key)
    } else void readFolder(key, state)
  }

  const visibility = showHidden !== undefined || showSystem !== undefined ? { showHidden, showSystem, keepPath: selectedPath } : undefined
  const rowsFor = (path: string | undefined, items: FileItem[]): TreeRow[] => {
    const info = path ? infos.current.get(path) : undefined
    const page = path ? folderPages.current.get(path) : undefined
    // 服务端分页尚未拉全时，直接使用服务端已排好序/折好叠的这一页，避免用未补齐的局部信息重排。
    if (info && page?.hasMore && !showHidden && !showSystem) {
      const itemsByPath = new Map(items.map(item => [item.path, item]))
      return info.children.map(child => {
        const base = itemsByPath.get(child.路径)
        const kind = child.类型 === '文件夹' ? 'folder' : 'file'
        const folderPath = nestDocFolders && child.类型 === '文档' && child.子文档
          ? `${child.路径.slice(0, child.路径.lastIndexOf('/') + 1)}${stemOf(child.名)}`
          : undefined
        const row: TreeRow = base
          ? { ...base, kind }
          : { name: child.名, path: child.路径, kind, meta: kind === 'folder' ? '文件夹' : '', color: kind === 'folder' ? 'var(--accent)' : 'var(--mute)' }
        return folderPath ? { ...row, subFolder: folderPath } : row
      })
    }
    return arrangeRows(items, info, path !== rootPath, nestDocFolders, visibility)
  }
  /** 保存排序/混排/顺序后重读，显示即为磁盘上的结果。 */
  const saveSortPatch = async (folder: string, patch: { order?: string[]; mix?: boolean; sort?: FolderSortMode }) => {
    if (!docs) return
    reportError('order', '')
    try {
      await saveFolderSort(docs, folder, patch)
      await readInfo(folder, true)
    } catch (cause) {
      if (mounted.current) reportError('order', cause instanceof Error ? cause.message : '没有保存新的排序。')
    }
  }
  const saveReorder = async (folder: string, rows: TreeRow[], keys: string[] | null) => {
    if (!docs || !keys) return
    const current = sortStateOf(folder)
    const needsMix = !current.mix && orderCrossesKinds(rows, keys, infos.current.get(folder))
    await saveSortPatch(folder, { order: keys, sort: 'custom', ...(needsMix ? { mix: true } : {}) })
  }
  useEffect(() => {
    if (!rootSortRef) return
    rootSortRef.current = patch => { if (rootPath) void saveSortPatch(rootPath, patch) }
    return () => { rootSortRef.current = null }
  })

  const activeOpenPaths = useMemo(
    () => (openPaths && openPaths.length ? openPaths : selectedPath ? [selectedPath] : []),
    [openPaths, selectedPath],
  )
  const isDbaseFolderPath = (folderPath: string): boolean => {
    const parent = parentOf(folderPath)
    const folderName = baseNameOf(folderPath)
    const siblings = parent === rootPath ? files : folders.current.get(parent)?.children ?? []
    return siblings.some(item => item.kind !== 'folder' && isDbaseFileName(item.name) && ((item as TreeRow).subFolder === folderPath || stemOf(item.name) === folderName))
  }

  // 默认自动展开并滚动定位到当前正在查看的文档（仅在路径变化时触发，避免打断手动收起）。
  // `.dbase` 子目录不自动全量展开（记录多会非常卡），改为仅展示已打开的子文档标签页。
  useEffect(() => {
    if (!rootPath || !selectedPath) return
    const revealKey = `${rootPath}::${selectedPath}`
    if (lastRevealed.current === revealKey) return
    const ancestors = ancestorFolders(rootPath, selectedPath)
    if (!selectedPath.startsWith(`${rootPath}/`)) return
    lastRevealed.current = revealKey
    pendingScrollPath.current = selectedPath

    if (!ancestors.length || !loadFolder) {
      render()
      return
    }

    for (const ancestor of ancestors) {
      // 仅 .dbase 自身保持半展开；其下的子文档目录仍按全量展开。
      if (isDbaseFolderPath(ancestor)) {
        const state = folders.current.get(ancestor)
        if (state?.closed) state.closed = false
        continue
      }
      let state = folders.current.get(ancestor)
      if (!state) { state = { expanded: false, loading: false }; folders.current.set(ancestor, state) }
      state.expanded = true
      if (state.children === undefined && !state.loading) void readFolder(ancestor, state)
    }
    render()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootPath, selectedPath, loadFolder])

  // 半展开的 .dbase 不调 loadFolder 全量读盘；但异步补一次该 .dbase 目录的轻量元数据，
  // 使其中直接打开的带同名子目录文档仍能渲染为混合文档行（含折叠箭头与 md/db 角标）。
  const partialDbasePaths = docs && nestDocFolders && rootPath
    ? [...new Set(activeOpenPaths.flatMap(fullPath => ancestorFolders(rootPath, fullPath).filter(isDbaseFolderPath)))]
    : []
  const partialDbaseKey = partialDbasePaths.join('\0')
  useEffect(() => {
    if (!partialDbasePaths.length) return
    for (const folderPath of partialDbasePaths) {
      if (infos.current.has(folderPath) || partialInfoRequested.current.has(folderPath)) continue
      partialInfoRequested.current.add(folderPath)
      void readInfo(folderPath)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partialDbaseKey, docs, nestDocFolders])

  // 在目标节点渲染进 DOM 后再滚动定位（虚拟滚动下若目标不在当前窗口则先滚到对应偏移）。
  useEffect(() => {
    const target = pendingScrollPath.current
    if (!target) return
    const container = treeRef.current
    if (!container) return
    const row = [...container.querySelectorAll<HTMLElement>('[data-tree-path]')].find(el => el.getAttribute('data-tree-path') === target)
    if (row) {
      pendingScrollPath.current = null
      row.scrollIntoView?.({ block: 'nearest' })
      return
    }
    if (useVirtual) {
      const idx = flatItems.findIndex(entry => entry.kind === 'row' && entry.file.path === target)
      const scroller = container.closest('.wl-scroll') as HTMLElement | null
      if (idx >= 0 && scroller) {
        scroller.scrollTop = Math.max(0, idx * VIRTUAL_ROW_HEIGHT - Math.floor(scroller.clientHeight / 2))
      }
    }
  })
  const siblings = (file: FileItem) => {
    const folder = parentOf(file.path!)
    const source = folder === rootPath ? files : folders.current.get(folder)?.children
    return { folder, rows: rowsFor(folder, source ?? []) }
  }
  const step = (file: FileItem, direction: -1 | 1, siblingList?: { folder: string; rows: TreeRow[] }) => {
    const { folder, rows } = siblingList ?? siblings(file)
    void saveReorder(folder, rows, steppedKeys(rows, infos.current.get(folder), file.name, direction))
  }
  const addSubDocument = async (file: FileItem) => {
    if (!docs || !file.path) return
    setOrderError('')
    try {
      const folder = await ensureSubfolder(docs, file.path)
      await readInfo(parentOf(file.path), true)
      expand(folder)
      create?.request({ name: folder.split('/').at(-1) ?? '', path: folder, kind: 'folder', meta: '', color: '' }, 'document')
    } catch (cause) { if (mounted.current) setOrderError(cause instanceof Error ? cause.message : '没有创建子文档文件夹。') }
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
    reportError('copy', '')
    void Promise.resolve().then(() => navigator.clipboard.writeText(text))
      .catch(() => { if (mounted.current) reportError('copy', '复制失败，请检查浏览器剪贴板权限。') })
  }
  const actions = (
    file: TreeRow,
    expanded: boolean,
    folder: string | undefined,
    rows: TreeRow[],
    index: number,
    meta: { byName: Map<string, FolderInfo['children'][number]>; pairedStems: Set<string> } | undefined,
  ): MenuAction[][] => {
    const isFolder = file.kind === 'folder'
    const targetFolderPath = isFolder ? file.path : file.subFolder ?? (file.path ? parentOf(file.path) : undefined)
    const targetFolder: FileItem = isFolder
      ? file
      : { name: targetFolderPath ? baseNameOf(targetFolderPath) : '', path: targetFolderPath, kind: 'folder', meta: '文件夹', color: 'var(--accent)' }
    return [
      [isFolder
        ? { label: expanded ? '收起' : '展开', icon: expanded ? Folder : FolderOpen, onSelect: () => toggle(file) }
        : { label: '打开', icon: FileText, onSelect: () => onOpenFile(file) },
      ...(!isFolder && canOpenInNewTab
        ? [{ label: '在新标签打开', icon: ExternalLink, onSelect: () => onOpenFile(file, { newTab: true }) }]
        : [])],
      create && targetFolder.path ? createActions(targetFolder) : [],
      ...isFolder && docs && file.path ? [buildFolderSortGroups(sortStateOf(file.path).mix, sortStateOf(file.path).sort, patch => { void saveSortPatch(file.path!, patch) })] : [],
      move ? [
        { label: '重命名', icon: PencilLine, opensDialog: true, onSelect: () => move.request(file, { rename: true }) },
        { label: '移动到…', icon: FolderInput, opensDialog: true, onSelect: () => move.request(file) },
      ] : [],
      ...docs && file.path ? docActions(file, folder, rows, index, meta) : [],
      [
        { label: '复制路径', icon: ClipboardCopy, onSelect: () => copy(file.path!) },
        { label: '复制名称', icon: Type, onSelect: () => copy(file.name) },
      ],
    ]
  }

  /** 顺序、子文档、整体复制和回收：只在项目里提供。 */
  const docActions = (
    file: TreeRow,
    folder: string | undefined,
    rows: TreeRow[],
    index: number,
    meta: { byName: Map<string, FolderInfo['children'][number]>; pairedStems: Set<string> } | undefined,
  ): MenuAction[][] => {
    const resolvedFolder = folder ?? parentOf(file.path!)
    const childMeta = meta?.byName.get(file.name)
    const isBoundFolder = file.kind === 'folder' && (
      Boolean(childMeta?.绑定文档) || Boolean(meta?.pairedStems.has(file.name))
    )
    const pairKind: 'doc' | 'folder' | undefined = isBoundFolder
      ? 'folder'
      : file.kind === 'file' && (file.subFolder || childMeta?.子文档)
        ? 'doc'
        : undefined
    const siblingList = { folder: resolvedFolder, rows }
    return [
      [
        { label: '上移', icon: ArrowUp, disabled: index <= 0, onSelect: () => step(file, -1, siblingList) },
        { label: '下移', icon: ArrowDown, disabled: index < 0 || index >= rows.length - 1, onSelect: () => step(file, 1, siblingList) },
      ],
      create && /\.(md|markdown)$/i.test(file.name) ? [{ label: '添加子文档', icon: FilePlus, onSelect: () => { void addSubDocument(file) } }] : [],
      [
        { label: '复制（含子文档）…', icon: CopyPlus, opensDialog: true, onSelect: () => setDocDialog({ kind: 'copy', path: file.path! }) },
        { label: '移入回收站…', icon: Trash2, danger: true, opensDialog: true, onSelect: () => setDocDialog({ kind: 'trash', path: file.path!, pairKind }) },
      ],
    ]
  }

  const projectRootOf = (path: string) => (rootPath && path.startsWith(`${rootPath}/`) ? rootPath : parentOf(path))
  // 根目录就是当前显示的目录。
  const rootFolder = files[0]?.path ? parentOf(files[0].path) : undefined
  /** 能否把正在拖的项放进 folder：不能是原位置、自己、自己的子目录，或混合文档行自身的同名子目录。 */
  const accepts = (folder: string | undefined): folder is string => {
    const source = dragged.current
    const sourcePath = source?.path
    if (!move || !sourcePath || !folder) return false
    if (folder === sourcePath || folder.startsWith(`${sourcePath}/`) || folder === parentOf(sourcePath)) return false
    const sourceSub = (source as TreeRow).subFolder
    if (sourceSub && (folder === sourceSub || folder.startsWith(`${sourceSub}/`))) return false
    return true
  }
  /** 同级项可以拖动排序（包括文件夹与文件混排）。 */
  const canReorderRow = (target: TreeRow) => Boolean(docs && dragged.current?.path && target.path
    && parentOf(dragged.current.path) === parentOf(target.path) && dragged.current.path !== target.path)
  /** 根据鼠标在行内的纵向位置区分排序（上/下边缘）与移入文件夹或混合文档子目录（中部区域），降低误触发移入。 */
  const resolveDragMode = (event: DragEvent, target: TreeRow, folder: string | undefined): DragMode | null => {
    const source = dragged.current
    if (!source?.path || !target.path) return null
    const canReorder = canReorderRow(target)
    const canMoveInto = (target.kind === 'folder' || Boolean(target.subFolder)) && accepts(folder)
    if (!canReorder && !canMoveInto) return null
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.height > 0 && canReorder) {
      const ratio = (event.clientY - rect.top) / rect.height
      if (canMoveInto) {
        if (ratio < 0.3) return 'before'
        if (ratio > 0.7) return 'after'
        return 'into'
      }
      return ratio < 0.5 ? 'before' : 'after'
    }
    if (canMoveInto) return 'into'
    const { rows } = siblings(target)
    const from = rows.findIndex(item => item.name === source.name)
    const to = rows.findIndex(item => item.name === target.name)
    return from < to ? 'after' : 'before'
  }
  const endDrag = () => { dragged.current = null; clearHover(); setDraggingPath(undefined); setDropFolder(undefined); setDragTarget(undefined) }
  const dragOver = (event: DragEvent, folder: string | undefined, expand?: FileItem, row?: TreeRow) => {
    if (!dragged.current) return
    event.stopPropagation()
    if (row) {
      const mode = resolveDragMode(event, row, folder)
      if (!mode) { setDragTarget(undefined); setDropFolder(undefined); clearHover(); return }
      event.preventDefault()
      setDragTarget(current => current?.path === row.path && current?.mode === mode ? current : { path: row.path!, mode })
      if (mode === 'into') {
        setDropFolder(undefined)
        if (expand?.path !== hover.current?.path) {
          clearHover()
          const state = expand?.path ? folders.current.get(expand.path) : undefined
          if (expand?.path && loadFolder && !state?.expanded && accepts(expand.path)) {
            hover.current = { path: expand.path, timer: window.setTimeout(() => toggle(expand), HOVER_EXPAND_MS) }
          }
        }
      } else {
        clearHover()
        setDropFolder(undefined)
      }
      return
    }
    setDragTarget(undefined)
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
  const drop = (event: DragEvent, folder: string | undefined, row?: TreeRow) => {
    const source = dragged.current
    if (!source) return
    event.preventDefault()
    event.stopPropagation()
    if (row) {
      const mode = resolveDragMode(event, row, folder)
      if (mode === 'before' || mode === 'after') {
        const { folder: parent, rows } = siblings(row)
        const to = rows.findIndex(item => item.name === row.name)
        const before = mode === 'before' ? row.name : rows[to + 1]?.name
        void saveReorder(parent, rows, reorderedKeys(rows, infos.current.get(parent), source.name, before))
      } else if (mode === 'into' && accepts(folder)) {
        move!.request(source, { into: folder })
      }
    } else if (accepts(folder)) {
      move!.request(source, { into: folder })
    }
    endDrag()
  }

  const metaFor = (folder: string | undefined) => {
    const folderChildren = folder ? infos.current.get(folder)?.children : undefined
    if (!folderChildren) return undefined
    const byName = new Map<string, FolderInfo['children'][number]>()
    const pairedStems = new Set<string>()
    for (const item of folderChildren) {
      byName.set(item.名, item)
      if (item.类型 === '文档' && (item.子文档 || item.仅排序)) pairedStems.add(stemOf(item.名))
    }
    return { byName, pairedStems }
  }

  const pageSliceFor = (rows: TreeRow[], folder: string | undefined) => {
    const serverPage = folder && !showHidden && !showSystem ? folderPages.current.get(folder) : undefined
    if (serverPage?.hasMore) {
      return {
        visible: rows,
        remaining: Math.max(0, serverPage.total - rows.length),
        limit: rows.length,
        limitKey: folder ?? '',
        serverPaged: true,
      }
    }
    const limitKey = folder ?? ''
    let limit = folderLimits.current.get(limitKey) ?? FOLDER_PAGE
    if (rows.length > limit && selectedPath) {
      const selectedIndex = rows.findIndex(item => item.path === selectedPath || (item.kind === 'folder' && item.path && selectedPath.startsWith(`${item.path}/`)))
      if (selectedIndex >= limit) {
        limit = Math.ceil((selectedIndex + 1) / FOLDER_PAGE) * FOLDER_PAGE
        folderLimits.current.set(limitKey, limit)
      }
    }
    const visible = rows.length > limit ? rows.slice(0, limit) : rows
    return { visible, remaining: Math.max(0, rows.length - visible.length), limit, limitKey, serverPaged: false }
  }

  const renderRowNode = (
    file: TreeRow,
    folder: string | undefined,
    rows: TreeRow[],
    index: number,
    expandKey: string | undefined,
    expandable: boolean,
    expanded: boolean,
    cycle: boolean,
    meta: { byName: Map<string, FolderInfo['children'][number]>; pairedStems: Set<string> } | undefined,
    partial = false,
    isDbaseDoc = false,
    hasOpenChildren = false,
  ) => {
    const isFolder = file.kind === 'folder'
    const selected = !isFolder && file.path === selectedPath
    // 拖到文件夹或带同名子目录的混合文档行上默认移入该目录；普通文件则指回所在目录。
    const destination = file.path ? isFolder ? file.path : file.subFolder ?? parentOf(file.path) : undefined
    const expandItem = isFolder ? file : file.subFolder ? { ...file, path: file.subFolder } : undefined
    const menuGroups = file.path && !cycle ? () => actions(file, expanded, folder, rows, index, meta) : null
    const createMenuGroups = () => [createActions(file)]
    const isDocFolder = Boolean(!isFolder && file.subFolder)
    const badge = isDocFolder ? docFolderBadge(file.name) : null
    const type = isFolder || isDocFolder ? null : fileIconFor(file.name)
    const iconTone = isDocFolder ? 'var(--accent)' : type ? type.tone : file.color
    const targetMode = dragTarget?.path === file.path ? dragTarget?.mode : undefined
    const row = <div data-tree-path={file.path}
      className={'hl-file-tree-row'
        + (selected ? ' is-selected' : '')
        + (draggingPath === file.path ? ' is-dragging' : '')
        + (targetMode === 'into' ? ' is-drop' : '')
        + (targetMode === 'before' ? ' is-reorder is-reorder-before' : '')
        + (targetMode === 'after' ? ' is-reorder is-reorder-after' : '')}
      draggable={Boolean(move && file.path && !cycle)}
      onDragStart={event => {
        if (!move || !file.path) return
        event.stopPropagation()
        dragged.current = file
        setDraggingPath(file.path)
        event.dataTransfer.setData(DRAG_TYPE, file.path)
        event.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={endDrag}
      onDragOver={event => dragOver(event, destination, expandItem, file)}
      onDrop={event => drop(event, destination, file)}>
      {file.subFolder && !cycle && <button type="button" className="hl-file-tree-subtoggle"
        aria-label={`${expanded ? '收起' : '展开'} ${file.name} 的子文档`}
        aria-expanded={expanded}
        title={isDbaseDoc && hasOpenChildren
          ? expanded ? '点击完全收起' : partial ? '当前仅显示已打开项，点击完全展开' : '已收起，点击仅展开当前浏览项'
          : undefined}
        onClick={() => toggle(file, file.subFolder, isDbaseDoc, hasOpenChildren)}>{expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} className={partial ? 'hl-file-tree-partial-chevron' : undefined} aria-hidden="true" />}</button>}
      <button type="button" className={'hl-file-tree-entry' + (selected ? ' is-selected' : '')} aria-label={isFolder ? `${file.name} 文件夹` : file.name}
        aria-expanded={expandable && isFolder ? expanded : undefined} title={cycle ? '这个目录已在上层显示。' : file.path}
        aria-current={selected ? 'page' : undefined}
        disabled={Boolean(cycle || isFolder && !expandable && !onOpenFolder)}
        onClick={event => isFolder ? toggle(file) : (event.altKey || event.shiftKey) ? onOpenFile(file, { newTab: true }) : onOpenFile(file)}>
        <span className="hl-file-tree-disclosure" aria-hidden="true">{expandable && isFolder ? expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}</span>
        <span className={'hl-file-tree-icon' + (isDocFolder ? ' is-doc-folder' : '')} data-badge={badge?.label} style={{ color: iconTone }} aria-hidden="true">
          {type ? <type.icon size={16} /> : expanded ? <FolderOpen size={16} /> : <Folder size={16} />}
          {badge && <span className="hl-file-tree-badge" style={{ color: badge.tone }}>{badge.label}</span>}
        </span>
        <span className="hl-file-tree-name">{file.name}</span>
      </button>
      {menuGroups && <span className="hl-file-tree-actions">
        {isFolder && create && ((baseAvailable || create.canCreateFolder)
          ? <RowMenu label="新建" title="新建" groups={createMenuGroups} icon={Plus} className="hl-file-tree-menu" />
          : <button type="button" className="hl-file-tree-menu" aria-label="新建文档" title="新建文档" onClick={() => createIn(file, 'document')}><Plus aria-hidden="true" /></button>)}
        <RowMenu label="更多操作" title="更多操作" groups={menuGroups} icon={MoreHorizontal} className="hl-file-tree-menu" />
      </span>}
    </div>
    return { row, menuGroups }
  }

  const flattenTree = (rows: TreeRow[], folder: string | undefined, depth = 0, ancestors: Set<string> = new Set(), out: FlatTreeItem[] = []): FlatTreeItem[] => {
    const meta = metaFor(folder)
    const { visible, remaining, serverPaged } = pageSliceFor(rows, folder)
    visible.forEach((file, index) => {
      const isFolder = file.kind === 'folder'
      const expandKey = isFolder ? file.path : file.subFolder
      const expandable = Boolean(loadFolder && expandKey)
      const cycle = expandable && ancestors.has(expandKey!)
      const state = expandKey ? folders.current.get(expandKey) : undefined
      const expanded = Boolean(expandable && state?.expanded && !cycle)
      const isDbaseDoc = !isFolder && Boolean(file.subFolder) && isDbaseFileName(file.name)
      const openRows = !cycle && isDbaseDoc && file.subFolder
        ? partialChildrenFor(file.subFolder, activeOpenPaths, nestDocFolders, infos.current.get(file.subFolder), folders.current.get(file.subFolder)?.children)
        : []
      const hasOpenChildren = openRows.length > 0
      const partialRows = !expanded && !(isDbaseDoc && state?.closed) ? openRows : []
      const partial = partialRows.length > 0
      out.push({
        key: `${depth}:${file.path ?? file.name}`,
        kind: 'row',
        depth,
        file,
        folder,
        rows,
        index,
        expandKey,
        expandable,
        expanded,
        partial,
        hasOpenChildren,
        isDbaseDoc,
        cycle,
        state,
        meta,
      })
      if (expanded && state) {
        if (state.loading) out.push({ key: `load:${expandKey}`, kind: 'loading', depth: depth + 1, name: file.name })
        if (state.error) out.push({ key: `err:${expandKey}`, kind: 'error', depth: depth + 1, name: file.name, error: state.error, expandKey: expandKey!, state })
        if (state.children) flattenTree(rowsFor(expandKey, state.children), expandKey, depth + 1, new Set([...ancestors, expandKey!]), out)
        if (!state.loading && !state.error && state.children?.length === 0) out.push({ key: `empty:${expandKey}`, kind: 'empty', depth: depth + 1 })
      } else if (partial && file.subFolder) {
        flattenTree(partialRows, file.subFolder, depth + 1, new Set([...ancestors, file.subFolder]), out)
      }
    })
    if (remaining > 0) {
      out.push({ key: `more:${folder ?? ''}`, kind: 'more', depth, remaining, folder, serverPaged })
    }
    return out
  }

  const renderMoreButton = (folder: string | undefined, remaining: number, serverPaged: boolean) => {
    const loadingMore = Boolean(folder && folderPages.current.get(folder)?.loadingMore)
    return <button type="button" className="hl-file-tree-entry hl-file-tree-more" disabled={loadingMore} onClick={() => {
      if (serverPaged && folder) {
        void loadMoreFolder(folder)
      } else {
        const limitKey = folder ?? ''
        const nextLimit = (folderLimits.current.get(limitKey) ?? FOLDER_PAGE) + FOLDER_PAGE
        folderLimits.current.set(limitKey, nextLimit)
        render()
      }
    }}>
      {loadingMore ? '正在加载更多…' : `显示更多（还有 ${remaining} 项）`}
    </button>
  }

  const entries = (rows: TreeRow[], folder: string | undefined, ancestors: Set<string> = new Set()) => {
    const meta = metaFor(folder)
    const { visible, remaining, serverPaged } = pageSliceFor(rows, folder)
    return <ul className="hl-file-tree-list">
    {visible.map((file, index) => {
      const isFolder = file.kind === 'folder'
      const expandKey = isFolder ? file.path : file.subFolder
      const expandable = Boolean(loadFolder && expandKey)
      const cycle = expandable && ancestors.has(expandKey!)
      const state = expandKey ? folders.current.get(expandKey) : undefined
      const expanded = Boolean(expandable && state?.expanded && !cycle)
      const isDbaseDoc = !isFolder && Boolean(file.subFolder) && isDbaseFileName(file.name)
      const openRows = !cycle && isDbaseDoc && file.subFolder
        ? partialChildrenFor(file.subFolder, activeOpenPaths, nestDocFolders, infos.current.get(file.subFolder), folders.current.get(file.subFolder)?.children)
        : []
      const hasOpenChildren = openRows.length > 0
      const partialRows = !expanded && !(isDbaseDoc && state?.closed) ? openRows : []
      const partial = partialRows.length > 0
      const { row, menuGroups } = renderRowNode(file, folder, rows, index, expandKey, expandable, expanded, cycle, meta, partial, isDbaseDoc, hasOpenChildren)
      return <li className="hl-file-tree-item" key={file.path ?? file.name}>
        {menuGroups ? <RowContextMenu groups={menuGroups}>{row}</RowContextMenu> : row}
        {expanded && state && <div className="hl-file-tree-children" onDragOver={event => dragOver(event, expandKey)} onDrop={event => drop(event, expandKey)}>
          {state.loading && <div className="hl-file-tree-status" role="status"><LoaderCircle size={14} className="hl-chat-spinner" aria-hidden="true" />正在读取 {file.name}…</div>}
          {state.error && <div className="hl-file-tree-error" role="alert"><span>{state.error}</span><button type="button" aria-label={`重试读取 ${file.name}`} onClick={() => void readFolder(expandKey!, state)}><RotateCcw size={13} aria-hidden="true" />重试</button></div>}
          {state.children && entries(rowsFor(expandKey, state.children), expandKey, new Set([...ancestors, expandKey!]))}
          {!state.loading && !state.error && state.children?.length === 0 && <div className="hl-file-tree-status">空文件夹</div>}
        </div>}
        {!expanded && partial && file.subFolder && <div className="hl-file-tree-children is-partial">{entries(partialRows, file.subFolder, new Set([...ancestors, file.subFolder]))}</div>}
      </li>
    })}
    {remaining > 0 && <li className="hl-file-tree-item">
      {renderMoreButton(folder, remaining, serverPaged)}
    </li>}
  </ul>
  }

  const rootRows = files.length ? rowsFor(rootPath, files) : []
  const flatItems = files.length ? flattenTree(rootRows, rootPath) : []
  const useVirtual = scrollViewport.height > 0 && flatItems.length > VIRTUAL_THRESHOLD
  const prevAncestorsKeyRef = useRef('')

  // 纯锚点跳转：只滚动 .wl-scroll 到目标目录标题行顶部，绝不修改展开/折叠状态。
  useEffect(() => {
    if (!scrollToAnchorRef) return
    scrollToAnchorRef.current = (targetPath: string) => {
      const container = treeRef.current
      const scroller = container?.closest('.wl-scroll') as HTMLElement | null
      if (!container || !scroller) return
      const rows = [...container.querySelectorAll<HTMLElement>('[data-tree-path]')]
      const row = rows.find(el => el.getAttribute('data-tree-path') === targetPath)
      if (row) {
        const delta = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        scroller.scrollTop = Math.max(0, scroller.scrollTop + delta)
        return
      }
      if (useVirtual) {
        const idx = flatItems.findIndex(entry => entry.kind === 'row' && (entry.file.path === targetPath || entry.expandKey === targetPath))
        if (idx >= 0) {
          const offsetTop = container.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
          scroller.scrollTop = Math.max(0, offsetTop + idx * VIRTUAL_ROW_HEIGHT)
        }
      }
    }
    return () => { scrollToAnchorRef.current = null }
  }, [scrollToAnchorRef, useVirtual, flatItems])

  // 计算当前滚动视口上方已滑过去的祖先目录链（纯只读）。
  useEffect(() => {
    if (!onAncestorsChange) return
    const container = treeRef.current
    const scroller = container?.closest('.wl-scroll') as HTMLElement | null
    if (!container || !scroller || !flatItems.length) {
      if (prevAncestorsKeyRef.current !== '') {
        prevAncestorsKeyRef.current = ''
        onAncestorsChange([])
      }
      return
    }
    const scrollerTop = scroller.getBoundingClientRect().top
    const treeTopInScroll = container.getBoundingClientRect().top - scrollerTop + scroller.scrollTop
    const scrollOffset = scrollViewport.top - treeTopInScroll
    const next: FileTreeAnchor[] = []
    if (scrollOffset > 2) {
      const stack: FileTreeAnchor[] = []
      if (useVirtual) {
        const maxIdx = Math.min(flatItems.length - 1, Math.floor((scrollOffset - 1) / VIRTUAL_ROW_HEIGHT))
        for (let i = 0; i <= maxIdx; i++) {
          const entry = flatItems[i]
          if (entry.kind !== 'row') continue
          while (stack.length && stack[stack.length - 1].depth >= entry.depth) stack.pop()
          if ((entry.expanded || entry.partial) && entry.file.path) {
            stack.push({ name: entry.file.name, path: entry.file.path, depth: entry.depth })
          }
        }
        if (maxIdx + 1 < flatItems.length) {
          const nextEntry = flatItems[maxIdx + 1]
          while (stack.length && stack[stack.length - 1].depth >= nextEntry.depth) stack.pop()
        } else {
          stack.length = 0
        }
      } else {
        const domRows = new Map<string, HTMLElement>()
        for (const el of container.querySelectorAll<HTMLElement>('[data-tree-path]')) {
          const key = el.getAttribute('data-tree-path')
          if (key) domRows.set(key, el)
        }
        for (let i = 0; i < flatItems.length; i++) {
          const entry = flatItems[i]
          if (entry.kind !== 'row') continue
          const el = entry.file.path ? domRows.get(entry.file.path) : undefined
          if (!el) continue
          const rowTop = el.getBoundingClientRect().top - scrollerTop
          if (rowTop >= 2) {
            while (stack.length && stack[stack.length - 1].depth >= entry.depth) stack.pop()
            break
          }
          while (stack.length && stack[stack.length - 1].depth >= entry.depth) stack.pop()
          if ((entry.expanded || entry.partial) && entry.file.path) {
            stack.push({ name: entry.file.name, path: entry.file.path, depth: entry.depth })
          }
        }
      }
      next.push(...stack)
    }
    const key = next.map(item => `${item.depth}:${item.path}`).join('|')
    if (prevAncestorsKeyRef.current !== key) {
      prevAncestorsKeyRef.current = key
      onAncestorsChange(next)
    }
  }, [onAncestorsChange, scrollViewport.top, scrollViewport.height, flatItems, useVirtual])

  const renderVirtual = () => {
    const startIndex = Math.max(0, Math.floor(scrollViewport.top / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN)
    const visibleCount = Math.ceil(scrollViewport.height / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2
    const endIndex = Math.min(flatItems.length, startIndex + visibleCount)
    const topSpacer = startIndex * VIRTUAL_ROW_HEIGHT
    const bottomSpacer = Math.max(0, (flatItems.length - endIndex) * VIRTUAL_ROW_HEIGHT)
    return <ul className="hl-file-tree-list hl-file-tree-virtual">
      {topSpacer > 0 && <li aria-hidden="true" className="hl-file-tree-spacer" style={{ height: topSpacer }} />}
      {flatItems.slice(startIndex, endIndex).map(entry => {
        const indentStyle = entry.depth > 0 ? { paddingLeft: `${entry.depth * 22}px` } : undefined
        if (entry.kind === 'loading') {
          return <li key={entry.key} className="hl-file-tree-item hl-file-tree-vrow" style={indentStyle}>
            <div className="hl-file-tree-status" role="status"><LoaderCircle size={14} className="hl-chat-spinner" aria-hidden="true" />正在读取 {entry.name}…</div>
          </li>
        }
        if (entry.kind === 'error') {
          return <li key={entry.key} className="hl-file-tree-item hl-file-tree-vrow" style={indentStyle}>
            <div className="hl-file-tree-error" role="alert"><span>{entry.error}</span><button type="button" aria-label={`重试读取 ${entry.name}`} onClick={() => void readFolder(entry.expandKey, entry.state)}><RotateCcw size={13} aria-hidden="true" />重试</button></div>
          </li>
        }
        if (entry.kind === 'empty') {
          return <li key={entry.key} className="hl-file-tree-item hl-file-tree-vrow" style={indentStyle}>
            <div className="hl-file-tree-status">空文件夹</div>
          </li>
        }
        if (entry.kind === 'more') {
          return <li key={entry.key} className="hl-file-tree-item hl-file-tree-vrow" style={indentStyle}>
            {renderMoreButton(entry.folder, entry.remaining, entry.serverPaged)}
          </li>
        }
        const { row, menuGroups } = renderRowNode(entry.file, entry.folder, entry.rows, entry.index, entry.expandKey, entry.expandable, entry.expanded, entry.cycle, entry.meta, entry.partial, entry.isDbaseDoc, entry.hasOpenChildren)
        return <li key={entry.key} className="hl-file-tree-item hl-file-tree-vrow" style={indentStyle}>
          {menuGroups ? <RowContextMenu groups={menuGroups}>{row}</RowContextMenu> : row}
        </li>
      })}
      {bottomSpacer > 0 && <li aria-hidden="true" className="hl-file-tree-spacer" style={{ height: bottomSpacer }} />}
    </ul>
  }

  return <div ref={treeRef} className={'hl-file-tree' + (dropFolder && dropFolder === rootFolder ? ' is-drop' : '')}
    onDragOver={event => dragOver(event, rootFolder)} onDrop={event => drop(event, rootFolder)}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { clearHover(); setDropFolder(undefined); setDragTarget(undefined) } }}>
    {!onError && copyError && <div className="hl-file-tree-error" role="alert">{copyError}</div>}
    {!onError && orderError && <div className="hl-file-tree-error" role="alert">{orderError}</div>}
    {files.length ? (useVirtual ? renderVirtual() : entries(rootRows, rootPath)) : <div className="hl-file-tree-status">这个目录目前没有文件。</div>}
    {docs && docDialog?.kind === 'copy' && <CopyDialog target={docs} root={projectRootOf(docDialog.path)} path={docDialog.path} onDone={() => move?.changed?.()} onClose={() => setDocDialog(undefined)} />}
    {docs && docDialog?.kind === 'trash' && <TrashDialog target={docs} root={projectRootOf(docDialog.path)} path={docDialog.path} pairKind={docDialog.pairKind} onDone={() => move?.changed?.()} onClose={() => setDocDialog(undefined)} />}
  </div>
}

/** Plain nested lists and native buttons; expanding never changes the selected file. */
export function FileTree(props: FileTreeProps) {
  return <FileTreeSession key={props.contextKey} {...props} />
}

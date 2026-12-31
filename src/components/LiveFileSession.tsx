import { LoaderCircle, Maximize2, RotateCcw, Trash2 } from 'lucide-react'
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import type { FileContent } from '../domain/types'
import { isHtmlFile } from '../domain/html-file'
import { textExceedsWriteLimit } from '../domain/file-limits'
import type { CommentCommand } from '../features/doc-comments/editor'
import { useProjectCollab } from '../features/collab/useProjectCollab'
import type { CollabSyncStatus } from '../features/collab/yjs-collab-doc'
import { ConfirmPermanentDeleteDialog } from '../features/doc-store/DocActions'
import { DocLinks } from '../features/doc-store/DocLinks'
import { deleteTrashItem, findTrashItem, restoreTrashItem, type TrashEntry } from '../features/doc-store/service'
import { createSubPage } from '../features/doc-store/subpage'
import { CreateDialog } from '../features/file-create/CreateDialog'
import { FileCreateContext } from '../features/file-create/context'
import { useLinkRepair, type Relink } from '../features/file-links/BrokenLink'
import { baseName, linkDestination, relativePath } from '../features/file-links/file-links'
import { FileMoveContext } from '../features/file-move/context'
import { useTabRetention } from '../features/file-tabs/tab-retention'
import { EditorAssetContext, formatAssetMarkdown, uploadEditorAsset } from '../features/editor-assets/service'
import { liveFileDraftKey } from '../features/live-file/draft-store'
import type { LiveFileState } from '../features/live-file/sync-engine'
import { detectTextFormat, hasDecodeLoss, toDiskText, toEditorText } from '../features/live-file/text-format'
import { visualKind } from '../features/viewers/kinds'
import { WikiScope } from '../features/wiki-links/wiki-links'
import { useLiveFile, type LiveFileSource } from '../features/live-file/useLiveFile'
import { createFileEditorState, ProjectFileEditorState } from './file-editor-state'
import { ProjectAnchorContext } from '../features/project-last-file'
import { useReadOnlySource } from './FileViewer'
import { MarkupFilePreview } from './FileVisualPreview'
import { LaserPointerButton } from '../features/laser-pointer/LaserPointerButton'
import { useLaserAvailabilitySync, useLaserPointer } from '../features/laser-pointer/LaserPointerContext'
import { LASER_POINTER_SHORTCUT, usePointerScopedShortcut } from '../features/laser-pointer/shortcut'
import { HtmlPreviewControls, type HtmlPreviewDevice } from '../features/viewers/HtmlPreview'
import { useViewerFullscreen, ViewerFullscreenBar } from '../features/viewers/ViewerFullscreen'
import { setFrontmatter } from '../features/bases/data/frontmatter'
import { parseRef, type Ref } from '../features/bases/model/refs'
import { createSplitBodyEngine, isInternalFrontmatterKey, isReadOnlyFrontmatterKey, splitMarkdownFrontmatter } from '../features/doc-properties/split-body'
import { resolvePropertyRefPath } from './markdown-link-target'
import { MarkdownInlineTitle } from './MarkdownInlineTitle'
import { MarkdownOutline } from './MarkdownOutline'
import { MarkdownPropertiesPanel } from './MarkdownPropertiesPanel'
import { useFilePeek } from '../features/peek/useFilePeek'
import { editWithoutAsking, SourceEditPrompt, sourceType } from './SourceEditPrompt'
import './live-file.css'

// CodeMirror 只在实时编辑时下载，不影响首屏。
const LiveCodeEditor = lazy(() => import('./LiveCodeEditor'))
// 数据库视图和解析库只在打开 .dbase 时下载。
const BaseView = lazy(() => import('../features/bases/BaseView'))
// 各类型的查看/编辑组件按需下载。
const VISUALS = {
  table: lazy(() => import('../features/viewers/CsvTable')),
  canvas: lazy(() => import('../features/viewers/CanvasView')),
  excalidraw: lazy(() => import('../features/viewers/ExcalidrawView')),
  json: lazy(() => import('../features/viewers/JsonTree')),
  mermaid: lazy(() => import('../features/viewers/MermaidView')),
}

const NOTICE_MS = 4000
const clock = (time: number) => new Date(time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
const formatTrashTime = (time: number) => new Date(time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function readDocId(path: string, text: string): string | undefined {
  if (/\.(md|markdown)$/i.test(path)) {
    const raw = splitMarkdownFrontmatter(text).entries.find(([key]) => key === '_id')?.[1]
    return typeof raw === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(raw.trim()) ? raw.trim() : undefined
  }
  if (/\.dbase$/i.test(path)) {
    const raw = /^\ufeff?_id:[ \t]*([^\r\n]*)/m.exec(text)?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2')
    return raw && /^[A-Za-z0-9_-]{6,64}$/.test(raw) ? raw : undefined
  }
  return undefined
}

type TrashBannerState = {
  kind: 'idle' | 'checking' | 'found' | 'not-found' | 'deleted'
  item?: TrashEntry
  busy?: 'restore' | 'delete'
  error?: string
}

function statusText(state: LiveFileState | null, now: number, missingKind?: TrashBannerState['kind'], docLabel = '文件') {
  if (!state) return '正在准备编辑器…'
  const notice = state.notice && now - state.notice.at < NOTICE_MS ? state.notice.kind : undefined
  switch (state.status) {
    case 'saving': return '正在保存…'
    case 'pending': return notice === 'merged' ? '已合并外部修改，正在保存…' : '有修改，即将自动保存'
    case 'conflict': return `有 ${state.conflict?.count ?? 1} 处冲突，自动保存已暂停`
    case 'error': return state.retryAt ? '保存失败，稍后自动重试' : '保存失败'
    case 'missing':
      if (missingKind === 'checking') return '正在检查回收站…'
      if (missingKind === 'found') return `${docLabel}已移至回收站`
      if (missingKind === 'deleted') return `${docLabel}已永久删除`
      return '原位置找不到文件'
    case 'readonly': return '已停止编辑'
    default:
      if (notice === 'reloaded') return '已载入外部修改'
      if (notice === 'merged') return '已合并外部修改并保存'
      return state.savedAt ? `已自动保存 ${clock(state.savedAt)}` : ''
  }
}

function collabStatusMeta(status: CollabSyncStatus | 'disabled'): { label: string; className: string } | null {
  switch (status) {
    case 'synced': return { label: '协同已同步', className: 'is-synced' }
    case 'connected': return { label: '协同已连接', className: 'is-connected' }
    case 'connecting': return { label: '协同连接中…', className: 'is-connecting' }
    case 'readonly': return { label: '协同只读', className: 'is-readonly' }
    case 'auth-failed': return { label: '协同鉴权失败', className: 'is-error' }
    case 'error': return { label: '协同异常', className: 'is-error' }
    case 'offline': return { label: '协同离线', className: 'is-offline' }
    default: return null
  }
}

type Props = {
  file: FileContent
  /** 标题栏展示的文件路径；未传时展示完整 `file.path`，悬停始终显示完整路径。 */
  displayPath?: string
  /** 没有读写通道时只读显示。 */
  source?: LiveFileSource
  headerActions?: ReactNode
  onDirtyChange?: (dirty: boolean) => void
  onOpenLink?: (path: string, options?: { newTab?: boolean }) => void
  /** Markdown 与 txt 打开时的默认显示：沉浸模式直接编辑，其他页面先阅读。其他文件总是先阅读。 */
  defaultView?: 'reading' | 'live'
  /** 文件归属的 profile，引用文件弹窗按它读写。 */
  profile?: string
  /** 嵌入模式（如 `.dbase` 记录弹窗）：隐藏文件头、显示方式切换、大纲、标题与属性区，仅复用同一套 Markdown 渲染与编辑逻辑。 */
  embedded?: boolean
  /** 嵌入模式下把保存状态与正文统计交给宿主标题下方展示，与独立 `.md` 渲染保持一致。 */
  onStatusChange?: (info: { status: string; text: string; docText?: string; savedAt?: number }) => void
  /** 受控的 HTML 预览全屏状态（由 URL 驱动时传入）。 */
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  /** 当前标签是否处于可见激活态；后台常驻标签传 false 以暂停副作用请求。 */
  active?: boolean
  /** 文件查看器外层容器（供激光笔快捷键限定悬停区域）。 */
  scopeRef?: RefObject<HTMLElement | null>
}

const VISUAL_FULLSCREEN_META: Partial<Record<NonNullable<ReturnType<typeof visualKind>>['kind'], { badge: string; label: string }>> = {
  excalidraw: { badge: '画板全屏', label: '全屏查看画板' },
  canvas: { badge: '画布全屏', label: '全屏查看画布' },
  mermaid: { badge: 'Mermaid 全屏', label: '全屏查看 Mermaid 图' },
  table: { badge: '表格全屏', label: '全屏查看表格' },
}

/**
 * 文件的实时编辑：输入后自动写回磁盘，外部修改（Agent、其他程序）自动载入或合并，
 * 冲突时暂停自动保存并在编辑器里逐块处理。独立打开时有“阅读 / 编辑 / 源码”，嵌入模式保持宿主读写态。
 */
export function LiveFileSession({ file, source, headerActions, onDirtyChange, onOpenLink, defaultView = 'reading', profile, displayPath, embedded = false, onStatusChange, previewFullscreen, onPreviewFullscreenChange, active = true, scopeRef }: Props) {
  const shared = useContext(ProjectFileEditorState)
  const [local] = useState(createFileEditorState)
  const display = shared ?? local
  const { markdownView = defaultView } = useSyncExternalStore(display.subscribe, display.getSnapshot)
  const format = useMemo(() => detectTextFormat(file.text), [file.path])
  // 首次打开时决定是否接入写入通道。外部文件变大由同步引擎在重读时拦截。
  const [largeText] = useState(() => textExceedsWriteLimit(file))
  const locked = !source || largeText || file.truncated
  const frozen = useReadOnlySource(file.text)
  const isMarkdownPath = /\.(md|markdown)$/i.test(file.path)
  const assetTarget = useContext(EditorAssetContext)
  const wikiScope = useContext(WikiScope)
  const draftProfile = profile ?? wikiScope?.profile ?? assetTarget?.owner
  const draftKey = !locked && file.exists !== false
    ? liveFileDraftKey(embedded ? `${draftProfile ?? ''}:embedded` : draftProfile, file.path)
    : undefined
  const { engine, state } = useLiveFile(file.path, file.text, locked ? { ...frozen, active } : source, { structured: isMarkdownPath, draftKey, localScope: locked ? undefined : file.localScope })
  const [, refresh] = useState(0)
  const relink = useRef<Relink | null>(null)
  const propertyRelink = useRef<Relink | null>(null)
  const combinedRelink = useRef<Relink | null>(null)
  combinedRelink.current = (missing, next) => Boolean(relink.current?.(missing, next) || propertyRelink.current?.(missing, next))
  const comment = useRef<((command: CommentCommand) => void) | null>(null)
  const focusBody = useRef<(() => void) | null>(null)
  const scrollToPos = useRef<((pos: number) => void) | null>(null)
  const posTop = useRef<((pos: number) => number | null) | null>(null)
  const [editorReady, setEditorReady] = useState(0)
  const anchorScope = useContext(ProjectAnchorContext)
  const restoredAnchorFor = useRef<string | null>(null)
  const insertTextRef = useRef<((text: string, pos?: number) => void) | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const pendingUploadPos = useRef<{ kind: 'image' | 'file'; pos: number } | null>(null)
  const editorSlotRef = useRef<HTMLDivElement | null>(null)
  const titleRef = useRef<HTMLTextAreaElement | null>(null)
  const fileMove = useContext(FileMoveContext)
  const fileCreate = useContext(FileCreateContext)
  const [uploadState, setUploadState] = useState<{ busy: number; error?: string }>({ busy: 0 })
  const [subPagePos, setSubPagePos] = useState<number | null>(null)
  // 文内链接、反向引用、数据库里的引用：先在弹窗里打开。
  const peek = useFilePeek(onOpenLink, wikiScope?.profile ?? assetTarget?.owner ?? profile)
  const links = useLinkRepair(file.path, peek.open, combinedRelink)

  const name = file.path.split(/[\\/]/).at(-1)!
  const markdown = /\.(md|markdown)$/i.test(file.path)
  // Markdown 和 txt 可以直接改；代码、配置等文件默认阅读，点“编辑”先确认。
  const plain = markdown || /\.txt$/i.test(file.path)
  const markup = isHtmlFile(file.path) ? 'html' as const : /\.svg$/i.test(file.path) ? 'svg' as const : null
  const base = /\.dbase$/i.test(file.path)
  const visual = visualKind(file.path)
  const diagram = visual?.kind === 'mermaid'
  // 表格、画布、画板的“编辑”是可视化操作，不用提醒；改配置值和源码才提醒。
  const handled = Boolean(visual && ['table', 'canvas', 'excalidraw'].includes(visual.kind))
  const status = state?.status
  const conflict = state?.conflict
  // 冲突必须在源码编辑器里逐块处理。
  const inConflict = status === 'conflict'
  const snapshot = !embedded && display.tab?.path === file.path ? display.tab.snapshot : undefined
  const [otherView, setOtherView] = useState<'reading' | 'live' | 'source'>(snapshot?.otherView ?? 'reading')
  useEffect(() => {
    if (snapshot && !plain) snapshot.otherView = otherView
  }, [snapshot, plain, otherView])
  const [showSourceEditor, setShowSourceEditor] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!active && asking) setAsking(false)
  }, [active, asking])
  const [htmlDevice, setHtmlDevice] = useState<HtmlPreviewDevice>('pc')
  const [innerHtmlFullscreen, setInnerHtmlFullscreen] = useState(false)
  const [htmlReloadKey, setHtmlReloadKey] = useState(0)
  const isFullscreenControlled = onPreviewFullscreenChange !== undefined
  const htmlFullscreen = isFullscreenControlled ? Boolean(previewFullscreen) : innerHtmlFullscreen
  const setHtmlFullscreen = useCallback((next: boolean) => {
    if (!isFullscreenControlled) setInnerHtmlFullscreen(next)
    onPreviewFullscreenChange?.(next)
  }, [isFullscreenControlled, onPreviewFullscreenChange])
  const chosen = embedded ? (locked ? 'reading' : 'live') : (plain ? markdownView : otherView)
  const view = inConflict ? 'source' : locked && chosen === 'live' ? 'reading' : chosen
  const show = (next: 'reading' | 'live' | 'source') => {
    if (next !== 'reading') setShowSourceEditor(true)
    if (plain) display.update({ markdownView: next })
    else if (next === 'live' && !handled && !editWithoutAsking(sourceType(name))) setAsking(true)
    else {
      if (next !== 'reading' && htmlFullscreen) setHtmlFullscreen(false)
      setOtherView(next)
    }
  }
  // 只有 Markdown 做所见即所得；其他文件的“编辑”就是改源码，它们的“源码”只读。
  const preview = markdown && view !== 'source'
  const editing = inConflict || (plain ? view !== 'reading' : view === 'live')
  // 阅读时 HTML、SVG、.dbase 和可视化类型显示渲染结果；可视化类型的编辑也在组件里完成。
  const widget = Boolean(visual) && !inConflict && (view === 'reading' || view === 'live' && !diagram)
  const split = diagram && view === 'live' && !inConflict
  const rendered = view === 'reading' && (base || Boolean(markup)) || widget
  const showHtmlPreviewControls = rendered && !widget && markup === 'html'
  const showBasePreviewControls = rendered && !widget && base
  const viewerFullscreenMeta = useMemo(() => {
    if (inConflict || view !== 'reading') return null
    if (base) return { badge: '数据库全屏', label: '全屏查看数据库视图' }
    if (markup === 'svg') return { badge: 'SVG 全屏', label: '全屏查看 SVG' }
    return visual ? VISUAL_FULLSCREEN_META[visual.kind] ?? null : null
  }, [inConflict, view, base, markup, visual])
  const showViewerFullscreenControls = Boolean(viewerFullscreenMeta && !showHtmlPreviewControls)
  const showFullscreenControls = showHtmlPreviewControls || showViewerFullscreenControls
  const viewerFullscreen = showViewerFullscreenControls && htmlFullscreen
  const laser = useLaserPointer()
  const canUseLaser = Boolean(!embedded && laser.available && !inConflict && view === 'reading')
  useLaserAvailabilitySync(canUseLaser, active)
  const localScopeRef = useRef<HTMLElement | null>(null)
  const effectiveScopeRef = scopeRef ?? localScopeRef
  usePointerScopedShortcut({
    enabled: active && canUseLaser && !(showHtmlPreviewControls && htmlFullscreen),
    shortcut: LASER_POINTER_SHORTCUT,
    scopeRef: effectiveScopeRef,
    onTrigger: laser.startSpacePress,
  })
  const { exitBtnRef: viewerExitBtnRef, rememberTrigger: rememberViewerTrigger } = useViewerFullscreen({
    active: viewerFullscreen,
    blockEscape: laser.active,
    onExit: () => setHtmlFullscreen(false),
  })
  useEffect(() => {
    if (!isFullscreenControlled && !showFullscreenControls && innerHtmlFullscreen) setInnerHtmlFullscreen(false)
  }, [isFullscreenControlled, showFullscreenControls, innerHtmlFullscreen])
  const Visual = visual ? VISUALS[visual.kind] : null
  const text = state?.text ?? file.text
  const docIdRef = useRef<string | undefined>(undefined)
  docIdRef.current = readDocId(file.path, text)
  const engineRef = useRef(engine)
  engineRef.current = engine
  const readCurrentText = useCallback(() => engineRef.current?.getState().text ?? file.text, [file.text])
  const collab = useProjectCollab({
    owner: assetTarget?.owner,
    projectId: assetTarget?.projectId,
    filePath: file.path,
    docId: docIdRef.current,
    active,
    enabled: !embedded && markdown && !locked && !file.truncated && !hasDecodeLoss(file.text),
    engine,
    readCurrentText,
  })
  const collabReadOnly = collab.readOnly
  const readOnly = locked || !editing || !engine || status === 'readonly' || collabReadOnly
  const canToggleTask = !locked && !collabReadOnly && Boolean(engine) && status !== 'readonly' && status !== 'conflict' && status !== 'missing'
  const canReplaceBase = !locked && !collabReadOnly && Boolean(engine && engine.canReplace())
  const formatRef = useRef(format)
  formatRef.current = format
  const handleBaseChange = useCallback((next: string) => {
    engineRef.current?.replace(toDiskText(next, formatRef.current))
  }, [])
  const handleVisualChange = useCallback((next: string) => {
    engineRef.current?.replace(toDiskText(next, formatRef.current))
  }, [])
  const kind = visual ? visual.label : markdown ? 'Markdown' : base ? 'DBase' : markup ? markup.toUpperCase() : sourceType(name).replace(/^\./, '').toUpperCase()
  const dirty = Boolean(engine && state && (status === 'conflict' || status === 'error' || status === 'missing' || status === 'readonly') && engine.hasUnsavedText())
  const showInlineTitle = !embedded && markdown && preview && !inConflict
  // 普通 .md 在阅读/编辑态把 YAML 属性与正文拆开：编辑器里只放正文，⌘A 永远不碰属性。
  const splitMode = !embedded && markdown && preview && !inConflict
  const noteSplit = useMemo(() => splitMode ? splitMarkdownFrontmatter(text) : null, [splitMode, text])
  const bodyEngine = useMemo(() => engine ? createSplitBodyEngine(engine) : null, [engine])
  const editorEngine = splitMode ? bodyEngine : engine
  const bodyText = noteSplit ? noteSplit.body : text
  const canEditProps = Boolean(splitMode && !readOnly && engine && engine.canReplace() && !file.truncated && !hasDecodeLoss(file.text))
  const handleSetProperty = (key: string, value: unknown) => {
    if (!engine || !engine.canReplace()) return
    engine.replace(setFrontmatter(engine.getState().text, key, value))
  }
  const handleRenameProperty = (oldKey: string, newKey: string, value: unknown) => {
    if (!engine || !engine.canReplace()) return
    const removed = setFrontmatter(engine.getState().text, oldKey, undefined)
    engine.replace(setFrontmatter(removed, newKey, value))
  }
  propertyRelink.current = (missing, next) => {
    if (!engine || !engine.canReplace()) return false
    const currentText = engine.getState().text
    const split = splitMarkdownFrontmatter(currentText)
    if (!split.hasFrontmatter) return false
    let updated = currentText
    let changed = false
    const newStem = baseName(next).replace(/\.md$/i, '')
    const rewriteItem = (item: unknown): unknown => {
      const ref = parseRef(item)
      if (!ref) return item
      const resolved = resolvePropertyRefPath(ref, file.path, wikiScope?.root)
      if (resolved !== missing) return item
      changed = true
      const oldStem = baseName(ref.path).replace(/\.md$/i, '')
      const label = !ref.label || ref.label === oldStem ? newStem : ref.label
      return `[${label.replace(/[[\]\\]/g, '\\$&')}](${linkDestination(relativePath(file.path, next))}${ref.id ? ` "id:${ref.id}"` : ''})`
    }
    for (const [key, value] of split.entries) {
      if (isReadOnlyFrontmatterKey(key) || isInternalFrontmatterKey(key)) continue
      if (typeof value === 'string') {
        const nextValue = rewriteItem(value)
        if (nextValue !== value) updated = setFrontmatter(updated, key, nextValue)
      } else if (Array.isArray(value)) {
        const nextArray = value.map(rewriteItem)
        if (nextArray.some((item, index) => item !== value[index])) updated = setFrontmatter(updated, key, nextArray)
      }
    }
    if (changed) engine.replace(updated)
    return changed
  }
  const handleOpenPropertyRef = links.open
    ? (ref: Ref) => {
        const targetPath = resolvePropertyRefPath(ref, file.path, wikiScope?.root)
        if (targetPath) void links.open!(targetPath, ref.id)
      }
    : undefined
  useEffect(() => {
    if (editorReady === 0 || !showInlineTitle || !anchorScope) return
    if (restoredAnchorFor.current === file.path) return
    restoredAnchorFor.current = file.path
    if (display.tab?.path === file.path && display.tab.hasScroll) return
    const saved = anchorScope.getAnchor(file.path)
    if (saved && saved > 0) requestAnimationFrame(() => scrollToPos.current?.(saved))
  }, [editorReady, showInlineTitle, file.path, anchorScope])
  const canRenameTitle = Boolean(showInlineTitle && !readOnly && fileMove?.rename && !file.truncated && !hasDecodeLoss(file.text))
  const renameInlineTitle = fileMove?.rename
    ? async (nextFileName: string) => {
        if (!engine) return
        if (engine.hasUnsavedText()) await engine.flush()
        if (engine.hasUnsavedText()) throw new Error('请先保存当前修改再重命名。')
        await fileMove.rename!(file.path, nextFileName)
      }
    : undefined

  const [trashState, setTrashState] = useState<TrashBannerState>({ kind: 'idle' })
  useTabRetention(uploadState.busy > 0 || subPagePos !== null || Boolean(trashState.busy))
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false)
  const docLabel = markdown ? '文档' : '文件'
  const docsTarget = assetTarget?.projectId ? { projectId: assetTarget.projectId, owner: assetTarget.owner } : undefined
  const isMissing = status === 'missing'
  const effectiveTrashKind: TrashBannerState['kind'] = !isMissing
    ? 'idle'
    : !docsTarget
      ? 'not-found'
      : trashState.kind === 'idle' && active
        ? 'checking'
        : trashState.kind
  const trashedItem = isMissing && effectiveTrashKind === 'found' ? trashState.item : undefined
  const permanentlyDeleted = isMissing && effectiveTrashKind === 'deleted'
  const checkingTrash = isMissing && effectiveTrashKind === 'checking'
  const trashProbeVersion = fileMove?.version ?? 0
  const fileRelativePath = useMemo(() => {
    const cleanRoot = wikiScope?.root?.replace(/\/+$/, '')
    return cleanRoot && file.path.startsWith(`${cleanRoot}/`) ? file.path.slice(cleanRoot.length + 1) : undefined
  }, [wikiScope?.root, file.path])

  useEffect(() => {
    setTrashState({ kind: 'idle' })
    setConfirmPermanentDelete(false)
  }, [file.path])

  useEffect(() => {
    if (!isMissing) {
      setConfirmPermanentDelete(false)
      setTrashState(current => current.kind === 'idle' && !current.error ? current : { kind: 'idle' })
      return
    }
    if (!docsTarget || !active || trashState.kind === 'deleted') return
    let cancelled = false
    const controller = new AbortController()
    const probe = (initial = false) => {
      if (initial) {
        setTrashState(current => current.kind === 'idle' ? { kind: 'checking' } : current)
      }
      void findTrashItem(docsTarget, file.path, {
        docId: docIdRef.current,
        root: wikiScope?.root,
        signal: controller.signal,
      }).then(found => {
        if (cancelled) return
        setTrashState(current => {
          if (current.kind === 'deleted' || current.busy) return current
          if (found) {
            const same = current.kind === 'found'
              && current.item?.trashPath === found.trashPath
              && current.item?.trashedAt === found.trashedAt
              && current.item?.hasCompanion === found.hasCompanion
              && current.item?.relativePath === found.relativePath
            return same ? current : { kind: 'found', item: found }
          }
          return current.kind === 'not-found' ? current : { kind: 'not-found' }
        })
      }).catch(() => {
        if (cancelled) return
        setTrashState(current => current.kind === 'checking' || current.kind === 'idle' ? { kind: 'not-found' } : current)
      })
    }
    probe(true)
    const wake = () => {
      if (document.visibilityState === 'visible') probe()
    }
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      cancelled = true
      controller.abort()
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [isMissing, active, docsTarget?.projectId, docsTarget?.owner, file.path, wikiScope?.root, trashProbeVersion, trashState.kind === 'deleted'])

  const handleRestoreFromTrash = async () => {
    if (!docsTarget || !trashedItem || trashState.busy) return
    setTrashState(current => ({ ...current, busy: 'restore', error: undefined }))
    try {
      const result = await restoreTrashItem(docsTarget, trashedItem.trashPath)
      fileMove?.changed?.()
      const normalize = (value: string) => value.replace(/\/+$/, '')
      if (result.restored && normalize(result.restored) !== normalize(file.path)) {
        setTrashState({ kind: 'idle' })
        setConfirmPermanentDelete(false)
        onOpenLink?.(result.restored)
        return
      }
      await engine?.check()
      setTrashState({ kind: 'idle' })
      setConfirmPermanentDelete(false)
    } catch (cause) {
      setTrashState(current => ({
        ...current,
        busy: undefined,
        error: cause instanceof Error ? cause.message : '恢复失败，请重试。',
      }))
    }
  }

  const handleConfirmPermanentDelete = async () => {
    if (!docsTarget || !trashedItem) return
    await deleteTrashItem(docsTarget, trashedItem.trashPath)
    setConfirmPermanentDelete(false)
    setTrashState({ kind: 'deleted' })
    fileMove?.changed?.()
  }

  const currentStatusKey = locked ? 'locked' : status ?? 'starting'
  const currentStatusText = largeText ? '只读 · 超过 Hermes 的 8 MiB 文本写入上限'
    : locked ? '只读' : statusText(state, Date.now(), effectiveTrashKind, docLabel)
  const currentSavedAt = state?.savedAt
  useEffect(() => {
    if (!embedded || !onStatusChange) return
    onStatusChange({ status: currentStatusKey, text: currentStatusText, docText: bodyText, savedAt: currentSavedAt })
  }, [embedded, onStatusChange, currentStatusKey, currentStatusText, bodyText, currentSavedAt])
  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])
  useEffect(() => () => { onDirtyChange?.(false) }, [onDirtyChange])
  // 提示文字（已载入/已合并）过几秒恢复成保存时间。
  useEffect(() => {
    if (!state?.notice) return
    const left = NOTICE_MS - (Date.now() - state.notice.at)
    if (left <= 0) return
    const timer = setTimeout(() => refresh(value => value + 1), left + 50)
    return () => clearTimeout(timer)
  }, [state?.notice])

  const discardMine = () => {
    if (window.confirm('放弃你在这个文件里的修改，改用外部版本？放弃的内容无法恢复。')) engine?.takeDisk()
  }

  const canUploadAssets = Boolean(markdown && assetTarget && engine && !readOnly && !file.truncated && !hasDecodeLoss(file.text))
  const canCreateSubPage = Boolean(canUploadAssets && assetTarget?.projectId && fileCreate?.io)

  const handleUploadFiles = async (files: File[], pos?: number) => {
    if (!canUploadAssets || !assetTarget || !engine || !files.length) return
    setUploadState(prev => ({ busy: prev.busy + 1 }))
    try {
      if (file.exists === false && state?.savedAt === undefined) {
        await engine.flush()
      }
      const snippets: string[] = []
      for (const item of files) {
        const uploaded = await uploadEditorAsset(assetTarget, file.path, item)
        snippets.push(formatAssetMarkdown(uploaded.relativePath, uploaded.filename, uploaded.isImage))
      }
      if (snippets.length) {
        insertTextRef.current?.(snippets.join('\n'), pos)
      }
      setUploadState(prev => ({ busy: Math.max(0, prev.busy - 1) }))
    } catch (cause) {
      setUploadState(prev => ({
        busy: Math.max(0, prev.busy - 1),
        error: cause instanceof Error ? cause.message : '上传图片或附件失败。',
      }))
    }
  }

  const requestAssetUpload = (kind: 'image' | 'file', pos: number) => {
    if (!canUploadAssets) return
    pendingUploadPos.current = { kind, pos }
    const input = fileInputRef.current
    if (!input) return
    input.accept = kind === 'image' ? 'image/*' : ''
    input.value = ''
    input.click()
  }

  const collabPill = !embedded && (collab.active || (collab.roomId && collab.status !== 'disabled'))
    ? collabStatusMeta(collab.status)
    : null
  const editorCollab = useMemo(
    () => (splitMode && collab.active && collab.doc && !inConflict
      ? { doc: collab.doc, userName: collab.userName ?? undefined, readOnly }
      : undefined),
    [splitMode, collab.active, collab.doc, collab.userName, inConflict, readOnly],
  )

  return <>
    {!embedded && <header>
      <div><strong title={file.path}>{displayPath ?? file.path}</strong>{currentStatusText && <small role="status" className={`live-file-status is-${currentStatusKey}`}>{currentStatusText}</small>}{collabPill && (
        <span
          className={`collab-status-pill ${collabPill.className}`}
          role="status"
          aria-label={collab.peers.length > 0 ? `${collabPill.label}，${collab.peers.length} 位协作者在线` : collabPill.label}
          title={collab.roomId ? `协同房间：${collab.roomId}${collab.role ? `（${collab.role}）` : ''}` : collabPill.label}
        >
          <span>{collabPill.label}</span>
          {collab.peers.length > 0 && (
            <span className="collab-peer-list" aria-hidden="true">
              {collab.peers.slice(0, 4).map(peer => (
                <span
                  key={peer.clientId}
                  className="collab-peer-badge"
                  style={{ backgroundColor: peer.color }}
                  title={peer.name}
                >
                  {peer.name.slice(0, 1).toUpperCase()}
                </span>
              ))}
              {collab.peers.length > 4 && (
                <span className="collab-peer-badge is-overflow" title={`另有 ${collab.peers.length - 4} 位在线`}>
                  +{collab.peers.length - 4}
                </span>
              )}
            </span>
          )}
        </span>
      )}</div>
      {headerActions && <div className="file-editor-actions">{headerActions}</div>}
    </header>}
    {!embedded && (canUseLaser ? (
      <div className="file-reading-toolbar has-laser-center">
        <div className="viewer-toolbar-left">
          <div role="group" aria-label="文件显示方式">
            <button type="button" aria-pressed={view === 'reading'} disabled={inConflict} onClick={() => show('reading')}>{markup ? '预览' : '阅读'}</button>
            {!locked && <button type="button" aria-pressed={view === 'live'} disabled={inConflict} title={markdown ? '按排版效果编辑，不显示 Markdown 标记' : '编辑源码'} onClick={() => show('live')}>编辑</button>}
            <button type="button" aria-pressed={view === 'source'} onClick={() => show('source')}>源码</button>
          </div>
          {markdown && assetTarget?.projectId && wikiScope && <DocLinks target={{ projectId: assetTarget.projectId, owner: assetTarget.owner }} root={wikiScope.root.replace(/\/+$/, '')} path={file.path} onOpen={peek.open} />}
        </div>
        <div className="viewer-toolbar-center">
          <LaserPointerButton active={laser.active} onToggle={laser.toggle} />
        </div>
        <div className="viewer-toolbar-actions">
          {showHtmlPreviewControls && (
            <HtmlPreviewControls
              device={htmlDevice}
              onDeviceChange={next => {
                setHtmlDevice(next)
                if (next !== 'pc' && htmlFullscreen) setHtmlFullscreen(false)
              }}
              onReload={() => setHtmlReloadKey(value => value + 1)}
              onEnterFullscreen={() => { if (htmlDevice === 'pc') setHtmlFullscreen(true) }}
            />
          )}
          {showViewerFullscreenControls && viewerFullscreenMeta && (
            <button
              type="button"
              className="html-preview-toolbar-btn is-fullscreen"
              aria-label="全屏查看"
              title={viewerFullscreenMeta.label}
              onClick={() => {
                rememberViewerTrigger()
                setHtmlFullscreen(true)
              }}
            >
              <Maximize2 size={14} aria-hidden="true" />
              <span>全屏查看</span>
            </button>
          )}
        </div>
      </div>
    ) : <div className="file-reading-toolbar"><div role="group" aria-label="文件显示方式">
      <button type="button" aria-pressed={view === 'reading'} disabled={inConflict} onClick={() => show('reading')}>{markup ? '预览' : '阅读'}</button>
      {!locked && <button type="button" aria-pressed={view === 'live'} disabled={inConflict} title={markdown ? '按排版效果编辑，不显示 Markdown 标记' : '编辑源码'} onClick={() => show('live')}>编辑</button>}
      <button type="button" aria-pressed={view === 'source'} onClick={() => show('source')}>源码</button>
    </div>
      {markdown && assetTarget?.projectId && wikiScope && <DocLinks target={{ projectId: assetTarget.projectId, owner: assetTarget.owner }} root={wikiScope.root.replace(/\/+$/, '')} path={file.path} onOpen={peek.open} />}
      {markdown && editing && !readOnly && <div role="group" aria-label="批注">
        {/* 按下时不抢走编辑器的选区。 */}
        <button type="button" title="给选中的文字添加批注（⌘⇧M / Ctrl+Shift+M）" onMouseDown={event => event.preventDefault()} onClick={() => comment.current?.('add-comment')}>添加批注</button>
        <button type="button" title="显示或隐藏批注卡片" onClick={() => comment.current?.('toggle-comments')}>批注卡片</button>
        <button type="button" title="显示或隐藏已解决的批注" onClick={() => comment.current?.('toggle-resolved')}>已解决</button>
      </div>}
      {(showHtmlPreviewControls || showViewerFullscreenControls) && (
        <div className="viewer-toolbar-actions">
          {showHtmlPreviewControls && (
            <HtmlPreviewControls
              device={htmlDevice}
              onDeviceChange={next => {
                setHtmlDevice(next)
                if (next !== 'pc' && htmlFullscreen) setHtmlFullscreen(false)
              }}
              onReload={() => setHtmlReloadKey(value => value + 1)}
              onEnterFullscreen={() => { if (htmlDevice === 'pc') setHtmlFullscreen(true) }}
            />
          )}
          {showViewerFullscreenControls && viewerFullscreenMeta && (
            <button
              type="button"
              className="html-preview-toolbar-btn is-fullscreen"
              aria-label="全屏查看"
              title={viewerFullscreenMeta.label}
              onClick={() => {
                rememberViewerTrigger()
                setHtmlFullscreen(true)
              }}
            >
              <Maximize2 size={14} aria-hidden="true" />
              <span>全屏查看</span>
            </button>
          )}
        </div>
      )}
      {/* 批注按钮与全屏预览控件出现时不再放类型标签：窄面板里它会单独占一行。 */}
      {!(markdown && editing && !readOnly) && !showFullscreenControls && <span>{kind}</span>}</div>)}
    {embedded && !onStatusChange && !locked && (
      <small
        role="status"
        className={`live-file-embedded-status live-file-status is-${status ?? 'starting'}${!status || status === 'saved' ? ' is-idle' : ''}`}
      >
        {status && status !== 'saved' ? currentStatusText : '\u00a0'}
      </small>
    )}

    {status === 'conflict' && conflict && <div className="live-file-banner is-conflict" role="alert">
      <p><strong>外部修改和你的修改有 {conflict.count} 处冲突。</strong>自动保存已暂停，你的内容不会丢。可以在下面逐块选择“保留我的”或“用外部的”，处理完会自动保存。</p>
      <div className="live-file-banner-actions">
        <button type="button" className="ghost-action" onClick={() => engine?.keepMine()}>全部保留我的</button>
        <button type="button" className="ghost-action is-danger" onClick={discardMine}>放弃我的修改</button>
      </div>
    </div>}
    {status === 'error' && <div className="hl-chat-error" role="alert"><span>{state?.error}</span><button type="button" onClick={() => void engine?.retry()}><RotateCcw size={13} />立即重试</button></div>}
    {status === 'missing' && trashedItem && <div className="live-file-banner is-trashed" role="alert">
      <div className="live-file-banner-body">
        <p>
          <strong>这个{docLabel}已被移动到回收站</strong>
          {trashedItem.hasCompanion && '（含关联同名文件夹）'}
          {trashedItem.trashedAt > 0 && `（${formatTrashTime(trashedItem.trashedAt)}）`}
          。{fileRelativePath && trashedItem.relativePath !== fileRelativePath && <>原路径：<code>{trashedItem.relativePath}</code>。</>}
          {engine?.hasUnsavedText() ? '你未保存的修改仍在编辑器里，自动保存已暂停。' : '自动保存已暂停。'}
        </p>
        {trashState.error && <p className="live-file-banner-error" role="alert">{trashState.error}</p>}
      </div>
      <div className="live-file-banner-actions">
        <button type="button" className="ghost-action" disabled={Boolean(trashState.busy)} onClick={() => void handleRestoreFromTrash()}>
          <RotateCcw size={14} aria-hidden="true" />
          {trashState.busy === 'restore' ? '正在恢复…' : '恢复'}
        </button>
        <button type="button" className="ghost-action" disabled={Boolean(trashState.busy)} onClick={() => setConfirmPermanentDelete(true)}>
          <Trash2 size={14} aria-hidden="true" />
          永久删除
        </button>
      </div>
    </div>}
    {status === 'missing' && permanentlyDeleted && <div className="live-file-banner is-deleted" role="alert">
      <p><strong>这个{docLabel}已从回收站永久删除，无法恢复。</strong>你的内容还在编辑器里，自动保存已暂停。</p>
      <div className="live-file-banner-actions"><button type="button" className="ghost-action" onClick={() => void engine?.recreate()}>按原路径重新创建</button></div>
    </div>}
    {checkingTrash && <p className="file-editor-empty live-file-note" role="status">正在检查回收站…</p>}
    {status === 'missing' && !trashedItem && !permanentlyDeleted && !checkingTrash && <div className="live-file-banner" role="alert">
      <p><strong>原位置找不到这个文件。</strong>你的内容还在编辑器里，自动保存已暂停。请先刷新目录，确认文件位置。</p>
      <div className="live-file-banner-actions"><button type="button" className="ghost-action" onClick={() => void engine?.recreate()}>按原路径重新创建</button></div>
    </div>}
    {status === 'readonly' && <p className="file-editor-empty live-file-note" role="note">{state?.readonlyReason} 如需继续编辑，请在外部恢复后等待自动检测。</p>}
    {uploadState.busy > 0 && <p className="file-editor-empty live-file-note" role="status">正在上传图片/附件到 .assets 目录…</p>}
    {uploadState.error && <div className="hl-chat-error" role="alert"><span>{uploadState.error}</span><button type="button" onClick={() => setUploadState(prev => ({ ...prev, error: undefined }))}>知道了</button></div>}
    <input
      ref={fileInputRef}
      type="file"
      hidden
      multiple
      aria-label="选择要上传的图片或附件"
      onChange={event => {
        const chosen = event.target.files ? Array.from(event.target.files) : []
        const pending = pendingUploadPos.current
        pendingUploadPos.current = null
        event.target.value = ''
        if (chosen.length) void handleUploadFiles(chosen, pending?.pos)
      }}
    />

    {!file.truncated && hasDecodeLoss(file.text) && <p className="file-editor-empty live-file-note" role="note">这个文件不是 UTF-8 编码（例如 GBK），为避免写坏原文件，只读显示。</p>}
    {!locked && file.exists === false && state?.savedAt === undefined && <p className="file-editor-empty live-file-note" role="note">这个文件尚未创建，输入内容后会自动创建。</p>}
    {active && asking && <SourceEditPrompt name={name}
      onView={() => { setAsking(false); setOtherView('reading') }}
      onEdit={() => { setAsking(false); if (htmlFullscreen) setHtmlFullscreen(false); setOtherView('live') }} />}
    {links.panel}
    {peek.node}
    {confirmPermanentDelete && trashedItem && (
      <ConfirmPermanentDeleteDialog
        name={trashedItem.name}
        relativePath={trashedItem.relativePath}
        trashPath={trashedItem.trashPath}
        hasCompanion={trashedItem.hasCompanion}
        onConfirm={handleConfirmPermanentDelete}
        onClose={() => setConfirmPermanentDelete(false)}
      />
    )}
    {subPagePos !== null && canCreateSubPage && assetTarget?.projectId && fileCreate?.io && (
      <CreateDialog
        key={`subpage:${file.path}:${subPagePos}`}
        kind="document"
        folder={file.path.replace(/\.(md|markdown)$/i, '')}
        onClose={() => setSubPagePos(null)}
        onCreate={async (suggestedPath, content) => {
          if (file.exists === false && state?.savedAt === undefined) {
            await engine!.flush()
          }
          const created = await createSubPage(
            { projectId: assetTarget.projectId!, owner: assetTarget.owner },
            file.path,
            suggestedPath,
            content,
            fileCreate.io!,
          )
          insertTextRef.current?.(created.link, subPagePos)
          await engine!.flush()
          fileCreate.notifyCreated?.()
          onOpenLink?.(created.path)
        }}
      />
    )}

    {rendered && !widget && (base
      ? <div
        className={`file-reading-surface${viewerFullscreen ? ' is-base-fullscreen is-viewer-fullscreen' : ''}${canUseLaser && laser.active ? ' is-laser-enabled' : ''}`}
        role={viewerFullscreen ? 'dialog' : 'region'}
        aria-modal={viewerFullscreen || undefined}
        aria-label={viewerFullscreen ? `${name} 全屏视图` : '数据库视图'}
        tabIndex={0}
      >
        {viewerFullscreen && viewerFullscreenMeta && (
          <ViewerFullscreenBar
            name={name}
            path={file.path}
            badge={viewerFullscreenMeta.badge}
            className="base-fullscreen-bar"
            exitBtnRef={viewerExitBtnRef}
            centerActions={canUseLaser ? <LaserPointerButton active={laser.active} onToggle={laser.toggle} /> : undefined}
            onExit={() => setHtmlFullscreen(false)}
          />
        )}
        <div key="body" className="viewer-fullscreen-body">
          <Suspense fallback={<div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在加载…</div>}><BaseView text={text} path={file.path} onOpenLink={peek.open} onExpandLink={onOpenLink} onChange={canReplaceBase ? handleBaseChange : undefined} active={active} /></Suspense>
        </div>
      </div>
      : <div
        className={`file-reading-surface is-markup-preview${viewerFullscreen ? ' is-viewer-fullscreen' : ''}${canUseLaser && laser.active ? ' is-laser-enabled' : ''}`}
        role={viewerFullscreen ? 'dialog' : 'region'}
        aria-modal={viewerFullscreen || undefined}
        aria-label={viewerFullscreen && viewerFullscreenMeta ? `${name} 全屏视图` : `${markup!.toUpperCase()} 预览`}
        tabIndex={viewerFullscreen ? 0 : undefined}
      >
        {viewerFullscreen && viewerFullscreenMeta && (
          <ViewerFullscreenBar
            name={name}
            path={file.path}
            badge={viewerFullscreenMeta.badge}
            exitBtnRef={viewerExitBtnRef}
            centerActions={canUseLaser ? <LaserPointerButton active={laser.active} onToggle={laser.toggle} /> : undefined}
            onExit={() => setHtmlFullscreen(false)}
          />
        )}
        <div key="body" className="viewer-fullscreen-body">
          <MarkupFilePreview text={text} kind={markup!} title={name} path={file.path} device={htmlDevice} fullscreen={htmlFullscreen} reloadKey={htmlReloadKey} onFullscreenChange={setHtmlFullscreen} onReload={() => setHtmlReloadKey(value => value + 1)} hideControls />
        </div>
      </div>)}
    {/* 网页、SVG、数据库视图占满面板时，编辑区整体收起（编辑器仍挂载着）。 */}
    <div
      className={`${split ? 'live-file-split' : 'live-file-stack'}${viewerFullscreen && widget ? ' is-viewer-fullscreen' : ''}${canUseLaser && laser.active && !(rendered && !widget) ? ' is-laser-enabled' : ''}`}
      hidden={rendered && !widget}
      role={viewerFullscreen && widget ? 'dialog' : undefined}
      aria-modal={viewerFullscreen && widget ? true : undefined}
      aria-label={viewerFullscreen && widget && viewerFullscreenMeta ? `${name} 全屏视图` : undefined}
      tabIndex={viewerFullscreen && widget ? 0 : undefined}
    >
      {viewerFullscreen && widget && viewerFullscreenMeta && (
        <ViewerFullscreenBar
          name={name}
          path={file.path}
          badge={viewerFullscreenMeta.badge}
          exitBtnRef={viewerExitBtnRef}
          centerActions={canUseLaser ? <LaserPointerButton active={laser.active} onToggle={laser.toggle} /> : undefined}
          onExit={() => setHtmlFullscreen(false)}
        />
      )}
      <div key="body" className="viewer-fullscreen-body">
        <div ref={editorSlotRef} className={`live-file-editor-slot${showInlineTitle ? ' has-inline-title' : ''}${embedded ? ' is-embedded' : ''}`} hidden={rendered}>
          {showInlineTitle && <MarkdownOutline text={bodyText} scrollContainerRef={editorSlotRef} posTopRef={posTop} editorReady={editorReady} onSelect={pos => scrollToPos.current?.(pos)} onActiveChange={from => anchorScope?.setAnchor(file.path, from)} />}
          {showInlineTitle && (
            <MarkdownInlineTitle
              path={file.path}
              text={bodyText}
              savedAt={state?.savedAt}
              editable={canRenameTitle}
              titleRef={titleRef}
              onRename={renameInlineTitle}
              onFocusBody={() => focusBody.current?.()}
            />
          )}
          {showInlineTitle && noteSplit && (
            <MarkdownPropertiesPanel
              allEntries={noteSplit.entries}
              editable={canEditProps}
              onSet={handleSetProperty}
              onRename={handleRenameProperty}
              onOpenRef={handleOpenPropertyRef}
              onOpenLink={links.open ? (target, id, options) => { void links.open!(target, id, options) } : undefined}
              filePath={file.path}
              root={wikiScope?.root}
              profile={draftProfile}
            />
          )}
          {/* HTML 常内嵌大量图片，首次切换到源码或编辑时再初始化 CodeMirror。 */}
          {!(rendered && markup === 'html' && !showSourceEditor) && (editorEngine
            ? <Suspense fallback={<div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在加载编辑器…</div>}>
              <LiveCodeEditor key={splitMode ? 'body' : 'full'} engine={editorEngine} path={file.path} format={format} readOnly={readOnly} canToggleTask={canToggleTask} conflict={conflict} label={embedded ? '记录正文' : `${readOnly ? '查看' : '编辑'}文件 ${file.path}`} preview={preview} onOpenLink={links.open} relinkRef={relink} commentRef={comment} commentCards={!embedded} focusBodyRef={focusBody} scrollToPosRef={scrollToPos} posTopRef={posTop} onReady={() => setEditorReady(value => value + 1)} onFocusTitle={showInlineTitle ? () => { titleRef.current?.focus() } : undefined} onUploadFiles={canUploadAssets ? (files, pos) => { void handleUploadFiles(files, pos) } : undefined} onRequestUpload={canUploadAssets ? requestAssetUpload : undefined} onRequestSubPage={canCreateSubPage ? pos => setSubPagePos(pos) : undefined} insertRef={insertTextRef} collab={editorCollab} />
            </Suspense>
            : <div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在准备编辑器…</div>)}
        </div>
        {Visual && (widget || split) && <Suspense fallback={<div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在加载…</div>}>
          <Visual key={file.path} path={file.path} text={toEditorText(text, format)} readOnly={view !== 'live' || locked || !engine || status === 'readonly'} onOpenLink={peek.open}
            onChange={canReplaceBase ? handleVisualChange : undefined} />
        </Suspense>}
      </div>
    </div>
  </>
}

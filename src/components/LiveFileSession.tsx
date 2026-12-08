import { LoaderCircle, RotateCcw } from 'lucide-react'
import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { FileContent } from '../domain/types'
import type { CommentCommand } from '../features/doc-comments/editor'
import { useLinkRepair, type Relink } from '../features/file-links/BrokenLink'
import { FileMoveContext } from '../features/file-move/context'
import type { LiveFileState } from '../features/live-file/sync-engine'
import { detectTextFormat, hasDecodeLoss, toDiskText, toEditorText } from '../features/live-file/text-format'
import { visualKind } from '../features/viewers/kinds'
import { useLiveFile, type LiveFileSource } from '../features/live-file/useLiveFile'
import { createFileEditorState, ProjectFileEditorState } from './file-editor-state'
import { useReadOnlySource } from './FileViewer'
import { MarkupFilePreview } from './FileVisualPreview'
import { MarkdownInlineTitle } from './MarkdownInlineTitle'
import { MarkdownOutline } from './MarkdownOutline'
import { editWithoutAsking, SourceEditPrompt, sourceType } from './SourceEditPrompt'
import './live-file.css'

// CodeMirror 只在实时编辑时下载，不影响首屏。
const LiveCodeEditor = lazy(() => import('./LiveCodeEditor'))
// 数据库视图和解析库只在打开 .base 时下载。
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

function statusText(state: LiveFileState | null, now: number) {
  if (!state) return '正在准备编辑器…'
  const notice = state.notice && now - state.notice.at < NOTICE_MS ? state.notice.kind : undefined
  switch (state.status) {
    case 'saving': return '正在保存…'
    case 'pending': return notice === 'merged' ? '已合并外部修改，正在保存…' : '有修改，即将自动保存'
    case 'conflict': return `有 ${state.conflict?.count ?? 1} 处冲突，自动保存已暂停`
    case 'error': return state.retryAt ? '保存失败，稍后自动重试' : '保存失败'
    case 'missing': return '文件已在外部被删除或移动'
    case 'readonly': return '已停止编辑'
    default:
      if (notice === 'reloaded') return '已载入外部修改'
      if (notice === 'merged') return '已合并外部修改并保存'
      return state.savedAt ? `已自动保存 ${clock(state.savedAt)}` : '实时保存已开启'
  }
}

type Props = {
  file: FileContent
  /** 没有读写通道时只读显示。 */
  source?: LiveFileSource
  headerActions?: ReactNode
  onDirtyChange?: (dirty: boolean) => void
  onOpenLink?: (path: string) => void
  /** Markdown 与 txt 打开时的默认显示：沉浸模式直接编辑，其他页面先阅读。其他文件总是先阅读。 */
  defaultView?: 'reading' | 'live'
}

/**
 * 文件的实时编辑：输入后自动写回磁盘，外部修改（Agent、其他程序）自动载入或合并，
 * 冲突时暂停自动保存并在编辑器里逐块处理。所有文件都有“阅读 / 编辑 / 源码”。
 */
export function LiveFileSession({ file, source, headerActions, onDirtyChange, onOpenLink, defaultView = 'reading' }: Props) {
  const shared = useContext(ProjectFileEditorState)
  const [local] = useState(createFileEditorState)
  const display = shared ?? local
  const { markdownView = defaultView } = useSyncExternalStore(display.subscribe, display.getSnapshot)
  const format = useMemo(() => detectTextFormat(file.text), [file.path])
  const locked = !source
  const frozen = useReadOnlySource(file.text)
  const { engine, state } = useLiveFile(file.path, file.text, source ?? frozen)
  const [, refresh] = useState(0)
  const relink = useRef<Relink | null>(null)
  const comment = useRef<((command: CommentCommand) => void) | null>(null)
  const focusBody = useRef<(() => void) | null>(null)
  const scrollToPos = useRef<((pos: number) => void) | null>(null)
  const editorSlotRef = useRef<HTMLDivElement | null>(null)
  const titleRef = useRef<HTMLTextAreaElement | null>(null)
  const fileMove = useContext(FileMoveContext)
  const links = useLinkRepair(file.path, onOpenLink, relink)

  const name = file.path.split(/[\\/]/).at(-1)!
  const markdown = /\.(md|markdown)$/i.test(file.path)
  // Markdown 和 txt 可以直接改；代码、配置等文件默认阅读，点“编辑”先确认。
  const plain = markdown || /\.txt$/i.test(file.path)
  const markup = /\.html?$/i.test(file.path) ? 'html' as const : /\.svg$/i.test(file.path) ? 'svg' as const : null
  const base = /\.base$/i.test(file.path)
  const visual = visualKind(file.path)
  const diagram = visual?.kind === 'mermaid'
  // 表格、画布、画板的“编辑”是可视化操作，不用提醒；改配置值和源码才提醒。
  const handled = Boolean(visual && ['table', 'canvas', 'excalidraw'].includes(visual.kind))
  const status = state?.status
  const conflict = state?.conflict
  // 冲突必须在源码编辑器里逐块处理。
  const inConflict = status === 'conflict'
  const [otherView, setOtherView] = useState<'reading' | 'live' | 'source'>('reading')
  const [asking, setAsking] = useState(false)
  const chosen = plain ? markdownView : otherView
  const view = inConflict ? 'source' : locked && chosen === 'live' ? 'reading' : chosen
  const show = (next: 'reading' | 'live' | 'source') => {
    if (plain) display.update({ markdownView: next })
    else if (next === 'live' && !handled && !editWithoutAsking(sourceType(name))) setAsking(true)
    else setOtherView(next)
  }
  // 只有 Markdown 做所见即所得；其他文件的“编辑”就是改源码，它们的“源码”只读。
  const preview = markdown && view !== 'source'
  const editing = inConflict || (plain ? view !== 'reading' : view === 'live')
  // 阅读时 HTML、SVG、.base 和可视化类型显示渲染结果；可视化类型的编辑也在组件里完成。
  const widget = Boolean(visual) && !inConflict && (view === 'reading' || view === 'live' && !diagram)
  const split = diagram && view === 'live' && !inConflict
  const rendered = view === 'reading' && (base || Boolean(markup)) || widget
  const Visual = visual ? VISUALS[visual.kind] : null
  const text = state?.text ?? file.text
  const readOnly = locked || !editing || !engine || status === 'readonly'
  const canToggleTask = !locked && Boolean(engine) && status !== 'readonly' && status !== 'conflict' && status !== 'missing'
  const kind = visual ? visual.label : markdown ? 'Markdown' : base ? 'Base' : markup ? markup.toUpperCase() : sourceType(name).replace(/^\./, '').toUpperCase()
  const dirty = Boolean(engine && state && (status === 'conflict' || status === 'error' || status === 'missing' || status === 'readonly') && engine.hasUnsavedText())
  const showInlineTitle = markdown && preview && !inConflict
  const canRenameTitle = Boolean(showInlineTitle && !readOnly && fileMove?.rename && !file.truncated && !hasDecodeLoss(file.text))
  const renameInlineTitle = fileMove?.rename
    ? async (nextFileName: string) => {
        if (!engine) return
        if (engine.hasUnsavedText()) await engine.flush()
        if (engine.hasUnsavedText()) throw new Error('请先保存当前修改再重命名。')
        await fileMove.rename!(file.path, nextFileName)
      }
    : undefined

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

  return <>
    <header>
      <div><strong title={file.path}>{file.path}</strong><small role="status" className={`live-file-status is-${locked ? 'locked' : status ?? 'starting'}`}>{locked ? '只读' : statusText(state, Date.now())}</small></div>
      {headerActions && <div className="file-editor-actions">{headerActions}</div>}
    </header>
    <div className="file-reading-toolbar"><div role="group" aria-label="文件显示方式">
      <button type="button" aria-pressed={view === 'reading'} disabled={inConflict} onClick={() => show('reading')}>阅读</button>
      {!locked && <button type="button" aria-pressed={view === 'live'} disabled={inConflict} title={markdown ? '按排版效果编辑，不显示 Markdown 标记' : '编辑源码'} onClick={() => show('live')}>编辑</button>}
      <button type="button" aria-pressed={view === 'source'} onClick={() => show('source')}>源码</button>
    </div>
      {markdown && editing && !readOnly && <div role="group" aria-label="批注">
        {/* 按下时不抢走编辑器的选区。 */}
        <button type="button" title="给选中的文字添加批注（⌘⇧M / Ctrl+Shift+M）" onMouseDown={event => event.preventDefault()} onClick={() => comment.current?.('add-comment')}>添加批注</button>
        <button type="button" title="显示或隐藏批注卡片" onClick={() => comment.current?.('toggle-comments')}>批注卡片</button>
        <button type="button" title="显示或隐藏已解决的批注" onClick={() => comment.current?.('toggle-resolved')}>已解决</button>
      </div>}
      {/* 批注按钮出现时不再放类型标签：窄面板里它会单独占一行。 */}
      {!(markdown && editing && !readOnly) && <span>{kind}</span>}</div>

    {status === 'conflict' && conflict && <div className="live-file-banner is-conflict" role="alert">
      <p><strong>外部修改和你的修改有 {conflict.count} 处冲突。</strong>自动保存已暂停，你的内容不会丢。可以在下面逐块选择“保留我的”或“用外部的”，处理完会自动保存。</p>
      <div className="live-file-banner-actions">
        <button type="button" className="ghost-action" onClick={() => engine?.keepMine()}>全部保留我的</button>
        <button type="button" className="ghost-action is-danger" onClick={discardMine}>放弃我的修改</button>
      </div>
    </div>}
    {status === 'error' && <div className="hl-chat-error" role="alert"><span>{state?.error}</span><button type="button" onClick={() => void engine?.retry()}><RotateCcw size={13} />立即重试</button></div>}
    {status === 'missing' && <div className="live-file-banner" role="alert">
      <p><strong>这个文件已在外部被删除或移动。</strong>你的内容还在编辑器里，自动保存已暂停。</p>
      <div className="live-file-banner-actions"><button type="button" className="ghost-action" onClick={() => void engine?.recreate()}>按原路径重新创建</button></div>
    </div>}
    {status === 'readonly' && <p className="file-editor-empty live-file-note" role="note">{state?.readonlyReason} 如需继续编辑，请在外部恢复后等待自动检测。</p>}

    {file.truncated && <p className="file-editor-empty live-file-note" role="note">预览已截断，不能直接编辑。请用支持完整文件的编辑器打开。</p>}
    {!file.truncated && hasDecodeLoss(file.text) && <p className="file-editor-empty live-file-note" role="note">这个文件不是 UTF-8 编码（例如 GBK），为避免写坏原文件，只读显示。</p>}
    {!locked && file.exists === false && state?.savedAt === undefined && <p className="file-editor-empty live-file-note" role="note">这个文件尚未创建，输入内容后会自动创建。</p>}
    {asking && <SourceEditPrompt name={name}
      onView={() => { setAsking(false); setOtherView('reading') }}
      onEdit={() => { setAsking(false); setOtherView('live') }} />}
    {links.panel}

    {rendered && !widget && (base
      ? <div className="file-reading-surface" role="region" aria-label="数据库视图" tabIndex={0}><Suspense fallback={<div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在加载…</div>}><BaseView text={text} path={file.path} onOpenLink={onOpenLink} onChange={!locked && engine && engine.canReplace() ? next => engine.replace(toDiskText(next, format)) : undefined} /></Suspense></div>
      : <MarkupFilePreview text={text} kind={markup!} title={file.path.split('/').at(-1)!} />)}
    {/* 网页、SVG、数据库视图占满面板时，编辑区整体收起（编辑器仍挂载着）。 */}
    <div className={split ? 'live-file-split' : 'live-file-stack'} hidden={rendered && !widget}>
      <div ref={editorSlotRef} className={`live-file-editor-slot${showInlineTitle ? ' has-inline-title' : ''}`} hidden={rendered}>
        {showInlineTitle && <MarkdownOutline text={text} scrollContainerRef={editorSlotRef} onSelect={pos => scrollToPos.current?.(pos)} />}
        {showInlineTitle && (
          <MarkdownInlineTitle
            path={file.path}
            text={text}
            savedAt={state?.savedAt}
            editable={canRenameTitle}
            titleRef={titleRef}
            onRename={renameInlineTitle}
            onFocusBody={() => focusBody.current?.()}
          />
        )}
        {engine
          ? <Suspense fallback={<div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在加载编辑器…</div>}>
            <LiveCodeEditor engine={engine} path={file.path} format={format} readOnly={readOnly} canToggleTask={canToggleTask} conflict={conflict} label={`${readOnly ? '查看' : '编辑'}文件 ${file.path}`} preview={preview} onOpenLink={links.open} relinkRef={relink} commentRef={comment} focusBodyRef={focusBody} scrollToPosRef={scrollToPos} onFocusTitle={showInlineTitle ? () => { titleRef.current?.focus() } : undefined} />
          </Suspense>
          : <div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在准备编辑器…</div>}
      </div>
      {Visual && (widget || split) && <Suspense fallback={<div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在加载…</div>}>
        <Visual key={file.path} path={file.path} text={toEditorText(text, format)} readOnly={view !== 'live' || locked || !engine || status === 'readonly'} onOpenLink={onOpenLink}
          onChange={!locked && engine && engine.canReplace() ? next => engine.replace(toDiskText(next, format)) : undefined} />
      </Suspense>}
    </div>
  </>
}

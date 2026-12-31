/*
 * 共享的 Markdown 文本属性查看与实时编辑组件：
 * `.dbase`（表格/看板/记录弹窗）与独立 `.md` 页面属性区共用同一套渲染与 CodeMirror 编辑逻辑。
 */
import { completionStatus } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { EditorState, Prec } from '@codemirror/state'
import { drawSelection, EditorView, keymap, tooltips } from '@codemirror/view'
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { BaseScope } from '../features/bases/context'
import { useTabRetention } from '../features/file-tabs/tab-retention'
import { EditorAssetContext } from '../features/editor-assets/service'
import { insideRoot, readLocalImage } from '../features/file-links/file-links'
import { WikiScope } from '../features/wiki-links/wiki-links'
import { fileMention } from './markdown-file-links'
import { openImageLightbox } from './markdown-lightbox'
import { markdownLinkTarget } from './markdown-link-target'
import { markdownLists } from './markdown-lists'
import { markdownLivePreview } from './markdown-live-preview'
import { renderCellContent, toggleCellTask } from './markdown-live-table-cell'
import { markdownHighlight, markdownSyntax } from './markdown-syntax'
import './markdown-properties.css'

export type MarkdownTextLinkHandler = (href: string, id?: string, options?: { newTab?: boolean }) => void

function useLinkOpener(filePath?: string, onOpenLink?: MarkdownTextLinkHandler) {
  const onOpenLinkRef = useRef(onOpenLink)
  onOpenLinkRef.current = onOpenLink
  return useCallback<MarkdownTextLinkHandler>((href, id, options) => {
    const handler = onOpenLinkRef.current
    if (!filePath) {
      handler?.(href, id, options)
      return
    }
    const target = markdownLinkTarget(href, filePath)
    if (!target) return
    if (target.kind === 'web') {
      window.open(target.url, '_blank', 'noopener,noreferrer')
      return
    }
    handler?.(target.path, id, options)
  }, [filePath])
}

/** 未编辑态 / 只读态下把文本属性按 Markdown 渲染（支持多行、嵌套列表、任务框、粗斜体、代码、文档引用与本地标准图片）。 */
export function MarkdownTextView({
  text,
  filePath,
  root,
  profile,
  readOnly,
  onOpenLink,
  onChange,
}: {
  text: string
  filePath?: string
  root?: string
  profile?: string
  readOnly: boolean
  onOpenLink?: MarkdownTextLinkHandler
  onChange?: (next: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const wikiScope = useContext(WikiScope)
  const resolvedRoot = root ?? wikiScope?.root
  const resolvedProfile = profile ?? wikiScope?.profile
  const open = useLinkOpener(filePath, onOpenLink)
  const resolveImage = useCallback((href: string, signal?: AbortSignal) => {
    if (!filePath || !resolvedRoot || !resolvedProfile) return Promise.reject(new Error('unreadable'))
    const target = markdownLinkTarget(href, filePath)
    if (!target || target.kind !== 'file') return Promise.reject(new Error('unreadable'))
    const scope = { profile: resolvedProfile, root: resolvedRoot, search: async () => [] }
    if (!insideRoot(scope, target.path)) return Promise.reject(new Error('outside'))
    return readLocalImage(scope, target.path, signal)
  }, [filePath, resolvedProfile, resolvedRoot])
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const controller = new AbortController()
    renderCellContent(node, text, {
      readOnly,
      onOpenLink: open,
      resolveImage,
      onOpenImage: (src, alt) => openImageLightbox([{ alt, load: async () => src }], 0),
      signal: controller.signal,
      onToggleTask: readOnly || !onChangeRef.current
        ? undefined
        : (lineIndex, nextChecked) => {
          const toggled = toggleCellTask(text, lineIndex, nextChecked)
          if (!toggled) return
          const next = /<br\s*\/?>/i.test(text) ? toggled : toggled.replace(/<br>/gi, '\n')
          onChangeRef.current?.(next)
        },
    })
    return () => controller.abort()
  }, [open, readOnly, resolveImage, text])
  return <div ref={ref} className="base-text base-md-text" />
}

const OVERLAY_PAD = 8
const OVERLAY_MAX_HEIGHT = 320
const OVERLAY_MIN_HEIGHT = 76
const OVERLAY_MIN_WIDTH = 280
const RELATED_FLOAT_SELECTOR = '.cm-tooltip, .cm-md-toolbar, .cm-md-link-editor, .md-menu'

type OverlayBox = {
  placement: 'down' | 'up'
  style: CSSProperties
}

function isInsideEditorOrFloat(target: EventTarget | null, host: HTMLElement | null): boolean {
  if (!(target instanceof Node)) return false
  if (host?.contains(target)) return true
  const element = target instanceof Element ? target : target.parentElement
  return Boolean(element?.closest(RELATED_FLOAT_SELECTOR))
}

function isOnAncestorScrollbar(event: PointerEvent, anchor: HTMLElement | null): boolean {
  if (!anchor || !(event.target instanceof Element)) return false
  const win = anchor.ownerDocument.defaultView ?? window
  let node: HTMLElement | null = anchor.parentElement
  while (node && node !== anchor.ownerDocument.documentElement) {
    if (node === event.target) {
      const style = win.getComputedStyle(node)
      const rect = node.getBoundingClientRect()
      const hasV = (style.overflowY === 'auto' || style.overflowY === 'scroll') && node.scrollHeight > node.clientHeight
      const hasH = (style.overflowX === 'auto' || style.overflowX === 'scroll') && node.scrollWidth > node.clientWidth
      if (hasV && event.clientX >= rect.left + node.clientWidth && event.clientX <= rect.right) return true
      if (hasH && event.clientY >= rect.top + node.clientHeight && event.clientY <= rect.bottom) return true
    }
    node = node.parentElement
  }
  return false
}

function isRowVisible(anchor: HTMLElement): boolean {
  const row = anchor.closest('tr') ?? anchor
  if (!row.isConnected) return false
  const win = anchor.ownerDocument.defaultView ?? window
  const rawRowRect = row.getBoundingClientRect()
  const anchorRect = anchor.getBoundingClientRect()
  const rowRect = rawRowRect.height > 0 ? rawRowRect : anchorRect
  if (rowRect.height <= 0) return false
  let top = 0
  let bottom = win.innerHeight
  let node = row.parentElement
  while (node && node !== anchor.ownerDocument.body && node !== anchor.ownerDocument.documentElement) {
    const style = win.getComputedStyle(node)
    const oy = style.overflowY
    if (oy === 'auto' || oy === 'scroll' || oy === 'hidden' || oy === 'clip') {
      const rect = node.getBoundingClientRect()
      if (rect.height > 0) {
        top = Math.max(top, rect.top)
        bottom = Math.min(bottom, rect.bottom)
      }
    }
    node = node.parentElement
  }
  const table = row.closest('table')
  const thead = table?.querySelector('thead')
  if (thead) {
    const theadStyle = win.getComputedStyle(thead)
    const firstTh = thead.querySelector('th')
    const thPos = firstTh ? win.getComputedStyle(firstTh).position : ''
    if (theadStyle.position === 'sticky' || thPos === 'sticky') {
      const theadRect = thead.getBoundingClientRect()
      if (theadRect.height > 0 && theadRect.bottom > top) {
        top = theadRect.bottom
      }
    }
  }
  return rowRect.bottom > top && rowRect.top < bottom
}

function computeOverlayBox(anchor: HTMLElement): OverlayBox {
  const rect = anchor.getBoundingClientRect()
  const win = anchor.ownerDocument.defaultView ?? window
  const viewportW = win.innerWidth
  const viewportH = win.innerHeight
  const width = Math.max(80, Math.min(Math.max(rect.width, OVERLAY_MIN_WIDTH), viewportW - OVERLAY_PAD * 2))
  const left = Math.max(OVERLAY_PAD, Math.min(rect.left, viewportW - width - OVERLAY_PAD))
  const spaceDown = Math.max(0, viewportH - rect.top - OVERLAY_PAD)
  const spaceUp = Math.max(0, rect.bottom - OVERLAY_PAD)
  const placement: 'down' | 'up' = spaceDown >= OVERLAY_MAX_HEIGHT || spaceDown >= spaceUp ? 'down' : 'up'
  const available = placement === 'down' ? spaceDown : spaceUp
  const maxHeight = Math.min(OVERLAY_MAX_HEIGHT, available >= OVERLAY_MIN_HEIGHT ? available : Math.max(40, available))
  const minHeight = Math.min(maxHeight, Math.max(OVERLAY_MIN_HEIGHT, Math.round(rect.height)))
  return {
    placement,
    style: {
      position: 'fixed',
      left,
      width,
      minHeight,
      maxHeight,
      ...(placement === 'down'
        ? { top: Math.max(OVERLAY_PAD, rect.top) }
        : { bottom: Math.max(OVERLAY_PAD, viewportH - rect.bottom) }),
    },
  }
}

export function MarkdownTextEditor({
  label,
  initial,
  filePath,
  overlayAnchor,
  onOpenLink,
  onOpenFile,
  onCommit,
  onClose,
}: {
  label: string
  initial: string
  filePath?: string
  overlayAnchor?: HTMLElement | null
  onOpenLink?: MarkdownTextLinkHandler
  onOpenFile?: (path: string, options?: { newTab?: boolean }) => void
  onCommit: (next: string) => void
  onClose: () => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<EditorView | null>(null)
  const initialRef = useRef(initial)
  initialRef.current = initial
  const commitAndCloseRef = useRef<() => void>(() => {})
  const [overlay, setOverlay] = useState<OverlayBox | null>(() => (
    overlayAnchor ? computeOverlayBox(overlayAnchor) : null
  ))
  const wikiScope = useContext(WikiScope)
  const baseScope = useContext(BaseScope)
  const assetContext = useContext(EditorAssetContext)
  const wikiScopeRef = useRef(wikiScope)
  wikiScopeRef.current = wikiScope
  const docsInfo = baseScope?.projectId
    ? { projectId: baseScope.projectId, owner: baseScope.owner }
    : assetContext?.projectId
      ? { projectId: assetContext.projectId, owner: assetContext.owner }
      : undefined
  const docsRef = useRef(docsInfo)
  docsRef.current = docsInfo
  const open = useLinkOpener(filePath, onOpenLink)
  const openRef = useRef(open)
  openRef.current = open
  const openFileRef = useRef(onOpenFile)
  openFileRef.current = onOpenFile
  const onCommitRef = useRef(onCommit)
  onCommitRef.current = onCommit
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useLayoutEffect(() => {
    if (!overlayAnchor) {
      setOverlay(null)
      return
    }
    const update = () => {
      if (!overlayAnchor.isConnected) return
      setOverlay(computeOverlayBox(overlayAnchor))
    }
    update()
    const doc = overlayAnchor.ownerDocument
    const win = doc.defaultView ?? window
    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Node && hostRef.current?.contains(target)) return
      if (target instanceof Element && target.closest(RELATED_FLOAT_SELECTOR)) return
      if (!isRowVisible(overlayAnchor)) {
        commitAndCloseRef.current()
        return
      }
      update()
    }
    win.addEventListener('resize', update)
    doc.addEventListener('scroll', onScroll, true)
    return () => {
      win.removeEventListener('resize', update)
      doc.removeEventListener('scroll', onScroll, true)
    }
  }, [overlayAnchor])

  useEffect(() => {
    const parent = hostRef.current
    if (!parent) return
    const startDoc = initialRef.current
    let destroyed = false
    let settled = false

    const commitAndClose = (view: EditorView) => {
      if (destroyed || settled) return
      settled = true
      const raw = view.state.doc.toString()
      if (raw !== startDoc) {
        try {
          onCommitRef.current(raw)
        } catch {
          // Invalid input is ignored.
        }
      }
      onCloseRef.current()
    }

    const cancelAndClose = () => {
      if (destroyed || settled) return
      settled = true
      onCloseRef.current()
    }

    const editor = new EditorView({
      parent,
      state: EditorState.create({
        doc: startDoc,
        extensions: [
          history(),
          EditorView.lineWrapping,
          drawSelection(),
          tooltips({ parent: parent.ownerDocument.body, position: 'fixed' }),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          markdownHighlight,
          markdownSyntax(),
          markdownLists,
          fileMention(
            filePath ?? '',
            () => wikiScopeRef.current,
            undefined,
            () => docsRef.current,
            undefined,
            { inline: true },
          ),
          markdownLivePreview({
            path: filePath ?? '',
            openLink: (href, id, options) => openRef.current(href, id, options),
            wiki: {
              scope: () => wikiScopeRef.current,
              openFile: (target, options) => openFileRef.current?.(target, options),
            },
            docs: () => docsRef.current,
            nested: true,
          }),
          Prec.highest(keymap.of([
            {
              key: 'Mod-Enter',
              preventDefault: true,
              run: view => { commitAndClose(view); return true },
            },
            {
              key: 'Mod-s',
              preventDefault: true,
              run: view => { commitAndClose(view); return true },
            },
            {
              key: 'Escape',
              run: view => {
                if (completionStatus(view.state) !== null) return false
                cancelAndClose()
                return true
              },
            },
          ])),
          keymap.of([{ key: 'Enter', run: insertNewlineContinueMarkup }, ...defaultKeymap, ...historyKeymap]),
        ],
      }),
    })

    editorRef.current = editor
    commitAndCloseRef.current = () => commitAndClose(editor)

    // 仅在点击浮层与关联菜单之外时提交关闭，不随失焦、滚动条点击、切窗口等情况消失。
    const doc = parent.ownerDocument
    const onPointerDown = (event: PointerEvent) => {
      if (isInsideEditorOrFloat(event.target, hostRef.current)) return
      if (isOnAncestorScrollbar(event, overlayAnchor ?? null)) return
      commitAndClose(editor)
    }
    doc.addEventListener('pointerdown', onPointerDown, true)

    editor.focus()
    editor.dispatch({ selection: { anchor: startDoc.length } })

    return () => {
      destroyed = true
      doc.removeEventListener('pointerdown', onPointerDown, true)
      commitAndCloseRef.current = () => {}
      editorRef.current = null
      editor.destroy()
    }
  }, [filePath, label, overlayAnchor])

  return (
    <div
      ref={hostRef}
      className={overlayAnchor ? 'base-inline-editor is-overlay' : 'base-inline-editor'}
      data-placement={overlay?.placement}
      style={overlay?.style}
      onClick={event => {
        event.stopPropagation()
        if (event.target === hostRef.current) editorRef.current?.focus()
      }}
      onMouseDown={event => event.stopPropagation()}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
    />
  )
}

/** 统一的 Markdown 文本属性字段：未编辑态用 `MarkdownTextView`，双击/回车/空格进入 `MarkdownTextEditor`。 */
export function MarkdownTextField({
  label,
  value,
  filePath,
  root,
  profile,
  placeholder = '',
  fieldWarning,
  overlayAnchorOnCell = false,
  onOpenLink,
  onOpenFile,
  onCommit,
}: {
  label: string
  value: unknown
  filePath?: string
  root?: string
  profile?: string
  placeholder?: string
  fieldWarning?: string
  overlayAnchorOnCell?: boolean
  onOpenLink?: MarkdownTextLinkHandler
  onOpenFile?: (path: string, options?: { newTab?: boolean }) => void
  onCommit: (next: string) => void
}) {
  const triggerRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  useTabRetention(editing)
  const [overlayAnchor, setOverlayAnchor] = useState<HTMLElement | null>(null)
  const text = value === undefined || value === null ? '' : String(value)

  const beginEdit = () => {
    const td = overlayAnchorOnCell ? triggerRef.current?.closest<HTMLElement>('td') ?? null : null
    setOverlayAnchor(td)
    setEditing(true)
  }

  const endEdit = () => {
    setEditing(false)
    setOverlayAnchor(null)
  }

  if (editing && !overlayAnchor) {
    return (
      <MarkdownTextEditor
        label={label}
        initial={text}
        filePath={filePath}
        onOpenLink={onOpenLink}
        onOpenFile={onOpenFile}
        onCommit={onCommit}
        onClose={endEdit}
      />
    )
  }

  const content = text
    ? <MarkdownTextView text={text} filePath={filePath} root={root} profile={profile} readOnly={false} onOpenLink={onOpenLink} onChange={onCommit} />
    : <span className="base-placeholder">{placeholder}</span>

  return (
    <>
      <div
        ref={triggerRef}
        role="button"
        tabIndex={0}
        className="base-editable base-text-trigger"
        data-editing={editing || undefined}
        aria-label={`编辑${label}`}
        title="双击编辑"
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => {
          event.stopPropagation()
          if (!editing) beginEdit()
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            if (!editing) beginEdit()
          }
        }}
      >
        {fieldWarning ? <span className="base-cell-warning" title={fieldWarning}>{content}</span> : content}
      </div>
      {editing && overlayAnchor && createPortal(
        <MarkdownTextEditor
          label={label}
          initial={text}
          filePath={filePath}
          overlayAnchor={overlayAnchor}
          onOpenLink={onOpenLink}
          onOpenFile={onOpenFile}
          onCommit={onCommit}
          onClose={endEdit}
        />,
        overlayAnchor.ownerDocument.body,
      )}
    </>
  )
}

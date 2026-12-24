/* `text` 属性的单元格 Markdown 显示与 CodeMirror 实时预览编辑器（表格内以覆盖浮层展开，不撑大行高）。 */
import { completionStatus } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { EditorState, Prec } from '@codemirror/state'
import { drawSelection, EditorView, keymap, tooltips } from '@codemirror/view'
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { fileMention } from '../../../components/markdown-file-links'
import { markdownLinkTarget } from '../../../components/markdown-link-target'
import { markdownLists } from '../../../components/markdown-lists'
import { markdownLivePreview } from '../../../components/markdown-live-preview'
import { renderCellContent, toggleCellTask } from '../../../components/markdown-live-table-cell'
import { markdownHighlight, markdownSyntax } from '../../../components/markdown-syntax'
import { WikiScope } from '../../wiki-links/wiki-links'
import { BaseScope } from '../context'
import { parseInput } from '../model/properties'
import { useBase } from '../session'

function useRecordLinkOpener(recordPath: string) {
  const { vault, openFile } = useBase()
  const root = vault.root.replace(/\/+$/, '')
  const absRecordPath = `${root}/${recordPath}`
  const open = useCallback((href: string, _id?: string, options?: { newTab?: boolean }) => {
    const target = markdownLinkTarget(href, absRecordPath)
    if (!target) return
    if (target.kind === 'web') {
      window.open(target.url, '_blank', 'noopener,noreferrer')
      return
    }
    const prefix = `${root}/`
    if (target.path.startsWith(prefix)) openFile(target.path.slice(prefix.length), options)
  }, [absRecordPath, openFile, root])
  return { absRecordPath, open }
}

/** 只读/未聚焦态下将 `text` 属性渲染为 Markdown（支持列表、任务框、粗斜体、代码与文档引用图标）。 */
export function MarkdownCellText({
  text,
  recordPath,
  readOnly,
  onChange,
}: {
  text: string
  recordPath: string
  readOnly: boolean
  onChange?: (next: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const { open } = useRecordLinkOpener(recordPath)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  useEffect(() => {
    const node = ref.current
    if (!node) return
    renderCellContent(node, text, {
      readOnly,
      onOpenLink: open,
      onToggleTask: readOnly || !onChangeRef.current
        ? undefined
        : (lineIndex, nextChecked) => {
          const toggled = toggleCellTask(text, lineIndex, nextChecked)
          if (!toggled) return
          const next = /<br\s*\/?>/i.test(text) ? toggled : toggled.replace(/<br>/gi, '\n')
          onChangeRef.current?.(next)
        },
    })
  }, [open, readOnly, text])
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

function InlineMarkdownEditor({
  label,
  initial,
  recordPath,
  overlayAnchor,
  onCommit,
  onClose,
}: {
  label: string
  initial: string
  recordPath: string
  overlayAnchor?: HTMLElement | null
  onCommit: (next: unknown) => void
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
  const wikiScopeRef = useRef(wikiScope)
  wikiScopeRef.current = wikiScope
  const docsRef = useRef(baseScope?.projectId ? { projectId: baseScope.projectId, owner: baseScope.owner } : undefined)
  docsRef.current = baseScope?.projectId ? { projectId: baseScope.projectId, owner: baseScope.owner } : undefined
  const { absRecordPath, open } = useRecordLinkOpener(recordPath)
  const { vault, openFile } = useBase()
  const root = vault.root.replace(/\/+$/, '')
  const openRef = useRef(open)
  openRef.current = open
  const openFileRef = useRef(openFile)
  openFileRef.current = openFile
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
          onCommitRef.current(parseInput('text', raw))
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
            absRecordPath,
            () => wikiScopeRef.current,
            undefined,
            () => docsRef.current,
            undefined,
            { inline: true },
          ),
          markdownLivePreview({
            path: absRecordPath,
            openLink: (href, id, options) => openRef.current(href, id, options),
            wiki: {
              scope: () => wikiScopeRef.current,
              openFile: (target, options) => {
                const prefix = `${root}/`
                if (target.startsWith(prefix)) openFileRef.current(target.slice(prefix.length), options)
              },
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
  }, [absRecordPath, label, overlayAnchor])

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

export function InlineTextCell({
  label,
  value,
  recordPath,
  placeholder = '',
  fieldWarning,
  onCommit,
}: {
  label: string
  value: unknown
  recordPath: string
  placeholder?: string
  fieldWarning?: string
  onCommit: (next: unknown) => void
}) {
  const triggerRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const [overlayAnchor, setOverlayAnchor] = useState<HTMLElement | null>(null)
  const text = value === undefined || value === null ? '' : String(value)

  const beginEdit = () => {
    const td = triggerRef.current?.closest<HTMLElement>('td') ?? null
    setOverlayAnchor(td)
    setEditing(true)
  }

  const endEdit = () => {
    setEditing(false)
    setOverlayAnchor(null)
  }

  if (editing && !overlayAnchor) {
    return (
      <InlineMarkdownEditor
        label={label}
        initial={text}
        recordPath={recordPath}
        onCommit={onCommit}
        onClose={endEdit}
      />
    )
  }

  const content = text
    ? <MarkdownCellText text={text} recordPath={recordPath} readOnly={false} onChange={next => onCommit(parseInput('text', next))} />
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
        <InlineMarkdownEditor
          label={label}
          initial={text}
          recordPath={recordPath}
          overlayAnchor={overlayAnchor}
          onCommit={onCommit}
          onClose={endEdit}
        />,
        overlayAnchor.ownerDocument.body,
      )}
    </>
  )
}

/*
 * 图片分栏：一行里只有图片时按一排并排显示；直接拖动图片即可合并到同一排、换序或拆成单独一行。
 * 写回文件的仍是标准 Markdown：同一行的 `![](a) ![](b)` 为一排，拆出来的图片前后留空行。
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { resolveBlockAtLine } from './markdown-blocks'

const DRAG_THRESHOLD = 4
/** 落在图片上下两端这个比例内表示另起一排，中间部分按左右并排。 */
const ROW_EDGE = 0.2
/** 落点提示杠的粗细。 */
const BAR = 4

export type MediaImage = { from: number; to: number; line: number }
export type MediaDrop =
  | { kind: 'beside'; target: number; side: 'left' | 'right' }
  | { kind: 'row'; line: number; side: 'above' | 'below' }

/** 这一行如果只由图片（和空格）组成，返回各图片；正文、列表、引用、表格、代码里的图片和 `.dbase` 嵌入不参与。 */
export function mediaRow(state: EditorState, lineNumber: number): MediaImage[] | null {
  const line = state.doc.line(lineNumber)
  if (!line.text.startsWith('![')) return null
  const images: MediaImage[] = []
  let rest = '', end = line.from, valid = true
  // 机器忙时语法树可能还没解析到这一行，先补齐，否则会认不出图片。
  ;(ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state)).iterate({
    from: line.from,
    to: line.to,
    enter: ref => {
      if (ref.name !== 'Image' || ref.from < line.from) return
      const node = ref.node
      const url = node.getChild('URL')
      const paragraph = node.parent
      if (!url || ref.to > line.to || paragraph?.name !== 'Paragraph' || paragraph.parent?.name !== 'Document'
        || /\.dbase(?:#[^>]*)?>?$/i.test(state.sliceDoc(url.from, url.to))) valid = false
      rest += state.sliceDoc(end, ref.from)
      end = ref.to
      images.push({ from: ref.from, to: ref.to, line: lineNumber })
      return false
    },
  })
  rest += state.sliceDoc(end, line.to)
  return valid && images.length && !rest.trim() ? images : null
}

/** 把起点在 `from` 的图片移到落点；没有实际变化时返回 null。 */
export function moveImage(state: EditorState, from: number, drop: MediaDrop): TransactionSpec | null {
  const sourceLine = state.doc.lineAt(from).number
  const sourceRow = mediaRow(state, sourceLine)
  const source = sourceRow?.find(image => image.from === from)
  if (!sourceRow || !source) return null
  const text = (image: MediaImage) => state.sliceDoc(image.from, image.to)
  const moved = text(source)
  const remaining = sourceRow.filter(image => image !== source)
  // null 表示这一行被搬空，最后和多余的空行一起清掉。
  const lines: (string | null)[] = state.doc.toString().split('\n')
  if (drop.kind === 'beside') {
    if (drop.target === from) return null
    const targetLine = state.doc.lineAt(drop.target).number
    const row = mediaRow(state, targetLine)?.filter(image => image.from !== from)
    const index = row?.findIndex(image => image.from === drop.target) ?? -1
    if (!row || index < 0) return null
    const next = row.map(text)
    next.splice(drop.side === 'left' ? index : index + 1, 0, moved)
    if (targetLine !== sourceLine) lines[sourceLine - 1] = remaining.length ? remaining.map(text).join(' ') : null
    lines[targetLine - 1] = next.join(' ')
  } else {
    // 本来就独占这一行时，挪到自己上下没有意义。
    if (!remaining.length && drop.line === sourceLine) return null
    lines[sourceLine - 1] = remaining.length ? remaining.map(text).join(' ') : null
    const at = drop.side === 'above' ? drop.line - 1 : drop.line
    const neighbor = (start: number, step: number) => {
      let index = start
      while (lines[index] === null) index += step
      return lines[index]
    }
    const block = [moved]
    if (neighbor(at - 1, -1)?.trim()) block.unshift('')
    if (neighbor(at, 1)?.trim()) block.push('')
    lines.splice(at, 0, ...block)
  }
  for (let index = lines.indexOf(null); index >= 0; index = lines.indexOf(null)) {
    const above = lines[index - 1], below = lines[index + 1]
    lines.splice(index, 1)
    // 删行后不留连续空行，也不在文档开头或结尾多出空行。
    if (above === '' && (below === '' || below === undefined)) lines.splice(index - 1, 1)
    else if (above === undefined && below === '') lines.splice(index, 1)
  }

  const before = state.doc.toString(), after = lines.join('\n')
  if (before === after) return null
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let tail = 0
  while (tail < before.length - start && tail < after.length - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  return { changes: { from: start, to: before.length - tail, insert: after.slice(start, after.length - tail) }, userEvent: 'move.drop' }
}

type Hover = { drop: MediaDrop; left: number; top: number; width: number; height: number }

function imageAt(view: EditorView, element: Element): MediaImage | null {
  const pos = view.posAtDOM(element)
  return mediaRow(view.state, view.state.doc.lineAt(pos).number)?.find(image => image.from === pos) ?? null
}

/** 横杠只画在正文宽度内，和左侧块手柄的放置线对齐。 */
function textSpan(view: EditorView) {
  const rect = view.contentDOM.getBoundingClientRect()
  const gutter = parseFloat(getComputedStyle(view.dom).getPropertyValue('--md-gutter')) || 54
  return { left: rect.left + gutter, width: rect.width - gutter * 2 }
}

function hoverAt(view: EditorView, x: number, y: number): Hover | null {
  const element = document.elementFromPoint?.(x, y)?.closest('.cm-md-embed:not(.base-embed-slot)')
  if (element && view.contentDOM.contains(element)) {
    const image = imageAt(view, element)
    if (image) {
      const rect = element.getBoundingClientRect()
      const ratio = (y - rect.top) / (rect.height || 1)
      if (ratio < ROW_EDGE || ratio > 1 - ROW_EDGE) {
        const side = ratio < ROW_EDGE ? 'above' : 'below'
        return { drop: { kind: 'row', line: image.line, side }, ...textSpan(view), top: side === 'above' ? rect.top - BAR - 2 : rect.bottom + 2, height: BAR }
      }
      const side = x < rect.left + rect.width / 2 ? 'left' : 'right'
      return { drop: { kind: 'beside', target: image.from, side }, left: side === 'left' ? rect.left - BAR - 2 : rect.right + 2, width: BAR, top: rect.top, height: rect.height }
    }
  }
  const bounds = view.contentDOM.getBoundingClientRect()
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null
  const block = resolveBlockAtLine(view.state, view.state.doc.lineAt(view.lineBlockAtHeight(y - view.documentTop).from).number)
  if (!block) return null
  const top = view.lineBlockAt(view.state.doc.line(block.firstLine).from).top + view.documentTop
  const bottom = view.lineBlockAt(view.state.doc.line(block.lastLine).from).bottom + view.documentTop
  const side = y < (top + bottom) / 2 ? 'above' : 'below'
  return {
    drop: { kind: 'row', line: side === 'above' ? block.firstLine : block.lastLine, side },
    ...textSpan(view), top: (side === 'above' ? top : bottom) - BAR / 2, height: BAR,
  }
}

/** 在可编辑的实时预览里按住图片拖动；没拖动就把光标放到图片后面。 */
export const mediaRowDrag = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
    if (view.state.readOnly || view.dom.closest('.embedded-viewer') || !(event.target instanceof Element)) return false
    const element = event.target.closest('.cm-md-embed:not(.base-embed-slot)')
    const image = element && imageAt(view, element)
    if (!element || !image) return false
    event.preventDefault()

    const startX = event.clientX, startY = event.clientY, doc = view.state.doc
    let dragging = false, hover: Hover | null = null
    const indicator = document.createElement('div')
    indicator.className = 'md-media-drop-indicator'
    indicator.hidden = true
    // 跟着鼠标走的缩略图。
    const ghost = document.createElement('div')
    ghost.className = 'md-media-drag-ghost'
    const picture = element.querySelector('img:not(.cm-widgetBuffer)')
    if (picture) ghost.append(picture.cloneNode())
    else ghost.textContent = element.textContent

    const move = (next: MouseEvent) => {
      if (!dragging) {
        if (Math.hypot(next.clientX - startX, next.clientY - startY) <= DRAG_THRESHOLD) return
        dragging = true
        element.classList.add('is-dragging')
        document.body.classList.add('md-media-dragging')
        document.body.append(indicator, ghost)
      }
      ghost.style.left = `${next.clientX + 12}px`
      ghost.style.top = `${next.clientY + 12}px`
      // 拖动期间文档被别处改过时放弃落点，避免按旧位置搬错。
      hover = view.state.doc === doc ? hoverAt(view, next.clientX, next.clientY) : null
      if (hover && !moveImage(view.state, image.from, hover.drop)) hover = null
      indicator.hidden = !hover
      if (hover) Object.assign(indicator.style, { left: `${hover.left}px`, top: `${hover.top}px`, width: `${hover.width}px`, height: `${hover.height}px` })
    }
    const cleanup = () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cleanup)
      element.classList.remove('is-dragging')
      document.body.classList.remove('md-media-dragging')
      indicator.remove()
      ghost.remove()
    }
    const up = () => {
      cleanup()
      if (view.state.doc !== doc) return
      if (!dragging) view.dispatch({ selection: { anchor: image.to } })
      else if (hover) {
        const spec = moveImage(view.state, image.from, hover.drop)
        if (spec) view.dispatch(spec)
      }
      view.focus()
    }
    const key = (next: KeyboardEvent) => {
      if (next.key !== 'Escape') return
      next.preventDefault()
      cleanup()
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
    document.addEventListener('keydown', key, true)
    window.addEventListener('blur', cleanup)
    return true
  },
})

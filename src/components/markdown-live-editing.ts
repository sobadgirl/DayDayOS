import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, findClusterBreak, Prec, StateEffect, StateField, type ChangeSpec, type Extension } from '@codemirror/state'
import { Decoration, EditorView, closeHoverTooltips, keymap, showTooltip, type Command, type Tooltip } from '@codemirror/view'
import { linkId } from '../features/doc-store/service'
import { linkRefKind } from '../features/chat-messages/ref-icon'
import { decodePercent, normalizeLocalDestination } from '../features/file-links/file-links'
import { selectProgressively } from './markdown-live-select'

/*
 * 标记一直隐藏时的编辑规则：删除只删看得见的字，不留下半个标记；
 * 行首标记用退格取消；加粗、斜体、链接用快捷键或选区菜单。
 */

type Span = { from: number; to: number }
/** 一段行内格式：整体范围和其中看得见的内容。unit 表示文件引用，只能整个删除。 */
type Format = { name: string; from: number; to: number; contentFrom: number; contentTo: number; unit?: boolean }

/** 指向本地文件、文件夹、图片的链接地址。 */
export const isFileReference = (href: string) => {
  const kind = linkRefKind(href.replace(/^<|>$/g, ''))
  return kind !== null && kind !== 'url'
}

const formatNames = new Set(['Emphasis', 'StrongEmphasis', 'Strikethrough', 'InlineCode', 'Link', 'Autolink', 'Escape'])

function formats(state: EditorState, from: number, to: number): Format[] {
  const found: Format[] = []
  syntaxTree(state).iterate({
    from: Math.max(0, from - 1),
    to: Math.min(state.doc.length, to + 1),
    enter: ref => {
      if (!formatNames.has(ref.name)) return
      const node = ref.node
      let contentFrom = node.from, contentTo = node.to
      let unit = false
      if (ref.name === 'Escape') contentFrom += 1
      else {
        const marks = node.getChildren(ref.name === 'InlineCode' ? 'CodeMark' : /Link/.test(ref.name) ? 'LinkMark' : ref.name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark')
        if (marks.length < 2 || (ref.name === 'Link' && !node.getChild('URL'))) return
        contentFrom = marks[0].to
        contentTo = ref.name === 'Link' ? marks[1].from : marks[marks.length - 1].from
        const url = ref.name === 'Link' ? node.getChild('URL') : null
        unit = Boolean(url && isFileReference(state.sliceDoc(url.from, url.to)))
      }
      if (contentTo > contentFrom) found.push({ name: ref.name, from: node.from, to: node.to, contentFrom, contentTo, unit })
    },
  })
  return found
}

function enclosing(state: EditorState, pos: number, name: string) {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === name) return node
  }
  return null
}

const inCode = (state: EditorState, pos: number) => Boolean(enclosing(state, pos, 'FencedCode') || enclosing(state, pos, 'CodeBlock'))

/** 文件开头的 YAML front matter 不按 Markdown 渲染（否则会被当成分隔线和标题）。
 *  内容必须真的像 YAML（至少一行 `键: 值`），否则文首的 `---` 只是普通分隔线。 */
export function frontMatterEnd(state: EditorState) {
  if (!state.doc.sliceString(0, 4).startsWith('---')) return 0
  const head = state.doc.sliceString(0, Math.min(state.doc.length, 20000))
  const match = /^---[ \t]*\r?\n([\s\S]*?)(?:---|\.\.\.)[ \t]*\r?(?:\n|$)/.exec(head)
  return match && /^[ \t]*[^\s#][^:\n]*:/m.test(match[1]) ? match[0].length : 0
}

/** 行所在的闭合代码块里，这一行是开头还是结尾围栏。 */
function fenceLine(state: EditorState, number: number) {
  if (number < 1 || number > state.doc.lines) return null
  const line = state.doc.line(number)
  const block = enclosing(state, line.from + /^[ \t>]*/.exec(line.text)![0].length, 'FencedCode')
  if (!block || block.getChildren('CodeMark').length < 2) return null
  if (state.doc.lineAt(block.from).number === number) return { block, end: false }
  return state.doc.lineAt(block.to).number === number ? { block, end: true } : null
}

const ruleLine = (state: EditorState, number: number) => {
  if (number < 1 || number > state.doc.lines) return false
  const line = state.doc.line(number)
  if (line.from < frontMatterEnd(state)) return false
  return Boolean(enclosing(state, line.from + /^[ \t>]*/.exec(line.text)![0].length, 'HorizontalRule'))
}

/** 隐藏的行首标记（标题、引用、无序列表、任务）占到哪里。 */
const hiddenPrefix = /^(?:[ \t]*>[ \t]?)*(?:[ \t]*(?:#{1,6}[ \t]+|[-+*][ \t]+(?:\[[ xX-]\][ \t]+)?))?/
/** 紧挨着光标、可以用退格取消的最后一层行首标记。 */
const removablePrefix = /(#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?|>[ \t]?)$/
const wholePrefix = /^(?:[ \t]*>[ \t]?)*[ \t]*(?:#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?)?$/

/** 选区删除时保留只选中一半的格式标记；内容全选中时连标记一起删。 */
function cleanDeletion(state: EditorState, from: number, to: number): Span[] {
  const all = formats(state, from, to)
  for (let changed = true; changed;) {
    changed = false
    for (const format of all) {
      // 选区碰到文件引用的任何部分，就把整个引用一起删掉。
      if (format.unit && from < format.to && to > format.from && (from > format.from || to < format.to)) {
        from = Math.min(from, format.from); to = Math.max(to, format.to); changed = true
      }
      if (from <= format.contentFrom && to >= format.contentTo && (from > format.from || to < format.to)
        && from >= format.from && to <= format.to) { from = format.from; to = format.to; changed = true }
    }
  }
  const keep: Span[] = []
  for (const format of all) {
    if (from <= format.from && to >= format.to) continue
    keep.push({ from: format.from, to: format.contentFrom }, { from: format.contentTo, to: format.to })
  }
  const pieces: Span[] = []
  let start = from
  for (const mark of keep.sort((a, b) => a.from - b.from)) {
    if (mark.to <= start || mark.from >= to) continue
    if (mark.from > start) pieces.push({ from: start, to: mark.from })
    start = Math.max(start, mark.to)
  }
  if (start < to) pieces.push({ from: start, to })
  return pieces
}

function remove(view: EditorView, from: number, to: number, anchor = from) {
  view.dispatch({ changes: { from, to }, selection: { anchor }, userEvent: 'delete', scrollIntoView: true })
  return true
}

function deleteSelection(view: EditorView) {
  const { from, to } = view.state.selection.main
  const pieces = cleanDeletion(view.state, from, to)
  if (pieces.length === 1 && pieces[0].from === from && pieces[0].to === to) return false
  view.dispatch({ changes: pieces, selection: { anchor: pieces[0]?.from ?? from }, userEvent: 'delete.selection', scrollIntoView: true })
  return true
}

/** 只在涉及隐藏内容时接管，其余交给默认删除。 */
function deletion(direction: -1 | 1): Command {
  return view => {
    const { state } = view
    const { selection } = state
    if (state.readOnly || selection.ranges.length > 1) return false
    const range = selection.main
    if (!range.empty) return deleteSelection(view)
    const head = range.head
    const line = state.doc.lineAt(head)
    const code = inCode(state, head)
    const fence = fenceLine(state, line.number)

    if (direction < 0) {
      const before = line.text.slice(0, head - line.from)
      const prefix = removablePrefix.exec(before)
      if (!code && prefix && wholePrefix.test(before)) return remove(view, head - prefix[0].length, head)
      if (head === line.from && line.number > 1) {
        const previous = fenceLine(state, line.number - 1)
        // 紧跟代码块的下一行：只把光标移上去，不把文字并进围栏。
        if (previous?.end) { view.dispatch({ selection: { anchor: head - 1 } }); return true }
        if (previous) {
          return fence?.end ? remove(view, previous.block.from, previous.block.to) : true
        }
        if (ruleLine(state, line.number - 1)) return remove(view, state.doc.line(line.number - 1).from, line.from)
      }
      if (fence?.end) { view.dispatch({ selection: { anchor: line.from - 1 } }); return true }
      if (fence && !fence.end) {
        const openMark = fence.block.getChild('CodeMark')
        if (openMark && head <= openMark.to) {
          const emptyFence = !fence.block.getChild('CodeInfo')
            && fence.block.getChildren('CodeText').every(part => !state.sliceDoc(part.from, part.to).trim())
          if (emptyFence) return remove(view, fence.block.from, fence.block.to)
          if (line.number > 1) view.dispatch({ selection: { anchor: line.from - 1 } })
          return true
        }
      }
    } else if (head === line.to && line.number < state.doc.lines) {
      if (fenceLine(state, line.number + 1)) return true
    }
    if (ruleLine(state, line.number)) return remove(view, line.from, line.to)
    if (code) return false

    // 紧挨着或位于文件引用里：整个删除。
    const unit = formats(state, line.from, line.to).find(format => format.unit
      && (direction < 0 ? head > format.from && head <= format.to : head >= format.from && head < format.to))
    if (unit) return remove(view, unit.from, unit.to)

    // 跨过紧挨着的隐藏标记，找到看得见的那个字。
    const all = formats(state, line.from, line.to)
    let pos = head
    for (let moved = true; moved;) {
      moved = false
      for (const format of all) {
        if (direction < 0 && (pos === format.to && format.to > format.contentTo)) { pos = format.contentTo; moved = true }
        else if (direction < 0 && pos === format.contentFrom && format.contentFrom > format.from) { pos = format.from; moved = true }
        else if (direction > 0 && pos === format.from && format.contentFrom > format.from) { pos = format.contentFrom; moved = true }
        else if (direction > 0 && pos === format.contentTo && format.to > format.contentTo) { pos = format.to; moved = true }
      }
    }
    if (direction < 0 ? pos <= line.from : pos >= line.to) return pos !== head
    const next = line.from + findClusterBreak(line.text, pos - line.from, direction > 0)
    let from = Math.min(pos, next), to = Math.max(pos, next)
    let expanded = false
    for (let changed = true; changed;) {
      changed = false
      for (const format of all) {
        if (format.contentFrom === from && format.contentTo === to) { from = format.from; to = format.to; changed = expanded = true }
      }
    }
    if (pos === head && !expanded) return false
    return remove(view, from, to)
  }
}

/** 回车处理：空引用行退出引用；标题/列表正文起始处回车在上方插行并保留原块；行尾先移出闭合格式标记。 */
const enterKey: Command = view => {
  const { state } = view
  const range = state.selection.main
  if (state.readOnly || !range.empty || inCode(state, range.head)) return false
  const line = state.doc.lineAt(range.head)
  if (/^(?:[ \t]*>[ \t]?)+$/.test(line.text) && enclosing(state, line.from + line.text.indexOf('>'), 'Blockquote')) {
    const stripped = line.text.replace(/[ \t]*>[ \t]?$/, '')
    view.dispatch({ changes: { from: line.from, to: line.to, insert: stripped }, selection: { anchor: line.from + stripped.length }, userEvent: 'input', scrollIntoView: true })
    return true
  }
  const heading = /^((?:[ \t]*>[ \t]?)*[ \t]*#{1,6}[ \t]+)(\S.*)$/.exec(line.text)
  if (heading && range.head === line.from + heading[1].length) {
    const quotePrefix = /^((?:[ \t]*>[ \t]?)*)/.exec(line.text)![1]
    const insert = `${quotePrefix}\n`
    view.dispatch({ changes: { from: line.from, insert }, selection: { anchor: range.head + insert.length }, userEvent: 'input', scrollIntoView: true })
    return true
  }
  const listStart = /^((?:[ \t]*>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?)(\S.*)$/.exec(line.text)
  if (listStart && range.head === line.from + listStart[1].length) {
    const emptyPrefix = listStart[1].replace(/\[[xX]\]/, '[ ]')
    const insert = `${emptyPrefix}\n`
    view.dispatch({ changes: { from: line.from, insert }, selection: { anchor: range.head + insert.length }, userEvent: 'input.newlist', scrollIntoView: true })
    return true
  }
  let pos = range.head
  for (let moved = true; moved;) {
    moved = false
    for (const format of formats(state, line.from, line.to)) if (format.contentTo === pos && format.to > pos) { pos = format.to; moved = true }
  }
  if (pos !== range.head) view.dispatch({ selection: { anchor: pos } })
  return false
}

/** 光标落在隐藏的行首标记之前时挪到标记后面；从标记后面向左移则回到上一行末尾。 */
const skipPrefix = EditorState.transactionFilter.of(transaction => {
  if (transaction.docChanged || !transaction.selection || !transaction.isUserEvent('select')) return transaction
  const range = transaction.newSelection.main
  if (!range.empty || transaction.newSelection.ranges.length > 1) return transaction
  const state = transaction.startState
  const line = state.doc.lineAt(range.head)
  const fence = fenceLine(state, line.number)
  const openMark = fence && !fence.end ? fence.block.getChild('CodeMark') : null
  const end = openMark ? openMark.to : inCode(state, line.from) ? line.from : line.from + hiddenPrefix.exec(line.text)![0].length
  if (end === line.from || range.head >= end) return transaction
  const previous = state.selection.main.head
  const anchor = previous === end && line.number > 1 ? line.from - 1 : end
  return [transaction, { selection: EditorSelection.cursor(anchor), sequential: true }]
})

type PendingStyle = { pos: number; marks: string[]; composingFrom?: number }
const togglePendingMark = StateEffect.define<string>()
const setComposingStart = StateEffect.define<number | null>()

/** 无选区按 ⌘B / ⌘I 等快捷键时暂存待输入的格式标记，输入下一个字符时再包裹，避免空行留下孤立星号。 */
const pendingStyles = StateField.define<PendingStyle | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setComposingStart)) {
        if (!value) return null
        return effect.value === null ? { pos: value.pos, marks: value.marks } : { ...value, composingFrom: effect.value }
      }
      if (effect.is(togglePendingMark)) {
        const pos = transaction.state.selection.main.head
        const current = value && value.pos === pos ? value.marks : []
        const marks = current.includes(effect.value)
          ? current.filter(item => item !== effect.value)
          : [...current, effect.value]
        return marks.length ? { pos, marks } : null
      }
    }
    if (!value) return null
    if (value.composingFrom !== undefined) return value
    if (transaction.docChanged) return null
    if (transaction.selection) {
      const main = transaction.state.selection.main
      if (!main.empty || main.head !== value.pos) return null
    }
    return value
  },
})

const nonArrowNodes = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'InlineMath', 'BlockMath', 'URL', 'Autolink', 'HTMLTag', 'HTMLBlock', 'Comment', 'CommentBlock', 'HorizontalRule'])

const arrowReplacements: ReadonlyArray<readonly [suffix: string, symbol: string]> = [
  ['<=>', '⇔'],
  ['≤>', '⇔'],
  ['<->', '↔'],
  ['←>', '↔'],
  ['->', '→'],
  ['<-', '←'],
  ['=>', '⇒'],
  ['!=', '≠'],
  ['>=', '≥'],
  ['<=', '≤'],
]

function inNonArrowContext(state: EditorState, pos: number) {
  if (pos < frontMatterEnd(state)) return true
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (nonArrowNodes.has(node.name)) return true
  }
  return false
}

const smartArrows = EditorState.transactionFilter.of(transaction => {
  if (transaction.startState.readOnly || !transaction.docChanged || !transaction.isUserEvent('input.type')) return transaction
  const selection = transaction.newSelection.main
  if (!selection.empty || transaction.newSelection.ranges.length > 1) return transaction
  let match: { from: number; to: number; insert: string } | null = null
  let count = 0
  transaction.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    count++
    if (count > 1 || fromA !== toA) return
    const text = inserted.toString()
    if (!text || text.includes('\n')) return
    const state = transaction.startState
    if (inNonArrowContext(state, fromA)) return
    const line = state.doc.lineAt(fromA)
    const candidate = state.doc.sliceString(line.from, fromA) + text
    for (const [suffix, arrow] of arrowReplacements) {
      if (!candidate.endsWith(suffix)) continue
      const replaceFrom = fromA - (suffix.length - text.length)
      if (replaceFrom < line.from) continue
      match = { from: replaceFrom, to: toA, insert: arrow }
      return
    }
  })
  if (count !== 1 || !match) return transaction
  const { from, to, insert } = match as { from: number; to: number; insert: string }
  return { changes: { from, to, insert }, selection: EditorSelection.cursor(from + insert.length), userEvent: 'input.type' }
})

/** 在结尾围栏那一行打字时另起一行，避免围栏失效；同时消费待输入的格式状态。 */
const typing = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view
  if (state.readOnly || view.composing) return false
  if (from === to) {
    const line = state.doc.lineAt(from)
    if (fenceLine(state, line.number)?.end) {
      view.dispatch({ changes: { from: line.to, insert: `\n${text}` }, selection: { anchor: line.to + 1 + text.length }, userEvent: 'input.type' })
      return true
    }
    const pending = state.field(pendingStyles, false)
    if (pending && pending.pos === from && text && !text.includes('\n')) {
      const open = pending.marks.join('')
      const close = [...pending.marks].reverse().join('')
      view.dispatch({
        changes: { from, insert: `${open}${text}${close}` },
        selection: { anchor: from + open.length + text.length },
        userEvent: 'input.type',
      })
      return true
    }
    return false
  }
  const pieces = cleanDeletion(state, from, to)
  if (!pieces.length || (pieces.length === 1 && pieces[0].from === from && pieces[0].to === to)) return false
  const at = pieces[0].from
  const changes: ChangeSpec[] = [{ from: at, to: pieces[0].to, insert: text }, ...pieces.slice(1)]
  view.dispatch({ changes, selection: { anchor: at + text.length }, userEvent: 'input.type' })
  return true
})

const imePending = EditorView.domEventHandlers({
  compositionstart: (_event, view) => {
    const pending = view.state.field(pendingStyles, false)
    const head = view.state.selection.main.head
    if (pending && pending.pos === head) view.dispatch({ effects: setComposingStart.of(head) })
  },
  compositionend: (_event, view) => {
    const pending = view.state.field(pendingStyles, false)
    if (!pending || pending.composingFrom === undefined) return
    const start = pending.composingFrom
    queueMicrotask(() => {
      const current = view.state.field(pendingStyles, false)
      if (!current || current.composingFrom === undefined) return
      const end = view.state.selection.main.head
      if (end > start && view.state.doc.lineAt(start).number === view.state.doc.lineAt(end).number) {
        const open = current.marks.join('')
        const close = [...current.marks].reverse().join('')
        view.dispatch({
          changes: [{ from: start, insert: open }, { from: end, insert: close }],
          selection: { anchor: end + open.length },
          effects: setComposingStart.of(null),
          userEvent: 'input.format',
        })
      } else {
        view.dispatch({ effects: setComposingStart.of(null) })
      }
    })
  },
})

type Style = { name: 'StrongEmphasis' | 'Emphasis' | 'Strikethrough' | 'InlineCode'; mark: string }
const styles = {
  bold: { name: 'StrongEmphasis', mark: '**' },
  italic: { name: 'Emphasis', mark: '*' },
  strike: { name: 'Strikethrough', mark: '~~' },
  code: { name: 'InlineCode', mark: '`' },
} satisfies Record<string, Style>

const ASCII_TOKEN = /[A-Za-z0-9_]/

function asciiWordAt(state: EditorState, pos: number): Span | null {
  const line = state.doc.lineAt(pos)
  const offset = pos - line.from
  const before = offset > 0 ? line.text[offset - 1] : ''
  const after = offset < line.text.length ? line.text[offset] : ''
  // 只有光标处于英文/数字词内部时才自动取该词，避免把无空格中文整句一起加粗。
  if (!ASCII_TOKEN.test(before) || !ASCII_TOKEN.test(after)) return null
  let start = offset, end = offset
  while (start > 0 && ASCII_TOKEN.test(line.text[start - 1])) start--
  while (end < line.text.length && ASCII_TOKEN.test(line.text[end])) end++
  return end > start ? { from: line.from + start, to: line.from + end } : null
}

/** 要加格式的范围：选区去掉两端空白；无选区时仅取光标内部英文单词。限单行。 */
function target(state: EditorState): Span | null {
  const range = state.selection.main
  if (range.empty) return asciiWordAt(state, range.head)
  if (state.doc.lineAt(range.from).number !== state.doc.lineAt(range.to).number) return null
  const text = state.sliceDoc(range.from, range.to)
  const from = range.from + text.length - text.trimStart().length
  const to = range.to - (text.length - text.trimEnd().length)
  return to > from ? { from, to } : null
}

function toggle({ name, mark }: Style): Command {
  return view => {
    const { state } = view
    const range = state.selection.main
    if (state.readOnly || inCode(state, range.from)) return true
    if (range.empty) {
      const head = range.head
      const inside = formats(state, head, head).find(format => format.name === name && format.contentFrom <= head && format.contentTo >= head)
      if (inside) {
        if (head === inside.contentTo && inside.to > inside.contentTo) {
          view.dispatch({ selection: { anchor: inside.to } })
        } else {
          const shift = inside.contentFrom - inside.from
          view.dispatch({
            changes: [{ from: inside.from, to: inside.contentFrom }, { from: inside.contentTo, to: inside.to }],
            selection: { anchor: Math.max(inside.from, head - shift) },
            userEvent: 'input.format',
          })
        }
        return true
      }
      const word = asciiWordAt(state, head)
      if (word) {
        view.dispatch({
          changes: [{ from: word.from, insert: mark }, { from: word.to, insert: mark }],
          selection: { anchor: head + mark.length },
          userEvent: 'input.format',
        })
        return true
      }
      view.dispatch({ effects: togglePendingMark.of(mark) })
      return true
    }
    const span = target(state)
    if (!span) return true
    const existing = formats(state, span.from, span.to).find(format => format.name === name && format.from <= span.from && format.to >= span.to)
    if (existing) {
      const shift = existing.contentFrom - existing.from
      view.dispatch({
        changes: [{ from: existing.from, to: existing.contentFrom }, { from: existing.contentTo, to: existing.to }],
        selection: { anchor: Math.max(existing.from, span.from - shift), head: Math.min(existing.contentTo, span.to) - shift },
        userEvent: 'input.format',
      })
    } else {
      view.dispatch({
        changes: [{ from: span.from, insert: mark }, { from: span.to, insert: mark }],
        selection: { anchor: span.from + mark.length, head: span.to + mark.length },
        userEvent: 'input.format',
      })
    }
    return true
  }
}

/** 去掉选区涉及的加粗、斜体、删除线、行内代码和链接标记，保留文字。 */
export const clearFormats: Command = view => {
  const { state } = view
  const { from, to } = state.selection.main
  if (state.readOnly) return true
  const marks = formats(state, from, to)
    .filter(format => !format.unit && format.name !== 'Escape' && format.from < to && format.to > from)
    .flatMap(format => [{ from: format.from, to: format.contentFrom }, { from: format.contentTo, to: format.to }])
  if (marks.length) view.dispatch({ changes: state.changes(marks), userEvent: 'input.format' })
  return true
}

type ParsedLink = Format & { rawLabel: string; label: string; rawUrl: string; url: string; rawTitle: string; id?: string }

const unescapeLinkLabel = (raw: string) => raw.replace(/\\([\\[\]])/g, '$1')
const escapeLinkLabel = (label: string) => label.replace(/[\\[\]]/g, '\\$&')
const isExternalUrl = (url: string) => /^(?:https?:\/\/|mailto:)/i.test(url)

/** 链接显示文字留空时的默认文案：本地文件引用显示解码后的完整文件名（含后缀），网页/锚点保留原地址（解码中文）。 */
export function defaultLinkLabel(url: string) {
  const trimmed = url.trim().replace(/^<|>$/g, '')
  if (!trimmed) return ''
  if (!isFileReference(trimmed)) return decodePercent(trimmed)
  const clean = trimmed.split(/[?#]/, 1)[0].replace(/\/+$/, '')
  const segment = clean.split('/').filter(Boolean).at(-1)
  const name = segment ? decodePercent(segment) : ''
  return name && name !== '.' && name !== '..' ? name : decodePercent(trimmed)
}

function labelPlaceholder(url: string) {
  const trimmed = url.trim()
  if (!trimmed) return '留空则显示完整文件名（含后缀）'
  return isFileReference(trimmed) ? `留空则显示 ${defaultLinkLabel(trimmed)}` : '留空则使用链接地址'
}

const setLinking = StateEffect.define<Span | null>()
/** 正在填写链接地址和显示文字的范围。 */
const linking = StateField.define<Span | null>({
  create: () => null,
  update: (value, transaction) => {
    for (const effect of transaction.effects) if (effect.is(setLinking)) return effect.value
    return transaction.docChanged || transaction.selection ? null : value
  },
})

export const isEditingLink = (state: EditorState) => Boolean(state.field(linking, false))

function linkAt(state: EditorState, span: Span): ParsedLink | null {
  let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = null
  syntaxTree(state).iterate({
    from: Math.max(0, span.from - 1),
    to: Math.min(state.doc.length, span.to + 1),
    enter: ref => {
      if (ref.name !== 'Link' || ref.from > span.from || ref.to < span.to) return
      const marks = ref.node.getChildren('LinkMark')
      if (marks.length < 2 || !ref.node.getChild('URL')) return
      if (marks[1].from <= marks[0].to) return
      if (!node || ref.to - ref.from < node.to - node.from) node = ref.node
    },
  })
  if (!node) return null
  const found = node as ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>
  const marks = found.getChildren('LinkMark')
  const urlNode = found.getChild('URL')
  const titleNode = found.getChild('LinkTitle')
  const contentFrom = marks[0].to, contentTo = marks[1].from
  const rawLabel = state.sliceDoc(contentFrom, contentTo)
  const rawUrl = urlNode ? state.sliceDoc(urlNode.from, urlNode.to) : ''
  const rawTitle = titleNode ? state.sliceDoc(titleNode.from, titleNode.to) : ''
  return {
    name: 'Link',
    from: found.from,
    to: found.to,
    contentFrom,
    contentTo,
    unit: isFileReference(rawUrl),
    rawLabel,
    label: unescapeLinkLabel(rawLabel),
    rawUrl,
    url: rawUrl.replace(/^<|>$/g, ''),
    rawTitle,
    id: rawTitle ? linkId(rawTitle.slice(1, -1)) : undefined,
  }
}

export function openLinkEditor(view: EditorView, span: Span) {
  if (view.state.readOnly) return
  if (span.from < 0 || span.to > view.state.doc.length) return
  const existing = linkAt(view.state, span)
  const next = existing ? { from: existing.from, to: existing.to } : span
  view.dispatch({ effects: [setLinking.of(next), closeHoverTooltips] })
}

const editLink: Command = view => {
  const { state } = view
  if (state.readOnly) return true
  const { head, empty } = state.selection.main
  const span = target(state) ?? (empty ? { from: head, to: head } : null)
  if (span) openLinkEditor(view, span)
  return true
}

function saveLink(view: EditorView, span: Span, nextLabel: string, nextUrl: string) {
  const { state } = view
  const existing = linkAt(state, span)
  const url = nextUrl.trim()
  const from = existing?.from ?? span.from, to = existing?.to ?? span.to
  const labelUnchanged = Boolean(existing && nextLabel === existing.label)
  const trimmedLabel = nextLabel.trim()
  const plainLabel = existing
    ? (labelUnchanged ? existing.label : trimmedLabel || defaultLinkLabel(existing.url))
    : (trimmedLabel || state.sliceDoc(span.from, span.to))
  let insert: string
  if (!url) {
    insert = plainLabel
  } else {
    const label = existing && labelUnchanged
      ? existing.rawLabel
      : escapeLinkLabel(trimmedLabel || defaultLinkLabel(url))
    const address = isFileReference(url)
      ? normalizeLocalDestination(url)
      : (existing && url === existing.url ? existing.rawUrl : (/[\s()]/.test(url) ? `<${url}>` : url))
    // 保留原有 LinkTitle（如 "id:编号"）；把本地文档引用改成网页地址时丢掉旧的文档编号。
    const keepTitle = Boolean(existing?.rawTitle && !(existing.id && isExternalUrl(url)))
    const suffix = keepTitle ? ` ${existing!.rawTitle}` : ''
    insert = `[${label}](${address}${suffix})`
  }
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, effects: setLinking.of(null), userEvent: 'input.format' })
  view.focus()
}

/** 行内公式：选区外加 `$…$`，已经包着就去掉。 */
const toggleMath: Command = view => {
  const { state } = view
  const span = target(state)
  if (state.readOnly || !span || inCode(state, span.from)) return true
  const wrapped = state.sliceDoc(span.from - 1, span.from) === '$' && state.sliceDoc(span.to, span.to + 1) === '$'
  view.dispatch(wrapped
    ? { changes: [{ from: span.from - 1, to: span.from }, { from: span.to, to: span.to + 1 }], selection: { anchor: span.from - 1, head: span.to - 1 }, userEvent: 'input.format' }
    : { changes: [{ from: span.from, insert: '$' }, { from: span.to, insert: '$' }], selection: { anchor: span.from + 1, head: span.to + 1 }, userEvent: 'input.format' })
  return true
}

/** 供右键菜单复用的行内格式命令。 */
export const formatCommands = {
  bold: toggle(styles.bold), italic: toggle(styles.italic), strike: toggle(styles.strike), code: toggle(styles.code), link: editLink, math: toggleMath,
}

function button(label: string, title: string, run: () => void) {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = label
  element.title = title
  element.setAttribute('aria-label', title)
  // 不抢走编辑器焦点和选区。
  element.addEventListener('mousedown', event => event.preventDefault())
  element.addEventListener('click', run)
  return element
}

function linkTooltip(state: EditorState, span: Span): Tooltip {
  return {
    pos: span.from,
    above: true,
    create: view => {
      const existing = linkAt(view.state, span)
      const dom = document.createElement('form')
      dom.className = 'cm-md-toolbar cm-md-link-editor'
      dom.setAttribute('aria-label', existing ? '编辑链接' : '插入链接')

      const fieldRow = (labelText: string, value: string, placeholder: string, ariaLabel: string) => {
        const row = document.createElement('label')
        row.className = 'cm-md-link-field'
        const name = document.createElement('span')
        name.textContent = labelText
        const input = document.createElement('input')
        input.type = 'text'
        input.value = value
        input.placeholder = placeholder
        input.setAttribute('aria-label', ariaLabel)
        row.append(name, input)
        return { row, input }
      }

      const initialLabel = existing ? existing.label : state.sliceDoc(span.from, span.to)
      const initialUrl = existing?.url ?? ''
      const labelField = fieldRow('文字', initialLabel, labelPlaceholder(initialUrl), '显示文字')
      const urlField = fieldRow('地址', initialUrl, '链接地址，留空则取消链接', '链接地址')
      urlField.input.addEventListener('input', () => {
        labelField.input.placeholder = labelPlaceholder(urlField.input.value)
      })
      dom.append(labelField.row, urlField.row)

      if (existing?.id) {
        const meta = document.createElement('div')
        meta.className = 'cm-md-link-meta'
        const name = document.createElement('span')
        name.textContent = '文档编号'
        const code = document.createElement('code')
        code.textContent = existing.id
        code.title = '文档改名或移动后仍可按编号找回'
        meta.append(name, code)
        dom.append(meta)
      }

      const actions = document.createElement('div')
      actions.className = 'cm-md-link-actions'
      const close = () => {
        view.dispatch({ effects: setLinking.of(null) })
        view.focus()
      }
      if (existing) {
        const unlink = button('取消链接', '取消链接', () => saveLink(view, span, labelField.input.value, ''))
        unlink.className = 'cm-md-link-unlink'
        actions.append(unlink)
      }
      const right = document.createElement('div')
      right.className = 'cm-md-link-actions-right'
      const cancel = button('取消', '取消', close)
      const submit = document.createElement('button')
      submit.type = 'submit'
      submit.className = 'cm-md-link-submit'
      submit.textContent = '确定'
      submit.title = '确定'
      submit.setAttribute('aria-label', '确定')
      submit.addEventListener('mousedown', event => event.preventDefault())
      right.append(cancel, submit)
      actions.append(right)
      dom.append(actions)

      dom.addEventListener('submit', event => {
        event.preventDefault()
        saveLink(view, span, labelField.input.value, urlField.input.value)
      })
      dom.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        } else if (event.key === 'Enter' && event.isComposing) {
          event.preventDefault()
        }
      })
      return {
        dom,
        mount: () => {
          if (existing) {
            labelField.input.focus()
            labelField.input.select()
          } else {
            urlField.input.focus()
          }
        },
      }
    },
  }
}

/** 链接显示文字和地址输入框。选中文字后的格式菜单见 markdown-selection-menu。 */
function tooltipField() {
  type Value = { key: string; tooltip: Tooltip } | null
  const build = (state: EditorState, current: Value): Value => {
    const span = state.readOnly ? null : state.field(linking)
    if (!span) return null
    const key = `${span.from}:${span.to}`
    // 同一位置沿用原来的浮层，避免输入框被重建。
    return current?.key === key ? current : { key, tooltip: linkTooltip(state, span) }
  }
  return StateField.define<Value>({
    create: state => build(state, null),
    update: (value, transaction) => build(transaction.state, value),
    provide: field => showTooltip.from(field, value => value?.tooltip ?? null),
  })
}

/** 光标停在空行上时提示可以用 `/`，和 Notion 一样只提示当前这一行。 */
const slashPlaceholder = (focus: StateField<boolean>) => EditorView.decorations.compute([focus, 'selection', 'doc'], state => {
  const range = state.selection.main
  if (state.readOnly || !range.empty || !state.field(focus, false)) return Decoration.none
  const line = state.doc.lineAt(range.head)
  if (line.length || inCode(state, line.from)) return Decoration.none
  return Decoration.set(Decoration.line({ class: 'cm-md-placeholder', attributes: { 'data-placeholder': '输入 / 插入内容，@ 引用文件' } }).range(line.from))
})

export function markdownLiveEditing(focus: StateField<boolean>): Extension {
  return [
    slashPlaceholder(focus),
    linking,
    pendingStyles,
    tooltipField(),
    skipPrefix,
    smartArrows,
    typing,
    imePending,
    Prec.highest(keymap.of([
      { key: 'Backspace', run: deletion(-1) },
      { key: 'Delete', run: deletion(1) },
      { key: 'Enter', run: enterKey },
      { key: 'Mod-b', preventDefault: true, run: toggle(styles.bold) },
      { key: 'Mod-i', preventDefault: true, run: toggle(styles.italic) },
      { key: 'Mod-k', preventDefault: true, run: editLink },
      // Mod 在 macOS 是 ⌘，其他系统是 Ctrl；macOS 的 Ctrl+A 保持到行首。
      { key: 'Mod-a', preventDefault: true, run: selectProgressively },
    ])),
  ]
}

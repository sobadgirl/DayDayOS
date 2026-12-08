import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'

/*
 * 渐进式全选：当前内容 → 整组 → 全文，避免一次选中全文后误删。
 * 整组指整个列表、引用、代码块、表格；段落和标题则是当前章节。
 */

export type Range = { from: number; to: number }
type Node = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>

const headingLevel = (name: string) => Number(/^ATXHeading(\d)$/.exec(name)?.[1] ?? 0)

function trimmed(state: EditorState, from: number, to: number): Range {
  return { from, to: from + state.sliceDoc(from, to).trimEnd().length }
}

/** 从上方最近的标题到下一个同级或更高级标题之前；标题前的内容单独算一段。 */
function section(state: EditorState, pos: number): Range {
  const headings: { from: number; level: number }[] = []
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    const level = headingLevel(node.name)
    if (level) headings.push({ from: node.from, level })
  }
  let index = -1
  while (index + 1 < headings.length && headings[index + 1].from <= pos) index++
  const current = headings[index]
  const next = headings.slice(index + 1).find(heading => !current || heading.level <= current.level)
  return trimmed(state, current?.from ?? 0, next?.from ?? state.doc.length)
}

/** 光标处依次扩大的范围（不含全文）。 */
function levels(state: EditorState, pos: number): Range[] {
  const line = state.doc.lineAt(pos)
  const probe = Math.min(line.to, Math.max(pos, line.from + /^[ \t>]*/.exec(line.text)![0].length))
  const ancestors: Node[] = []
  if (line.text.trim()) {
    for (let node: Node | null = syntaxTree(state).resolveInner(probe, probe === line.to ? -1 : 1); node; node = node.parent) ancestors.push(node)
  }
  const find = (pattern: RegExp) => ancestors.find(node => pattern.test(node.name))
  const outer = (pattern: RegExp) => [...ancestors].reverse().find(node => pattern.test(node.name))

  const code = find(/^(FencedCode|CodeBlock)$/)
  if (code) {
    const text = code.getChildren('CodeText')
    return [...(text.length ? [{ from: text[0].from, to: text[text.length - 1].to }] : []), { from: code.from, to: code.to }]
  }
  const table = find(/^Table$/)
  if (table) return [{ from: state.doc.lineAt(table.from).from, to: table.to }]

  const heading = ancestors.find(node => headingLevel(node.name))
  if (heading) {
    const marks = heading.getChildren('HeaderMark')
    const atx = heading.name.startsWith('ATX')
    let from = heading.from, to = heading.to
    if (atx && marks[0]) from = marks[0].to + /^[ \t]*/.exec(state.sliceDoc(marks[0].to, heading.to))![0].length
    if (atx && marks.length > 1) to = marks[marks.length - 1].from
    if (!atx && marks[0]) to = marks[0].from
    return [trimmed(state, from, to), section(state, heading.from)]
  }

  const item = find(/^ListItem$/)
  const paragraph = item ? item.getChild('Task') ?? item.getChild('Paragraph') : find(/^Paragraph$/)
  const group = outer(/^(BulletList|OrderedList|Blockquote)$/)
  const content: Range[] = []
  if (paragraph) {
    const task = paragraph.name === 'Task' || paragraph.name === 'Paragraph' ? /^\[[ xX-]\][ \t]*/.exec(state.sliceDoc(paragraph.from, paragraph.to)) : null
    content.push({ from: paragraph.from + (task?.[0].length ?? 0), to: paragraph.to })
  }
  return [...content, group ? { from: state.doc.lineAt(group.from).from, to: group.to } : section(state, probe)]
}

/** 比当前选区大的下一级；没有就是全文。和上一级重复的级别自然跳过。 */
export function expandedSelection(state: EditorState): Range {
  const { from, to } = state.selection.main
  const next = levels(state, from).find(range => range.from <= from && range.to >= to && range.to - range.from > to - from)
  return next ?? { from: 0, to: state.doc.length }
}

export const selectProgressively: Command = (view: EditorView) => {
  const { from, to } = expandedSelection(view.state)
  view.dispatch({ selection: { anchor: from, head: to }, userEvent: 'select' })
  return true
}

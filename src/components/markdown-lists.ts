/*
 * Notion 式列表缩进：Tab / Shift+Tab 按 Markdown 要求的列数缩进（子项跟着走），有序列表自动重新编号。
 * 文件里始终是标准 Markdown 的数字序号；字母、罗马数字只是显示效果（见 markdown-live-preview）。
 */
import { syntaxTree } from '@codemirror/language'
import { EditorState, Prec, type ChangeSpec, type Extension, type Text } from '@codemirror/state'
import { keymap, type Command } from '@codemirror/view'

const ITEM = /^( *)(?:(\d{1,9})([.)])|([-*+]))( +|$)/

type Item = { indent: number; number?: string; width: number }

function itemOf(text: string): Item | null {
  const match = ITEM.exec(text)
  if (!match) return null
  const [whole, indent, number, , , space] = match
  // 内容起始列：子级要缩进到这里。标记后没有空格时按一个算。
  return { indent: indent.length, number, width: whole.length - indent.length + (space ? 0 : 1) }
}
const indentOf = (text: string) => /^ */.exec(text)![0].length

function inCode(state: EditorState, pos: number) {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
  }
  return false
}

/** 这一行还属于同一段列表：列表项、缩进的续行，或后面仍接着它们的单个空行。 */
function belongs(doc: Text, number: number): boolean {
  const text = doc.line(number).text
  if (itemOf(text) || /^\s+\S/.test(text)) return true
  if (text.trim()) return false
  const next = number < doc.lines ? doc.line(number + 1).text : ''
  return Boolean(itemOf(next) || /^\s+\S/.test(next))
}

/** 按层级给 [number] 所在的整段列表重新编号。`lines` 是可改写的行文本。 */
function renumber(lines: string[]) {
  const stack: { indent: number; ordered: boolean; next: number }[] = []
  for (let index = 0; index < lines.length; index++) {
    const item = itemOf(lines[index])
    if (!item) continue
    while (stack.length && stack.at(-1)!.indent > item.indent) stack.pop()
    const top = stack.at(-1)
    const ordered = item.number !== undefined
    if (!top || top.indent < item.indent || top.ordered !== ordered) {
      if (top && top.indent === item.indent) stack.pop()
      // 新的一层沿用第一项的起始号。
      stack.push({ indent: item.indent, ordered, next: Number(item.number ?? 0) + 1 })
    } else if (ordered) {
      lines[index] = lines[index].replace(/^( *)\d+/, `$1${top.next}`)
      top.next++
    }
  }
  return lines
}

function listRange(doc: Text, number: number) {
  let first = number, last = number
  while (first > 1 && belongs(doc, first - 1)) first--
  while (last < doc.lines && belongs(doc, last + 1)) last++
  return { first, last }
}
const linesOf = (doc: Text, first: number, last: number) => Array.from({ length: last - first + 1 }, (_, index) => doc.line(first + index).text)

/** 把改过的行写回，只替换内容不同的行。 */
function lineChanges(doc: Text, first: number, next: string[]): ChangeSpec[] {
  return next.flatMap((text, index) => {
    const line = doc.line(first + index)
    return line.text === text ? [] : [{ from: line.from, to: line.to, insert: text }]
  })
}

function shift(direction: 1 | -1): Command {
  return view => {
    const { state } = view
    if (state.readOnly) return false
    const { doc, selection } = state
    const from = doc.lineAt(selection.main.from).number
    const to = doc.lineAt(selection.main.to).number
    const current = itemOf(doc.line(from).text)
    if (!current || inCode(state, doc.line(from).from)) return false
    const { first, last } = listRange(doc, from)
    const lines = linesOf(doc, first, last)
    const start = from - first

    // 目标缩进：缩进到上一个同级项的内容列；反缩进回到父项的缩进。
    let target: number | undefined
    for (let index = start - 1; index >= 0; index--) {
      const item = itemOf(lines[index])
      if (!item) continue
      if (direction > 0) {
        if (item.indent === current.indent) { target = item.indent + item.width; break }
        if (item.indent < current.indent) break
      } else if (item.indent < current.indent) { target = item.indent; break }
    }
    if (direction < 0 && target === undefined && current.indent > 0) target = 0
    // 第一项不能再缩进、顶层不能再反缩进：吃掉按键，不插入空格。
    if (target === undefined) return true
    const delta = target - current.indent

    // 选中的各项连同它们的子项一起移动。
    let end = Math.max(start, to - first)
    while (end + 1 < lines.length && (!lines[end + 1].trim() || indentOf(lines[end + 1]) > current.indent)) end++
    while (end > start && !lines[end].trim()) end--
    const hasChildList = () => {
      for (let index = start - 1; index >= 0; index--) {
        const item = itemOf(lines[index])
        if (item && item.indent < target!) return false
        if (item && item.indent === target) return true
      }
      return false
    }
    const startsNewLevel = direction > 0 && !hasChildList()
    const before = lines[start]
    for (let index = start; index <= end; index++) {
      if (!lines[index].trim()) continue
      lines[index] = ' '.repeat(Math.max(0, indentOf(lines[index]) + delta)) + lines[index].slice(indentOf(lines[index]))
    }
    // 缩进出的新层从 1 开始。
    if (startsNewLevel && current.number !== undefined) lines[start] = lines[start].replace(/^( *)\d+/, '$11')
    renumber(lines)

    const changes = state.changes(lineChanges(doc, first, lines))
    // 光标保持在原来的文字位置上。
    const head = selection.main.head
    const headLine = doc.lineAt(head)
    const index = headLine.number - first
    const column = head - headLine.from
    const oldPrefix = ITEM.exec(index === start ? before : headLine.text)?.[0].length ?? 0
    const newText = lines[index] ?? headLine.text
    const newPrefix = ITEM.exec(newText)?.[0].length ?? 0
    const newFrom = changes.mapPos(headLine.from, -1)
    view.dispatch({
      changes,
      selection: selection.main.empty ? { anchor: newFrom + Math.max(0, Math.min(newText.length, column - oldPrefix + newPrefix)) } : undefined,
      userEvent: direction > 0 ? 'input.indent' : 'delete.dedent',
      scrollIntoView: true,
    })
    return true
  }
}

/** 删除、粘贴、移动或行首回车插入列表项使行数变化后，给碰到的列表补齐序号。 */
const keepNumbered = EditorState.transactionFilter.of(transaction => {
  if (!transaction.docChanged || !['delete', 'input.paste', 'move', 'input.newlist'].some(event => transaction.isUserEvent(event))) return transaction
  const doc = transaction.newDoc
  if (doc.lines === transaction.startState.doc.lines) return transaction
  const changes: ChangeSpec[] = []
  let done = 0
  transaction.changes.iterChangedRanges((_a, _b, from, to) => {
    for (let number = doc.lineAt(from).number; number <= doc.lineAt(to).number; number++) {
      if (number <= done || !belongs(doc, number)) continue
      const range = listRange(doc, number)
      changes.push(...lineChanges(doc, range.first, renumber(linesOf(doc, range.first, range.last))))
      done = range.last
    }
  })
  return changes.length ? [transaction, { changes, sequential: true }] : transaction
})

export const markdownLists: Extension = [
  Prec.high(keymap.of([{ key: 'Tab', run: shift(1), shift: shift(-1) }])),
  keepNumbered,
]
export const indentListItem = shift(1)
export const outdentListItem = shift(-1)

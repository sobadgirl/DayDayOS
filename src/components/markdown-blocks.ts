/*
 * Markdown 逻辑块识别与块级操作（供左侧拖动手柄、块菜单复用）。
 * 对齐 Notion 逻辑：列表项拖动时连同其缩进子项一起移动；代码块、表格、公式块、引用块作为整体移动。
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorState, Text, TransactionSpec } from '@codemirror/state'

export type BlockKind = 'heading' | 'list' | 'code' | 'table' | 'math' | 'quote' | 'hr' | 'paragraph' | 'blank'

export type BlockRange = {
  /** 1-based 起始行号 */
  firstLine: number
  /** 1-based 结束行号（含） */
  lastLine: number
  from: number
  to: number
  kind: BlockKind
  /** 列表项的缩进空格数，非列表块为 0 */
  indent: number
}

const LIST_ITEM = /^( *)(?:(\d{1,9})([.)])|([-*+]))( +|$)/
const FRONTMATTER_OPEN = /^---[ \t]*$/
const FRONTMATTER_CLOSE = /^(?:---|\.\.\.)[ \t]*$/

/** 返回 YAML front matter 结束位置（不含该偏移之后的内容）；没有时返回 0。 */
export function frontMatterRangeEnd(doc: Text): number {
  if (doc.lines < 2 || !FRONTMATTER_OPEN.test(doc.line(1).text)) return 0
  for (let n = 2; n <= doc.lines; n++) {
    if (FRONTMATTER_CLOSE.test(doc.line(n).text)) return doc.line(n).to + 1
  }
  return 0
}

/** 返回 front matter 占用的最后一行（1-based），没有时返回 0。 */
export function frontMatterLastLine(doc: Text): number {
  const end = frontMatterRangeEnd(doc)
  if (end <= 0) return 0
  return doc.lineAt(Math.min(end - 1, doc.length)).number
}

function indentOf(text: string): number {
  return /^ */.exec(text)![0].length
}

function isMultiLineNode(name: string): BlockKind | null {
  if (name === 'FencedCode') return 'code'
  if (name === 'Table') return 'table'
  if (name === 'BlockMath') return 'math'
  if (name === 'Blockquote') return 'quote'
  return null
}

/** 查找包含 pos 的顶层/独立多行语法块（代码块、表格、公式块、引用块）。 */
function findEnclosingBlock(state: EditorState, pos: number): { kind: BlockKind; firstLine: number; lastLine: number } | null {
  let found: { kind: BlockKind; firstLine: number; lastLine: number } | null = null
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    // 如果外面套着 ListItem，优先由列表项的父子层级逻辑接管。
    if (node.name === 'ListItem') return found
    const kind = isMultiLineNode(node.name)
    if (kind) {
      found = {
        kind,
        firstLine: state.doc.lineAt(node.from).number,
        lastLine: state.doc.lineAt(node.to).number,
      }
    }
  }
  return found
}

/** 从指定列表项行向下收集所有缩进子项与续行，返回结束行号。 */
function collectListSubtreeEnd(state: EditorState, startLine: number, parentIndent: number): number {
  const { doc } = state
  let last = startLine
  let n = startLine + 1
  while (n <= doc.lines) {
    const line = doc.line(n)
    const text = line.text
    if (!text.trim()) {
      // 空行只有在后面紧跟更深缩进的子项/续行时才算在子树内。
      let look = n + 1
      while (look <= doc.lines && !doc.line(look).text.trim()) look++
      if (look > doc.lines) break
      const nextText = doc.line(look).text
      const nextItem = LIST_ITEM.exec(nextText)
      const nextIndent = indentOf(nextText)
      if ((nextItem && nextIndent > parentIndent) || (!nextItem && nextIndent > parentIndent)) {
        last = look
        n = look + 1
        continue
      }
      break
    }

    const item = LIST_ITEM.exec(text)
    if (item) {
      if (item[1].length <= parentIndent) break
      last = n
      n++
      continue
    }

    // 非列表项的非空行：只有缩进大于父级，或处于父级缩进下的多行块（如围栏代码）才算附属内容。
    if (indentOf(text) > parentIndent) {
      last = n
      n++
      continue
    }
    break
  }
  return last
}

/** 向上查找包含当前缩进续行的最近列表项行号。 */
function findOwningListLine(doc: Text, lineNumber: number, minLine: number): number | null {
  const curIndent = indentOf(doc.line(lineNumber).text)
  if (curIndent === 0) return null
  for (let n = lineNumber - 1; n > minLine; n--) {
    const text = doc.line(n).text
    if (!text.trim()) continue
    const item = LIST_ITEM.exec(text)
    if (item) return item[1].length < curIndent ? n : null
    if (indentOf(text) < curIndent) return null
  }
  return null
}

/**
 * 解析指定行所属的逻辑块。
 * front matter 返回 null（不可拖动或插入）。
 */
export function resolveBlockAtLine(state: EditorState, lineNumber: number): BlockRange | null {
  const { doc } = state
  if (lineNumber < 1 || lineNumber > doc.lines) return null
  const fmLast = frontMatterLastLine(doc)
  if (lineNumber <= fmLast) return null

  const line = doc.line(lineNumber)
  const text = line.text

  // 1. 独立多行语法块（围栏代码、表格、公式、引用/Callout）
  const enclosing = findEnclosingBlock(state, line.from)
  if (enclosing) {
    const first = Math.max(fmLast + 1, enclosing.firstLine)
    const last = enclosing.lastLine
    return {
      firstLine: first,
      lastLine: last,
      from: doc.line(first).from,
      to: doc.line(last).to,
      kind: enclosing.kind,
      indent: 0,
    }
  }

  // 2. 列表项及其所有缩进子项
  const listMatch = LIST_ITEM.exec(text)
  if (listMatch) {
    const indent = listMatch[1].length
    const last = collectListSubtreeEnd(state, lineNumber, indent)
    return {
      firstLine: lineNumber,
      lastLine: last,
      from: line.from,
      to: doc.line(last).to,
      kind: 'list',
      indent,
    }
  }

  // 3. 列表续行：归属到最近的外层列表项
  if (text.trim()) {
    const owner = findOwningListLine(doc, lineNumber, fmLast)
    if (owner !== null) return resolveBlockAtLine(state, owner)
  }

  // 4. 单行块：标题、分隔线、空行、普通段落
  let kind: BlockKind = 'paragraph'
  if (!text.trim()) kind = 'blank'
  else if (/^#{1,6}[ \t]+/.test(text)) kind = 'heading'
  else if (/^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(text.trim())) kind = 'hr'

  return {
    firstLine: lineNumber,
    lastLine: lineNumber,
    from: line.from,
    to: line.to,
    kind,
    indent: 0,
  }
}

/**
 * 将 `block` 移动到 `targetLine` 的前面或后面，返回可直接 dispatch 的 TransactionSpec。
 * 目标位置与当前位置等价或落在块自身内部时返回 null。
 */
export function moveBlock(
  state: EditorState,
  block: BlockRange,
  targetLine: number,
  position: 'before' | 'after',
): TransactionSpec | null {
  const { doc } = state
  const fmLast = frontMatterLastLine(doc)
  const rawInsertAfter = position === 'before' ? targetLine - 1 : targetLine
  const insertAfter = Math.max(fmLast, Math.min(doc.lines, rawInsertAfter))

  // 目标紧贴当前块前后（或落在块内部），不需要移动。
  if (insertAfter >= block.firstLine - 1 && insertAfter <= block.lastLine) return null

  const rangeFirst = Math.min(block.firstLine, insertAfter + 1)
  const rangeLast = Math.max(block.lastLine, insertAfter)
  const lines: string[] = []
  for (let n = rangeFirst; n <= rangeLast; n++) lines.push(doc.line(n).text)

  const blockOffset = block.firstLine - rangeFirst
  const blockCount = block.lastLine - block.firstLine + 1
  const moving = lines.splice(blockOffset, blockCount)

  const destIndex = insertAfter < block.firstLine
    ? insertAfter - rangeFirst + 1
    : (insertAfter - rangeFirst + 1) - blockCount
  lines.splice(destIndex, 0, ...moving)

  const from = doc.line(rangeFirst).from
  const to = doc.line(rangeLast).to
  const inserted = lines.join('\n')

  // 计算移动后块首行的精确偏移，把光标放到新位置。
  let anchorOffset = 0
  for (let i = 0; i < destIndex; i++) anchorOffset += lines[i].length + 1

  return {
    changes: { from, to, insert: inserted },
    selection: { anchor: from + anchorOffset },
    userEvent: 'move.block',
    scrollIntoView: true,
  }
}

/** 在块下方复制一份相同内容。 */
export function duplicateBlock(state: EditorState, block: BlockRange): TransactionSpec {
  const { doc } = state
  const endLine = doc.line(block.lastLine)
  const content = doc.sliceString(block.from, block.to)
  const insert = `\n${content}`
  return {
    changes: { from: endLine.to, to: endLine.to, insert },
    selection: { anchor: endLine.to + 1 },
    userEvent: 'input.copy',
    scrollIntoView: true,
  }
}

/** 删除整个逻辑块。 */
export function deleteBlock(state: EditorState, block: BlockRange): TransactionSpec {
  const { doc } = state
  if (block.firstLine === 1 && block.lastLine === doc.lines) {
    return { changes: { from: 0, to: doc.length, insert: '' }, selection: { anchor: 0 }, userEvent: 'delete.block' }
  }
  if (block.lastLine < doc.lines) {
    const nextFrom = doc.line(block.lastLine + 1).from
    return { changes: { from: block.from, to: nextFrom, insert: '' }, selection: { anchor: block.from }, userEvent: 'delete.block' }
  }
  const prevTo = doc.line(block.firstLine - 1).to
  return { changes: { from: prevTo, to: block.to, insert: '' }, selection: { anchor: prevTo }, userEvent: 'delete.block' }
}

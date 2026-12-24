/*
 * GFM 表格的源码读写：按单元格定位原文区间，改一个格子只动那一段，其余字节不变。
 * 不用语法树的 TableCell：空单元格没有节点，会让后面的列错位。
 */

/** from/to 是单元格内容（不含两侧空白）在表格文本里的区间；segment 是两条竖线之间的整段。 */
export type TableCell = { from: number; to: number; segmentFrom: number; segmentTo: number; source: string }
export type TableLine = { from: number; to: number; indent: string; leading: boolean; trailing: boolean; cells: TableCell[] }
export type TableAlign = '' | 'left' | 'center' | 'right'
/** rows[0] 是表头；分隔行单独放在 delimiter。 */
export type Table = { rows: TableLine[]; delimiter: TableLine; align: TableAlign[]; columns: number }
export type TextChange = { from: number; to: number; insert: string }

const escaped = (text: string, index: number) => {
  let count = 0
  while (text[index - count - 1] === '\\') count++
  return count % 2 === 1
}

function parseLine(text: string, from: number, to: number): TableLine {
  const line = text.slice(from, to)
  // 行首前缀包括引用的 `>`，改写整行时原样保留。
  const indent = /^(?:[ \t]*>)*[ \t]*/.exec(line)![0]
  const end = from + line.trimEnd().length
  let start = from + indent.length
  const leading = text[start] === '|'
  if (leading) start++
  const pipes: number[] = []
  for (let index = start; index < end; index++) if (text[index] === '|' && !escaped(text, index)) pipes.push(index)
  const trailing = pipes.at(-1) === end - 1
  const bounds = trailing ? pipes : [...pipes, end]
  const cells = bounds.map((segmentTo, index) => {
    const segmentFrom = index ? bounds[index - 1] + 1 : start
    const segment = text.slice(segmentFrom, segmentTo)
    const source = segment.trim()
    const contentFrom = segmentFrom + (source ? segment.indexOf(source) : 0)
    return { from: contentFrom, to: contentFrom + source.length, segmentFrom, segmentTo, source }
  })
  return { from, to, indent, leading, trailing, cells }
}

export function parseTable(text: string): Table | null {
  const lines: TableLine[] = []
  for (let from = 0; from <= text.length;) {
    const newline = text.indexOf('\n', from)
    const end = newline < 0 ? text.length : newline
    const to = text[end - 1] === '\r' ? end - 1 : end
    if (text.slice(from, to).trim()) lines.push(parseLine(text, from, to))
    from = end + 1
  }
  const [header, delimiter, ...body] = lines
  if (!header || !delimiter || !delimiter.cells.every(cell => /^:?-+:?$/.test(cell.source))) return null
  const align = delimiter.cells.map<TableAlign>(({ source }) => source.startsWith(':')
    ? source.endsWith(':') ? 'center' : 'left'
    : source.endsWith(':') ? 'right' : '')
  return { rows: [header, ...body], delimiter, align, columns: header.cells.length }
}

/** 单元格编辑框里的文字：还原 `\|` 与 `<br>` 换行，其他 Markdown 标记原样保留。 */
export const cellEditText = (source: string) => source.replace(/<br\s*\/?>/gi, '\n').replace(/\\\|/g, '|')

/** 写回单元格的源码：换行存为 `<br>`，竖线要转义，结尾的单个反斜杠不能吃掉后面的竖线。 */
export function cellSource(value: string) {
  let source = value.replace(/\r\n?/g, '\n').trim().replace(/\n/g, '<br>')
  source = source.replace(/\|/g, (pipe, index: number, whole: string) => escaped(whole, index) ? pipe : '\\|')
  return escaped(source, source.length) ? `${source}\\` : source
}

const joinLine = (indent: string, cells: string[]) => `${indent}|${cells.map(cell => cell ? ` ${cell} ` : '  ').join('|')}|`
const padded = (line: TableLine, columns: number) => Array.from({ length: Math.max(columns, line.cells.length) }, (_, index) => line.cells[index]?.source ?? '')
const rewrite = (line: TableLine, cells: string[]): TextChange => ({ from: line.from, to: line.to, insert: joinLine(line.indent, cells) })
const newlineOf = (text: string) => text.includes('\r\n') ? '\r\n' : '\n'

/** 把一个单元格改成 value；没有变化时返回 null。行号 0 是表头。 */
export function setCell(table: Table, row: number, column: number, value: string): TextChange | null {
  const line = table.rows[row]
  if (!line) return null
  const source = cellSource(value)
  const cell = line.cells[column]
  if ((cell?.source ?? '') === source) return null
  // 缺格的短行，或清空了没有外侧竖线的首末格：整行补齐竖线，列才不会错位。
  const openSide = !source && ((column === 0 && !line.leading) || (column === line.cells.length - 1 && !line.trailing))
  if (!cell || openSide) {
    const cells = padded(line, Math.max(table.columns, column + 1))
    cells[column] = source
    return rewrite(line, cells)
  }
  if (!cell.source) return { from: cell.segmentFrom, to: cell.segmentTo, insert: ` ${source} ` }
  return { from: cell.from, to: cell.to, insert: source }
}

/** 在第 after 行下面插入空行（0 表示插在分隔行下面）。 */
export function insertRow(text: string, table: Table, after: number): TextChange {
  const anchor = after <= 0 ? table.delimiter : table.rows[Math.min(after, table.rows.length - 1)]
  return { from: anchor.to, to: anchor.to, insert: newlineOf(text) + joinLine(anchor.indent, Array<string>(table.columns).fill('')) }
}

/** 删除正文行；表头不能删。 */
export function deleteRow(table: Table, row: number): TextChange | null {
  const line = table.rows[row]
  if (!row || !line) return null
  const previous = row === 1 ? table.delimiter : table.rows[row - 1]
  return { from: previous.to, to: line.to, insert: '' }
}

export function insertColumn(table: Table, after: number): TextChange[] {
  const add = (line: TableLine, value: string) => {
    const cells = padded(line, table.columns)
    cells.splice(after + 1, 0, value)
    return rewrite(line, cells)
  }
  return [add(table.rows[0], ''), add(table.delimiter, '---'), ...table.rows.slice(1).map(line => add(line, ''))]
}

export function deleteColumn(table: Table, column: number): TextChange[] {
  if (table.columns < 2) return []
  return [table.rows[0], table.delimiter, ...table.rows.slice(1)].map(line => {
    const cells = padded(line, table.columns)
    cells.splice(column, 1)
    return rewrite(line, cells)
  })
}

/*
 * 移动、复制、清空等整表操作：按单元格矩阵重新写出这张表。行首前缀、对齐标记和换行符保持原样。
 * 行号 0 是表头；移到第一行的内容就成为表头。
 */
function rebuild(text: string, table: Table, rows: string[][], delimiter: string[]): TextChange {
  const indent = (index: number) => table.rows[Math.min(index, table.rows.length - 1)].indent
  const lines = [joinLine(indent(0), rows[0]), joinLine(table.delimiter.indent, delimiter), ...rows.slice(1).map((cells, index) => joinLine(indent(index + 1), cells))]
  return { from: 0, to: text.length, insert: lines.join(newlineOf(text)) }
}
const matrix = (table: Table) => table.rows.map(line => padded(line, table.columns))
const delimiterOf = (table: Table) => padded(table.delimiter, table.columns)

/** 对行做任意调整；删到没有行时返回 null。 */
export function editRows(text: string, table: Table, change: (rows: string[][]) => void): TextChange | null {
  const rows = matrix(table)
  change(rows)
  return rows.length ? rebuild(text, table, rows, delimiterOf(table)) : null
}

/** 对每一行的格子做同样的调整（分隔行传入新列时的默认值是 `---`）；删到没有列时返回 null。 */
export function editColumns(text: string, table: Table, change: (cells: string[], blank: string) => void): TextChange | null {
  const rows = matrix(table)
  const delimiter = delimiterOf(table)
  rows.forEach(cells => change(cells, ''))
  change(delimiter, '---')
  return delimiter.length ? rebuild(text, table, rows, delimiter) : null
}

export const moveItem = <T,>(items: T[], from: number, to: number) => { items.splice(to, 0, ...items.splice(from, 1)) }

export type CellRect = { top: number; left: number; bottom: number; right: number }
export const clearCells = (text: string, table: Table, rect: CellRect) => editRows(text, table, rows => {
  for (let row = rect.top; row <= rect.bottom; row++) for (let column = rect.left; column <= rect.right; column++) if (rows[row]) rows[row][column] = ''
})

/* CSV/TSV 读写：记住每个字段原来是否带引号，没改过的内容写回去逐字节一致。 */

export type Cell = { value: string; quoted: boolean }
export type Sheet = { rows: Cell[][]; delimiter: string; trailingNewline: boolean }

export function delimiterOf(path: string, text: string) {
  if (/\.tsv$/i.test(path)) return '\t'
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined)
  return first.split(';').length > first.split(',').length ? ';' : ','
}

export function parseCsv(text: string, delimiter: string): Sheet {
  const rows: Cell[][] = []
  let row: Cell[] = [], index = 0
  while (index < text.length) {
    let value = '', quoted = false
    if (text[index] === '"') {
      quoted = true
      index++
      while (index < text.length) {
        if (text[index] !== '"') value += text[index++]
        else if (text[index + 1] === '"') { value += '"'; index += 2 }
        else { index++; break }
      }
    }
    while (index < text.length && text[index] !== delimiter && text[index] !== '\n') value += text[index++]
    row.push({ value, quoted })
    if (text[index] === delimiter) {
      index++
      // 行尾的分隔符后面还有一个空字段。
      if (index === text.length) row.push({ value: '', quoted: false })
    } else {
      rows.push(row); row = []; index++
    }
  }
  if (row.length) rows.push(row)
  return { rows, delimiter, trailingNewline: text.endsWith('\n') }
}

export function serializeCsv({ rows, delimiter, trailingNewline }: Sheet) {
  const field = ({ value, quoted }: Cell) =>
    quoted || value.includes(delimiter) || /["\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
  return rows.map(row => row.map(field).join(delimiter)).join('\n') + (trailingNewline && rows.length ? '\n' : '')
}

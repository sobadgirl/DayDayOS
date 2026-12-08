/*
 * 只读解析 xlsx：取每个工作表的单元格显示值。按 localName 查找，带不带命名空间前缀都能读。
 * 公式显示文件里缓存的结果；样式只用来认出日期。
 */
import { strFromU8, unzipSync } from 'fflate'

export type Grid = { name: string; rows: string[][]; more: boolean }
export const MAX_ROWS = 2000, MAX_COLUMNS = 100

const elements = (parent: Document | Element, name: string) => Array.from(parent.getElementsByTagNameNS('*', name))
const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

function columnOf(reference: string) {
  let column = 0
  for (const char of /^[A-Z]+/.exec(reference)?.[0] ?? '') column = column * 26 + char.charCodeAt(0) - 64
  return column - 1
}

/** Excel 的日期是自 1899-12-30 起的天数。 */
function dateText(serial: number) {
  const iso = new Date(Math.round((serial - 25569) * 86400000)).toISOString()
  const time = iso.slice(11, 19)
  return serial < 1 ? time : time === '00:00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`
}

export function readXlsx(bytes: ArrayBuffer): Grid[] {
  const files = unzipSync(new Uint8Array(bytes), { filter: file => /^xl\/.*\.(xml|rels)$/.test(file.name) })
  const xml = (path: string) => files[path] ? new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml') : null
  const workbook = xml('xl/workbook.xml')
  if (!workbook) throw new Error('不是 xlsx 文件')
  const targets = new Map(elements(xml('xl/_rels/workbook.xml.rels') ?? workbook, 'Relationship').map(item => [item.getAttribute('Id'), item.getAttribute('Target') ?? '']))
  const shared = xml('xl/sharedStrings.xml')
  // 拼音注音（rPh）不算正文。
  const textOf = (element: Element) => elements(element, 't').filter(run => run.parentElement?.localName !== 'rPh').map(run => run.textContent).join('')
  const strings = shared ? elements(shared, 'si').map(textOf) : []
  const styles = xml('xl/styles.xml')
  const custom = new Map(styles ? elements(styles, 'numFmt').map(item => [Number(item.getAttribute('numFmtId')), item.getAttribute('formatCode') ?? '']) : [])
  const formats = styles ? elements(elements(styles, 'cellXfs')[0] ?? styles.documentElement, 'xf').map(item => Number(item.getAttribute('numFmtId'))) : []
  const isDate = (style: number) => {
    const id = formats[style]
    return BUILTIN_DATES.has(id) || /[ymdhs]/i.test((custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))
  }

  return elements(workbook, 'sheet').map(sheet => {
    const id = sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    const target = targets.get(id) ?? ''
    const data = xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
    const rows: string[][] = []
    let more = false
    for (const [position, row] of (data ? elements(data, 'row') : []).entries()) {
      const index = Number(row.getAttribute('r') ?? position + 1) - 1
      if (index >= MAX_ROWS) { more = true; break }
      const cells: string[] = []
      for (const [order, cell] of elements(row, 'c').entries()) {
        const column = cell.getAttribute('r') ? columnOf(cell.getAttribute('r')!) : order
        if (column >= MAX_COLUMNS) { more = true; continue }
        const type = cell.getAttribute('t')
        const value = elements(cell, 'v')[0]?.textContent ?? ''
        cells[column] = type === 's' ? strings[Number(value)] ?? ''
          : type === 'inlineStr' ? textOf(cell)
            : type === 'b' ? value === '1' ? 'TRUE' : 'FALSE'
              : !type && value && isDate(Number(cell.getAttribute('s') ?? 0)) ? dateText(Number(value))
                : value
      }
      rows[index] = cells
    }
    const width = rows.reduce((most, row) => Math.max(most, row?.length ?? 0), 0)
    return { name: sheet.getAttribute('name') ?? '', more, rows: Array.from(rows, row => Array.from({ length: width }, (_, column) => row?.[column] ?? '')) }
  })
}

/* CSV 导出与导入（对应 Notion 的 Export / Merge with CSV）。纯文本换算，不碰网络。 */
import { parseRef, refName } from './refs'
import { isComputed, type FieldType } from './schema'

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const source = text.replace(/^﻿/, '')
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (quoted) {
      if (char !== '"') cell += char
      else if (source[index + 1] === '"') { cell += '"'; index++ }
      else quoted = false
    } else if (char === '"' && !cell) quoted = true
    else if (char === ',') { row.push(cell); cell = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += char
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(item => item.some(value => value.trim()))
}

const named = (value: string) => {
  const ref = parseRef(value)
  return !ref ? value : ref.kind === 'wiki' ? ref.label ?? ref.path : refName(ref, null)
}
const plain = (value: unknown): string => value === undefined || value === null ? ''
  : Array.isArray(value) ? value.map(plain).join(', ')
    : typeof value === 'string' ? named(value)
      : String(value)

// 以 = 或 @ 开头的文字在表格软件里会被当成公式执行，前面加单引号；导入时再去掉。
const escapeCell = (value: string) => {
  const safe = /^[=@]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(header: string[], rows: unknown[][]) {
  return `﻿${[header, ...rows.map(row => row.map(plain))].map(row => row.map(escapeCell).join(',')).join('\r\n')}\r\n`
}

const pad = (value: string) => value.padStart(2, '0')
function dateText(value: string, time: boolean) {
  const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T\s]+(\d{1,2}):(\d{2}))?/.exec(value)
  if (!match) return value
  const [, year, month, day, hour, minute] = match
  return `${year}-${pad(month)}-${pad(day)}${time && hour !== undefined ? `T${pad(hour)}:${minute}` : ''}`
}

/** 一个单元格换成要写进笔记的值；返回 undefined 表示不写。 */
export function cellValue(kind: FieldType, input: string): unknown {
  const text = input.trim().replace(/^'(?=[=@])/, '')
  if (!text || isComputed(kind) || kind === 'id' || kind === 'button') return undefined
  const list = () => text.split(/[,，]/).map(item => item.trim()).filter(Boolean)
  switch (kind) {
    case 'number': {
      const number = Number(text.replace(/[¥$€£,\s]|HK|JP|%$/g, ''))
      return Number.isFinite(number) ? number : text
    }
    case 'checkbox': return /^(true|yes|是|1|x|✓|✔|✅|已勾选)$/i.test(text)
    case 'multi_select': case 'person': return list()
    case 'relation': return list().map(item => item.startsWith('[[') ? item : `[[${item}]]`)
    case 'date': return dateText(text, false)
    case 'datetime': return dateText(text, true)
    default: return text
  }
}

export const TITLE_HEADERS = ['名称', 'name', 'title', '标题']
export const safeTitle = (value: string) => value.replace(/[\\/:*?"<>|#^[\]\r\n]+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80)

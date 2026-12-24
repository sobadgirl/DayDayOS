/* 值的判断、比较和显示。 */
import { displayDate, rangeHasTime } from './dates'
import { FormulaError, type FormulaValue, type PageRef } from './types'

export type Title = (page: PageRef) => string

export const isPage = (value: FormulaValue): value is PageRef =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && value.kind === 'page'

/** 宿主返回的东西是不是公式认识的值（挡住函数等意外对象）。 */
export function isValue(value: unknown): value is FormulaValue {
  if (value === null || ['number', 'string', 'boolean'].includes(typeof value)) return true
  if (Array.isArray(value)) return value.every(isValue)
  return typeof value === 'object' && ['page', 'date', 'range'].includes((value as { kind?: string }).kind ?? '')
}

export function typeName(value: FormulaValue) {
  if (value === null) return '空值'
  if (Array.isArray(value)) return '列表'
  if (typeof value === 'object') return value.kind === 'page' ? '页面' : value.kind === 'date' ? '日期' : '日期范围'
  return typeof value === 'number' ? '数字' : typeof value === 'string' ? '文本' : '布尔值'
}

/** 同 Notion 的 empty()：空、""、0、false、[] 都算空。 */
export const isEmpty = (value: FormulaValue) =>
  value === null || value === '' || value === 0 || value === false || Number.isNaN(value) || (Array.isArray(value) && !value.length)

/** 条件判断：非空即为真。 */
export const truthy = (value: FormulaValue) => !isEmpty(value)

/** 日期和日期范围的起止时间；其他值返回 undefined。 */
function span(value: FormulaValue): [number, number] | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  if (value.kind === 'date') return [value.at.getTime(), value.at.getTime()]
  return value.kind === 'range' ? [value.start.getTime(), value.end.getTime()] : undefined
}

export function equals(a: FormulaValue, b: FormulaValue): boolean {
  if (a === null || b === null) {
    const other = a ?? b
    return other === null || other === '' || (Array.isArray(other) && !other.length)
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => equals(item, b[i]))
  }
  if (typeof a !== 'object' || typeof b !== 'object') return a === b
  if (isPage(a) || isPage(b)) return isPage(a) && isPage(b) && a.path === b.path
  const x = span(a)!
  const y = span(b)!
  return x[0] === y[0] && x[1] === y[1]
}

/** 大小比较：任一方为空返回 null；类型对不上时报错。 */
export function compare(a: FormulaValue, b: FormulaValue): number | null {
  if (a === null || b === null) return null
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'zh')
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  const x = span(a)
  const y = span(b)
  if (x && y) return x[0] - y[0]
  throw new FormulaError(`不能比较${typeName(a)}和${typeName(b)}的大小`)
}

const rank = (value: FormulaValue) => value === null ? 9
  : Array.isArray(value) ? 5
    : typeof value === 'object' ? (value.kind === 'page' ? 4 : 3)
      : typeof value === 'number' ? 0 : typeof value === 'boolean' ? 1 : 2

/** sort() 用的全序：先按类型分组，空值排最后。 */
export function sortCompare(a: FormulaValue, b: FormulaValue, title: Title): number {
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (rank(a) === 4 || rank(a) === 5) return formatFormulaValue(a, title).localeCompare(formatFormulaValue(b, title), 'zh')
  return compare(a, b) ?? 0
}

function numberText(value: number) {
  if (Number.isNaN(value)) return ''
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '-∞'
  // 去掉 0.1 + 0.2 这类浮点尾数。
  return String(Number.isInteger(value) ? value : Number(value.toPrecision(15)))
}

export function formatFormulaValue(value: FormulaValue, title: Title): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number') return numberText(value)
  if (typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(item => formatFormulaValue(item, title)).join(', ')
  if (value.kind === 'page') return title(value)
  if (value.kind === 'date') return displayDate(value.at, value.hasTime)
  const time = rangeHasTime(value)
  return `${displayDate(value.start, time)} → ${displayDate(value.end, time)}`
}

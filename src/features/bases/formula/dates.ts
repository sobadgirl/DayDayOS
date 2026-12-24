/* 日期运算，全部按本地时间。月份加减超出月末时取月末（同 Moment.js）。 */
import { FormulaError, type DateRange, type DateValue } from './types'

const UNITS = ['years', 'quarters', 'months', 'weeks', 'days', 'hours', 'minutes'] as const
export type Unit = typeof UNITS[number]

export function toUnit(value: unknown): Unit {
  const unit = UNITS.find(item => item === value || item === `${value}s`)
  if (!unit) throw new FormulaError(`时间单位只能是 ${UNITS.map(item => `"${item}"`).join('、')}`)
  return unit
}

export function validDate(date: Date) {
  if (Number.isNaN(date.getTime())) throw new FormulaError('日期超出可表示的范围')
  return date
}

export const startOfDay = (at: Date) => { const date = new Date(at); date.setHours(0, 0, 0, 0); return date }
const isMidnight = (at: Date) => at.getTime() === startOfDay(at).getTime()
/** DateRange 不记录是否带时间：两端都是零点就按纯日期处理。 */
export const rangeHasTime = (range: DateRange) => !isMidnight(range.start) || !isMidnight(range.end)

function addMonths(at: Date, months: number) {
  const date = new Date(at)
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  const last = new Date(date)
  last.setMonth(last.getMonth() + 1, 0)
  date.setDate(Math.min(at.getDate(), last.getDate()))
  return date
}

export function addToDate(at: Date, amount: number, unit: Unit): Date {
  if (unit === 'hours' || unit === 'minutes') return validDate(new Date(at.getTime() + amount * (unit === 'hours' ? 3_600_000 : 60_000)))
  const count = Math.round(amount)
  if (unit === 'years') return validDate(addMonths(at, count * 12))
  if (unit === 'quarters') return validDate(addMonths(at, count * 3))
  if (unit === 'months') return validDate(addMonths(at, count))
  const date = new Date(at)
  date.setDate(date.getDate() + count * (unit === 'weeks' ? 7 : 1))
  return validDate(date)
}

/** a 减 b 的整月数（向零取整）。 */
function wholeMonths(a: Date, b: Date): number {
  if (a < b) return -wholeMonths(b, a)
  const months = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth()
  return addMonths(b, months) > a ? months - 1 : months
}

/** 墙上时间的毫秒数，算天数时不受夏令时影响。 */
const wall = (at: Date) => at.getTime() - at.getTimezoneOffset() * 60_000

/** a 减 b，按单位向零取整。 */
export function diffDates(a: Date, b: Date, unit: Unit): number {
  const value = unit === 'years' ? wholeMonths(a, b) / 12
    : unit === 'quarters' ? wholeMonths(a, b) / 3
      : unit === 'months' ? wholeMonths(a, b)
        : unit === 'weeks' ? (wall(a) - wall(b)) / 604_800_000
          : unit === 'days' ? (wall(a) - wall(b)) / 86_400_000
            : (a.getTime() - b.getTime()) / (unit === 'hours' ? 3_600_000 : 60_000)
  return Math.trunc(value) || 0
}

export function isoWeek(at: Date) {
  const day = new Date(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()))
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7))
  return Math.ceil(((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7)
}

/** 周一为 1，周日为 7。 */
export const weekday = (at: Date) => at.getDay() || 7

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

export const displayDate = (at: Date, hasTime: boolean) =>
  `${at.getFullYear()}年${at.getMonth() + 1}月${at.getDate()}日${hasTime ? ` ${pad(at.getHours())}:${pad(at.getMinutes())}` : ''}`

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ordinal = (value: number) => `${value}${value % 100 >= 11 && value % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][value % 10] ?? 'th'}`

const TOKENS = new Map<string, (at: Date) => string | number>([
  ['YYYY', at => pad(at.getFullYear(), 4)], ['YY', at => pad(at.getFullYear() % 100)],
  ['MMMM', at => MONTHS[at.getMonth()]], ['MMM', at => MONTHS[at.getMonth()].slice(0, 3)],
  ['MM', at => pad(at.getMonth() + 1)], ['M', at => at.getMonth() + 1],
  ['DD', at => pad(at.getDate())], ['Do', at => ordinal(at.getDate())], ['D', at => at.getDate()],
  ['dddd', at => WEEKDAYS[at.getDay()]], ['ddd', at => WEEKDAYS[at.getDay()].slice(0, 3)],
  ['HH', at => pad(at.getHours())], ['H', at => at.getHours()],
  ['hh', at => pad(at.getHours() % 12 || 12)], ['h', at => at.getHours() % 12 || 12],
  ['mm', at => pad(at.getMinutes())], ['m', at => at.getMinutes()],
  ['ss', at => pad(at.getSeconds())], ['s', at => at.getSeconds()],
  ['A', at => at.getHours() < 12 ? 'AM' : 'PM'], ['a', at => at.getHours() < 12 ? 'am' : 'pm'],
])

/** Moment 风格的格式串；方括号里的内容原样输出。 */
export const formatTokens = (at: Date, pattern: string) => pattern.replace(
  /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|Do|D|dddd|ddd|HH|H|hh|h|mm|m|ss|s|A|a/g,
  (token, literal: string | undefined) => literal ?? String(TOKENS.get(token)!(at)))

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i

/** 解析 ISO 8601。没写时区按本地时间。 */
export function parseIso(text: string): DateValue {
  const fail = () => new FormulaError(`无法识别的日期“${text}”，请用 2026-01-31 或 2026-01-31T09:30 这样的写法`)
  const match = ISO.exec(text.trim())
  if (!match) throw fail()
  const [year, month, day, hour, minute, second, fraction] = match.slice(1, 8).map((part, i) => Number(i === 6 ? (part ?? '').padEnd(3, '0') : part ?? 0))
  const zone = match[8]
  const at = new Date(2000, 0, 1)
  at.setFullYear(year, month - 1, day)
  if (at.getMonth() !== month - 1 || at.getDate() !== day || hour > 23 || minute > 59 || second > 59) throw fail()
  at.setHours(hour, minute, second, fraction)
  if (!zone) return { kind: 'date', at, hasTime: match[4] !== undefined }
  const digits = zone.slice(1).replace(':', '')
  const offset = zone.toUpperCase() === 'Z' ? 0 : (zone[0] === '-' ? -1 : 1) * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || 0))
  const utc = new Date(0)
  utc.setUTCFullYear(year, month - 1, day)
  utc.setUTCHours(hour, minute - offset, second, fraction)
  return { kind: 'date', at: utc, hasTime: true }
}

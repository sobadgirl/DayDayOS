/* 日期统一按本地时间的“天”处理；写回时保留原值里的时间部分。 */
const pad = (number: number) => String(number).padStart(2, '0')

export const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
export const dayOf = (ms: number) => { const date = new Date(ms); return new Date(date.getFullYear(), date.getMonth(), date.getDate()) }
export const parseDay = (key: string) => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day) }
export const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
/** 夏令时下两天之间不一定是 24 小时，取整。 */
export const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000)
export const startOfWeek = (date: Date) => addDays(date, -((date.getDay() + 6) % 7))

export function formatDate(ms: number, time: boolean) {
  const date = new Date(ms)
  const day = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
  return time ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}` : day
}

/** 把属性原值平移若干天：`2026-12-05T10:00` 只改日期部分。 */
export function shiftRaw(raw: unknown, days: number) {
  const match = typeof raw === 'string' ? /^(\d{4}-\d{2}-\d{2})(.*)$/s.exec(raw) : null
  return match ? `${dayKey(addDays(parseDay(match[1]), days))}${match[2]}` : undefined
}

/** 换成指定日期，保留原值的时间部分。 */
export const withDay = (raw: unknown, day: Date) => `${dayKey(day)}${typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}[T ]/.test(raw) ? raw.slice(10) : ''}`

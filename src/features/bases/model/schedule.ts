/* 日历和甘特图共用：从 start/end 属性取每条记录的起止日期，以及改日期要写什么。 */
import type { BaseView, RowScope } from '@type32/obsidian-bases-parser'
import type { Changes } from '../data/notes'
import type { Vault } from '../data/vault'
import { addDays, dayOf, shiftRaw, withDay } from './dates'
import { bare, isNoteProperty, type Catalog } from './properties'
import { isComputed } from './schema'

export type Fields = { start?: string; end?: string }
export type Event = { row: RowScope; start: Date; end: Date; startMs?: number; startTime?: string }

const pad = (value: number) => String(value).padStart(2, '0')

/** 视图里指定的日期属性；没指定时取第一个日期类型的属性。 */
export function dateFields(view: BaseView, catalog: Catalog): Fields {
  const start = typeof view.start === 'string' ? view.start : catalog.keys.find(key => ['date', 'datetime'].includes(catalog.kind(key)))
  return { start, end: typeof view.end === 'string' ? view.end : undefined }
}

function dateOf(row: RowScope, property: string | undefined) {
  if (!property) return undefined
  const value = row.property(property)
  return value.type === 'Date' ? dayOf(value.ms) : undefined
}

export function schedule(rows: RowScope[], fields: Fields) {
  const events: Event[] = [], undated: RowScope[] = []
  for (const row of rows) {
    const startValue = fields.start ? row.property(fields.start) : undefined
    if (!startValue || startValue.type !== 'Date') { undated.push(row); continue }
    const start = dayOf(startValue.ms)
    const end = dateOf(row, fields.end)
    let startMs: number | undefined
    let startTime: string | undefined
    if (startValue.time) {
      startMs = startValue.ms
      const date = new Date(startValue.ms)
      startTime = `${pad(date.getHours())}:${pad(date.getMinutes())}`
    }
    events.push({ row, start, end: end && end > start ? end : start, startMs, startTime })
  }
  events.sort((a, b) =>
    a.start.getTime() - b.start.getTime()
    || (a.startMs !== undefined && b.startMs !== undefined
      ? a.startMs - b.startMs
      : a.startMs !== undefined ? 1 : b.startMs !== undefined ? -1 : 0)
    || a.row.path.localeCompare(b.row.path),
  )
  return { events, undated }
}

// 公式、创建时间这类算出来的日期只能看，不能拖动改写。
const movableDate = (property: string, catalog: Catalog) => isNoteProperty(property) && !isComputed(catalog.kind(property))
export const canReschedule = (fields: Fields, catalog: Catalog) => Boolean(fields.start && movableDate(fields.start, catalog) && (!fields.end || movableDate(fields.end, catalog)))

/** `startDays` / `endDays` 分别是起、止日期平移的天数。 */
export function reschedule(vault: Vault, event: Event, fields: Fields, startDays: number, endDays: number): Changes {
  const values = vault.file(event.row.path)?.values ?? {}
  const changes: Changes = {}
  const startKey = bare(fields.start!)
  if (startDays) changes[startKey] = shiftRaw(values[startKey], startDays) ?? withDay(undefined, addDays(event.start, startDays))
  if (fields.end) {
    const endKey = bare(fields.end)
    if (endDays) {
      const next = addDays(event.end, endDays), start = addDays(event.start, startDays)
      changes[endKey] = withDay(values[endKey], next < start ? start : next)
    }
  }
  return changes
}

/* 日历和甘特图共用：从 start/end 属性取每条记录的起止日期，以及改日期要写什么。 */
import type { BaseView, RowScope } from '@type32/obsidian-bases-parser'
import type { Changes } from '../data/notes'
import type { Vault } from '../data/vault'
import { addDays, dayOf, shiftRaw, withDay } from './dates'
import { bare, isNoteProperty, type Catalog } from './properties'

export type Fields = { start?: string; end?: string }
export type Event = { row: RowScope; start: Date; end: Date }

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
    const start = dateOf(row, fields.start)
    if (!start) { undated.push(row); continue }
    const end = dateOf(row, fields.end)
    events.push({ row, start, end: end && end > start ? end : start })
  }
  events.sort((a, b) => a.start.getTime() - b.start.getTime() || a.row.path.localeCompare(b.row.path))
  return { events, undated }
}

export const canReschedule = (fields: Fields) => Boolean(fields.start && isNoteProperty(fields.start) && (!fields.end || isNoteProperty(fields.end)))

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

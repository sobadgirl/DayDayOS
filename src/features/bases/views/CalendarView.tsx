/* 月历。跨天记录画成横条；拖到另一天整体平移，某天的 + 新建带日期的记录。 */
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { DragGhost } from '../components/DragGhost'
import { useDrag } from '../components/useDrag'
import { noteName, toneOf } from '../components/ValueView'
import { addDays, dayKey, daysBetween, parseDay, startOfWeek } from '../model/dates'
import { bare } from '../model/properties'
import { canReschedule, dateFields, reschedule, schedule, type Event } from '../model/schedule'
import { useBase } from '../session'
import { DateFieldHint } from './DateFieldHint'
import '../styles/schedule.css'

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

type Segment = { event: Event; column: number; span: number; lane: number; before: boolean; after: boolean }

/** 把一周内的记录排进互不重叠的行。 */
function layoutWeek(events: Event[], first: Date): Segment[] {
  const last = addDays(first, 6)
  const lanes: number[] = []
  return events.filter(event => event.start <= last && event.end >= first).map(event => {
    const column = Math.max(0, daysBetween(first, event.start))
    const end = Math.min(6, daysBetween(first, event.end))
    let lane = lanes.findIndex(used => used < column)
    if (lane < 0) lane = lanes.length
    lanes[lane] = end
    return { event, column, span: end - column + 1, lane, before: event.start < first, after: event.end > last }
  })
}

export function CalendarView() {
  const { view, result, vault, catalog, editable, update, create, openRecord } = useBase()
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  // `grabbed` 是抓起时所在的日期；无日期的记录没有它。
  const { drag, start: startDrag, swallowClick } = useDrag<{ path: string; grabbed?: string }>((item, target) => drop(item, parseDay(target)))
  const over = drag?.over
  const fields = dateFields(view, catalog)
  const { events, undated } = schedule(result.rows, fields)
  if (!fields.start) return <DateFieldHint />
  const writable = editable && canReschedule(fields)
  const first = startOfWeek(month)
  const weeks = Math.ceil(daysBetween(first, new Date(month.getFullYear(), month.getMonth() + 1, 1)) / 7)
  const today = dayKey(new Date())

  const drop = ({ path, grabbed }: { path: string; grabbed?: string }, day: Date) => {
    const event = events.find(item => item.row.path === path)
    if (!event) void update(path, { [bare(fields.start!)]: dayKey(day) })
    else if (grabbed) {
      const delta = daysBetween(parseDay(grabbed), day)
      if (delta) void update(path, reschedule(vault, event, fields, delta, delta))
    }
  }

  return <div className="base-calendar" onClickCapture={swallowClick}>
    <div className="base-schedule-bar">
      <strong>{month.getFullYear()}年{month.getMonth() + 1}月</strong>
      <button type="button" className="base-icon-button" aria-label="上个月" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={15} /></button>
      <button type="button" className="base-quiet" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>今天</button>
      <button type="button" className="base-icon-button" aria-label="下个月" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={15} /></button>
    </div>
    <div className="base-weekdays">{WEEKDAYS.map(day => <span key={day}>{day}</span>)}</div>
    {Array.from({ length: weeks }, (_, week) => {
      const start = addDays(first, week * 7)
      const segments = layoutWeek(events, start)
      const lanes = Math.max(2, ...segments.map(segment => segment.lane + 1))
      return <div className="base-week" key={dayKey(start)} style={{ gridTemplateRows: `26px repeat(${lanes}, 24px) 6px` }}>
        {Array.from({ length: 7 }, (_, column) => {
          const day = addDays(start, column), key = dayKey(day)
          return <div key={key} className="base-day" style={{ gridColumn: column + 1 }} data-drop={writable ? key : undefined} data-outside={day.getMonth() !== month.getMonth() || undefined} data-today={key === today || undefined} data-over={over === key || undefined}>
            <span>{day.getDate()}</span>
            {writable && <button type="button" aria-label={`在 ${key} 新建`} onClick={() => void create({ [bare(fields.start!)]: key })}><Plus size={13} /></button>}
          </div>
        })}
        {segments.map(segment => {
          const name = noteName(segment.event.row.path)
          return <button type="button" key={segment.event.row.path} className={`base-event${writable ? ' base-draggable' : ''}`} data-tone={toneOf(name)} data-before={segment.before || undefined} data-after={segment.after || undefined}
            style={{ gridColumn: `${segment.column + 1} / span ${segment.span}`, gridRow: segment.lane + 2 }}
            title={name}
            onPointerDown={writable ? down => {
              // 记住抓的是横条的第几天，放下时按同样的偏移平移。
              const box = down.currentTarget.getBoundingClientRect()
              const offset = box.width ? Math.floor((down.clientX - box.left) / (box.width / segment.span)) : 0
              startDrag({ path: segment.event.row.path, grabbed: dayKey(addDays(start, segment.column + Math.max(0, Math.min(segment.span - 1, offset)))) }, name)(down)
            } : undefined}
            onClick={() => openRecord(segment.event.row.path)}>{name}</button>
        })}
      </div>
    })}
    {undated.length > 0 && <div className="base-undated"><span>无日期（{undated.length}）{writable ? '，拖到日历上排期' : ''}</span>
      {undated.slice(0, 50).map(row => <button type="button" key={row.path} className={writable ? 'base-draggable' : undefined}
        onPointerDown={writable ? startDrag({ path: row.path }, noteName(row.path)) : undefined} onClick={() => openRecord(row.path)}>{noteName(row.path)}</button>)}
    </div>}
    {drag && <DragGhost x={drag.x} y={drag.y} label={drag.label} />}
  </div>
}

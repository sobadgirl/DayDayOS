/* 甘特图。左侧名称、右侧时间轴；拖动条整体平移，拖两端改开始或结束。暂不支持依赖连线。 */
import { Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { RecordTitle } from '../components/PropertyCell'
import { toneOf } from '../components/ValueView'
import { addDays, dayKey, daysBetween, formatDate } from '../model/dates'
import { setOptions } from '../model/config'
import { bare } from '../model/properties'
import { linkedRecords, shiftModeOf, shiftSuccessors } from '../model/relations'
import { canReschedule, dateFields, reschedule, schedule, type Event, type Fields } from '../model/schedule'
import { useBase } from '../session'
import { DateFieldHint } from './DateFieldHint'
import { useRowLimit } from './useRowLimit'
import '../styles/schedule.css'

type Scale = 'day' | 'week' | 'month' | 'quarter' | 'year'
const DAY_WIDTH: Record<Scale, number> = { day: 36, week: 16, month: 5, quarter: 2, year: 0.8 }
const SCALE_LABELS: Record<Scale, string> = { day: '日', week: '周', month: '月', quarter: '季', year: '年' }
/** 时间轴右端留白的天数。 */
const PADDING: Record<Scale, number> = { day: 45, week: 45, month: 180, quarter: 400, year: 1100 }
const tickLabel = (date: Date, scale: Scale, index: number) => scale === 'year' ? `${date.getFullYear()}`
  : scale === 'quarter' ? `${date.getFullYear()} Q${date.getMonth() / 3 + 1}`
    : scale === 'month' ? `${date.getFullYear()}/${date.getMonth() + 1}`
      : date.getDate() === 1 || index === 0 ? `${date.getMonth() + 1}/${date.getDate()}` : date.getDate()
type Mode = 'move' | 'start' | 'end'
/** 与 schedule.css 里的行高一致。 */
const ROW = 34

function ticks(first: Date, days: number, scale: Scale) {
  return Array.from({ length: days }, (_, index) => ({ index, date: addDays(first, index) })).filter(({ date }) =>
    scale === 'day' ? true : scale === 'week' ? date.getDay() === 1 : date.getDate() === 1 && (scale === 'month' || scale === 'quarter' && date.getMonth() % 3 === 0 || scale === 'year' && date.getMonth() === 0))
}

type Move = (event: Event, startDays: number, endDays: number) => void

function Bar({ event, fields, first, width, writable, onMove }: { event: Event; fields: Fields; first: Date; width: number; writable: boolean; onMove: Move }) {
  const { openRecord, recordName } = useBase()
  const [drag, setDrag] = useState<{ mode: Mode; days: number }>()
  const moved = useRef(false)
  const name = recordName(event.row.path)
  const resizable = writable && Boolean(fields.end)
  const startDays = drag && drag.mode !== 'end' ? drag.days : 0
  const endDays = drag && drag.mode !== 'start' ? drag.days : 0
  const start = addDays(event.start, startDays)
  const end = addDays(event.end, endDays)
  const left = daysBetween(first, start > end ? end : start) * width
  const size = (Math.abs(daysBetween(start, end)) + 1) * width

  const begin = (mode: Mode) => (down: PointerEvent<HTMLElement>) => {
    moved.current = false
    if (!writable || down.button !== 0) return
    down.preventDefault()
    down.stopPropagation()
    const target = down.currentTarget, origin = down.clientX
    target.setPointerCapture?.(down.pointerId)
    let days = 0
    const move = (next: globalThis.PointerEvent) => {
      days = Math.round((next.clientX - origin) / width)
      const length = daysBetween(event.start, event.end)
      // 拖端点时不能越过另一端。
      if (mode === 'start') days = Math.min(days, length)
      if (mode === 'end') days = Math.max(days, -length)
      if (days) moved.current = true
      setDrag({ mode, days })
    }
    const finish = (up: globalThis.PointerEvent) => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', finish)
      target.removeEventListener('pointercancel', finish)
      setDrag(undefined)
      if (up.type === 'pointerup' && days) onMove(event, mode === 'end' ? 0 : days, mode === 'start' ? 0 : days)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', finish)
    target.addEventListener('pointercancel', finish)
  }
  const label = `${name}，${formatDate(start.getTime(), false)} 到 ${formatDate(end.getTime(), false)}`

  return <div className="base-bar" data-tone={toneOf(name)} data-writable={writable || undefined} style={{ left, width: size }}>
    {resizable && <span className="base-bar-handle is-start" aria-hidden="true" onPointerDown={begin('start')} />}
    <button type="button" title={label} aria-label={label} onPointerDown={begin('move')} onClick={() => { if (!moved.current) openRecord(event.row.path) }}
      onKeyDown={key => {
        const offset = key.key === 'ArrowLeft' ? -1 : key.key === 'ArrowRight' ? 1 : 0
        if (!writable || !offset) return
        key.preventDefault()
        onMove(event, offset, offset)
      }}>{name}</button>
    {resizable && <span className="base-bar-handle is-end" aria-hidden="true" onPointerDown={begin('end')} />}
  </div>
}

export function TimelineView() {
  const { view, result, vault, catalog, editable, configure, create, update } = useBase()
  const scroller = useRef<HTMLDivElement>(null)
  const fields = dateFields(view, catalog)
  const scale: Scale = typeof view.scale === 'string' && view.scale in DAY_WIDTH ? view.scale as Scale : 'day'
  const width = DAY_WIDTH[scale]
  const { events, undated } = schedule(result.rows, fields)
  const { take, more } = useRowLimit(result.rows.length)
  const today = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())
  const earliest = events.reduce((min, event) => event.start < min ? event.start : min, today)
  const latest = events.reduce((max, event) => event.end > max ? event.end : max, today)
  const first = addDays(earliest, -14)
  // 时间轴最长 4000 天，避免个别异常日期撑爆页面。
  const days = Math.min(4000, daysBetween(first, latest) + PADDING[scale])
  const todayLeft = daysBetween(first, today) * width
  const scrollToToday = () => { if (scroller.current) scroller.current.scrollLeft = Math.max(0, todayLeft - 120) }
  // 打开视图或换刻度时定位到今天。
  useLayoutEffect(scrollToToday, [scale, view.name])
  useEffect(() => { if (scroller.current && !scroller.current.scrollLeft) scrollToToday() }, [events.length])
  if (!fields.start) return <DateFieldHint />
  const writable = editable && canReschedule(fields, catalog)
  const visible = take(events)
  // 改完日期后，按设置把重叠的后续任务往后推。
  const move: Move = (event, startDays, endDays) => void (async () => {
    await update(event.row.path, reschedule(vault, event, fields, startDays, endDays))
    const mode = shiftModeOf(view.shift)
    if (!mode || typeof view.depends !== 'string') return
    const spans = events.map(item => ({ path: item.row.path, start: item.start, end: item.end }))
    const change = { before: event.end, after: addDays(event.end, endDays), mode, avoidWeekends: view.avoidWeekends === true }
    for (const [path, days] of shiftSuccessors(vault, spans, bare(view.depends), event.row.path, change)) {
      const next = events.find(item => item.row.path === path)!
      await update(path, reschedule(vault, next, fields, days, days))
    }
  })()
  // 依赖：从前置任务的结束处连到后续任务的开始处；后续早于前置结束时标红。
  const dependsField = typeof view.depends === 'string' ? bare(view.depends) : undefined
  const position = new Map(visible.map((event, index) => [event.row.path, { event, y: index * ROW + ROW / 2 }]))
  const links = !dependsField ? [] : visible.flatMap(event => linkedRecords(vault, event.row.path, dependsField).flatMap(from => {
    const source = position.get(from), target = position.get(event.row.path)!
    if (!source) return []
    const x1 = (daysBetween(first, source.event.end) + 1) * width, x2 = daysBetween(first, event.start) * width
    return [{ key: `${from}>${event.row.path}`, d: `M${x1} ${source.y} h6 V${(source.y + target.y) / 2} H${x2 - 6} V${target.y} h6`, late: event.start <= source.event.end }]
  }))

  return <div className="base-timeline">
    <div className="base-schedule-bar">
      <div role="group" aria-label="时间刻度" className="base-segmented">{(Object.keys(SCALE_LABELS) as Scale[]).map(item =>
        <button type="button" key={item} aria-pressed={item === scale} onClick={() => configure(setOptions(view.name, { scale: item }))}>{SCALE_LABELS[item]}</button>)}</div>
      <button type="button" className="base-quiet" onClick={scrollToToday}>今天</button>
      {writable && <button type="button" className="base-quiet" onClick={() => void create({ [bare(fields.start!)]: dayKey(today), ...fields.end ? { [bare(fields.end)]: dayKey(addDays(today, 2)) } : {} })}><Plus size={14} aria-hidden="true" />新建</button>}
    </div>
    <div className="base-timeline-body">
      <div className="base-timeline-names">
        <div className="base-timeline-head">名称</div>
        {visible.map(event => <div key={event.row.path}><RecordTitle path={event.row.path} /></div>)}
        {undated.slice(0, 100).map(row => <div key={row.path}><RecordTitle path={row.path} />{writable && <button type="button" className="base-quiet" onClick={() => void update(row.path, { [bare(fields.start!)]: dayKey(today) })}>排到今天</button>}</div>)}
      </div>
      <div className="base-timeline-scroll" ref={scroller}>
        <div style={{ width: days * width, position: 'relative' }}>
          <div className="base-timeline-head">{ticks(first, days, scale).map(({ index, date }) => <span key={index} style={{ left: index * width }}>
            {tickLabel(date, scale, index)}
          </span>)}</div>
          <div className="base-today" style={{ left: todayLeft + width / 2 }} aria-hidden="true" />
          {links.length > 0 && <svg className="base-dependencies" width={days * width} height={visible.length * ROW} aria-hidden="true">
            {links.map(link => <path key={link.key} d={link.d} data-late={link.late || undefined} />)}
          </svg>}
          {visible.map(event => <div className="base-timeline-row" key={event.row.path}><Bar event={event} fields={fields} first={first} width={width} writable={writable} onMove={move} /></div>)}
          {undated.slice(0, 100).map(row => <div className="base-timeline-row" key={row.path} />)}
        </div>
      </div>
    </div>
    {more}
  </div>
}

/* 图表视图：按一个属性分类，对记录计数或对数字属性求合计/平均。柱状、横向柱、折线、环形、单值；可按第二个属性堆叠。 */
import { toText, type RowScope } from '@type32/obsidian-bases-parser'
import { toneOf } from '../components/ValueView'
import { dateBucket, GROUP_UNITS, type GroupUnit } from '../model/derive'
import { bare, formatNumber, labelOf, type Value } from '../model/properties'
import { COLORS } from '../model/schema'
import { useBase } from '../session'
import { groupName } from './groups'
import '../styles/chart.css'

export const CHART_TYPES = { bar: '柱状图', hbar: '横向柱状图', line: '折线图', donut: '环形图', number: '单个数字' } as const
export const MEASURES = { count: '计数', sum: '合计', average: '平均' } as const
export const CHART_SORTS = { '': '按分类顺序', desc: '从大到小', asc: '从小到大' } as const

type Segment = { name: string; value: number; tone: number }
type Slice = Segment & { segments: Segment[] }

export function ChartView() {
  const { base, view, result, catalog } = useBase()
  const type = typeof view.chart === 'string' && view.chart in CHART_TYPES ? view.chart as keyof typeof CHART_TYPES : 'bar'
  const category = typeof view.x === 'string' ? view.x : view.groupBy?.property ?? catalog.keys.find(key => ['select', 'status'].includes(catalog.kind(key)))
  const measure = view.measure === 'sum' || view.measure === 'average' ? view.measure : 'count'
  const number = typeof view.y === 'string' ? view.y : catalog.keys.find(key => catalog.resultKind(key) === 'number')
  if (!category && type !== 'number') return <p className="base-empty">在“设置”里选择图表的分类属性。</p>
  if (measure !== 'count' && !number) return <p className="base-empty">合计和平均需要一个数字属性。</p>

  const unit: GroupUnit = typeof view.xUnit === 'string' && view.xUnit in GROUP_UNITS ? view.xUnit as GroupUnit : 'month'
  const measured = (rows: RowScope[]) => {
    if (measure === 'count') return rows.length
    const values = rows.flatMap(row => { const value = row.property(bare(number!)); return value.type === 'Number' ? [value.value] : value.type === 'Null' ? [] : [Number(toText(value)) || 0] })
    const total = values.reduce((sum, value) => sum + value, 0)
    return measure === 'sum' ? total : values.length ? total / values.length : 0
  }
  const decimals = measure === 'count' ? undefined : catalog.field(number!)?.decimals
  const format = measure === 'count' ? undefined : catalog.field(number!)?.format
  const shown = (value: number) => format && format !== 'plain' ? formatNumber(value, format, decimals) : String(Math.round(value * 100) / 100)
  const what = measure === 'count' ? '记录数' : `${labelOf(base, number!)}的${MEASURES[measure]}`

  if (type === 'number') return <figure className="base-chart base-chart-number" aria-label={what}>
    <strong>{shown(measured(result.rows))}</strong><figcaption>{what}</figcaption>
  </figure>

  const label = labelOf(base, category!)
  // 按一个属性把记录分桶；日期按单位归并，多值属性一条记录进多个桶。
  const split = (rows: RowScope[], property: string) => {
    const name = labelOf(base, property)
    const buckets = new Map<string, RowScope[]>()
    for (const option of catalog.options(property)) buckets.set(option.name, [])
    let dated = false
    for (const row of rows) {
      const value: Value = row.property(property)
      for (const item of value.type === 'List' && value.items.length ? value.items : [value]) {
        if (item.type === 'Date') dated = true
        const key = item.type === 'Date' ? dateBucket(new Date(item.ms), unit) : groupName(item, name)
        buckets.set(key, [...buckets.get(key) ?? [], row])
      }
    }
    const entries = [...buckets]
    return dated ? entries.sort(([a], [b]) => a.localeCompare(b, 'zh-CN')) : entries
  }
  const tone = (property: string, name: string) => {
    const color = catalog.options(property).find(option => option.name === name)?.color
    return color ? COLORS.indexOf(color) : name === `无${labelOf(base, property)}` ? 0 : toneOf(name)
  }
  const series = typeof view.series === 'string' && (type === 'bar' || type === 'hbar') ? view.series : undefined

  let slices: Slice[] = split(result.rows, category!).map(([name, rows]) => ({
    name, tone: tone(category!, name), value: measured(rows),
    segments: series ? split(rows, series).filter(([, items]) => items.length).map(([part, items]) => ({ name: part, tone: tone(series, part), value: measured(items) })) : [],
  }))
  if (view.hideEmpty === true) slices = slices.filter(slice => slice.value)
  if (view.chartSort === 'desc') slices.sort((a, b) => b.value - a.value)
  if (view.chartSort === 'asc') slices.sort((a, b) => a.value - b.value)
  if (!slices.length) return <p className="base-empty">没有可以统计的记录。</p>

  const stacked = (slice: Slice) => series ? slice.segments.reduce((sum, part) => sum + Math.max(0, part.value), 0) : Math.max(0, slice.value)
  const max = Math.max(1, ...slices.map(stacked))
  const sum = slices.reduce((total, slice) => total + Math.max(0, slice.value), 0)
  const labels = view.hideLabels !== true
  const title = `${label} 的${MEASURES[measure]}${measure === 'count' ? '' : `（${labelOf(base, number!)}）`}${series ? `，按${labelOf(base, series)}堆叠` : ''}`
  const legend = series ? [...new Map(slices.flatMap(slice => slice.segments.map(part => [part.name, part.tone] as const)))] : []
  const bars = (slice: Slice, side: 'height' | 'width') => series
    ? slice.segments.map(part => <i key={part.name} data-tone={part.tone} title={`${slice.name} · ${part.name}：${shown(part.value)}`} style={{ [side]: `${Math.max(0, part.value) / max * 100}%` }} />)
    : <i data-tone={slice.tone} style={{ [side]: `${Math.max(0, slice.value) / max * 100}%` }} />

  let start = 0
  return <figure className="base-chart" aria-label={title}>
    <figcaption>{title}</figcaption>
    {type === 'bar' && <div className="base-bars">{slices.map(slice => <div key={slice.name} className="base-bar-column" title={`${slice.name}：${shown(series ? stacked(slice) : slice.value)}`}>
      {labels && <span>{shown(series ? stacked(slice) : slice.value)}</span>}<div className="base-stack">{bars(slice, 'height')}</div><small>{slice.name}</small>
    </div>)}</div>}
    {type === 'hbar' && <div className="base-hbars">{slices.map(slice => <div key={slice.name} title={`${slice.name}：${shown(series ? stacked(slice) : slice.value)}`}>
      <small>{slice.name}</small><div className="base-stack">{bars(slice, 'width')}</div>{labels && <span>{shown(series ? stacked(slice) : slice.value)}</span>}
    </div>)}</div>}
    {type === 'line' && <svg className="base-line" viewBox="0 0 600 220" role="img" aria-label={title}>
      <polyline points={slices.map((slice, index) => `${30 + index * (540 / Math.max(1, slices.length - 1))},${180 - slice.value / max * 150}`).join(' ')} />
      {slices.map((slice, index) => { const x = 30 + index * (540 / Math.max(1, slices.length - 1)), y = 180 - slice.value / max * 150
        return <g key={slice.name}><circle cx={x} cy={y} r="4" />{labels && <text x={x} y={y - 9}>{shown(slice.value)}</text>}<text x={x} y="205">{slice.name}</text></g> })}
    </svg>}
    {type === 'donut' && <div className="base-donut">
      <svg viewBox="0 0 42 42" role="img" aria-label={title}>{slices.map(slice => {
        const portion = sum ? Math.max(0, slice.value) / sum * 100 : 0, offset = 25 - start
        start += portion
        return <circle key={slice.name} data-tone={slice.tone} cx="21" cy="21" r="15.915" strokeDasharray={`${portion} ${100 - portion}`} strokeDashoffset={offset} />
      })}</svg>
      <ul>{slices.map(slice => <li key={slice.name}><i data-tone={slice.tone} />{slice.name}{labels && <span>{shown(slice.value)}</span>}</li>)}</ul>
    </div>}
    {legend.length > 0 && <ul className="base-legend">{legend.map(([name, tone]) => <li key={name}><i data-tone={tone} />{name}</li>)}</ul>}
  </figure>
}

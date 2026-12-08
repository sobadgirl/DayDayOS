/* 图表视图：按一个属性分类，对记录计数或对数字属性求合计/平均。柱状、折线、环形。 */
import { toText, type RowScope } from '@type32/obsidian-bases-parser'
import { toneOf } from '../components/ValueView'
import { COLORS } from '../model/schema'
import { bare, labelOf } from '../model/properties'
import { useBase } from '../session'
import { groupName } from './groups'
import '../styles/chart.css'

export const CHART_TYPES = { bar: '柱状图', line: '折线图', donut: '环形图' } as const
export const MEASURES = { count: '计数', sum: '合计', average: '平均' } as const

type Slice = { name: string; value: number; tone: number }

export function ChartView() {
  const { base, view, result, catalog } = useBase()
  const category = typeof view.x === 'string' ? view.x : view.groupBy?.property ?? catalog.keys.find(key => ['select', 'status'].includes(catalog.kind(key)))
  const measure = view.measure === 'sum' || view.measure === 'average' ? view.measure : 'count'
  const number = typeof view.y === 'string' ? view.y : catalog.keys.find(key => catalog.kind(key) === 'number')
  const type = view.chart === 'line' || view.chart === 'donut' ? view.chart : 'bar'
  if (!category) return <p className="base-empty">在“设置”里选择图表的分类属性。</p>
  if (measure !== 'count' && !number) return <p className="base-empty">合计和平均需要一个数字属性。</p>

  const label = labelOf(base, category)
  const buckets = new Map<string, RowScope[]>()
  const options = catalog.options(category)
  for (const option of options) buckets.set(option.name, [])
  for (const row of result.rows) {
    const value = row.property(category)
    for (const item of value.type === 'List' && value.items.length ? value.items : [value]) {
      const name = groupName(item, label)
      buckets.set(name, [...buckets.get(name) ?? [], row])
    }
  }
  const slices: Slice[] = [...buckets].map(([name, rows]) => {
    const values = measure === 'count' ? [] : rows.flatMap(row => { const value = row.property(bare(number!)); return value.type === 'Number' ? [value.value] : value.type === 'Null' ? [] : [Number(toText(value)) || 0] })
    const total = values.reduce((sum, value) => sum + value, 0)
    const color = options.find(option => option.name === name)?.color
    return { name, tone: color ? COLORS.indexOf(color) : name === `无${label}` ? 0 : toneOf(name), value: measure === 'count' ? rows.length : measure === 'sum' ? total : values.length ? total / values.length : 0 }
  })
  if (!slices.length) return <p className="base-empty">没有可以统计的记录。</p>
  const max = Math.max(1, ...slices.map(slice => slice.value))
  const sum = slices.reduce((total, slice) => total + Math.max(0, slice.value), 0)
  const shown = (value: number) => String(Math.round(value * 100) / 100)
  const title = `${label} 的${MEASURES[measure]}${measure === 'count' ? '' : `（${labelOf(base, number!)}）`}`

  let start = 0
  return <figure className="base-chart" aria-label={title}>
    <figcaption>{title}</figcaption>
    {type === 'bar' && <div className="base-bars">{slices.map(slice => <div key={slice.name} className="base-bar-column" title={`${slice.name}：${shown(slice.value)}`}>
      <span>{shown(slice.value)}</span><i data-tone={slice.tone} style={{ height: `${Math.max(0, slice.value) / max * 100}%` }} /><small>{slice.name}</small>
    </div>)}</div>}
    {type === 'line' && <svg className="base-line" viewBox="0 0 600 220" role="img" aria-label={title}>
      <polyline points={slices.map((slice, index) => `${30 + index * (540 / Math.max(1, slices.length - 1))},${180 - slice.value / max * 150}`).join(' ')} />
      {slices.map((slice, index) => { const x = 30 + index * (540 / Math.max(1, slices.length - 1)), y = 180 - slice.value / max * 150
        return <g key={slice.name}><circle cx={x} cy={y} r="4" /><text x={x} y={y - 9}>{shown(slice.value)}</text><text x={x} y="205">{slice.name}</text></g> })}
    </svg>}
    {type === 'donut' && <div className="base-donut">
      <svg viewBox="0 0 42 42" role="img" aria-label={title}>{slices.map(slice => {
        const portion = sum ? Math.max(0, slice.value) / sum * 100 : 0, offset = 25 - start
        start += portion
        return <circle key={slice.name} data-tone={slice.tone} cx="21" cy="21" r="15.915" strokeDasharray={`${portion} ${100 - portion}`} strokeDashoffset={offset} />
      })}</svg>
      <ul>{slices.map(slice => <li key={slice.name}><i data-tone={slice.tone} />{slice.name}<span>{shown(slice.value)}</span></li>)}</ul>
    </div>}
  </figure>
}

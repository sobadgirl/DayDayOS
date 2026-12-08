/* 视图设置：显示哪些属性、分组、日历/甘特的日期属性、画廊的封面和卡片大小、条数上限。 */
import { ArrowDown, ArrowUp } from 'lucide-react'
import { setGroupBy, setLimit, setOrder } from '@type32/obsidian-bases-parser'
import { Popover } from '../components/Popover'
import { columnsOf, layoutOf, moveColumn, setOptions, toggleColumn } from '../model/config'
import { bare, labelOf, sameProperty } from '../model/properties'
import { dateFields } from '../model/schedule'
import { shiftModeOf } from '../model/relations'
import { CHART_TYPES, MEASURES } from '../views/ChartView'
import { useBase } from '../session'
import { NewField } from '../fields/NewField'
import { ColorRules } from './ColorRules'
import { useSortableProperties } from './SortMenu'

function PropertySelect({ label, value, options, empty, onChange }: { label: string; value: string; options: string[]; empty: string; onChange: (value: string) => void }) {
  const { base } = useBase()
  return <label className="base-field">{label}<select value={value} onChange={event => onChange(event.target.value)}>
    <option value="">{empty}</option>
    {[...new Set([...value ? [value] : [], ...options])].map(property => <option key={property} value={property}>{labelOf(base, property)}</option>)}
  </select></label>
}

export function SettingsMenu() {
  const { base, view, catalog, editable, configure } = useBase()
  const properties = useSortableProperties()
  const columns = columnsOf(view)
  const layout = layoutOf(view)
  const dates = properties.filter(property => ['date', 'datetime'].includes(catalog.kind(property)) || property === 'file.ctime' || property === 'file.mtime')
  const fields = dateFields(view, catalog)
  const relations = catalog.keys.filter(property => catalog.kind(property) === 'relation')
  // 已显示的按当前顺序在前。
  const ordered = [...columns.map(bare), ...properties.filter(property => !columns.some(column => sameProperty(column, property)))]

  return <div className="base-settings">
    <PropertySelect label="分组" empty="不分组" value={view.groupBy ? bare(view.groupBy.property) : ''} options={properties}
      onChange={property => configure(value => setGroupBy(value, view.name, property ? { property, direction: view.groupBy?.direction ?? 'ASC' } : null))} />
    {view.groupBy && <label className="base-field">分组顺序<select value={view.groupBy.direction} onChange={event => configure(value => setGroupBy(value, view.name, { ...view.groupBy!, direction: event.target.value as 'ASC' | 'DESC' }))}>
      <option value="ASC">升序</option><option value="DESC">降序</option>
    </select></label>}
    {(layout === 'table' || layout === 'kanban') && view.groupBy && <PropertySelect label="二级分组" empty="无" value={typeof view.subGroupBy === 'string' ? view.subGroupBy : ''} options={properties}
      onChange={property => configure(setOptions(view.name, { subGroupBy: property || undefined }))} />}
    {layout === 'kanban' && <label className="base-field">隐藏空分组<input type="checkbox" checked={view.hideEmpty === true} onChange={event => configure(setOptions(view.name, { hideEmpty: event.target.checked || undefined }))} /></label>}
    {layout === 'chart' && <>
      <label className="base-field">图表类型<select value={String(view.chart ?? 'bar')} onChange={event => configure(setOptions(view.name, { chart: event.target.value }))}>
        {Object.entries(CHART_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <PropertySelect label="分类" empty="自动" value={typeof view.x === 'string' ? view.x : ''} options={properties} onChange={x => configure(setOptions(view.name, { x: x || undefined }))} />
      <label className="base-field">统计<select value={String(view.measure ?? 'count')} onChange={event => configure(setOptions(view.name, { measure: event.target.value }))}>
        {Object.entries(MEASURES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {view.measure && view.measure !== 'count' && <PropertySelect label="数值" empty="自动" value={typeof view.y === 'string' ? view.y : ''} options={properties.filter(property => catalog.kind(property) === 'number')} onChange={y => configure(setOptions(view.name, { y: y || undefined }))} />}
    </>}
    {layout === 'kanban' && !view.groupBy && <p className="base-menu-note">看板需要先选分组属性。</p>}
    {(layout === 'calendar' || layout === 'timeline') && <>
      <PropertySelect label="开始日期" empty="自动" value={fields.start ?? ''} options={dates} onChange={start => configure(setOptions(view.name, { start: start || undefined }))} />
      <PropertySelect label="结束日期" empty="无" value={fields.end ?? ''} options={dates} onChange={end => configure(setOptions(view.name, { end: end || undefined }))} />
    </>}
    {(layout === 'cards' || layout === 'kanban') && <PropertySelect label="封面图" empty="无" value={typeof view.image === 'string' ? view.image : ''} options={properties}
      onChange={image => configure(setOptions(view.name, { image: image || undefined }))} />}
    {layout === 'cards' && <label className="base-field">卡片宽度<input type="range" min={140} max={420} step={20} defaultValue={Number(view.cardSize) || 220}
      onPointerUp={event => configure(setOptions(view.name, { cardSize: Number(event.currentTarget.value) }))} onKeyUp={event => configure(setOptions(view.name, { cardSize: Number(event.currentTarget.value) }))} /></label>}
    {(layout === 'table' || layout === 'timeline') && relations.length > 0 && <>
      {layout === 'table' && <PropertySelect label="子项（上级）" empty="不分层" value={typeof view.parent === 'string' ? view.parent : ''} options={relations}
        onChange={parent => configure(setOptions(view.name, { parent: parent || undefined }))} />}
      {layout === 'timeline' && <PropertySelect label="依赖（前置）" empty="无" value={typeof view.depends === 'string' ? view.depends : ''} options={relations}
        onChange={depends => configure(setOptions(view.name, { depends: depends || undefined }))} />}
      {layout === 'timeline' && typeof view.depends === 'string' && <>
        <label className="base-field">自动顺延<select value={shiftModeOf(view.shift) ?? ''} onChange={event => configure(setOptions(view.name, { shift: event.target.value || undefined }))}>
          <option value="">不自动顺延</option><option value="overlap">仅重叠时后移</option><option value="keep">保持任务间隔</option>
        </select></label>
        {shiftModeOf(view.shift) && <label className="base-field">避开周末<input type="checkbox" checked={view.avoidWeekends === true} onChange={event => configure(setOptions(view.name, { avoidWeekends: event.target.checked || undefined }))} /></label>}
      </>}
    </>}
    {(layout === 'table' || layout === 'timeline') && !relations.length && <p className="base-menu-note">新建一个“关联”字段后，可以设置{layout === 'table' ? '子项' : '依赖'}。</p>}
    {layout === 'table' && <label className="base-field">单元格换行<input type="checkbox" checked={view.wrap !== false} onChange={event => configure(setOptions(view.name, { wrap: event.target.checked ? undefined : false }))} /></label>}
    <label className="base-field">打开记录<select value={String(view.openIn ?? 'side')} onChange={event => configure(setOptions(view.name, { openIn: event.target.value === 'side' ? undefined : event.target.value }))}>
      <option value="side">侧边栏</option><option value="center">居中弹窗</option><option value="full">整页</option>
    </select></label>
    {(layout === 'table' || layout === 'cards' || layout === 'list' || layout === 'kanban') && <ColorRules properties={properties} />}
    <label className="base-field">最多显示<select value={view.limit ?? 0} onChange={event => configure(value => setLimit(value, view.name, Number(event.target.value) || null))}>
      {[...new Set([0, 10, 25, 50, 100, view.limit ?? 0])].map(limit => <option key={limit} value={limit}>{limit ? `${limit} 条` : '全部'}</option>)}
    </select></label>
    <hr />
    <p className="base-menu-note">本视图显示的列</p>
    <div className="base-property-list">{ordered.map(property => {
      const index = columns.findIndex(column => sameProperty(column, property))
      return <div key={property}>
        <label><input type="checkbox" checked={index >= 0} disabled={index >= 0 && columns.length <= 1} onChange={() => configure(value => setOrder(value, view.name, toggleColumn(columns, property)))} />{labelOf(base, property)}</label>
        {index >= 0 && <>
          <button type="button" className="base-icon-button" aria-label={`上移 ${labelOf(base, property)}`} disabled={index === 0} onClick={() => configure(value => setOrder(value, view.name, moveColumn(columns, columns[index], columns[index - 1])))}><ArrowUp size={13} /></button>
          <button type="button" className="base-icon-button" aria-label={`下移 ${labelOf(base, property)}`} disabled={index === columns.length - 1} onClick={() => configure(value => setOrder(value, view.name, moveColumn(columns, columns[index], columns[index + 2] ?? null)))}><ArrowDown size={13} /></button>
        </>}
      </div>
    })}</div>
    {editable && <Popover label="新建字段" trigger={<button type="button" className="base-quiet">新建字段</button>}>{close => <NewField close={close} />}</Popover>}
  </div>
}

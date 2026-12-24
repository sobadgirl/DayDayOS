/* 视图设置里较新的几组：日期分组单位、分组顺序与隐藏、卡片预览、日历与图表选项。 */
import { setGroupBy } from '@type32/obsidian-bases-parser'
import { layoutOf, setOptions } from '../model/config'
import { GROUP_UNITS, groupUnitOf } from '../model/derive'
import { bare, isNoteProperty, labelOf } from '../model/properties'
import { useBase } from '../session'
import { CHART_SORTS } from '../views/ChartView'
import { hiddenGroupsOf, groupSortOf } from '../views/groups'

const isDate = (kind: string) => ['date', 'datetime', 'created_time', 'updated_time'].includes(kind)

export function GroupOptions() {
  const { view, catalog, configure } = useBase()
  if (!view.groupBy) return null
  const property = bare(view.groupBy.property)
  const dated = property === 'file.ctime' || property === 'file.mtime' || isDate(catalog.resultKind(property))
  const hidden = hiddenGroupsOf(view)
  return <>
    {dated && <label className="base-field">日期分组<select value={groupUnitOf(view) ?? ''} onChange={event => configure(setOptions(view.name, { groupUnit: event.target.value || undefined, groupSort: undefined, hiddenGroups: undefined }))}>
      <option value="">按原值</option>{Object.entries(GROUP_UNITS).map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
    </select></label>}
    {groupSortOf(view).length > 0 && <button type="button" className="base-quiet" onClick={() => configure(value => setGroupBy(setOptions(view.name, { groupSort: undefined })(value), view.name, view.groupBy!))}>恢复默认分组顺序</button>}
    {hidden.length > 0 && <div className="base-property-list">{hidden.map(name => <div key={name}><span>已隐藏：{name}</span>
      <button type="button" className="base-quiet" onClick={() => configure(setOptions(view.name, { hiddenGroups: hidden.length > 1 ? hidden.filter(item => item !== name) : undefined }))}>显示</button>
    </div>)}</div>}
  </>
}

export function LayoutOptions({ properties }: { properties: string[] }) {
  const { base, view, catalog, configure } = useBase()
  const layout = layoutOf(view)
  const set = (options: Record<string, unknown>) => configure(setOptions(view.name, options))
  const toggle = (label: string, key: string) => <label className="base-field">{label}<input type="checkbox" checked={view[key] === true} onChange={event => set({ [key]: event.target.checked || undefined })} /></label>
  const category = typeof view.x === 'string' ? view.x : view.groupBy?.property
  const showPreview = layout === 'cards' || layout === 'kanban' || layout === 'feed'
  const activeField = typeof view.image === 'string' && view.image ? view.image : ''
  const previewValue = activeField ? `field:${activeField}` : view.preview === 'cover' ? '__cover__' : view.preview === 'body' && layout !== 'feed' ? '__body__' : ''
  const noteProps = [...new Set([...activeField ? [activeField] : [], ...catalog.keys, ...properties.filter(isNoteProperty)])]
  const attachmentProps = noteProps.filter(property => catalog.kind(property) === 'files')
  const otherProps = noteProps.filter(property => catalog.kind(property) !== 'files')
  const onPreviewChange = (next: string) => {
    if (!next) set({ image: undefined, preview: undefined })
    else if (next === '__cover__') set({ image: undefined, preview: 'cover' })
    else if (next === '__body__') set({ image: undefined, preview: 'body' })
    else if (next.startsWith('field:')) set({ image: next.slice(6), preview: undefined })
  }
  return <>
    {showPreview && <>
      <label className="base-field">视图预览<select value={previewValue} onChange={event => onPreviewChange(event.target.value)}>
        <option value="">无</option>
        <option value="__cover__">记录封面</option>
        {layout !== 'feed' && <option value="__body__">正文开头</option>}
        {attachmentProps.length > 0 && <optgroup label="附件字段">
          {attachmentProps.map(property => <option key={property} value={`field:${property}`}>{labelOf(base, property)}</option>)}
        </optgroup>}
        {otherProps.length > 0 && <optgroup label="其他字段">
          {otherProps.map(property => <option key={property} value={`field:${property}`}>{labelOf(base, property)}</option>)}
        </optgroup>}
      </select></label>
      {(Boolean(activeField) || view.preview === 'cover') && <label className="base-field">画面适应<select value={view.imageFit === 'contain' ? 'contain' : 'cover'} onChange={event => set({ imageFit: event.target.value === 'contain' ? 'contain' : undefined })}>
        <option value="cover">裁剪铺满</option>
        <option value="contain">完整显示</option>
      </select></label>}
    </>}
    {layout === 'calendar' && toggle('隐藏周末', 'hideWeekends')}
    {layout === 'chart' && <>
      {category && isDate(catalog.resultKind(category)) && <label className="base-field">日期归并<select value={String(view.xUnit ?? 'month')} onChange={event => set({ xUnit: event.target.value })}>
        {Object.entries(GROUP_UNITS).map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
      </select></label>}
      {(view.chart === undefined || view.chart === 'bar' || view.chart === 'hbar') && <label className="base-field">堆叠<select value={String(view.series ?? '')} onChange={event => set({ series: event.target.value || undefined })}>
        <option value="">不堆叠</option>{properties.map(property => <option key={property} value={property}>{labelOf(base, property)}</option>)}
      </select></label>}
      <label className="base-field">排列<select value={String(view.chartSort ?? '')} onChange={event => set({ chartSort: event.target.value || undefined })}>
        {Object.entries(CHART_SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {toggle('隐藏数值标签', 'hideLabels')}
      {toggle('隐藏零值分类', 'hideEmpty')}
    </>}
  </>
}

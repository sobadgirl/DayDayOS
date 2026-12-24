/* 当前视图生效的排序和顶层筛选条件（对应 Notion 工具栏下的条件标签），可逐个移除。 */
import { ArrowDown, ArrowUp, ListFilter, X } from 'lucide-react'
import { fromFilterGroup, setFilters, setSort, toFilterGroup, type FilterGroup } from '@type32/obsidian-bases-parser'
import { sortOf } from '../model/config'
import { readRelative, RELATIVE_PRESETS } from '../model/derive'
import { filterKind, labelOf } from '../model/properties'
import { useBase } from '../session'
import { FILTER_LABELS } from './filterLabels'

export function FilterChips() {
  const { base, view, catalog, configure, locked } = useBase()
  const sort = sortOf(view)
  const group: FilterGroup = view.filters ? toFilterGroup(view.filters, property => filterKind(catalog, property)) : { conjunction: 'and', items: [] }
  if (!sort.length && !group.items.length) return null
  const text = (item: FilterGroup['items'][number]) => {
    if ('conjunction' in item) return `条件组（${item.items.length}）`
    if ('expression' in item) {
      const relative = readRelative(item.expression)
      return relative ? `${labelOf(base, relative.property)}：${RELATIVE_PRESETS[relative.preset].replace('N', String(relative.days))}` : item.expression
    }
    const values = item.values.map(value => typeof value === 'object' ? value.link : String(value)).join('、')
    return `${item.property === 'file' ? '文件' : labelOf(base, item.property)} ${FILTER_LABELS[item.operator]}${values ? ` ${values}` : ''}`
  }
  const removeFilter = (index: number) => {
    const items = group.items.filter((_, at) => at !== index)
    configure(value => setFilters(value, view.name, items.length ? fromFilterGroup({ ...group, items }) : null))
  }
  return <div className="base-chips" aria-label="生效的排序与筛选">
    {sort.map(item => <span key={`sort:${item.property}`} className="base-condition">
      {item.direction === 'ASC' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}{labelOf(base, item.property)}
      {!locked && <button type="button" aria-label={`移除排序 ${labelOf(base, item.property)}`} onClick={() => configure(value => setSort(value, view.name, sort.filter(other => other !== item)))}><X size={12} /></button>}
    </span>)}
    {group.items.map((item, index) => <span key={`filter:${index}`} className="base-condition">
      <ListFilter size={12} aria-hidden="true" />{text(item)}
      {!locked && <button type="button" aria-label={`移除筛选 ${text(item)}`} onClick={() => removeFilter(index)}><X size={12} /></button>}
    </span>)}
    {group.items.length > 1 && <small className="base-menu-note">{group.conjunction === 'and' ? '全部满足' : group.conjunction === 'or' ? '任一满足' : '都不满足'}</small>}
  </div>
}

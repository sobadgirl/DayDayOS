import { Plus, X } from 'lucide-react'
import { setSort, type PropertyOrder } from '@type32/obsidian-bases-parser'
import { columnsOf, sortOf } from '../model/config'
import { bare, FILE_PROPERTIES, labelOf, sameProperty } from '../model/properties'
import { useBase } from '../session'

export function useSortableProperties() {
  const { base, view, catalog } = useBase()
  return [...new Set([...columnsOf(view).map(bare), ...catalog.keys, ...FILE_PROPERTIES, ...Object.keys(base.formulas ?? {}).map(name => `formula.${name}`)])]
}

export function SortMenu() {
  const { base, view, configure } = useBase()
  const properties = useSortableProperties()
  const sort = sortOf(view)
  const save = (next: PropertyOrder[]) => configure(value => setSort(value, view.name, next))
  const unused = properties.find(property => !sort.some(item => sameProperty(item.property, property)))
  return <div className="base-filter">
    {sort.map((item, index) => <div className="base-sort-row" key={item.property}>
      <select aria-label="排序属性" value={bare(item.property)} onChange={event => save(sort.map((old, at) => at === index ? { ...old, property: event.target.value } : old))}>
        {[...new Set([bare(item.property), ...properties])].map(property => <option key={property} value={property}>{labelOf(base, property)}</option>)}
      </select>
      <select aria-label="排序方向" value={item.direction} onChange={event => save(sort.map((old, at) => at === index ? { ...old, direction: event.target.value as 'ASC' | 'DESC' } : old))}>
        <option value="ASC">升序</option><option value="DESC">降序</option>
      </select>
      <button type="button" className="base-icon-button" aria-label="删除排序" onClick={() => save(sort.filter((_, at) => at !== index))}><X size={14} /></button>
    </div>)}
    <button type="button" className="base-quiet" disabled={!unused} onClick={() => unused && save([...sort, { property: unused, direction: 'ASC' }])}><Plus size={14} aria-hidden="true" />添加排序</button>
  </div>
}

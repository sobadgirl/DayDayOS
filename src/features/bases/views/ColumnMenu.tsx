/* 表头菜单：排序、分组、汇总、移动和隐藏。 */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, Group, Pin, Settings2, X } from 'lucide-react'
import { useState } from 'react'
import { setGroupBy, setOrder, setSort, setSummary } from '@type32/obsidian-bases-parser'
import { FieldEditor } from '../fields/FieldEditor'
import { columnsOf, moveColumn, setOptions, sortOf } from '../model/config'
import { bare, labelOf, lookup, sameProperty } from '../model/properties'
import { useBase } from '../session'

export const SUMMARY_LABELS: Record<string, string> = {
  Filled: '非空', Empty: '空', Unique: '唯一值', Sum: '合计', Average: '平均', Median: '中位数', Min: '最小', Max: '最大', Range: '范围', Stddev: '标准差',
  Earliest: '最早', Latest: '最晚', Checked: '已勾选', Unchecked: '未勾选',
}

export function ColumnMenu({ property, close }: { property: string; close: () => void }) {
  const { base, view, catalog, configure, editable } = useBase()
  const [editing, setEditing] = useState(false)
  const columns = columnsOf(view)
  const index = columns.findIndex(item => sameProperty(item, property))
  const kind = catalog.kind(property)
  const summaries = ['Filled', 'Empty', 'Unique',
    ...kind === 'number' ? ['Sum', 'Average', 'Median', 'Min', 'Max', 'Range', 'Stddev'] : [],
    ...kind === 'date' || kind === 'datetime' || property.endsWith('time') ? ['Earliest', 'Latest', 'Range'] : [],
    ...kind === 'checkbox' ? ['Checked', 'Unchecked'] : [], ...Object.keys(base.summaries ?? {})]
  const current = lookup(view.summaries, property) ?? ''
  const sorted = sortOf(view).some(item => sameProperty(item.property, property))
  const run = (action: () => void) => () => { action(); close() }
  const sortBy = (direction: 'ASC' | 'DESC') => run(() => configure(value => setSort(value, view.name, [{ property: bare(property), direction }, ...sortOf(view).filter(item => !sameProperty(item.property, property))])))
  const move = (offset: number) => run(() => {
    const before = offset < 0 ? columns[index - 1] ?? null : columns[index + 2] ?? null
    configure(value => setOrder(value, view.name, moveColumn(columns, property, before)))
  })

  const field = editable ? catalog.field(property) : undefined
  if (editing && field) return <FieldEditor name={field.name} onDeleted={close} />

  return <div className="base-menu-list" aria-label={`${labelOf(base, property)}列操作`}>
    {field && <button type="button" onClick={() => setEditing(true)}><Settings2 size={14} />编辑字段</button>}
    <button type="button" onClick={sortBy('ASC')}><ArrowUp size={14} />升序</button>
    <button type="button" onClick={sortBy('DESC')}><ArrowDown size={14} />降序</button>
    {sorted && <button type="button" onClick={run(() => configure(value => setSort(value, view.name, sortOf(view).filter(item => !sameProperty(item.property, property)))))}><X size={14} />取消排序</button>}
    <button type="button" onClick={run(() => configure(value => setGroupBy(value, view.name, { property: bare(property), direction: 'ASC' })))}><Group size={14} />按此分组</button>
    <label className="base-field">汇总
      <select value={current} onChange={event => configure(value => setSummary(value, view.name, property, event.target.value || null))}>
        <option value="">无</option>
        {[...new Set(summaries)].map(name => <option key={name} value={name}>{SUMMARY_LABELS[name] ?? name}</option>)}
      </select>
    </label>
    <button type="button" onClick={run(() => configure(setOptions(view.name, { freeze: view.freeze === property ? undefined : property })))}><Pin size={14} />{view.freeze === property ? '取消冻结' : '冻结到此列'}</button>
    <hr />
    <button type="button" disabled={index <= 0} onClick={move(-1)}><ArrowLeft size={14} />左移</button>
    <button type="button" disabled={index < 0 || index >= columns.length - 1} onClick={move(1)}><ArrowRight size={14} />右移</button>
    <button type="button" disabled={columns.length <= 1} onClick={run(() => configure(value => setOrder(value, view.name, columns.filter(item => !sameProperty(item, property)))))}><EyeOff size={14} />隐藏</button>
  </div>
}

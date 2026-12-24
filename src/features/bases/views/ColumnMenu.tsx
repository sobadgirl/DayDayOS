/* 表头菜单：排序、分组、汇总、移动、左右插入列和隐藏。 */
import { ArrowDown, ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, ArrowUp, EyeOff, Group, Pin, Settings2, X } from 'lucide-react'
import { useState } from 'react'
import { setGroupBy, setOrder, setSort } from '@type32/obsidian-bases-parser'
import { FieldEditor } from '../fields/FieldEditor'
import { NewField } from '../fields/NewField'
import { columnsOf, defaultMaxLinesOf, MAX_LINE_OPTIONS, moveColumn, ownMaxLinesOf, setColumnMaxLines, setOptions, sortOf } from '../model/config'
import { bare, labelOf, lookup, sameProperty } from '../model/properties'
import { BUILTIN_LABELS, chooseSummary, summariesFor } from '../model/summaries'
import { useBase } from '../session'

export function ColumnMenu({ property, close }: { property: string; close: () => void }) {
  const { base, view, catalog, configure, editable, locked } = useBase()
  const [editing, setEditing] = useState(false)
  const [inserting, setInserting] = useState<'left' | 'right' | null>(null)
  const columns = columnsOf(view)
  const index = columns.findIndex(item => sameProperty(item, property))
  const kind = catalog.kind(property)
  const summaries = summariesFor(property === 'file.ctime' || property === 'file.mtime' ? 'datetime' : catalog.resultKind(property), Object.keys(base.summaries ?? {}))
  const current = lookup(view.summaries, property) ?? ''
  const sorted = sortOf(view).some(item => sameProperty(item.property, property))
  const run = (action: () => void) => () => { action(); close() }
  const sortBy = (direction: 'ASC' | 'DESC') => run(() => configure(value => setSort(value, view.name, [{ property: bare(property), direction }, ...sortOf(view).filter(item => !sameProperty(item.property, property))])))
  const move = (offset: number) => run(() => {
    const before = offset < 0 ? columns[index - 1] ?? null : columns[index + 2] ?? null
    configure(value => setOrder(value, view.name, moveColumn(columns, property, before)))
  })

  const field = editable && !locked ? catalog.field(property) : undefined
  if (editing && field) return <FieldEditor name={field.name} onDeleted={close} />
  if (inserting && editable && !locked) {
    return <NewField
      close={close}
      insertAt={{ anchor: property, side: inserting }}
      heading={`在「${labelOf(base, property)}」${inserting === 'left' ? '左侧' : '右侧'}插入列`}
    />
  }

  return <div className="base-menu-list" aria-label={`${labelOf(base, property)}列操作`}>
    {field && <button type="button" onClick={() => setEditing(true)}><Settings2 size={14} />编辑字段</button>}
    <button type="button" onClick={sortBy('ASC')}><ArrowUp size={14} />升序</button>
    <button type="button" onClick={sortBy('DESC')}><ArrowDown size={14} />降序</button>
    {sorted && <button type="button" onClick={run(() => configure(value => setSort(value, view.name, sortOf(view).filter(item => !sameProperty(item.property, property)))))}><X size={14} />取消排序</button>}
    <button type="button" onClick={run(() => configure(value => setGroupBy(value, view.name, { property: bare(property), direction: 'ASC' })))}><Group size={14} />按此分组</button>
    <label className="base-field">汇总
      <select value={current} onChange={event => configure(chooseSummary(view.name, property, event.target.value || null))}>
        <option value="">无</option>
        {summaries.map(name => <option key={name} value={name}>{BUILTIN_LABELS[name] ?? name}</option>)}
      </select>
    </label>
    <label className="base-field">显示行数
      <select value={ownMaxLinesOf(view, property) === undefined ? '' : String(ownMaxLinesOf(view, property))}
        onChange={event => configure(setColumnMaxLines(view.name, property, event.target.value === '' ? null : Number(event.target.value)))}>
        <option value="">默认（{defaultMaxLinesOf(view) === 0 ? '不限制' : `${defaultMaxLinesOf(view)} 行`}）</option>
        {MAX_LINE_OPTIONS.map(count => <option key={count} value={count}>{count} 行</option>)}
        <option value="0">不限制</option>
      </select>
    </label>
    <button type="button" onClick={run(() => configure(setOptions(view.name, { freeze: view.freeze === property ? undefined : property })))}><Pin size={14} />{view.freeze === property ? '取消冻结' : '冻结到此列'}</button>
    <hr />
    <button type="button" disabled={index <= 0} onClick={move(-1)}><ArrowLeft size={14} />左移</button>
    <button type="button" disabled={index < 0 || index >= columns.length - 1} onClick={move(1)}><ArrowRight size={14} />右移</button>
    {editable && !locked && <>
      <button type="button" onClick={() => setInserting('left')}><ArrowLeftToLine size={14} />在左侧插入列</button>
      <button type="button" onClick={() => setInserting('right')}><ArrowRightToLine size={14} />在右侧插入列</button>
    </>}
    <button type="button" disabled={columns.length <= 1} onClick={run(() => configure(value => setOrder(value, view.name, columns.filter(item => !sameProperty(item, property)))))}><EyeOff size={14} />隐藏</button>
  </div>
}

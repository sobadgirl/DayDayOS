/* 看板：列来自分组属性的值；拖卡片到另一列就是改这个属性。 */
import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { RowScope } from '@type32/obsidian-bases-parser'
import { DragGhost } from '../components/DragGhost'
import { RecordCard } from '../components/RecordCard'
import { useDrag } from '../components/useDrag'
import { noteName, toneOf } from '../components/ValueView'
import { addOption, COLORS, hasOptions, isMultiple } from '../model/schema'
import { bare, isNoteProperty, labelOf } from '../model/properties'
import { useBase } from '../session'
import { groupName, subGroups } from './groups'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

type Column = { name: string; value: unknown; rows: RowScope[] }

export function BoardView() {
  const { base, view, result, vault, catalog, editable, update, create, configure } = useBase()
  const [draft, setDraft] = useState('')
  const { take, more } = useRowLimit(Math.max(0, ...result.groups.map(group => group.rows.length)))
  const property = view.groupBy!.property
  const key = bare(property)
  const label = labelOf(base, property)
  const writable = editable && isNoteProperty(property)
  const field = isNoteProperty(property) ? catalog.field(property) : undefined
  const isList = Boolean(field && isMultiple(field.type))

  let columns: Column[] = result.groups.map(group => ({ name: groupName(group.key, label), value: vault.file(group.rows[0]?.path)?.values[key], rows: group.rows }))
  // 单选、多选按字段定义的选项出列（含空列），其余值排在后面。
  if (field && hasOptions(field.type)) {
    const defined = field.options.map(option => columns.find(column => column.name === option.name) ?? { name: option.name, value: isList ? [option.name] : option.name, rows: [] })
    const others = columns.filter(column => !field.options.some(option => option.name === column.name))
    if (!others.some(column => column.name === `无${label}`)) others.unshift({ name: `无${label}`, value: undefined, rows: [] })
    columns = [...others.filter(column => column.value === undefined), ...defined, ...others.filter(column => column.value !== undefined)]
  }
  const toneFor = (name: string) => { const color = field?.options.find(option => option.name === name)?.color; return color ? COLORS.indexOf(color) : field ? 0 : toneOf(name) }

  // 分组按整个值划分（多选也是），拖过去就写成目标列的值。
  const { drag, start, swallowClick } = useDrag<{ path: string; from: string }>((card, name) => {
    const column = columns.find(item => item.name === name)
    if (column && writable && card.from !== name) void update(card.path, { [key]: column.value })
  })

  return <>
    <div className="base-board" onClickCapture={swallowClick}>
      {columns.filter(column => view.hideEmpty !== true || column.rows.length).map(column => <section className="base-column" key={column.name} aria-label={column.name} data-drop={writable ? column.name : undefined} data-over={drag?.over === column.name || undefined}>
        <div className="base-column-head"><span className="base-chip" data-tone={toneFor(column.name)}>{column.name}</span><small>{column.rows.length}</small></div>
        {(typeof view.subGroupBy === 'string' ? subGroups(take(column.rows), view.subGroupBy, labelOf(base, view.subGroupBy)) : [['', take(column.rows)] as const]).map(([sub, items]) => <div className="base-column-group" key={sub}>
          {sub && <p className="base-menu-note">{sub}（{items.length}）</p>}
          {items.map(row => <RecordCard key={row.path} row={row} onPointerDown={writable ? start({ path: row.path, from: column.name }, noteName(row.path)) : undefined} />)}
        </div>)}
        {writable && <button type="button" className="base-quiet" onClick={() => void create(column.value === undefined ? undefined : { [key]: column.value })}><Plus size={14} aria-hidden="true" />新建</button>}
      </section>)}
      {editable && field && hasOptions(field.type) && <form className="base-column base-column-add" onSubmit={event => { event.preventDefault(); const value = draft.trim(); if (value) configure(addOption(field.name, value)); setDraft('') }}>
        <input aria-label="新增分组" placeholder="+ 新增分组" value={draft} onChange={event => setDraft(event.target.value)} />
      </form>}
    </div>
    {drag && <DragGhost x={drag.x} y={drag.y} label={drag.label} />}
    {more}
  </>
}

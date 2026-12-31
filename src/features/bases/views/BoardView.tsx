/* 看板：列来自分组属性的值；拖卡片到另一列就是改这个属性。 */
import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { QueryGroup, RowScope } from '@type32/obsidian-bases-parser'
import { useTabRetention } from '../../file-tabs/tab-retention'
import { DragGhost } from '../components/DragGhost'
import { RecordCard } from '../components/RecordCard'
import { useDrag } from '../components/useDrag'
import { toneOf } from '../components/ValueView'
import { groupUnitOf } from '../model/derive'
import { addOption, COLORS, hasOptions, isComputed, isMultiple } from '../model/schema'
import { bare, isNoteProperty, labelOf } from '../model/properties'
import { useBase } from '../session'
import { GroupMenu } from './GroupMenu'
import { arrangeGroups, groupName, subGroups } from './groups'
import { SummaryLine } from './SummaryLine'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

type Column = { name: string; value: unknown; rows: RowScope[]; summaries: QueryGroup['summaries'] }

export function BoardView() {
  const { base, view, result, vault, catalog, editable, locked, update, create, reorder, configure, recordName } = useBase()
  const [draft, setDraft] = useState('')
  useTabRetention(Boolean(draft))
  const { take, more } = useRowLimit(Math.max(0, ...result.groups.map(group => group.rows.length)))
  const property = view.groupBy!.property
  const key = bare(property)
  const label = labelOf(base, property)
  const writable = editable && isNoteProperty(property) && !groupUnitOf(view) && !isComputed(catalog.kind(property))
  const field = isNoteProperty(property) ? catalog.field(property) : undefined
  const isList = Boolean(field && isMultiple(field.type))

  // 关联列取查询用的写法（从任何文件夹都指得对），写回时再换成链接。
  const valueOf = (path: string) => (field?.type === 'relation' ? vault.host.file(path)?.frontmatter : vault.file(path)?.values)?.[key]
  let columns: Column[] = result.groups.map(group => ({ name: groupName(group.key, label), value: valueOf(group.rows[0]?.path), rows: group.rows, summaries: group.summaries }))
  // 单选、多选按字段定义的选项出列（含空列），其余值排在后面。
  if (field && hasOptions(field.type)) {
    const defined = field.options.map(option => columns.find(column => column.name === option.name) ?? { name: option.name, value: isList ? [option.name] : option.name, rows: [], summaries: new Map() })
    const others = columns.filter(column => !field.options.some(option => option.name === column.name))
    if (!others.some(column => column.name === `无${label}`)) others.unshift({ name: `无${label}`, value: undefined, rows: [], summaries: new Map() })
    columns = [...others.filter(column => column.value === undefined), ...defined, ...others.filter(column => column.value !== undefined)]
  }
  columns = arrangeGroups({ ...view, groupBy: undefined }, columns, columns.map(column => column.name))
  const names = columns.map(column => column.name)
  const toneFor = (name: string) => { const color = field?.options.find(option => option.name === name)?.color; return color ? COLORS.indexOf(color) : field ? 0 : toneOf(name) }

  // 分组按整个值划分（多选也是），拖过去就写成目标列的值；可手动排序时还按落点调整顺序。
  const { drag, start, swallowClick } = useDrag<{ path: string; from: string }>((card, target) => {
    const [name, before] = target.split('\n')
    const column = columns.find(item => item.name === name)
    if (!column || before === card.path || card.from !== name && !writable) return
    void (async () => {
      if (card.from !== name) await update(card.path, { [key]: column.value })
      await reorder?.(card.path, before ?? null, name)
    })()
  })
  const draggable = writable || Boolean(reorder)

  return <>
    <div className="base-board" onClickCapture={swallowClick}>
      {columns.filter(column => view.hideEmpty !== true || column.rows.length).map(column => <section className="base-column" key={column.name} aria-label={column.name} data-drop={draggable ? column.name : undefined} data-over={drag?.over === column.name || undefined}>
        <div className="base-column-head"><span className="base-chip" data-tone={toneFor(column.name)}>{column.name}</span><small>{column.rows.length}</small><GroupMenu names={names} name={column.name} sideways /></div>
        <SummaryLine group={column} />
        {(typeof view.subGroupBy === 'string' ? subGroups(take(column.rows), view.subGroupBy, labelOf(base, view.subGroupBy)) : [['', take(column.rows)] as const]).map(([sub, items]) => <div className="base-column-group" key={sub}>
          {sub && <p className="base-menu-note">{sub}（{items.length}）</p>}
          {items.map(row => <div key={row.path} data-drop={reorder ? `${column.name}\n${row.path}` : undefined} data-drop-line={reorder && drag?.over === `${column.name}\n${row.path}` ? 'before' : undefined}>
            <RecordCard row={row} onPointerDown={draggable ? start({ path: row.path, from: column.name }, recordName(row.path)) : undefined} />
          </div>)}
        </div>)}
        {writable && <button type="button" className="base-quiet" onClick={() => void create(column.value === undefined ? undefined : { [key]: column.value })}><Plus size={14} aria-hidden="true" />新建</button>}
      </section>)}
      {editable && !locked && field && hasOptions(field.type) && <form className="base-column base-column-add" onSubmit={event => { event.preventDefault(); const value = draft.trim(); if (value) configure(addOption(field.name, value)); setDraft('') }}>
        <input aria-label="新增分组" placeholder="+ 新增分组" value={draft} onChange={event => setDraft(event.target.value)} />
      </form>}
    </div>
    {drag && <DragGhost x={drag.x} y={drag.y} label={drag.label} />}
    {more}
  </>
}

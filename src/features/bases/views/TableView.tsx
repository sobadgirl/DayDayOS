import { ArrowDown, ArrowUp, ArrowUpRight, AtSign, Calendar, CaseSensitive, ChevronDown, ChevronRight, CircleDot, FileText, Hash, Link2, ListChecks, Loader, Paperclip, Phone, Plus, Sigma, SquareCheck, Tags, Type, Users, Fingerprint, MousePointerClick } from 'lucide-react'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { setColumnSize, setOrder, toText, type QueryGroup, type RowScope } from '@type32/obsidian-bases-parser'
import { Popover } from '../components/Popover'
import { PropertyCell } from '../components/PropertyCell'
import { noteName, toneOf } from '../components/ValueView'
import { BulkBar } from './BulkBar'
import { NewField } from '../fields/NewField'
import { columnsOf, moveColumn, sortOf } from '../model/config'
import { formatDate } from '../model/dates'
import { isMultiple } from '../model/schema'
import { treeRows, type TreeRow } from '../model/relations'
import { rowTone } from '../model/colors'
import { bare, isName, labelOf, lookup, sameProperty, type Value } from '../model/properties'
import { useBase } from '../session'
import { ColumnMenu, SUMMARY_LABELS } from './ColumnMenu'
import { groupName, subGroups } from './groups'
import { useRowLimit } from './useRowLimit'
import '../styles/table.css'

const COLUMN_DRAG = 'application/x-hermes-base-column'
const KIND_ICONS = { text: Type, number: Hash, select: CircleDot, multi_select: ListChecks, status: Loader, checkbox: SquareCheck, date: Calendar, datetime: Calendar, url: Link2, email: AtSign, phone: Phone, relation: ArrowUpRight, person: Users, files: Paperclip, id: Fingerprint, button: MousePointerClick }

function HeaderCell({ property, width, onWidth, frozen }: { property: string; width?: number; onWidth: (width: number | null) => void; frozen?: number }) {
  const { base, view, catalog, configure } = useBase()
  const [dragging, setDragging] = useState<number>()
  const [over, setOver] = useState(false)
  const cell = useRef<HTMLTableCellElement>(null)
  const Icon = isName(property) ? CaseSensitive : property === 'file.tags' || property === 'tags' ? Tags : property.startsWith('formula.') ? Sigma
    : property.startsWith('file.') ? FileText : KIND_ICONS[catalog.kind(property)]
  const direction = sortOf(view).find(item => sameProperty(item.property, property))?.direction
  const resize = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault()
    const start = event.clientX, initial = cell.current?.offsetWidth ?? 160
    const handle = event.currentTarget
    handle.setPointerCapture?.(event.pointerId)
    let next = initial
    const move = (moved: globalThis.PointerEvent) => { next = Math.max(80, Math.round(initial + moved.clientX - start)); setDragging(next) }
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
      setDragging(undefined)
      if (next !== initial) onWidth(next)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  }
  const size = dragging ?? width
  return <th ref={cell} scope="col" data-over={over || undefined} aria-sort={direction ? direction === 'ASC' ? 'ascending' : 'descending' : undefined}
    data-frozen={frozen !== undefined || undefined}
    style={{ ...size ? { width: size, minWidth: size, maxWidth: size } : {}, ...frozen !== undefined ? { left: frozen } : {} }}
    onDragOver={event => { if (event.dataTransfer.types.includes(COLUMN_DRAG)) { event.preventDefault(); setOver(true) } }}
    onDragLeave={() => setOver(false)}
    onDrop={event => {
      setOver(false)
      const moved = event.dataTransfer.getData(COLUMN_DRAG)
      if (moved) configure(value => setOrder(value, view.name, moveColumn(columnsOf(view), moved, property)))
    }}>
    <Popover label="列操作" trigger={<button type="button" draggable onDragStart={event => event.dataTransfer.setData(COLUMN_DRAG, property)}>
      <Icon size={14} aria-hidden="true" /><span>{labelOf(base, property)}</span>
      {direction === 'ASC' ? <ArrowUp size={13} aria-hidden="true" /> : direction === 'DESC' ? <ArrowDown size={13} aria-hidden="true" /> : null}
    </button>}>
      {close => <ColumnMenu property={property} close={close} />}
    </Popover>
    <span className="base-resize" aria-hidden="true" onPointerDown={resize} onDoubleClick={() => onWidth(null)} />
  </th>
}

const summaryText = (value: Value) => value.type === 'Date' ? formatDate(value.ms, value.time)
  : value.type === 'Number' ? String(Math.round(value.value * 100) / 100) : toText(value)

function TreeCell({ entry, closed, onToggle, children }: { entry: TreeRow<RowScope>; closed: boolean; onToggle: () => void; children: ReactNode }) {
  return <span className="base-tree" style={{ paddingLeft: entry.depth * 18 }}>
    {entry.children
      ? <button type="button" className="base-tree-toggle" aria-expanded={!closed} aria-label={`${closed ? '展开' : '收起'} ${noteName(entry.row.path)} 的子项`} onClick={onToggle}>{closed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button>
      : <span className="base-tree-toggle" />}
    {children}
  </span>
}

type Selection = { paths: Set<string>; toggle: (paths: string[], on: boolean) => void }

function Table({ group, rows, selection }: { group: QueryGroup; rows: RowScope[]; selection: Selection }) {
  const { view, editable, configure, create, vault, catalog } = useBase()
  const columns = columnsOf(view)
  const parentField = typeof view.parent === 'string' ? bare(view.parent) : undefined
  const [closedParents, setClosedParents] = useState<Set<string>>(() => new Set())
  const entries = parentField ? treeRows(vault, rows, parentField, closedParents) : undefined
  const tree = entries && new Map(entries.map(entry => [entry.row.path, entry]))
  const shown = entries ? entries.map(entry => entry.row) : rows
  const toggleParent = (path: string) => setClosedParents(current => { const next = new Set(current); if (!next.delete(path)) next.add(path); return next })
  const widthOf = (property: string) => lookup(view.columnSize as Record<string, number> | undefined, property)
  // 冻结到某一列：它和左边的列横向滚动时固定。偏移按设定的列宽估算。
  const frozenCount = typeof view.freeze === 'string' ? columns.findIndex(property => sameProperty(property, view.freeze as string)) + 1 : 0
  const offsets = columns.slice(0, frozenCount).reduce<number[]>((list, property, index) => [...list, index ? list[index - 1] + (widthOf(columns[index - 1]) ?? 200) : editable ? 34 : 0], [])
  // 分组里新建时带上本组的值。
  const groupDefaults = () => {
    const property = view.groupBy && bare(view.groupBy.property)
    const value = property ? vault.file(group.rows[0]?.path)?.values[property] : undefined
    return property && value !== undefined && !isMultiple(catalog.kind(property)) ? { [property]: value } : undefined
  }
  return <div className="base-table-wrap">
    <table className="base-table" data-nowrap={view.wrap === false || undefined} data-row-height={typeof view.rowHeight === 'string' ? view.rowHeight : undefined}>
      <thead><tr>
        {editable && <th className="base-select"><input type="checkbox" aria-label="全选本组" checked={rows.length > 0 && rows.every(row => selection.paths.has(row.path))}
          onChange={event => selection.toggle(rows.map(row => row.path), event.target.checked)} /></th>}
        {columns.map((property, index) => <HeaderCell key={property} property={property} width={widthOf(property) ?? (index < frozenCount ? 200 : undefined)} frozen={offsets[index]}
          onWidth={width => configure(value => setColumnSize(value, view.name, /^(file|formula|note)\./.test(property) ? property : `note.${property}`, width))} />)}
        {editable && <th className="base-add-column"><Popover label="新建字段" align="end" trigger={<button type="button" aria-label="新建字段" title="新建字段"><Plus size={15} /></button>}>
          {close => <NewField close={close} />}
        </Popover></th>}
      </tr></thead>
      <tbody>{shown.map(row => <tr key={row.path} data-selected={selection.paths.has(row.path) || undefined} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}>
        {editable && <td className="base-select"><input type="checkbox" aria-label={`选择 ${noteName(row.path)}`} checked={selection.paths.has(row.path)} onChange={event => selection.toggle([row.path], event.target.checked)} /></td>}
        {columns.map((property, index) => <td key={property} data-frozen={index < frozenCount || undefined} style={index < frozenCount ? { left: offsets[index] } : undefined}>{index === 0 && tree
          ? <TreeCell entry={tree.get(row.path)!} closed={closedParents.has(row.path)} onToggle={() => toggleParent(row.path)}><PropertyCell row={row} property={property} /></TreeCell>
          : <PropertyCell row={row} property={property} />}</td>)}{editable && <td className="base-add-column" />}</tr>)}</tbody>
      {group.summaries.size > 0 && <tfoot><tr>{editable && <td className="base-select" />}{columns.map(property => {
        const value = group.summaries.get(property) ?? group.summaries.get(bare(property)) ?? group.summaries.get(`note.${bare(property)}`)
        const name = lookup(view.summaries, property)
        return <td key={property}>{value && name && <span><small>{SUMMARY_LABELS[name] ?? name}</small> {summaryText(value)}</span>}</td>
      })}{editable && <td />}</tr></tfoot>}
    </table>
    {editable && <button type="button" className="base-quiet" onClick={() => void create(groupDefaults())}><Plus size={14} aria-hidden="true" />新建</button>}
  </div>
}

export function TableView() {
  const { base, view, result, catalog } = useBase()
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const selection: Selection = {
    paths: selected,
    toggle: (paths, on) => setSelected(current => { const next = new Set(current); for (const path of paths) if (on) next.add(path); else next.delete(path); return next }),
  }
  // 筛选或删除后不在结果里的行不再算选中。
  const chosen = result.rows.map(row => row.path).filter(path => selected.has(path))
  const { take, more } = useRowLimit(result.rows.length)
  const label = view.groupBy ? labelOf(base, view.groupBy.property) : ''
  const subProperty = view.groupBy && typeof view.subGroupBy === 'string' ? view.subGroupBy : undefined
  // 单选、状态分组按字段定义的选项顺序，未定义的值排最后。
  const optionNames = view.groupBy ? catalog.options(view.groupBy.property).map(option => option.name) : []
  const rank = (group: QueryGroup) => { const at = optionNames.indexOf(groupName(group.key, label)); return at < 0 ? optionNames.length : view.groupBy?.direction === 'DESC' ? optionNames.length - 1 - at : at }
  const groups = optionNames.length ? [...result.groups].sort((a, b) => rank(a) - rank(b)) : result.groups
  if (!result.rows.length) return <div>
    <Table group={{ key: null, rows: [], summaries: new Map() }} rows={[]} selection={selection} />
    <p className="base-empty">没有符合条件的文件。</p>
  </div>
  let used = 0
  return <>
    {chosen.length > 0 && <BulkBar paths={chosen} onDone={() => setSelected(new Set())} />}
    {groups.map((group, index) => {
      const name = view.groupBy ? groupName(group.key, label) : ''
      const rows = closed[name] ? [] : take(group.rows, used)
      used += rows.length
      return <section key={`${index}:${name}`}>
        {view.groupBy && <button type="button" className="base-group" aria-expanded={!closed[name]} onClick={() => setClosed(current => ({ ...current, [name]: !current[name] }))}>
          {closed[name] ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
          <span className="base-chip" data-tone={toneOf(name)}>{name}</span><small>{group.rows.length}</small>
        </button>}
        {!closed[name] && rows.length > 0 && (subProperty
          ? subGroups(rows, subProperty, labelOf(base, subProperty)).map(([sub, items]) => <div className="base-subgroup" key={sub}>
            <p><span className="base-chip" data-tone={toneOf(sub)}>{sub}</span><small>{items.length}</small></p>
            <Table group={{ key: group.key, rows: items, summaries: new Map() }} rows={items} selection={selection} />
          </div>)
          : <Table group={group} rows={rows} selection={selection} />)}
      </section>
    })}
    {more}
  </>
}

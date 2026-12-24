import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Plus } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { setColumnSize, setOrder, type QueryGroup, type RowScope } from '@type32/obsidian-bases-parser'
import { propertyIcon } from '../components/fieldIcons'
import { ContextPopover, Popover } from '../components/Popover'
import { PropertyCell } from '../components/PropertyCell'
import { toneOf } from '../components/ValueView'
import { BulkBar } from './BulkBar'
import { NewField } from '../fields/NewField'
import { columnsOf, maxLinesOf, moveColumn, sortOf } from '../model/config'
import { groupUnitOf } from '../model/derive'
import { isComputed, isMultiple } from '../model/schema'
import { treeRows, type TreeRow } from '../model/relations'
import { rowTone } from '../model/colors'
import { bare, isName, isNoteProperty, labelOf, lookup, sameProperty } from '../model/properties'
import { BUILTIN_LABELS, summaryText } from '../model/summaries'
import { useBase } from '../session'
import { ColumnMenu } from './ColumnMenu'
import { GroupMenu } from './GroupMenu'
import { arrangeGroups, namedGroups, subGroups } from './groups'
import { SummaryLine } from './SummaryLine'
import { useRowLimit } from './useRowLimit'
import '../styles/table.css'

const COLUMN_DRAG = 'application/x-hermes-base-column'
const ROW_DRAG = 'application/x-hermes-base-row'
const MIN_COLUMN_WIDTH = 48

function defaultColumnWidth(property: string, kind: string): number {
  if (isName(property)) return 220
  switch (kind) {
    case 'checkbox': return 64
    case 'number': return 96
    case 'select':
    case 'status': return 120
    case 'date': return 128
    case 'datetime':
    case 'created_time':
    case 'updated_time': return 164
    case 'id': return 136
    case 'url':
    case 'email': return 180
    default: return 160
  }
}

function HeaderCell({ property, width, onDragWidth, onWidth, frozen }: { property: string; width: number; onDragWidth: (width: number | undefined) => void; onWidth: (width: number | null) => void; frozen?: number }) {
  const { base, view, catalog, configure } = useBase()
  const [over, setOver] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [clipped, setClipped] = useState(false)
  const cell = useRef<HTMLTableCellElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const Icon = propertyIcon(property, catalog.kind(property))
  const label = labelOf(base, property)
  const direction = sortOf(view).find(item => sameProperty(item.property, property))?.direction
  useLayoutEffect(() => {
    const node = labelRef.current
    if (!node) return
    const check = () => setClipped(node.scrollWidth > node.clientWidth + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(node)
    return () => observer.disconnect()
  }, [width, label, direction])
  const resize = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const start = event.clientX, initial = Math.round(cell.current?.getBoundingClientRect().width || cell.current?.offsetWidth || width)
    const handle = event.currentTarget
    handle.setPointerCapture?.(event.pointerId)
    let next = initial
    const move = (moved: globalThis.PointerEvent) => {
      next = Math.max(MIN_COLUMN_WIDTH, Math.round(initial + moved.clientX - start))
      onDragWidth(next)
    }
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
      if (next !== initial) onWidth(next)
      onDragWidth(undefined)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  }
  return <th ref={cell} scope="col" data-over={over || undefined} aria-sort={direction ? direction === 'ASC' ? 'ascending' : 'descending' : undefined}
    data-frozen={frozen !== undefined || undefined}
    style={frozen !== undefined ? { left: frozen } : undefined}
    onDragOver={event => { if (event.dataTransfer.types.includes(COLUMN_DRAG)) { event.preventDefault(); setOver(true) } }}
    onDragLeave={() => setOver(false)}
    onDrop={event => {
      setOver(false)
      const moved = event.dataTransfer.getData(COLUMN_DRAG)
      if (moved) configure(value => setOrder(value, view.name, moveColumn(columnsOf(view), moved, property)))
    }}>
    <ContextPopover label="列操作" onOpenChange={setMenuOpen} trigger={<button type="button" title={clipped ? label : undefined} data-context-open={menuOpen || undefined} draggable onDragStart={event => event.dataTransfer.setData(COLUMN_DRAG, property)}>
      <Icon size={14} aria-hidden="true" /><span ref={labelRef} className="base-th-label" data-clipped={clipped || undefined}>{label}</span>
      {direction === 'ASC' ? <ArrowUp size={13} aria-hidden="true" /> : direction === 'DESC' ? <ArrowDown size={13} aria-hidden="true" /> : null}
    </button>}>
      {close => <ColumnMenu property={property} close={close} />}
    </ContextPopover>
    <span className="base-resize" aria-hidden="true" onPointerDown={resize} onClick={event => event.stopPropagation()} onDoubleClick={event => { event.stopPropagation(); onWidth(null) }} />
  </th>
}

function TreeCell({ entry, closed, onToggle, children }: { entry: TreeRow<RowScope>; closed: boolean; onToggle: () => void; children: ReactNode }) {
  const { recordName } = useBase()
  return <span className="base-tree" style={{ paddingLeft: entry.depth * 18 }}>
    {entry.children
      ? <button type="button" className="base-tree-toggle" aria-expanded={!closed} aria-label={`${closed ? '展开' : '收起'} ${recordName(entry.row.path)} 的子项`} onClick={onToggle}>{closed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button>
      : <span className="base-tree-toggle" />}
    {children}
  </span>
}

type Selection = { paths: Set<string>; toggle: (paths: string[], on: boolean) => void }

function Table({ group, rows, selection, footer }: { group: QueryGroup & { name?: string }; rows: RowScope[]; selection: Selection; footer?: ReactNode }) {
  const { view, editable, locked, configure, create, update, reorder, vault, catalog, recordName } = useBase()
  const [over, setOver] = useState<{ path: string; after: boolean }>()
  const columns = columnsOf(view)
  const selectWidth = editable ? reorder ? 52 : 34 : 0
  const parentField = typeof view.parent === 'string' ? bare(view.parent) : undefined
  const [closedParents, setClosedParents] = useState<Set<string>>(() => new Set())
  const entries = parentField ? treeRows(vault, rows, parentField, closedParents) : undefined
  const tree = entries && new Map(entries.map(entry => [entry.row.path, entry]))
  const shown = entries ? entries.map(entry => entry.row) : rows
  const toggleParent = (path: string) => setClosedParents(current => { const next = new Set(current); if (!next.delete(path)) next.add(path); return next })
  const [dragging, setDragging] = useState<{ property: string; width: number }>()
  const savedWidthOf = (property: string) => lookup(view.columnSize as Record<string, number> | undefined, property)
  const widthOf = (property: string) => dragging?.property === property
    ? dragging.width
    : savedWidthOf(property) ?? defaultColumnWidth(property, catalog.kind(property))
  const addWidth = editable ? 36 : 0
  const tableWidth = selectWidth + columns.reduce((sum, property) => sum + widthOf(property), 0) + addWidth
  // 冻结到某一列：它和左边的列横向滚动时固定，偏移直接使用实际渲染列宽。
  const frozenCount = typeof view.freeze === 'string' ? columns.findIndex(property => sameProperty(property, view.freeze as string)) + 1 : 0
  const offsets = columns.slice(0, frozenCount).reduce<number[]>((list, _property, index) => [...list, index ? list[index - 1] + widthOf(columns[index - 1]) : selectWidth], [])
  const wrap = view.wrap !== false
  const linesOf = (property: string) => wrap ? maxLinesOf(view, property) : 0
  // 分组里新建时带上本组的值。
  const groupDefaults = () => {
    const property = view.groupBy && !groupUnitOf(view) && isNoteProperty(view.groupBy.property) ? bare(view.groupBy.property) : undefined
    const source = property && catalog.kind(property) === 'relation' ? vault.host.file(group.rows[0]?.path)?.frontmatter : vault.file(group.rows[0]?.path)?.values
    const value = property ? source?.[property] : undefined
    return property && value !== undefined && !isMultiple(catalog.kind(property)) && !isComputed(catalog.kind(property)) ? { [property]: value } : undefined
  }
  const groupLabelOf = () => group.name ?? ''
  // 拖到别的分组时，先改成那一组的值，再放到指定位置。
  const drop = async (moved: string, before: string | null) => {
    if (!reorder || moved === before) return
    if (view.groupBy && !shown.some(row => row.path === moved)) {
      const defaults = groupDefaults()
      const property = bare(view.groupBy.property)
      if (defaults) await update(moved, defaults)
      else if (!group.rows.length || groupUnitOf(view) || !isNoteProperty(view.groupBy.property) || vault.file(group.rows[0].path)?.values[property] !== undefined) return
      else await update(moved, { [property]: undefined })
    }
    await reorder(moved, before, groupLabelOf())
  }
  return <div className="base-table-wrap">
    <table className="base-table" style={{ width: tableWidth }} data-nowrap={!wrap || undefined} data-row-height={typeof view.rowHeight === 'string' ? view.rowHeight : undefined}>
      <colgroup>
        {editable && <col style={{ width: selectWidth }} />}
        {columns.map(property => <col key={property} style={{ width: widthOf(property) }} />)}
        {editable && <col style={{ width: addWidth }} />}
      </colgroup>
      <thead><tr>
        {editable && <th className="base-select" data-drag={reorder ? true : undefined}><input type="checkbox" aria-label="全选本组" checked={rows.length > 0 && rows.every(row => selection.paths.has(row.path))}
          onChange={event => selection.toggle(rows.map(row => row.path), event.target.checked)} /></th>}
        {columns.map((property, index) => <HeaderCell key={property} property={property} width={widthOf(property)} frozen={offsets[index]}
          onDragWidth={width => setDragging(width === undefined ? undefined : { property, width })}
          onWidth={width => configure(value => setColumnSize(value, view.name, /^(file|formula|note)\./.test(property) ? property : `note.${property}`, width))} />)}
        {editable && <th className="base-add-column">{!locked && <Popover label="新建字段" align="end" trigger={<button type="button" aria-label="新建字段" title="新建字段"><Plus size={15} /></button>}>
          {close => <NewField close={close} />}
        </Popover>}</th>}
      </tr></thead>
      <tbody>{shown.map((row, position) => <tr key={row.path} data-selected={selection.paths.has(row.path) || undefined} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}
        data-drop-line={over?.path === row.path ? over.after ? 'after' : 'before' : undefined}
        onDragOver={reorder ? event => {
          if (!event.dataTransfer.types.includes(ROW_DRAG)) return
          event.preventDefault()
          const box = event.currentTarget.getBoundingClientRect()
          setOver({ path: row.path, after: event.clientY > box.top + box.height / 2 })
        } : undefined}
        onDragLeave={reorder ? () => setOver(undefined) : undefined}
        onDrop={reorder ? event => {
          const moved = event.dataTransfer.getData(ROW_DRAG)
          const after = over?.after
          setOver(undefined)
          if (moved) void drop(moved, after ? shown[position + 1]?.path ?? null : row.path)
        } : undefined}>
        {editable && <td className="base-select" data-drag={reorder ? true : undefined}>
          {reorder && <button type="button" className="base-grip" draggable aria-label={`拖动 ${recordName(row.path)} 调整顺序；上下方向键移动一格`}
            onDragStart={event => { event.dataTransfer.setData(ROW_DRAG, row.path); event.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setOver(undefined)}
            onKeyDown={event => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
              event.preventDefault()
              const next = event.key === 'ArrowUp' ? position - 1 : position + 2
              if (next >= 0 && next <= shown.length) void drop(row.path, shown[next]?.path ?? null)
            }}><GripVertical size={13} aria-hidden="true" /></button>}
          <input type="checkbox" aria-label={`选择 ${recordName(row.path)}`} checked={selection.paths.has(row.path)} onChange={event => selection.toggle([row.path], event.target.checked)} />
        </td>}
        {columns.map((property, index) => {
          const lines = linesOf(property)
          const style: CSSProperties | undefined = index < frozenCount || lines > 0
            ? { ...index < frozenCount ? { left: offsets[index] } : {}, ...lines > 0 ? { '--cell-lines': lines } as CSSProperties : {} }
            : undefined
          return <td key={property} data-frozen={index < frozenCount || undefined} data-lines={lines > 0 ? lines : undefined} style={style}>{index === 0 && tree
            ? <TreeCell entry={tree.get(row.path)!} closed={closedParents.has(row.path)} onToggle={() => toggleParent(row.path)}><PropertyCell row={row} property={property} /></TreeCell>
            : <PropertyCell row={row} property={property} />}</td>
        })}{editable && <td className="base-add-column" />}</tr>)}</tbody>
      {group.summaries.size > 0 && <tfoot><tr>{editable && <td className="base-select" />}{columns.map(property => {
        const value = group.summaries.get(property) ?? group.summaries.get(bare(property)) ?? group.summaries.get(`note.${bare(property)}`)
        const name = lookup(view.summaries, property)
        return <td key={property}>{value && name && <span><small>{BUILTIN_LABELS[name] ?? name}</small> {summaryText(value, name)}</span>}</td>
      })}{editable && <td />}</tr></tfoot>}
    </table>
    {editable && <button type="button" className="base-quiet" onClick={() => void create(groupDefaults())}><Plus size={14} aria-hidden="true" />新建</button>}
    {footer}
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
  // 单选、状态分组按字段定义的选项顺序，未定义的值排最后；手动调整过的顺序优先。
  const optionNames = view.groupBy ? catalog.options(view.groupBy.property).map(option => option.name) : []
  const groups = view.groupBy ? arrangeGroups(view, namedGroups(result.groups, label), optionNames) : result.groups.map(group => ({ ...group, name: '' }))
  const names = groups.map(group => group.name)
  if (!result.rows.length) return <div>
    <Table group={{ key: null, rows: [], summaries: new Map() }} rows={[]} selection={selection} />
    <p className="base-empty">没有符合条件的文件。</p>
  </div>
  let used = 0
  const ungrouped = !view.groupBy && !subProperty
  if (ungrouped) {
    const group = groups[0]
    const rows = closed[group.name] ? [] : take(group.rows, 0)
    return <>
      {chosen.length > 0 && <BulkBar paths={chosen} onDone={() => setSelected(new Set())} />}
      <Table group={group} rows={rows} selection={selection} footer={more} />
    </>
  }
  return <>
    {chosen.length > 0 && <BulkBar paths={chosen} onDone={() => setSelected(new Set())} />}
    {groups.map((group, index) => {
      const { name } = group
      const rows = closed[name] ? [] : take(group.rows, used)
      used += rows.length
      return <section key={`${index}:${name}`}>
        {view.groupBy && <div className="base-group-head">
          <button type="button" className="base-group" aria-expanded={!closed[name]} onClick={() => setClosed(current => ({ ...current, [name]: !current[name] }))}>
            {closed[name] ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
            <span className="base-chip" data-tone={toneOf(name)}>{name}</span><small>{group.rows.length}</small>
          </button>
          <GroupMenu names={names} name={name} />
          {closed[name] && <SummaryLine group={group} />}
        </div>}
        {!closed[name] && rows.length > 0 && (subProperty
          ? subGroups(rows, subProperty, labelOf(base, subProperty)).map(([sub, items]) => <div className="base-subgroup" key={sub}>
            <p><span className="base-chip" data-tone={toneOf(sub)}>{sub}</span><small>{items.length}</small></p>
            <Table group={{ key: group.key, rows: items, summaries: new Map(), name }} rows={items} selection={selection} />
          </div>)
          : <Table group={group} rows={rows} selection={selection} />)}
      </section>
    })}
    {more}
  </>
}

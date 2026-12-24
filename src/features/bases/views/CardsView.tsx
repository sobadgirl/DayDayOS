import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import type { QueryGroup } from '@type32/obsidian-bases-parser'
import { DragGhost } from '../components/DragGhost'
import { RecordCard } from '../components/RecordCard'
import { useDrag } from '../components/useDrag'
import { toneOf } from '../components/ValueView'
import { groupUnitOf } from '../model/derive'
import { bare, isNoteProperty, labelOf } from '../model/properties'
import { COLORS, isComputed, isMultiple } from '../model/schema'
import { useBase } from '../session'
import { GroupMenu } from './GroupMenu'
import { arrangeGroups, namedGroups } from './groups'
import { SummaryLine } from './SummaryLine'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

export function CardsView() {
  const { base, view, result, vault, catalog, editable, create, reorder, recordName } = useBase()
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const { take, more } = useRowLimit(result.rows.length)
  const size = Number(view.cardSize) || 220
  const gridStyle = { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${size}px), 1fr))` }
  // 拖到一张卡片上排到它前面，拖到“新建”上排到末尾。
  const { drag, start, swallowClick } = useDrag<string>((path, before) => { if (path !== before) void reorder?.(path, before || null, '') })
  const manual = reorder && !view.groupBy
  const groupProperty = view.groupBy?.property
  const groupLabel = groupProperty ? labelOf(base, groupProperty) : ''
  const groupField = groupProperty && isNoteProperty(groupProperty) ? catalog.field(groupProperty) : undefined
  const toneFor = (name: string) => {
    const color = groupField?.options.find(option => option.name === name)?.color
    return color ? COLORS.indexOf(color) : toneOf(name)
  }
  const groupDefaults = (group: Pick<QueryGroup, 'rows'>) => {
    const property = groupProperty && !groupUnitOf(view) && isNoteProperty(groupProperty) ? bare(groupProperty) : undefined
    const first = group.rows[0]?.path
    const source = property && first
      ? (catalog.kind(property) === 'relation' ? vault.host.file(first)?.frontmatter : vault.file(first)?.values)
      : undefined
    const value = property ? source?.[property] : undefined
    return property && value !== undefined && !isMultiple(catalog.kind(property)) && !isComputed(catalog.kind(property)) ? { [property]: value } : undefined
  }

  if (view.groupBy && result.rows.length > 0) {
    const optionNames = catalog.options(view.groupBy.property).map(option => option.name)
    const groups = arrangeGroups(view, namedGroups(result.groups, groupLabel), optionNames)
    const names = groups.map(group => group.name)
    let used = 0
    return <>
      {groups.map((group, index) => {
        const { name } = group
        const rows = closed[name] ? [] : take(group.rows, used)
        used += rows.length
        return <section key={`${index}:${name}`}>
          <div className="base-group-head">
            <button type="button" className="base-group" aria-expanded={!closed[name]} onClick={() => setClosed(current => ({ ...current, [name]: !current[name] }))}>
              {closed[name] ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
              <span className="base-chip" data-tone={toneFor(name)}>{name}</span><small>{group.rows.length}</small>
            </button>
            <GroupMenu names={names} name={name} />
            {closed[name] && <SummaryLine group={group} />}
          </div>
          {!closed[name] && <div className="base-cards" style={gridStyle}>
            {rows.map(row => <RecordCard key={row.path} row={row} />)}
            {editable && <button type="button" className="base-card-new" onClick={() => void create(groupDefaults(group))}><Plus size={15} aria-hidden="true" />新建</button>}
          </div>}
        </section>
      })}
      {more}
    </>
  }

  return <>
    <div className="base-cards" onClickCapture={swallowClick} style={gridStyle}>
      {take(result.rows).map(row => manual
        ? <div key={row.path} data-drop={row.path} data-drop-line={drag?.over === row.path ? 'before' : undefined}><RecordCard row={row} onPointerDown={start(row.path, recordName(row.path))} /></div>
        : <RecordCard key={row.path} row={row} />)}
      {editable && <button type="button" className="base-card-new" data-drop={manual ? '' : undefined} onClick={() => void create()}><Plus size={15} aria-hidden="true" />新建</button>}
    </div>
    {drag && <DragGhost x={drag.x} y={drag.y} label={drag.label} />}
    {more}
  </>
}

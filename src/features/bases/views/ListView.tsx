import { Plus } from 'lucide-react'
import { DragGhost } from '../components/DragGhost'
import { PropertyCell, RecordTitle } from '../components/PropertyCell'
import { useDrag } from '../components/useDrag'
import { rowTone } from '../model/colors'
import { columnsOf } from '../model/config'
import { isEmptyValue, isName, labelOf } from '../model/properties'
import { useBase } from '../session'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

export function ListView() {
  const { base, view, result, editable, create, reorder, recordName } = useBase()
  const { take, more } = useRowLimit(result.rows.length)
  const fields = columnsOf(view).filter(property => !isName(property))
  const { drag, start, swallowClick } = useDrag<string>((path, before) => { if (path !== before) void reorder?.(path, before || null, '') })
  const manual = reorder && !view.groupBy
  return <>
    <ul className="base-rows" onClickCapture={swallowClick}>{take(result.rows).map(row => <li key={row.path} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}
      className={manual ? 'base-draggable' : undefined} onPointerDown={manual ? start(row.path, recordName(row.path)) : undefined}
      data-drop={manual ? row.path : undefined} data-drop-line={drag?.over === row.path ? 'before' : undefined}>
      <RecordTitle path={row.path} />
      <span className="base-rows-meta">{fields.map(property => isEmptyValue(row.property(property)) ? null
        : <span key={property} title={labelOf(base, property)}><PropertyCell row={row} property={property} /></span>)}</span>
    </li>)}</ul>
    {editable && <button type="button" className="base-quiet" data-drop={manual ? '' : undefined} onClick={() => void create()}><Plus size={14} aria-hidden="true" />新建</button>}
    {drag && <DragGhost x={drag.x} y={drag.y} label={drag.label} />}
    {more}
  </>
}

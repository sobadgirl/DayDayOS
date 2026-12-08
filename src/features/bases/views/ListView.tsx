import { Plus } from 'lucide-react'
import { PropertyCell, RecordTitle } from '../components/PropertyCell'
import { rowTone } from '../model/colors'
import { columnsOf } from '../model/config'
import { isEmptyValue, isName, labelOf } from '../model/properties'
import { useBase } from '../session'
import { useRowLimit } from './useRowLimit'

export function ListView() {
  const { base, view, result, editable, create } = useBase()
  const { take, more } = useRowLimit(result.rows.length)
  const fields = columnsOf(view).filter(property => !isName(property))
  return <>
    <ul className="base-rows">{take(result.rows).map(row => <li key={row.path} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}>
      <RecordTitle path={row.path} />
      <span className="base-rows-meta">{fields.map(property => isEmptyValue(row.property(property)) ? null
        : <span key={property} title={labelOf(base, property)}><PropertyCell row={row} property={property} /></span>)}</span>
    </li>)}</ul>
    {editable && <button type="button" className="base-quiet" onClick={() => void create()}><Plus size={14} aria-hidden="true" />新建</button>}
    {more}
  </>
}

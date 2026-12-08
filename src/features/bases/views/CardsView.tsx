import { Plus } from 'lucide-react'
import { RecordCard } from '../components/RecordCard'
import { useBase } from '../session'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

export function CardsView() {
  const { view, result, editable, create } = useBase()
  const { take, more } = useRowLimit(result.rows.length)
  const size = Number(view.cardSize) || 220
  return <>
    <div className="base-cards" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${size}px), 1fr))` }}>
      {take(result.rows).map(row => <RecordCard key={row.path} row={row} />)}
      {editable && <button type="button" className="base-card-new" onClick={() => void create()}><Plus size={15} aria-hidden="true" />新建</button>}
    </div>
    {more}
  </>
}

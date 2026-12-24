import { Plus } from 'lucide-react'
import { DragGhost } from '../components/DragGhost'
import { RecordCard } from '../components/RecordCard'
import { useDrag } from '../components/useDrag'
import { useBase } from '../session'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

export function CardsView() {
  const { view, result, editable, create, reorder, recordName } = useBase()
  const { take, more } = useRowLimit(result.rows.length)
  const size = Number(view.cardSize) || 220
  // 拖到一张卡片上排到它前面，拖到“新建”上排到末尾。
  const { drag, start, swallowClick } = useDrag<string>((path, before) => { if (path !== before) void reorder?.(path, before || null, '') })
  const manual = reorder && !view.groupBy
  return <>
    <div className="base-cards" onClickCapture={swallowClick} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${size}px), 1fr))` }}>
      {take(result.rows).map(row => manual
        ? <div key={row.path} data-drop={row.path} data-drop-line={drag?.over === row.path ? 'before' : undefined}><RecordCard row={row} onPointerDown={start(row.path, recordName(row.path))} /></div>
        : <RecordCard key={row.path} row={row} />)}
      {editable && <button type="button" className="base-card-new" data-drop={manual ? '' : undefined} onClick={() => void create()}><Plus size={15} aria-hidden="true" />新建</button>}
    </div>
    {drag && <DragGhost x={drag.x} y={drag.y} label={drag.label} />}
    {more}
  </>
}

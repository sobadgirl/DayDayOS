/* 画廊和看板共用的卡片。 */
import type { PointerEvent } from 'react'
import { toText, type RowScope } from '@type32/obsidian-bases-parser'
import { rowTone } from '../model/colors'
import { columnsOf } from '../model/config'
import { isEmptyValue, isName, labelOf } from '../model/properties'
import { useBase } from '../session'
import { PropertyCell } from './PropertyCell'
import { noteName, VaultImage } from './ValueView'

function Cover({ row, property }: { row: RowScope; property: string }) {
  const { view } = useBase()
  const image = row.property(property)
  const source = image.type === 'Link' ? image.path : image.type === 'Image' ? image.src : image.type === 'File' ? image.path
    : image.type === 'String' || image.type === 'URL' ? image.value.replace(/^!?\[\[|(\|[^\]]*)?\]\]$/g, '') : undefined
  const color = source && /^#[0-9a-f]{3,8}$/i.test(source) ? source : undefined
  return <div className="base-card-cover" data-fit={view.imageFit === 'contain' ? 'contain' : 'cover'} style={{ aspectRatio: `1 / ${Number(view.imageAspectRatio) || 0.56}`, background: color }}>
    {source && !color && <VaultImage source={source} from={row.path} />}
  </div>
}

export function RecordCard({ row, onPointerDown }: { row: RowScope; onPointerDown?: (event: PointerEvent<HTMLElement>) => void }) {
  const { base, view, openRecord } = useBase()
  const columns = columnsOf(view)
  const named = columns.find(isName)
  const fields = columns.filter((property, index) => named ? !isName(property) : index > 0)
  return <article className={`base-card${onPointerDown ? ' base-draggable' : ''}`} onPointerDown={onPointerDown} onClick={() => openRecord(row.path)} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}>
    {typeof view.image === 'string' && <Cover row={row} property={view.image} />}
    <div className="base-card-body">
      <button type="button" className="base-card-title" onClick={event => { event.stopPropagation(); openRecord(row.path) }}>{named ? noteName(row.path) : toText(row.property(columns[0]))}</button>
      {fields.map(property => isEmptyValue(row.property(property)) ? null
        : <div className="base-card-field" key={property} title={labelOf(base, property)}><PropertyCell row={row} property={property} /></div>)}
    </div>
  </article>
}

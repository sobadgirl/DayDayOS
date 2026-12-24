/* 画廊和看板共用的卡片。 */
import type { PointerEvent } from 'react'
import { toText, type RowScope } from '@type32/obsidian-bases-parser'
import { rowTone } from '../model/colors'
import { columnsOf, resolveCardFieldLayout, resolveCardFieldWrap, resolveCardShowLabel } from '../model/config'
import { isEmptyValue, isName, labelOf } from '../model/properties'
import { useBase } from '../session'
import { AttachmentPreview } from './AttachmentPreview'
import { BodyExcerpt } from './BodyExcerpt'
import { PropertyCell, RecordIcon } from './PropertyCell'

function Cover({ row, property }: { row: RowScope; property: string }) {
  const { view } = useBase()
  const fit = view.imageFit === 'contain' ? 'contain' : 'cover'
  const aspectRatio = `1 / ${Number(view.imageAspectRatio) || 0.56}`
  return <AttachmentPreview value={row.property(property)} from={row.path} fit={fit} aspectRatio={aspectRatio} />
}

function CardField({ property, row }: { property: string; row: RowScope }) {
  const { base, view, catalog } = useBase()
  const label = labelOf(base, property)
  const effectiveKind = property === 'file.ctime' || property === 'file.mtime' ? 'datetime' : catalog.resultKind(property)
  const layout = resolveCardFieldLayout(view, property, effectiveKind)
  const showLabel = resolveCardShowLabel(view, property)
  const wrap = resolveCardFieldWrap(view, property)
  return (
    <div
      className="base-card-field"
      data-layout={layout}
      data-kind={effectiveKind}
      data-show-label={showLabel ? 'true' : 'false'}
      data-nowrap={!wrap || undefined}
      title={showLabel ? undefined : label}
    >
      {showLabel && <span className="base-card-field-label" title={label}>{label}</span>}
      <div className="base-card-field-value">
        <PropertyCell row={row} property={property} />
      </div>
    </div>
  )
}

export function RecordCard({ row, onPointerDown }: { row: RowScope; onPointerDown?: (event: PointerEvent<HTMLElement>) => void }) {
  const { view, openRecord, recordName } = useBase()
  const columns = columnsOf(view)
  const named = columns.find(isName)
  const fields = columns.filter((property, index) => named ? !isName(property) : index > 0)
  // 预览：指定了封面属性就用它；否则按“卡片预览”取记录自己的封面或正文开头。
  const preview = typeof view.image === 'string' ? 'image' : view.preview === 'cover' || view.preview === 'body' ? view.preview : 'none'
  return <article className={`base-card${onPointerDown ? ' base-draggable' : ''}`} onPointerDown={onPointerDown} onClick={() => openRecord(row.path)} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}>
    {preview === 'image' && <Cover row={row} property={view.image as string} />}
    {preview === 'cover' && <Cover row={row} property="cover" />}
    {preview === 'body' && <div className="base-card-preview"><BodyExcerpt path={row.path} limit={220} /></div>}
    <div className="base-card-body">
      <button type="button" className="base-card-title" onClick={event => { event.stopPropagation(); openRecord(row.path) }}><RecordIcon path={row.path} />{named ? recordName(row.path) : toText(row.property(columns[0]))}</button>
      {fields.map(property => isEmptyValue(row.property(property)) ? null
        : <CardField key={property} property={property} row={row} />)}
    </div>
  </article>
}

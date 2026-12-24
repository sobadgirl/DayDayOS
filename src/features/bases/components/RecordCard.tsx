/* 画廊和看板共用的卡片。 */
import type { PointerEvent } from 'react'
import { toText, type RowScope } from '@type32/obsidian-bases-parser'
import { rowTone } from '../model/colors'
import { columnsOf, resolveCardFieldLayout, resolveCardFieldWrap, resolveCardShowLabel } from '../model/config'
import { errorKey } from '../model/derive'
import { isEmptyValue, isName, isNoteProperty, labelOf } from '../model/properties'
import { isComputed } from '../model/schema'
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
  const { base, view, catalog, editable, errors } = useBase()
  const label = labelOf(base, property)
  const effectiveKind = property === 'file.ctime' || property === 'file.mtime' ? 'datetime' : catalog.resultKind(property)
  const layout = resolveCardFieldLayout(view, property, effectiveKind)
  const showLabel = resolveCardShowLabel(view, property)
  const wrap = resolveCardFieldWrap(view, property)
  const field = isNoteProperty(property) ? catalog.field(property) : undefined
  const empty = isEmptyValue(row.property(property))
  const hasFormulaError = Boolean(field && isComputed(field.type) && errors.get(errorKey(row.path, field.name)))
  const showEmptyDash = empty && !hasFormulaError && effectiveKind !== 'button'
    && (effectiveKind === 'checkbox'
      ? !editable
      : !editable || !isNoteProperty(property) || !row.path.toLowerCase().endsWith('.md') || isComputed(catalog.kind(property)) || field?.type === 'id')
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
        {showEmptyDash
          ? <span className="base-placeholder">—</span>
          : <PropertyCell row={row} property={property} placeholder="—" />}
      </div>
    </div>
  )
}

function cleanLinkText(raw: string): string {
  return raw.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, path: string, alias?: string) => {
    const label = (alias ?? path).trim()
    return label.split('/').at(-1)?.replace(/\.md$/i, '') || label
  })
}

function cardTitleOf(row: RowScope, named: string | undefined, firstCol: string | undefined, recordName: (path: string) => string): string {
  if (named) return recordName(row.path) || '未命名记录'
  if (!firstCol) return recordName(row.path) || '未命名记录'
  const val = row.property(firstCol)
  if (!val || val.type === 'Null') return recordName(row.path) || '未命名记录'
  if (val.type === 'Link') return val.display || val.path.split('/').at(-1)?.replace(/\.md$/i, '') || recordName(row.path) || '未命名记录'
  if (val.type === 'File') return val.path.split('/').at(-1)?.replace(/\.md$/i, '') || recordName(row.path) || '未命名记录'
  if (val.type === 'List') {
    const labels = val.items.map(item => {
      if (item.type === 'Link') return item.display || item.path.split('/').at(-1)?.replace(/\.md$/i, '') || ''
      if (item.type === 'File') return item.path.split('/').at(-1)?.replace(/\.md$/i, '') || ''
      const t = cleanLinkText(toText(item)).trim()
      return t === 'null' || t === 'undefined' ? '' : t
    }).filter(Boolean)
    return labels.length ? labels.join('、') : (recordName(row.path) || '未命名记录')
  }
  const text = cleanLinkText(toText(val)).trim()
  if (!text || text === 'null' || text === 'undefined') return recordName(row.path) || '未命名记录'
  return text
}

export function RecordCard({ row, onPointerDown }: { row: RowScope; onPointerDown?: (event: PointerEvent<HTMLElement>) => void }) {
  const { view, openRecord, recordName } = useBase()
  const columns = columnsOf(view)
  const named = columns.find(isName)
  const fields = columns.filter((property, index) => named ? !isName(property) : index > 0)
  // 预览：指定了封面属性就用它；否则按“卡片预览”取记录自己的封面或正文开头。
  const preview = typeof view.image === 'string' ? 'image' : view.preview === 'cover' || view.preview === 'body' ? view.preview : 'none'
  const title = cardTitleOf(row, named, columns[0], recordName)
  return <article className={`base-card${onPointerDown ? ' base-draggable' : ''}`} onPointerDown={onPointerDown} onClick={() => openRecord(row.path)} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}>
    {preview === 'image' && <Cover row={row} property={view.image as string} />}
    {preview === 'cover' && <Cover row={row} property="cover" />}
    {preview === 'body' && <div className="base-card-preview"><BodyExcerpt path={row.path} limit={220} /></div>}
    <div className="base-card-body">
      <button type="button" className="base-card-title" onClick={event => { event.stopPropagation(); openRecord(row.path) }}><RecordIcon path={row.path} />{title}</button>
      {fields.map(property => <CardField key={property} property={property} row={row} />)}
    </div>
  </article>
}

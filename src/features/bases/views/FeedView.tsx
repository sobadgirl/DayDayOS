/* 动态（对应 Notion 的 Feed）：按顺序连续阅读记录的属性和正文开头。 */
import { Plus } from 'lucide-react'
import { AttachmentPreview } from '../components/AttachmentPreview'
import { BodyExcerpt } from '../components/BodyExcerpt'
import { PropertyCell, RecordTitle } from '../components/PropertyCell'
import { rowTone } from '../model/colors'
import { columnsOf } from '../model/config'
import { isEmptyValue, isName, labelOf } from '../model/properties'
import { useBase } from '../session'
import { useRowLimit } from './useRowLimit'
import '../styles/board.css'

export function FeedView() {
  const { base, view, result, editable, create } = useBase()
  const { take, more } = useRowLimit(result.rows.length, 20)
  const fields = columnsOf(view).filter(property => !isName(property))
  const previewProperty = typeof view.image === 'string' && view.image ? view.image : view.preview === 'cover' ? 'cover' : undefined
  const fit = view.imageFit === 'contain' ? 'contain' : 'cover'
  const aspectRatio = `1 / ${Number(view.imageAspectRatio) || 0.56}`
  return <div className="base-feed">
    {take(result.rows).map(row => <article key={row.path} data-row-tone={rowTone(view, row)} data-tone={rowTone(view, row)}>
      <header><RecordTitle path={row.path} /></header>
      {previewProperty && <AttachmentPreview value={row.property(previewProperty)} from={row.path} className="base-feed-preview" fit={fit} aspectRatio={aspectRatio} />}
      {fields.length > 0 && <div className="base-rows-meta">{fields.map(property => isEmptyValue(row.property(property)) ? null
        : <span key={property} title={labelOf(base, property)}><PropertyCell row={row} property={property} /></span>)}</div>}
      <BodyExcerpt path={row.path} limit={600} />
    </article>)}
    {!result.rows.length && <p className="base-empty">没有符合条件的文件。</p>}
    {editable && <button type="button" className="base-quiet" onClick={() => void create()}><Plus size={14} aria-hidden="true" />新建</button>}
    {more}
  </div>
}

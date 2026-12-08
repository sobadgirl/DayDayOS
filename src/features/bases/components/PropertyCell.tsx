/* 一条记录的一个属性：能改时点开编辑，否则只显示。 */
import { FileText, PanelRightOpen } from 'lucide-react'
import type { RowScope } from '@type32/obsidian-bases-parser'
import { bare, formatNumber, isEmptyValue, isName, isNoteProperty, labelOf } from '../model/properties'
import { addOption, hasOptions, type Option } from '../model/schema'
import { buttonChanges } from '../model/computed'
import type { Vault } from '../data/vault'
import { useBase } from '../session'
import { Popover } from './Popover'
import { PropertyEditor } from './PropertyEditor'
import { noteName, OptionChip, ValueView } from './ValueView'

export function RecordTitle({ path }: { path: string }) {
  const { openRecord } = useBase()
  return <button type="button" className="base-title" title={`打开 ${path}`} onClick={event => { event.stopPropagation(); openRecord(path) }}>
    <FileText size={14} aria-hidden="true" /><span>{noteName(path)}</span><PanelRightOpen size={13} className="base-title-open" aria-hidden="true" />
  </button>
}

/** 关联和附件字段的候选：关联是目录里的笔记，附件是其他文件；写成 `[[名称]]`，重名时带上路径。 */
function linkOptions(vault: Vault, folder: string | undefined, self: string, attachments: boolean): Option[] {
  const prefix = folder?.replace(/^\/+|\/+$/g, '')
  return vault.paths.filter(path => path !== self && (attachments ? !/\.(md|base)$/i.test(path) : path.toLowerCase().endsWith('.md')) && (!prefix || path.startsWith(`${prefix}/`)))
    .map(path => {
      const name = noteName(path)
      const full = attachments ? path : path.replace(/\.md$/i, '')
      return { name: vault.host.resolve(name, self) === path ? `[[${name}]]` : `[[${full}|${name}]]`, color: 'gray' as const }
    })
}

export function PropertyCell({ row, property, placeholder = '' }: { row: RowScope; property: string; placeholder?: string }) {
  const { base, vault, catalog, editable, update, configure, upload } = useBase()
  if (isName(property)) return <RecordTitle path={row.path} />
  const value = row.property(property)
  if (property === 'file.size' && value.type === 'Number') return <span className="base-number">{value.value < 1024 ? `${value.value} B` : `${(value.value / 1024).toFixed(1)} KB`}</span>
  const record = vault.file(row.path)
  const field = isNoteProperty(property) ? catalog.field(property) : undefined
  const raw = record?.values[bare(property)]
  // 单选、多选按定义的颜色显示原值。
  const display = field && hasOptions(field.type) && !isEmptyValue(value)
    ? <span className="base-list-value">{(Array.isArray(raw) ? raw : [raw]).map(String).map(item => <OptionChip key={item} text={item} color={field.options.find(option => option.name === item)?.color} />)}</span>
    : field?.type === 'number' && value.type === 'Number' ? <span className="base-number">{formatNumber(value.value, field.format)}</span>
      : field?.type === 'email' && typeof raw === 'string' && raw ? <a className="base-link" href={`mailto:${encodeURIComponent(raw).replace('%40', '@')}`} onClick={event => event.stopPropagation()}>{raw}</a>
        : field?.type === 'phone' && typeof raw === 'string' && raw ? <a className="base-link" href={`tel:${raw.replace(/[^+\d]/g, '')}`} onClick={event => event.stopPropagation()}>{raw}</a>
          : <ValueView value={value} from={row.path} />
  if (field?.type === 'button') {
    const changes = buttonChanges(field, field.set ? catalog.field(field.set) : undefined)
    return <button type="button" className="base-field-button" disabled={!editable || !changes} title={changes ? undefined : '先在“字段”里配置按钮动作'}
      onClick={event => { event.stopPropagation(); if (changes) void update(row.path, changes) }}>{labelOf(base, property)}</button>
  }
  // 编号由系统写入。
  if (!editable || !isNoteProperty(property) || !record || !row.path.toLowerCase().endsWith('.md') || field?.type === 'id') return display

  const key = bare(property)
  const kind = catalog.kind(property)
  const label = `${labelOf(base, property)}（${noteName(row.path)}）`
  const commit = (next: unknown) => void update(row.path, { [key]: next })
  if (kind === 'checkbox') return <input type="checkbox" className="base-check is-editable" aria-label={label} checked={raw === true}
    onClick={event => event.stopPropagation()} onChange={event => commit(event.target.checked)} />
  const relation = field?.type === 'relation' || field?.type === 'files' ? linkOptions(vault, field.folder, row.path, field.type === 'files') : undefined
  return <Popover label={`编辑${label}`} trigger={<div role="button" tabIndex={0} className="base-editable" aria-label={`编辑${label}`}
    onClick={event => event.stopPropagation()}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.click() } }}>
    {isEmptyValue(value) ? <span className="base-placeholder">{placeholder}</span> : display}
  </div>}>
    {close => <PropertyEditor label={label} kind={kind} value={raw} options={relation ?? catalog.options(property)} onCommit={commit} close={close}
      onAddOption={field && !relation ? name => configure(addOption(field.name, name)) : undefined}
      onUpload={field?.type === 'files' ? file => upload(row.path, file) : undefined} />}
  </Popover>
}

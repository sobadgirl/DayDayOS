/* 一条记录的一个属性：能改时点开编辑，否则只显示。 */
import { FileText, Folder, PanelRightOpen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Base, RowScope } from '@type32/obsidian-bases-parser'
import { bare, formatDateAs, formatNumber, isEmptyValue, isName, isNoteProperty, labelOf } from '../model/properties'
import { addOption, hasOptions, isComputed, type Field, type Option } from '../model/schema'
import { actionChanges } from '../model/computed'
import { errorKey } from '../model/derive'
import { relationCandidatePaths } from '../model/relations'
import type { Vault } from '../data/vault'
import { useBase } from '../session'
import { InlineTextCell, MarkdownCellText } from './InlineTextCell'
import { Popover } from './Popover'
import { PropertyEditor } from './PropertyEditor'
import { noteName, OptionChip, ValueView } from './ValueView'

export function RecordTitle({ path }: { path: string }) {
  const { openRecord, recordName } = useBase()
  return <button type="button" className="base-title" title={`打开 ${path}`} onClick={event => { event.stopPropagation(); openRecord(path) }}>
    <RecordIcon path={path} fallback={<FileText size={14} aria-hidden="true" />} /><span>{recordName(path)}</span><PanelRightOpen size={13} className="base-title-open" aria-hidden="true" />
  </button>
}

/** 记录自己的图标（属性 `icon`，一个表情或短字符）。 */
export function RecordIcon({ path, fallback = null }: { path: string; fallback?: ReactNode }) {
  const { vault } = useBase()
  const icon = vault.file(path)?.values.icon
  return typeof icon === 'string' && icon && icon.length <= 8 ? <span className="base-record-icon" aria-hidden="true">{icon}</span> : <>{fallback}</>
}

export function NumberValue({ value, field }: { value: number; field: Field }) {
  const text = formatNumber(value, field.format, field.decimals)
  if (!field.display || field.display === 'number' || !Number.isFinite(value)) return <span className="base-number">{text}</span>
  const percent = Math.max(0, Math.min(100, value / (field.max ?? 100) * 100))
  return <span className="base-progress" data-shape={field.display} role="meter" aria-valuemin={0} aria-valuemax={field.max ?? 100} aria-valuenow={value} aria-label={text}>
    {field.display === 'bar' ? <i><b style={{ width: `${percent}%` }} /></i>
      : <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.915" /><circle cx="18" cy="18" r="15.915" strokeDasharray={`${percent} ${100 - percent}`} strokeDashoffset="25" /></svg>}
    <span>{text}</span>
  </span>
}

/** 关联和附件字段的候选：关联支持目标 `.dbase` + 可选 `view`（回退目录），附件是其他文件；写成 `[[名称]]`，重名时带上路径。 */
function linkOptions(
  vault: Vault,
  field: Field,
  dbPath: string,
  self: string,
  getCachedDb?: (relPath: string) => { base?: Base; error?: string } | undefined,
): (Option & { target: string })[] {
  const attachments = field.type === 'files'
  const paths = attachments
    ? (() => {
      const selfDir = self.includes('/') ? self.slice(0, self.lastIndexOf('/')) : ''
      const resolved = field.folder?.startsWith('./') ? (selfDir ? `${selfDir}/${field.folder.slice(2)}` : field.folder.slice(2)) : field.folder
      const prefix = resolved?.replace(/^\/+|\/+$/g, '')
      return vault.paths.filter(path => path !== self && !/\.(md|dbase)$/i.test(path) && (!prefix || path.startsWith(`${prefix}/`)))
    })()
    : relationCandidatePaths(vault, field, dbPath, rel => getCachedDb?.(rel), undefined, self)
  return paths.map(path => {
    const name = noteName(path)
    const full = attachments ? path : path.replace(/\.md$/i, '')
    return { name: vault.host.resolve(name, self) === path ? `[[${name}]]` : `[[${full}|${name}]]`, color: 'gray' as const, target: path }
  })
}

/** 表格中可能有上千个可编辑单元格：未激活时只渲染轻量按钮，点击/回车后再挂载 Radix Popover 与编辑器。 */
function LazyCellPopover({ label, triggerLabel, content, children }: { label: string; triggerLabel: string; content: ReactNode; children: (close: () => void) => ReactNode }) {
  const [active, setActive] = useState(false)
  const trigger = <div role="button" tabIndex={0} className="base-editable" aria-label={triggerLabel}
    onClick={event => { event.stopPropagation(); if (!active) setActive(true) }}
    onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopPropagation()
        if (!active) setActive(true)
      }
    }}>
    {content}
  </div>
  if (!active) return trigger
  return <Popover label={label} defaultOpen onOpenChange={open => { if (!open) setActive(false) }} trigger={trigger}>{children}</Popover>
}

export function PropertyCell({ row, property, placeholder = '' }: { row: RowScope; property: string; placeholder?: string }) {
  const { base, dbPath, vault, catalog, editable, locked, movable, sourceFolders, moveToSource, getCachedDb, update, configure, upload, recordName, errors } = useBase()
  if (isName(property)) return <RecordTitle path={row.path} />
  const value = row.property(property)
  if (property === 'file.size' && value.type === 'Number') return <span className="base-number">{value.value < 1024 ? `${value.value} B` : `${(value.value / 1024).toFixed(1)} KB`}</span>
  if (property === 'file.folder' && editable && movable && sourceFolders.length > 1 && row.path.toLowerCase().endsWith('.md')) {
    const currentFolder = row.path.includes('/') ? row.path.slice(0, row.path.lastIndexOf('/')) : ''
    const options = [...new Set([currentFolder, ...sourceFolders])]
    const label = `数据源（${recordName(row.path)}）`
    return <LazyCellPopover label={`切换${label}`} triggerLabel={`切换${label}`} content={<span>{currentFolder || '/'}</span>}>
      {close => <div className="base-menu">
        <p className="base-menu-note">移动到数据源</p>
        {options.map(folder => (
          <button key={folder || '/'} type="button" className="base-quiet" disabled={folder === currentFolder}
            onClick={() => { close(); void moveToSource(row.path, folder) }}>
            <Folder size={14} aria-hidden="true" />{folder || '/（项目根目录）'}{folder === sourceFolders[0] ? '（默认）' : ''}
          </button>
        ))}
      </div>}
    </LazyCellPopover>
  }
  const record = vault.file(row.path)
  const field = isNoteProperty(property) ? catalog.field(property) : undefined
  const raw = record?.values[bare(property)]
  const fieldWarning = field && !isComputed(field.type) ? errors.get(errorKey(row.path, field.name)) : undefined
  const kind = catalog.kind(property)
  const isTextField = isNoteProperty(property) && kind === 'text'
  const isTextFormula = field?.type === 'formula' && catalog.resultKind(property) === 'text'
  const rawText = raw === undefined || raw === null ? '' : String(raw)
  // 单选、多选按定义的颜色显示原值；text 与文本类公式按 Markdown 渲染。
  const displayRaw = field && hasOptions(field.type) && !isEmptyValue(value)
    ? <span className="base-list-value">{(Array.isArray(raw) ? raw : [raw]).map(String).map(item => <OptionChip key={item} text={item} color={field.options.find(option => option.name === item)?.color} />)}</span>
    : field && value.type === 'Number' && (field.type === 'number' || field.type === 'formula') ? <NumberValue value={value.value} field={field} />
      : field && value.type === 'Date' && (field.dateFormat || isComputed(field.type) || field.type === 'date' || field.type === 'datetime') ? <span>{formatDateAs(value.ms, value.time, field.dateFormat)}</span>
      : field?.type === 'email' && typeof raw === 'string' && raw ? <a className="base-link" href={`mailto:${encodeURIComponent(raw).replace('%40', '@')}`} onClick={event => event.stopPropagation()}>{raw}</a>
        : field?.type === 'phone' && typeof raw === 'string' && raw ? <a className="base-link" href={`tel:${raw.replace(/[^+\d]/g, '')}`} onClick={event => event.stopPropagation()}>{raw}</a>
          : isTextField && rawText ? <MarkdownCellText text={rawText} recordPath={row.path} readOnly />
            : isTextFormula && value.type === 'String' && value.value ? <MarkdownCellText text={value.value} recordPath={row.path} readOnly />
              : <ValueView value={value} from={row.path} />
  const display = fieldWarning ? <span className="base-cell-warning" title={fieldWarning}>{displayRaw}</span> : displayRaw
  if (field && isComputed(field.type)) {
    const failure = errors.get(errorKey(row.path, field.name))
    return failure ? <span className="base-error-value" title={failure}>公式出错</span> : display
  }
  if (field?.type === 'button') {
    const changes = actionChanges(field.actions ?? [], catalog.field)
    return <button type="button" className="base-field-button" disabled={!editable || !changes} title={changes ? undefined : '先在“字段”里配置按钮动作'}
      onClick={event => { event.stopPropagation(); if (changes) void update(row.path, changes) }}>{labelOf(base, property)}</button>
  }
  // 编号由系统写入。
  if (!editable || !isNoteProperty(property) || !record || !row.path.toLowerCase().endsWith('.md') || field?.type === 'id') return display

  const key = bare(property)
  const label = `${labelOf(base, property)}（${recordName(row.path)}）`
  const commit = (next: unknown) => void update(row.path, { [key]: next })
  if (kind === 'checkbox') return <input type="checkbox" className="base-check is-editable" aria-label={label} checked={raw === true}
    onClick={event => event.stopPropagation()} onChange={event => commit(event.target.checked)} />
  if (kind === 'text') return <InlineTextCell label={label} value={raw} recordPath={row.path} placeholder={placeholder} fieldWarning={fieldWarning} onCommit={commit} />
  return <LazyCellPopover label={`编辑${label}`} triggerLabel={`编辑${label}`} content={isEmptyValue(value) ? <span className="base-placeholder">{placeholder}</span> : display}>
    {close => {
      const relation = field?.type === 'relation' || field?.type === 'files' ? linkOptions(vault, field, dbPath, row.path, getCachedDb) : undefined
      // 磁盘上的写法（链接或 `[[ ]]`）换成同一目标的候选项，才认得出已经选了哪些。
      const selected = !relation || raw === undefined || raw === null || raw === '' ? raw
        : [raw].flat().map(item => { const target = vault.resolveRef(item, row.path); return relation.find(option => option.target === target)?.name ?? item })
      return <PropertyEditor label={label} kind={kind} value={selected} options={relation ?? catalog.options(property)} onCommit={commit} close={close}
        onAddOption={field && !relation && !locked ? name => configure(addOption(field.name, name)) : undefined}
        onUpload={field?.type === 'files' ? file => upload(row.path, file) : undefined} />
    }}
  </LazyCellPopover>
}

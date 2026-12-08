/* 编辑一个字段：显示名、类型、选项（改名、颜色、顺序、删除）、删除字段。 */
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { setDisplayName } from '@type32/obsidian-bases-parser'
import { labelOf } from '../model/properties'
import { missingIds } from '../model/computed'
import { addOption, COLOR_LABELS, COLORS, FIELD_TYPES, FORMAT_LABELS, GROUP_LABELS, hasOptions, moveOption, NUMBER_FORMATS, removeField, removeOption, setFieldType, STATUS_GROUPS, TYPE_LABELS, updateField, updateOption, type Color, type Field, type FieldType, type NumberFormat, type Option, type StatusGroup } from '../model/schema'
import { useBase } from '../session'

function OptionRow({ field, option, index }: { field: Field; option: Option; index: number }) {
  const { configure, renameOption } = useBase()
  const [name, setName] = useState(option.name)
  const commit = () => {
    const next = name.trim()
    if (!next || next === option.name || field.options.some(item => item.name === next)) { setName(option.name); return }
    void renameOption(field.name, option.name, next)
  }
  return <div className="base-option-row">
    <input aria-label={`选项 ${option.name}`} title="回车确认；已填这个值的记录会一起改" value={name} onChange={event => setName(event.target.value)} onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit() } }} />
    <select aria-label={`${option.name} 的颜色`} value={option.color} data-tone={COLORS.indexOf(option.color)} onChange={event => configure(updateOption(field.name, option.name, { color: event.target.value as Color }))}>
      {COLORS.map(color => <option key={color} value={color}>{COLOR_LABELS[color]}</option>)}
    </select>
    {field.type === 'status' && <select className="base-option-group" aria-label={`${option.name} 的分组`} value={option.group} onChange={event => configure(updateOption(field.name, option.name, { group: event.target.value as StatusGroup }))}>
      {STATUS_GROUPS.map(group => <option key={group} value={group}>{GROUP_LABELS[group]}</option>)}
    </select>}
    <button type="button" className="base-icon-button" aria-label={`上移 ${option.name}`} disabled={index === 0} onClick={() => configure(moveOption(field.name, option.name, -1))}><ArrowUp size={13} /></button>
    <button type="button" className="base-icon-button" aria-label={`下移 ${option.name}`} disabled={index === field.options.length - 1} onClick={() => configure(moveOption(field.name, option.name, 1))}><ArrowDown size={13} /></button>
    <button type="button" className="base-icon-button" aria-label={`删除选项 ${option.name}`} title="只删除选项定义，记录里的值保留" onClick={() => configure(removeOption(field.name, option.name))}><X size={13} /></button>
  </div>
}

export function FieldEditor({ name, onDeleted }: { name: string; onDeleted?: () => void }) {
  const { base, catalog, vault, configure, update, recordPaths } = useBase()
  const field = catalog.field(name)
  const [label, setLabel] = useState(() => labelOf(base, name))
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState(false)
  if (!field) return null
  const rename = () => {
    const next = label.trim()
    if (next === labelOf(base, name)) return
    configure(value => setDisplayName(value, `note.${name}`, next && next !== name ? next : null))
    if (!next) setLabel(name)
  }
  const add = () => { const option = draft.trim(); if (option) configure(addOption(name, option)); setDraft('') }

  return <div className="base-field-editor">
    <label className="base-field">显示名<input value={label} title={`笔记里的键：${name}`} onChange={event => setLabel(event.target.value)} onBlur={rename}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); rename() } }} /></label>
    <label className="base-field">类型<select value={field.type} onChange={event => configure(setFieldType(name, event.target.value as FieldType))}>
      {FIELD_TYPES.map(type => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
    </select></label>
    {field.type === 'number' && <label className="base-field">格式<select value={field.format ?? 'plain'} onChange={event => configure(updateField(name, { format: event.target.value as NumberFormat }))}>
      {NUMBER_FORMATS.map(format => <option key={format} value={format}>{FORMAT_LABELS[format]}</option>)}
    </select></label>}
    {(field.type === 'relation' || field.type === 'files') && <label className="base-field">{field.type === 'files' ? '附件目录' : '关联目录'}<select value={field.folder ?? ''} onChange={event => configure(updateField(name, { folder: event.target.value || undefined }))}>
      <option value="">整个库</option>
      {[...new Set([...field.folder ? [field.folder] : [], ...vault.paths.filter(path => path.includes('/')).map(path => path.slice(0, path.lastIndexOf('/')))])].sort().map(folder => <option key={folder} value={folder}>{folder}</option>)}
    </select></label>}
    {field.type === 'relation' && <label className="base-field">反向字段（双向）<select value={field.reverse ?? ''} onChange={event => configure(updateField(name, { reverse: event.target.value || undefined }))}>
      <option value="">单向</option>
      {catalog.keys.filter(key => key !== name && catalog.kind(key) === 'relation').map(key => <option key={key} value={key}>{labelOf(base, key)}</option>)}
    </select></label>}
    {field.type === 'id' && <>
      <label className="base-field">前缀<input defaultValue={field.prefix ?? ''} onBlur={event => configure(updateField(name, { prefix: event.target.value.trim() || undefined }))}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }} /></label>
      <button type="button" className="base-quiet" onClick={() => void (async () => { for (const item of missingIds(field, vault, recordPaths())) await update(item.path, { [name]: item.value }) })()}>给现有记录补编号</button>
    </>}
    {field.type === 'button' && <>
      <label className="base-field">点击时设置<select value={field.set ?? ''} onChange={event => configure(updateField(name, { set: event.target.value || undefined, value: '' }))}>
        <option value="">选择字段</option>
        {catalog.keys.filter(key => !['button', 'id', 'relation', 'files'].includes(catalog.kind(key))).map(key => <option key={key} value={key}>{labelOf(base, key)}</option>)}
      </select></label>
      {field.set && <label className="base-field">值<input defaultValue={field.value ?? ''} placeholder="@today 表示当天" list={`${name}-values`}
        onBlur={event => configure(updateField(name, { value: event.target.value }))} onChange={event => configure(updateField(name, { value: event.target.value }))} />
        <datalist id={`${name}-values`}>{catalog.options(field.set).map(option => <option key={option.name} value={option.name} />)}</datalist></label>}
    </>}
    {hasOptions(field.type) && <>
      <p className="base-menu-note">选项</p>
      {field.options.map((option, index) => <OptionRow key={option.name} field={field} option={option} index={index} />)}
      {!field.options.length && <p className="base-menu-note">还没有选项。</p>}
      <form className="base-option-add" onSubmit={event => { event.preventDefault(); add() }}>
        <input aria-label="新选项" placeholder="新选项" value={draft} onChange={event => setDraft(event.target.value)} />
        <button type="submit" className="base-icon-button" aria-label="添加选项" disabled={!draft.trim()}><Plus size={14} /></button>
      </form>
    </>}
    {confirming
      ? <div className="base-panel-confirm" role="alert"><span>删除字段？笔记里已有的值会保留。</span>
        <button type="button" className="is-danger" onClick={() => { configure(removeField(name)); onDeleted?.() }}>删除</button>
        <button type="button" onClick={() => setConfirming(false)}>取消</button></div>
      : <button type="button" className="base-quiet" onClick={() => setConfirming(true)}><Trash2 size={14} aria-hidden="true" />删除字段</button>}
  </div>
}

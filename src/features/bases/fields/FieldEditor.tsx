/* 编辑一个字段：显示名、类型、选项（改名、颜色、顺序、删除）、删除字段。 */
import { ArrowDown, ArrowUp, PencilLine, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { parseBase, setDisplayName, type BaseView as ParsedBaseView } from '@type32/obsidian-bases-parser'
import { isInternalFrontmatterKey } from '../../doc-properties/split-body'
import { readNote } from '../data/notes'
import { labelOf } from '../model/properties'
import { missingIds } from '../model/computed'
import { formatRef } from '../model/refs'
import { resolveDbaseRef } from '../model/sources'
import { addOption, COLOR_LABELS, COLORS, DATE_FORMATS, FIELD_TYPES, FORMAT_LABELS, GROUP_LABELS, hasOptions, isComputed, isValidFieldName, moveOption, NUMBER_DISPLAYS, NUMBER_FORMATS, removeOption, setFieldType, STATUS_GROUPS, TYPE_LABELS, updateField, updateOption, VISIBILITY, type Color, type DateFormat, type Field, type FieldType, type Hidden, type NumberDisplay, type NumberFormat, type Option, type StatusGroup } from '../model/schema'
import { useBase } from '../session'
import { ActionsEditor } from './ActionsEditor'
import { FormulaInput, formulaError } from './FormulaField'

function relativeDbPath(target: string, from: string): string {
  const here = from.split('/').slice(0, -1)
  const there = target.split('/')
  let shared = 0
  while (shared < here.length && shared < there.length - 1 && here[shared] === there[shared]) shared++
  const rel = [...Array<string>(here.length - shared).fill('..'), ...there.slice(shared)].join('/')
  return rel.startsWith('.') ? rel : `./${rel}`
}

function formatDbRef(target: string, from: string, id: string | undefined): string {
  if (id) {
    const label = target.split('/').at(-1)!.replace(/\.dbase$/i, '')
    return formatRef(target, from, id, label)
  }
  return relativeDbPath(target, from)
}

function RelationTargetEditor({ name, field }: { name: string; field: Field }) {
  const { vault, dbPath, owner, getCachedDb, configure } = useBase()
  const dbasePaths = useMemo(
    () => vault.paths.filter(item => item.toLowerCase().endsWith('.dbase') && item !== dbPath).sort((a, b) => a.localeCompare(b, 'zh')),
    [vault.paths, dbPath],
  )
  const folders = useMemo(
    () => [...new Set([...field.folder ? [field.folder] : [], ...vault.paths.filter(path => path.includes('/')).map(path => path.slice(0, path.lastIndexOf('/')))])].sort(),
    [field.folder, vault.paths],
  )
  const selectedDbPath = field.database ? resolveDbaseRef(field.database, dbPath, vault) : null
  const cachedTarget = selectedDbPath ? getCachedDb?.(selectedDbPath) : undefined
  const [loadedViews, setLoadedViews] = useState<{ path: string; views: ParsedBaseView[]; error?: string } | null>(null)

  useEffect(() => {
    if (!selectedDbPath) {
      setLoadedViews(null)
      return
    }
    if (cachedTarget?.base) {
      setLoadedViews({ path: selectedDbPath, views: cachedTarget.base.views ?? [] })
      return
    }
    if (!owner || !vault.root) {
      setLoadedViews(cachedTarget?.error ? { path: selectedDbPath, views: [], error: cachedTarget.error } : null)
      return
    }
    let canceled = false
    void readNote(owner, `${vault.root}/${selectedDbPath}`)
      .then(text => {
        if (canceled) return
        if (text === null) {
          setLoadedViews({ path: selectedDbPath, views: [], error: '无法读取目标数据库文件。' })
          return
        }
        const parsed = parseBase(text)
        if (!parsed.base) {
          setLoadedViews({ path: selectedDbPath, views: [], error: parsed.error ?? '目标数据库解析失败。' })
          return
        }
        setLoadedViews({ path: selectedDbPath, views: parsed.base.views ?? [] })
      })
      .catch(cause => {
        if (!canceled) setLoadedViews({ path: selectedDbPath, views: [], error: cause instanceof Error ? cause.message : '读取目标视图失败。' })
      })
    return () => { canceled = true }
  }, [selectedDbPath, cachedTarget, owner, vault.root])

  const targetViews = selectedDbPath && loadedViews?.path === selectedDbPath ? loadedViews.views : []
  const viewLoadError = selectedDbPath && loadedViews?.path === selectedDbPath ? loadedViews.error : undefined
  const viewKeyOf = (item: ParsedBaseView) => typeof item.id === 'string' && item.id ? item.id : item.name
  const matchedView = field.view ? targetViews.find(item => item.id === field.view || item.name === field.view) : undefined
  const selectedDbValue = selectedDbPath && dbasePaths.includes(selectedDbPath) ? selectedDbPath : (field.database ?? '')
  const currentViewValue = field.view ? (matchedView ? viewKeyOf(matchedView) : field.view) : ''

  const handleDbChange = (nextPath: string) => {
    if (!nextPath) {
      configure(updateField(name, { database: undefined, view: undefined }))
      return
    }
    const record = vault.file(nextPath)
    const rawId = record?.values._id ?? record?.id
    const targetId = typeof rawId === 'string' && rawId ? rawId : undefined
    configure(updateField(name, { database: formatDbRef(nextPath, dbPath, targetId), view: undefined }))
  }

  return <>
    <label className="base-field">关联数据库<select aria-label="关联数据库" value={selectedDbValue} onChange={event => handleDbChange(event.target.value)}>
      <option value="">不指定（使用下方目录）</option>
      {field.database && (!selectedDbPath || !dbasePaths.includes(selectedDbPath)) && <option value={field.database}>{field.database}（未找到）</option>}
      {dbasePaths.map(item => <option key={item} value={item}>{item}</option>)}
    </select></label>
    {field.database && <>
      <label className="base-field">限定视图<select aria-label="限定视图" value={currentViewValue} onChange={event => configure(updateField(name, { view: event.target.value || undefined }))}>
        <option value="">不限视图（全部记录）</option>
        {field.view && !matchedView && <option value={field.view}>{field.view}（未找到）</option>}
        {targetViews.map(item => {
          const val = viewKeyOf(item)
          return <option key={val} value={val}>{item.name}</option>
        })}
      </select></label>
      {viewLoadError && <p className="base-menu-note">{viewLoadError}</p>}
    </>}
    <label className="base-field">关联目录（兼容回退）<select aria-label="关联目录（兼容回退）" value={field.folder ?? ''} onChange={event => configure(updateField(name, { folder: event.target.value || undefined }))}>
      <option value="">整个库</option>
      {folders.map(folder => <option key={folder} value={folder}>{folder}</option>)}
    </select></label>
  </>
}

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
  const { base, result, catalog, vault, editable, locked, configure, update, recordPaths, renameFieldKey, deleteField } = useBase()
  const field = catalog.field(name)
  const [label, setLabel] = useState(() => labelOf(base, name))
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [removeFromDocs, setRemoveFromDocs] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [renamingKey, setRenamingKey] = useState(false)
  const [nextKey, setNextKey] = useState('')
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyError, setKeyError] = useState('')
  const [source, setSource] = useState(field?.formula ?? '')
  if (!field) return null
  const rename = () => {
    const next = label.trim()
    if (next === labelOf(base, name)) return
    configure(value => setDisplayName(value, `note.${name}`, next && next !== name ? next : null))
    if (!next) setLabel(name)
  }
  const add = () => { const option = draft.trim(); if (option) configure(addOption(name, option)); setDraft('') }
  const canRemoveFromDocs = editable && !locked && !isComputed(field.type) && !isInternalFrontmatterKey(name)
  const affectedDocsCount = confirming && canRemoveFromDocs
    ? recordPaths().filter(file => Object.hasOwn(vault.file(file)?.values ?? {}, name)).length
    : 0
  const submitDelete = async () => {
    setDeleteBusy(true)
    setDeleteError('')
    try {
      await deleteField(name, canRemoveFromDocs && removeFromDocs)
      onDeleted?.()
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : '删除字段失败。')
    } finally {
      setDeleteBusy(false)
    }
  }
  const canRenameKey = editable && !locked && !isComputed(field.type)
  const filteredMd = result.rows.map(row => row.path).filter(item => item.toLowerCase().endsWith('.md'))
  const cleanNextKey = nextKey.trim()
  const preview = (() => {
    let willUpdate = 0
    let willSkip = 0
    for (const file of filteredMd) {
      const values = vault.file(file)?.values ?? {}
      if (!Object.hasOwn(values, name) || (cleanNextKey && Object.hasOwn(values, cleanNextKey))) willSkip++
      else willUpdate++
    }
    return { willUpdate, willSkip }
  })()
  const submitRenameKey = async () => {
    if (!cleanNextKey || cleanNextKey === name) { setKeyError('请输入新的属性键名。'); return }
    if (isInternalFrontmatterKey(cleanNextKey)) { setKeyError('以下划线开头的属性由系统维护。'); return }
    if (!isValidFieldName(cleanNextKey)) { setKeyError('属性键名格式无效（不能含冒号或换行）。'); return }
    if (catalog.keys.includes(cleanNextKey)) { setKeyError(`当前数据库已存在字段“${cleanNextKey}”。`); return }
    setKeyBusy(true)
    setKeyError('')
    try {
      await renameFieldKey(name, cleanNextKey)
      setRenamingKey(false)
      setNextKey('')
      onDeleted?.()
    } catch (cause) {
      setKeyError(cause instanceof Error ? cause.message : '批量改名失败。')
    } finally {
      setKeyBusy(false)
    }
  }

  return <div className="base-field-editor">
    <label className="base-field">显示名称（仅改此数据库）<input value={label} title={`笔记里的键：${name}`} onChange={event => setLabel(event.target.value)} onBlur={rename}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); rename() } }} /></label>
    <label className="base-field">类型<select value={field.type} onChange={event => configure(setFieldType(name, event.target.value as FieldType))}>
      {FIELD_TYPES.map(type => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
    </select></label>
    {field.type === 'formula' && <>
      <FormulaInput name={name} value={source} onChange={setSource} />
      <div className="base-editor-actions"><button type="button" disabled={source === (field.formula ?? '') || Boolean(formulaError(source))} onClick={() => configure(updateField(name, { formula: source }))}>保存公式</button></div>
    </>}
    {(field.type === 'number' || field.type === 'formula') && <>
      <label className="base-field">格式<select value={field.format ?? 'plain'} onChange={event => configure(updateField(name, { format: event.target.value as NumberFormat }))}>
        {NUMBER_FORMATS.map(format => <option key={format} value={format}>{FORMAT_LABELS[format]}</option>)}
      </select></label>
      <label className="base-field">小数位<select value={field.decimals ?? ''} onChange={event => configure(updateField(name, { decimals: event.target.value === '' ? undefined : Number(event.target.value) }))}>
        <option value="">自动</option>{[0, 1, 2, 3, 4].map(count => <option key={count} value={count}>{count} 位</option>)}
      </select></label>
      <label className="base-field">显示为<select value={field.display ?? 'number'} onChange={event => configure(updateField(name, { display: event.target.value === 'number' ? undefined : event.target.value as NumberDisplay }))}>
        {Object.entries(NUMBER_DISPLAYS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {field.display && <label className="base-field">满值<input type="number" min={1} defaultValue={field.max ?? 100} onBlur={event => configure(updateField(name, { max: Number(event.target.value) > 0 ? Number(event.target.value) : undefined }))} /></label>}
    </>}
    {['date', 'datetime', 'created_time', 'updated_time', 'formula'].includes(field.type) && <label className="base-field">日期格式<select value={field.dateFormat ?? 'full'} onChange={event => configure(updateField(name, { dateFormat: event.target.value === 'full' ? undefined : event.target.value as DateFormat }))}>
      {Object.entries(DATE_FORMATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>}
    <label className="base-field">记录页显示<select value={field.hidden ?? 'show'} onChange={event => configure(updateField(name, { hidden: event.target.value === 'show' ? undefined : event.target.value as Hidden }))}>
      {Object.entries(VISIBILITY).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    {field.type === 'files' && <label className="base-field">附件目录<select value={field.folder ?? ''} onChange={event => configure(updateField(name, { folder: event.target.value || undefined }))}>
      <option value="">整个库</option>
      {[...new Set([...field.folder ? [field.folder] : [], ...vault.paths.filter(path => path.includes('/')).map(path => path.slice(0, path.lastIndexOf('/')))])].sort().map(folder => <option key={folder} value={folder}>{folder}</option>)}
    </select></label>}
    {field.type === 'relation' && <RelationTargetEditor name={name} field={field} />}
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
      <p className="base-menu-note">点击时依次执行</p>
      <ActionsEditor actions={field.actions ?? []} onChange={actions => configure(updateField(name, { actions }))} />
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
    {canRenameKey && (renamingKey
      ? <div className="base-key-rename" role="region" aria-label="批量改文档属性名称">
        <p className="base-menu-note">只改当前筛选出的 {filteredMd.length} 篇文档的 frontmatter 键名（更新 {preview.willUpdate} 篇，跳过 {preview.willSkip} 篇无此键或已有目标键），并同步更新当前数据库配置；其他数据库和筛选外文档不会被修改。</p>
        <input aria-label="新属性键名" placeholder={`把「${name}」改为…`} value={nextKey} disabled={keyBusy} onChange={event => setNextKey(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void submitRenameKey() } }} />
        {keyError && <p role="alert" className="base-editor-error">{keyError}</p>}
        <div className="base-panel-confirm">
          <button type="button" className="is-danger" disabled={keyBusy || !cleanNextKey} onClick={() => void submitRenameKey()}>{keyBusy ? '改写中…' : '确认批量改名'}</button>
          <button type="button" disabled={keyBusy} onClick={() => { setRenamingKey(false); setNextKey(''); setKeyError('') }}>取消</button>
        </div>
      </div>
      : <button type="button" className="base-quiet" onClick={() => { setRenamingKey(true); setNextKey(''); setKeyError('') }}><PencilLine size={14} aria-hidden="true" />批量改文档属性名称</button>)}
    {confirming
      ? <div className="base-key-rename" role="alert">
        <p className="base-menu-note">
          {canRemoveFromDocs && removeFromDocs
            ? `删除字段并从本数据库 ${affectedDocsCount} 篇文档中移除属性「${name}」（不影响其他数据库；移除后无法撤销）。`
            : '删除字段？笔记里已有的值会保留（落回额外属性）。'}
        </p>
        {canRemoveFromDocs && (
          <label className="base-field-check">
            <input
              type="checkbox"
              checked={removeFromDocs}
              disabled={deleteBusy || affectedDocsCount === 0}
              onChange={event => setRemoveFromDocs(event.target.checked)}
            />
            <span>同时删除文档中的这个属性（{affectedDocsCount > 0 ? `${affectedDocsCount} 篇包含` : '当前无文档包含'}）</span>
          </label>
        )}
        {deleteError && <p role="alert" className="base-editor-error">{deleteError}</p>}
        <div className="base-panel-confirm">
          <button type="button" className="is-danger" disabled={deleteBusy} onClick={() => void submitDelete()}>{deleteBusy ? '删除中…' : '删除'}</button>
          <button type="button" disabled={deleteBusy} onClick={() => { setConfirming(false); setRemoveFromDocs(false); setDeleteError('') }}>取消</button>
        </div>
      </div>
      : <button type="button" className="base-quiet" onClick={() => { setConfirming(true); setRemoveFromDocs(false); setDeleteError('') }}><Trash2 size={14} aria-hidden="true" />删除字段</button>}
  </div>
}

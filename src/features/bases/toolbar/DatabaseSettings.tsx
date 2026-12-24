/* 整个数据库的设置：图标、说明、数据源、锁定、导入导出、自动化。 */
import { ArrowDown, ArrowUp, Lock, LockOpen, X } from 'lucide-react'
import { useState } from 'react'
import { formatRef } from '../model/refs'
import { readMeta, readSources } from '../model/schema'
import { allVaultFolders, isDbaseSource, isGlobSource, isRegexSource, sourceLabel } from '../model/sources'
import { useBase } from '../session'
import { Automations } from './Automations'
import { CsvTools } from './CsvTools'

const kindBadge = (raw: string) => isDbaseSource(raw) ? '库' : isRegexSource(raw) ? '正则' : isGlobSource(raw) ? '通配' : '目录'

export function DatabaseSettings() {
  const { base, dbPath, vault, editable, locked, setMeta, defaultSourceFolder, sourceFolders, sourceWarnings, setSources } = useBase()
  const [pattern, setPattern] = useState('')
  const meta = readMeta(base)
  const sources = readSources(base)
  const items = sources ?? []
  const folderOptions = [...new Set(['', defaultSourceFolder, ...allVaultFolders(vault)])]
    .sort((a, b) => a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'zh'))
  const addableFolders = folderOptions.filter(folder => !items.includes(folder))
  const dbaseFiles = vault.paths
    .filter(item => item.toLowerCase().endsWith('.dbase') && item !== dbPath)
    .sort((a, b) => a.localeCompare(b, 'zh'))
  const commit = (next: string[]) => void setSources?.(next.length ? next : undefined)
  const move = (index: number, offset: number) => {
    const next = [...items]
    const target = index + offset
    if (target < 0 || target >= next.length) return
    next.splice(target, 0, ...next.splice(index, 1))
    commit(next)
  }
  const addPattern = () => {
    const trimmed = pattern.trim()
    if (!trimmed) return
    if (!items.includes(trimmed)) commit([...items, trimmed])
    setPattern('')
  }
  const addDbase = (targetPath: string) => {
    if (!targetPath) return
    const label = targetPath.split('/').at(-1)!.replace(/\.dbase$/i, '')
    const id = vault.file(targetPath)?.id
    const ref = formatRef(targetPath, dbPath, id, label)
    if (!items.includes(ref)) commit([...items, ref])
  }
  return <>
    <p className="base-menu-note">数据库</p>
    {editable && !locked && <>
      <label className="base-field">图标<input key={meta.icon ?? ''} defaultValue={meta.icon ?? ''} placeholder="一个表情" maxLength={8} onBlur={event => { const icon = event.target.value.trim(); if (icon !== (meta.icon ?? '')) setMeta({ icon }) }} /></label>
      <label className="base-field">说明<textarea key={meta.description ?? ''} rows={2} defaultValue={meta.description ?? ''} onBlur={event => { const description = event.target.value.trim(); if (description !== (meta.description ?? '')) setMeta({ description }) }} /></label>
    </>}
    {editable && !locked && setSources && <>
      <p className="base-menu-note">数据源</p>
      <p className="base-menu-note">{sources
        ? '有序列表（首个展开文件夹为默认新建位置；每目录仅取直接文件；已解除同名文件夹绑定）'
        : '默认绑定同目录同名文件夹（移动/改名同步）'}</p>
      {items.length > 0 && (
        <div className="base-field">
          {items.map((item, index) => (
            <div key={item || '/'} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span className="base-menu-note" style={{ flexShrink: 0 }}>{kindBadge(item)}</span>
              <code style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item || '/'}>{sourceLabel(item)}</code>
              <button type="button" className="base-icon-button" aria-label={`上移数据源 ${sourceLabel(item)}`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={12} /></button>
              <button type="button" className="base-icon-button" aria-label={`下移数据源 ${sourceLabel(item)}`} disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown size={12} /></button>
              <button type="button" className="base-icon-button" aria-label={`移除数据源 ${sourceLabel(item)}`} onClick={() => commit(items.filter((_, i) => i !== index))}><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
      {addableFolders.length > 0 && (
        <select aria-label="添加文件夹数据源" value="" onChange={event => { const next = event.target.value; if (next || event.target.selectedIndex > 0) commit([...items, next]) }}>
          <option value="">＋ 添加文件夹…</option>
          {addableFolders.map(folder => <option key={folder || '/'} value={folder}>{folder || '/（项目根目录）'}</option>)}
        </select>
      )}
      {dbaseFiles.length > 0 && (
        <select aria-label="引用数据库数据源" value="" onChange={event => { if (event.target.value) addDbase(event.target.value) }}>
          <option value="">＋ 引用 .dbase…</option>
          {dbaseFiles.map(file => <option key={file} value={file}>{file}</option>)}
        </select>
      )}
      <div style={{ display: 'flex', gap: 4 }}>
        <input aria-label="通配符或正则数据源" value={pattern} placeholder="如 项目/*/任务 或 re:^项目/\d+/任务$"
          onChange={event => setPattern(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addPattern() } }} />
        <button type="button" className="base-quiet" disabled={!pattern.trim()} onClick={addPattern}>添加</button>
      </div>
      {sources && (
        <div className="base-field">
          <span className="base-menu-note">已展开 {sourceFolders.length} 个文件夹：</span>
          {sourceFolders.map((folder, index) => (
            <code key={folder || '/'} style={{ fontSize: 12 }}>{folder || '/（项目根目录）'}{index === 0 ? '（默认）' : ''}</code>
          ))}
          {sourceWarnings.map((warning, index) => (
            <span key={`${warning.reason}-${index}`} className="base-note" role="alert">{warning.message}</span>
          ))}
        </div>
      )}
    </>}
    {editable && <button type="button" className="base-quiet" onClick={() => setMeta({ locked: !locked })}>
      {locked ? <><LockOpen size={14} aria-hidden="true" />解锁字段和视图</> : <><Lock size={14} aria-hidden="true" />锁定字段和视图</>}
    </button>}
    <CsvTools />
    {editable && !locked && <Automations />}
  </>
}

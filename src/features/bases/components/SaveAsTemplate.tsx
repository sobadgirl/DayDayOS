import { BookmarkPlus } from 'lucide-react'
import { useState } from 'react'
import { useBase } from '../session'
import { Popover } from './Popover'

/** 把这条记录原样复制为 `.<stem>_dbase_config/templates/<名称>.md`（自动去掉 `_id`）。 */
export function SaveAsTemplate({ path }: { path: string }) {
  const { templates, templatesSupported, saveRecordAsTemplate, recordName } = useBase()
  const [name, setName] = useState(() => recordName(path))
  const [error, setError] = useState('')
  const trimmed = name.trim()
  const exists = Boolean(trimmed && templates.some(item => item.name === trimmed))
  const save = async (close: () => void) => {
    try {
      setError('')
      await saveRecordAsTemplate(path, trimmed)
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法保存模板。')
    }
  }
  if (!templatesSupported) return null
  return <Popover label="存为模板" trigger={<button type="button" className="base-quiet"><BookmarkPlus size={14} aria-hidden="true" />存为模板</button>}>
    {close => <form className="base-editor" onSubmit={event => { event.preventDefault(); if (trimmed) void save(close) }}>
      <input autoFocus aria-label="模板名称" value={name} onChange={event => { setName(event.target.value); setError('') }} />
      {exists && <p className="base-menu-note">已存在同名模板，保存后会覆盖它。</p>}
      <div className="base-editor-actions"><button type="submit" disabled={!trimmed}>{exists ? '覆盖模板' : '保存模板'}</button></div>
      {error && <p role="alert" className="base-editor-error">{error}</p>}
    </form>}
  </Popover>
}

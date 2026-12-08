import { BookmarkPlus } from 'lucide-react'
import { useState } from 'react'
import { readBody } from '../data/notes'
import { saveTemplate } from '../model/templates'
import { useBase } from '../session'
import { Popover } from './Popover'
import { noteName } from './ValueView'

/** 把这条记录的字段值和正文存成模板。 */
export function SaveAsTemplate({ path }: { path: string }) {
  const { vault, catalog, owner, configure } = useBase()
  const [name, setName] = useState(() => noteName(path))
  const [error, setError] = useState('')
  const save = async (close: () => void) => {
    try {
      const values = vault.file(path)?.values ?? {}
      const properties = Object.fromEntries(catalog.keys.flatMap(key => values[key] === undefined || values[key] === null ? [] : [[key, values[key]]]))
      const body = await readBody(owner, `${vault.root}/${path}`)
      configure(saveTemplate({ name: name.trim(), properties, body }))
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法保存模板。')
    }
  }
  return <Popover label="存为模板" trigger={<button type="button" className="base-quiet"><BookmarkPlus size={14} aria-hidden="true" />存为模板</button>}>
    {close => <form className="base-editor" onSubmit={event => { event.preventDefault(); if (name.trim()) void save(close) }}>
      <input autoFocus aria-label="模板名称" value={name} onChange={event => setName(event.target.value)} />
      <div className="base-editor-actions"><button type="submit" disabled={!name.trim()}>保存模板</button></div>
      {error && <p role="alert" className="base-editor-error">{error}</p>}
    </form>}
  </Popover>
}

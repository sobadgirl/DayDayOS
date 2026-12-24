/* 数据库的字段定义（对应 Notion 的 Properties）。 */
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { fieldIcon } from '../components/fieldIcons'
import { fieldsFromRecords, labelOf } from '../model/properties'
import { addFields, TYPE_LABELS } from '../model/schema'
import { useBase } from '../session'
import { FieldEditor } from './FieldEditor'
import { NewField } from './NewField'

export function FieldsMenu() {
  const { base, catalog, vault, recordPaths, configure } = useBase()
  const [open, setOpen] = useState<string>()
  const [adding, setAdding] = useState(false)
  if (!catalog.defined) return <div className="base-settings">
    <p className="base-menu-note">这个数据库还没有定义字段。可以按现有记录生成一份，之后在这里维护。</p>
    <button type="button" className="base-quiet" onClick={() => configure(addFields(fieldsFromRecords(vault, recordPaths())))}>从现有记录生成字段</button>
    <hr />
    <NewField close={() => undefined} />
  </div>
  return <div className="base-settings base-fields">
    {catalog.keys.map(name => {
      const Icon = fieldIcon(catalog.kind(name))
      return <div key={name}>
        <button type="button" className="base-field-row" aria-expanded={open === name} onClick={() => setOpen(current => current === name ? undefined : name)}>
          {open === name ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <Icon size={14} className="base-prop-icon" aria-hidden="true" />
          <span>{labelOf(base, name)}</span><small>{TYPE_LABELS[catalog.kind(name)]}</small>
        </button>
        {open === name && <FieldEditor name={name} onDeleted={() => setOpen(undefined)} />}
      </div>
    })}
    {!catalog.keys.length && <p className="base-menu-note">还没有字段。</p>}
    {adding ? <NewField close={() => setAdding(false)} />
      : <button type="button" className="base-quiet" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" />新建字段</button>}
  </div>
}

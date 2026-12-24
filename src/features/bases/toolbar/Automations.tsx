/* 自动化设置：新建记录时，或某个属性改成某个值时，执行几步写入。 */
import { Plus, Trash2 } from 'lucide-react'
import { ActionsEditor } from '../fields/ActionsEditor'
import { readAutomations, writeAutomations, type Automation } from '../model/automations'
import { labelOf } from '../model/properties'
import { isComputed } from '../model/schema'
import { useBase } from '../session'

export function Automations() {
  const { base, catalog, configure } = useBase()
  const list = readAutomations(base)
  const properties = catalog.keys.filter(key => !isComputed(catalog.kind(key)) && catalog.kind(key) !== 'button')
  const save = (next: Automation[]) => configure(writeAutomations(next))
  const change = (index: number, patch: Partial<Automation>) => save(list.map((item, at) => at === index ? { ...item, ...patch } : item))
  return <details>
    <summary>自动化（{list.length}）</summary>
    {list.map((item, index) => <div className="base-automation" key={index}>
      <label className="base-field">名称<input defaultValue={item.name} onBlur={event => change(index, { name: event.target.value.trim() || item.name })} /></label>
      <label className="base-field">触发<select value={item.on} onChange={event => change(index, event.target.value === 'create' ? { on: 'create', property: undefined, value: undefined } : { on: 'change', property: properties[0] })}>
        <option value="create">新建记录时</option><option value="change">属性变化时</option>
      </select></label>
      {item.on === 'change' && <>
        <label className="base-field">属性<select value={item.property ?? ''} onChange={event => change(index, { property: event.target.value, value: undefined })}>
          {properties.map(key => <option key={key} value={key}>{labelOf(base, key)}</option>)}
        </select></label>
        <label className="base-field">变成<input value={item.value ?? ''} placeholder="任意值" list={`base-trigger-${index}`} onChange={event => change(index, { value: event.target.value || undefined })} />
          <datalist id={`base-trigger-${index}`}>{catalog.options(item.property ?? '').map(option => <option key={option.name} value={option.name} />)}
            {catalog.kind(item.property ?? '') === 'checkbox' && <><option value="true" /><option value="false" /></>}</datalist></label>
      </>}
      <ActionsEditor actions={item.actions} onChange={actions => change(index, { actions })} />
      <button type="button" className="base-quiet" onClick={() => save(list.filter((_, at) => at !== index))}><Trash2 size={13} aria-hidden="true" />删除这条自动化</button>
    </div>)}
    <button type="button" className="base-quiet" disabled={!properties.length} onClick={() => save([...list, { name: `自动化 ${list.length + 1}`, on: 'create', actions: [{ set: properties[0], value: '' }] }])}><Plus size={14} aria-hidden="true" />添加自动化</button>
    <p className="base-menu-note">只在应用里做修改时执行；在别的编辑器里改文件不会触发。</p>
  </details>
}

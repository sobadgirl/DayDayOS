/* 按钮和自动化共用的动作清单：依次把某个字段设成某个值。 */
import { Plus, X } from 'lucide-react'
import { labelOf } from '../model/properties'
import { isComputed, type Action } from '../model/schema'
import { useBase } from '../session'

export function ActionsEditor({ actions, onChange }: { actions: Action[]; onChange: (actions: Action[]) => void }) {
  const { base, catalog } = useBase()
  const targets = catalog.keys.filter(key => { const kind = catalog.kind(key); return !isComputed(kind) && !['button', 'id', 'relation', 'files'].includes(kind) })
  const change = (index: number, patch: Partial<Action>) => onChange(actions.map((action, at) => at === index ? { ...action, ...patch } : action))
  return <div className="base-actions-editor">
    {actions.map((action, index) => <div className="base-action-row" key={index}>
      <select aria-label={`第 ${index + 1} 步设置的字段`} value={action.set} onChange={event => change(index, { set: event.target.value, value: '' })}>
        {[...new Set([action.set, ...targets])].map(key => <option key={key} value={key}>{labelOf(base, key)}</option>)}
      </select>
      <input aria-label={`第 ${index + 1} 步的值`} value={action.value} placeholder="留空清除；@today 当天；@now 此刻" list={`base-action-${action.set}`}
        onChange={event => change(index, { value: event.target.value })} />
      <datalist id={`base-action-${action.set}`}>{catalog.options(action.set).map(option => <option key={option.name} value={option.name} />)}
        {catalog.kind(action.set) === 'checkbox' && <><option value="true" /><option value="false" /></>}</datalist>
      <button type="button" className="base-icon-button" aria-label={`删除第 ${index + 1} 步`} onClick={() => onChange(actions.filter((_, at) => at !== index))}><X size={13} /></button>
    </div>)}
    <button type="button" className="base-quiet" disabled={!targets.length} onClick={() => onChange([...actions, { set: targets[0], value: '' }])}><Plus size={14} aria-hidden="true" />添加动作</button>
  </div>
}

import { Plus, X } from 'lucide-react'
import { colorRules, type ColorRule } from '../model/colors'
import { setOptions } from '../model/config'
import { bare, labelOf } from '../model/properties'
import { COLOR_LABELS, COLORS, type Color } from '../model/schema'
import { useBase } from '../session'

export function ColorRules({ properties }: { properties: string[] }) {
  const { base, view, catalog, configure } = useBase()
  const rules = colorRules(view)
  const save = (next: ColorRule[]) => configure(setOptions(view.name, { colorRules: next.length ? next : undefined }))
  const change = (index: number, patch: Partial<ColorRule>) => save(rules.map((rule, at) => at === index ? { ...rule, ...patch } : rule))
  return <>
    <p className="base-menu-note">条件着色</p>
    {rules.map((rule, index) => <div className="base-color-rule" key={index}>
      <select aria-label="着色属性" value={rule.property} onChange={event => change(index, { property: event.target.value, value: '' })}>{[...new Set([rule.property, ...properties])].map(property => <option key={property} value={property}>{labelOf(base, property)}</option>)}</select>
      <input aria-label="着色值" placeholder="空值" value={rule.value} list={`color-${index}`} onChange={event => change(index, { value: event.target.value })} />
      <datalist id={`color-${index}`}>{catalog.options(rule.property).map(option => <option key={option.name} value={option.name} />)}</datalist>
      <select aria-label="颜色" value={rule.color} onChange={event => change(index, { color: event.target.value as Color })}>{COLORS.map(color => <option key={color} value={color}>{COLOR_LABELS[color]}</option>)}</select>
      <button type="button" className="base-icon-button" aria-label="删除着色规则" onClick={() => save(rules.filter((_, at) => at !== index))}><X size={13} /></button>
    </div>)}
    <button type="button" className="base-quiet" disabled={!properties.length} onClick={() => save([...rules, { property: bare(catalog.keys[0] ?? properties[0]), value: '', color: 'blue' }])}><Plus size={14} aria-hidden="true" />添加着色规则</button>
  </>
}

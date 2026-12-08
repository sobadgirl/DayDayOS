import { useState } from 'react'
import { parseExpression, setFormula } from '@type32/obsidian-bases-parser'
import { columnsOf, updateView } from '../model/config'
import { labelOf } from '../model/properties'
import { AGGREGATION_LABELS, AGGREGATIONS, rollupExpression, type Aggregation } from '../model/rollup'
import { FIELD_TYPES, isValidFieldName, TYPE_LABELS, type FieldType } from '../model/schema'
import { useBase } from '../session'

/** 新建一个字段，并显示在当前视图里。值在记录里逐条填写。 */
export function NewField({ close }: { close: () => void }) {
  const { base, view, catalog, vault, addField, configure } = useBase()
  const [name, setName] = useState('')
  const [type, setType] = useState<FieldType | 'formula' | 'rollup'>('text')
  const relations = catalog.keys.filter(item => catalog.kind(item) === 'relation')
  const [relation, setRelation] = useState('')
  const [target, setTarget] = useState('')
  const [aggregation, setAggregation] = useState<Aggregation>('count')
  const through = relation || relations[0] || ''
  // 目标记录里出现过的属性。
  const targets = [...new Set(vault.paths.flatMap(item => Object.keys(vault.file(item)?.values ?? {})))].sort()
  const [expression, setExpression] = useState('')
  const [error, setError] = useState('')
  const key = name.trim()
  const computed = type === 'formula' || type === 'rollup'
  const taken = computed ? Boolean(base.formulas?.[key]) : catalog.defined && catalog.keys.includes(key)
  const invalid = !isValidFieldName(name) || taken || type === 'formula' && !expression.trim() || type === 'rollup' && (!through || aggregation !== 'count' && !(target || targets[0]))
  const submit = () => {
    if (invalid) return
    if (type !== 'formula' && type !== 'rollup') { addField(key, type); close(); return }
    const formula = type === 'rollup' ? rollupExpression(through, target || targets[0] || '', aggregation) : expression.trim()
    try { parseExpression(formula) } catch (cause) { setError(cause instanceof Error ? cause.message : '公式有误'); return }
    configure(value => updateView(view.name, current => ({ ...current, order: [...columnsOf(current), `formula.${key}`] }))(setFormula(value, key, formula)))
    close()
  }
  return <form className="base-editor" onSubmit={event => { event.preventDefault(); submit() }}>
    <input autoFocus aria-label="字段名" placeholder="字段名" value={name} onChange={event => setName(event.target.value)} />
    <label className="base-field">类型<select value={type} onChange={event => setType(event.target.value as FieldType | 'formula' | 'rollup')}>
      {FIELD_TYPES.map(value => <option key={value} value={value}>{TYPE_LABELS[value]}</option>)}
      <option value="formula">公式</option>
      <option value="rollup">汇总</option>
    </select></label>
    {type === 'rollup' && (relations.length ? <>
      <label className="base-field">经由关联<select value={through} onChange={event => setRelation(event.target.value)}>{relations.map(item => <option key={item} value={item}>{labelOf(base, item)}</option>)}</select></label>
      <label className="base-field">计算<select value={aggregation} onChange={event => setAggregation(event.target.value as Aggregation)}>{AGGREGATIONS.map(item => <option key={item} value={item}>{AGGREGATION_LABELS[item]}</option>)}</select></label>
      {aggregation !== 'count' && <label className="base-field">目标属性<select value={target || targets[0] || ''} onChange={event => setTarget(event.target.value)}>{targets.map(item => <option key={item} value={item}>{item}</option>)}</select></label>}
    </> : <p className="base-menu-note">先新建一个“关联”字段。</p>)}
    {type === 'formula' && <input aria-label="公式" placeholder="例如 价格 * 数量" value={expression} onChange={event => { setExpression(event.target.value); setError('') }} />}
    {error && <p role="alert" className="base-editor-error">{error}</p>}
    {taken && <p className="base-editor-error">已经有这个字段。</p>}
    <div className="base-editor-actions"><button type="submit" disabled={invalid}>添加字段</button></div>
  </form>
}

import { useState } from 'react'
import { labelOf } from '../model/properties'
import { AGGREGATION_LABELS, AGGREGATIONS, rollupExpression, type Aggregation } from '../model/rollup'
import { isInternalFrontmatterKey } from '../../doc-properties/split-body'
import { BASE_RESERVED_KEYS, FIELD_TYPES, inferFieldType, isValidFieldName, TYPE_LABELS, updateField, type FieldType } from '../model/schema'
import { useBase } from '../session'
import { FormulaInput, formulaError } from './FormulaField'

/** 新建一个字段，并显示在当前视图里。值在记录里逐条填写。 */
export function NewField({ close, insertAt, heading }: { close: () => void; insertAt?: { anchor: string; side: 'left' | 'right' }; heading?: string }) {
  const { base, catalog, vault, addField, configure } = useBase()
  const [name, setName] = useState('')
  const [type, setType] = useState<FieldType | 'rollup'>('text')
  const relations = catalog.keys.filter(item => catalog.kind(item) === 'relation')
  const [relation, setRelation] = useState('')
  const [target, setTarget] = useState('')
  const [aggregation, setAggregation] = useState<Aggregation>('count')
  const through = relation || relations[0] || ''
  // 目标记录里出现过的属性。
  const targets = [...new Set(vault.paths.flatMap(item => Object.keys(vault.file(item)?.values ?? {})))].sort()
  // 从当前范围文档里发现尚未加入 schema 的已有 frontmatter 属性（按出现篇数排序）。
  const discovered = (() => {
    const counts = new Map<string, { count: number; sample: unknown }>()
    for (const item of vault.paths) {
      const values = vault.file(item)?.values
      if (!values) continue
      for (const [prop, val] of Object.entries(values)) {
        if (catalog.keys.includes(prop) || isInternalFrontmatterKey(prop) || BASE_RESERVED_KEYS.has(prop)) continue
        const entry = counts.get(prop)
        if (entry) entry.count++
        else counts.set(prop, { count: 1, sample: val })
      }
    }
    return [...counts.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], 'zh-CN')).slice(0, 12)
  })()
  const [error, setError] = useState('')
  const key = name.trim()
  const taken = catalog.defined && catalog.keys.includes(key)
  const [source, setSource] = useState('')
  const invalid = !isValidFieldName(name) || taken || type === 'formula' && Boolean(formulaError(source))
    || type === 'rollup' && (!through || aggregation !== 'count' && !(target || targets[0]))
  const submit = () => {
    if (invalid) return
    if (type === 'formula') { addField(key, type, insertAt); configure(updateField(key, { formula: source })); close(); return }
    if (type !== 'rollup') { addField(key, type, insertAt); close(); return }
    const formula = rollupExpression(through, target || targets[0] || '', aggregation)
    const syntaxErr = formulaError(formula)
    if (syntaxErr) { setError(syntaxErr); return }
    addField(key, 'formula', insertAt)
    configure(updateField(key, { formula }))
    close()
  }
  return <form className="base-editor" onSubmit={event => { event.preventDefault(); submit() }}>
    {heading && <p className="base-menu-note">{heading}</p>}
    {discovered.length > 0 && (
      <div className="base-field-discover">
        <p className="base-menu-note">从文档已有属性快速填入</p>
        <div className="base-discover-chips">
          {discovered.map(([prop, info]) => (
            <button
              key={prop}
              type="button"
              className="base-quiet base-discover-chip"
              title={`在 ${info.count} 篇文档中出现`}
              onClick={() => { setName(prop); setType(inferFieldType(info.sample)); setError('') }}
            >
              <span>{prop}</span>
              <small>{info.count}</small>
            </button>
          ))}
        </div>
      </div>
    )}
    <input autoFocus aria-label="字段名" placeholder="字段名" value={name} onChange={event => setName(event.target.value)} />
    <label className="base-field">类型<select value={type} onChange={event => setType(event.target.value as FieldType | 'rollup')}>
      {FIELD_TYPES.map(value => <option key={value} value={value}>{TYPE_LABELS[value]}</option>)}
      <option value="rollup">汇总</option>
    </select></label>
    {type === 'rollup' && (relations.length ? <>
      <label className="base-field">经由关联<select value={through} onChange={event => setRelation(event.target.value)}>{relations.map(item => <option key={item} value={item}>{labelOf(base, item)}</option>)}</select></label>
      <label className="base-field">计算<select value={aggregation} onChange={event => setAggregation(event.target.value as Aggregation)}>{AGGREGATIONS.map(item => <option key={item} value={item}>{AGGREGATION_LABELS[item]}</option>)}</select></label>
      {aggregation !== 'count' && <label className="base-field">目标属性<select value={target || targets[0] || ''} onChange={event => setTarget(event.target.value)}>{targets.map(item => <option key={item} value={item}>{item}</option>)}</select></label>}
    </> : <p className="base-menu-note">先新建一个“关联”字段。</p>)}
    {type === 'formula' && <FormulaInput name={key} value={source} onChange={setSource} />}
    {error && <p role="alert" className="base-editor-error">{error}</p>}
    {taken && <p className="base-editor-error">已经有这个字段。</p>}
    <div className="base-editor-actions"><button type="submit" disabled={invalid}>添加字段</button></div>
  </form>
}

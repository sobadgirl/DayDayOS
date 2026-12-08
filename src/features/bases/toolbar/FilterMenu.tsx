/* 当前视图的筛选条件。简单条件用下拉编辑；表达式按文本编辑；条件组可嵌套三层。 */
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { fromFilterGroup, MANY_VALUES, NO_VALUE, OPERATORS, parseExpression, propertyKind, setFilters, toFilterGroup, type FilterGroup, type FilterOperator, type FilterRule, type FilterValue, type PropertyKind } from '@type32/obsidian-bases-parser'
import { bare, FILE_PROPERTIES, filterKind, labelOf } from '../model/properties'
import { useBase } from '../session'

const LABELS: Record<FilterOperator, string> = {
  equals: '等于', notEquals: '不等于', lessThan: '小于', lessOrEqual: '小于等于', greaterThan: '大于', greaterOrEqual: '大于等于', startsWith: '开头是', endsWith: '结尾是',
  contains: '包含', containsAny: '包含任一', containsAll: '全部包含', isEmpty: '为空', notStartsWith: '开头不是', notEndsWith: '结尾不是', notContains: '不包含',
  notContainsAny: '不含任一', notContainsAll: '未全部包含', isNotEmpty: '不为空', linksTo: '链接到', inFolder: '在文件夹', hasTag: '带标签', hasProperty: '有属性',
  notLinksTo: '未链接到', notInFolder: '不在文件夹', notHasTag: '不带标签', notHasProperty: '没有属性',
}

type Item = FilterGroup['items'][number]
const isGroup = (item: Item): item is FilterGroup => 'conjunction' in item

const valueText = (value: FilterValue) => typeof value === 'object' ? value.link : String(value)
function parseValues(rule: FilterRule, kind: PropertyKind, text: string): FilterValue[] {
  const parts = MANY_VALUES.has(rule.operator) ? text.split(/[,，]/).map(part => part.trim()).filter(Boolean) : [text]
  return parts.map(part => kind === 'number' ? Number(part) || 0 : kind === 'checkbox' ? part === 'true' : part)
}

function RuleRow({ rule, properties, kindOf, onChange }: { rule: FilterRule; properties: string[]; kindOf: (property: string) => PropertyKind; onChange: (rule: FilterRule) => void }) {
  const { base } = useBase()
  const kind = rule.property === 'file' ? 'file' : propertyKind(rule.property, kindOf)
  const [text, setText] = useState(rule.values.map(valueText).join(', '))
  // 改动后丢掉原始表达式，让解析库按新条件重新生成。
  const change = (next: Partial<FilterRule>) => onChange({ property: rule.property, operator: rule.operator, values: rule.values, ...next })
  return <>
    <select aria-label="筛选属性" value={rule.property} onChange={event => {
      const property = event.target.value
      const operator = OPERATORS[property === 'file' ? 'file' : propertyKind(property, kindOf)][0]
      onChange({ property, operator, values: NO_VALUE.has(operator) ? [] : [''] })
    }}>
      {[...new Set([rule.property, ...properties])].map(property => <option key={property} value={property}>{property === 'file' ? '文件' : labelOf(base, property)}</option>)}
    </select>
    <select aria-label="筛选方式" value={rule.operator} onChange={event => { const operator = event.target.value as FilterOperator; change({ operator, values: NO_VALUE.has(operator) ? [] : rule.values.length ? rule.values : [''] }) }}>
      {OPERATORS[kind].map(operator => <option key={operator} value={operator}>{LABELS[operator]}</option>)}
    </select>
    {NO_VALUE.has(rule.operator) ? <span /> : kind === 'checkbox'
      ? <select aria-label="筛选值" value={String(rule.values[0] ?? true)} onChange={event => change({ values: [event.target.value === 'true'] })}><option value="true">已勾选</option><option value="false">未勾选</option></select>
      : <input aria-label="筛选值" type={kind === 'date' ? 'date' : 'text'} value={text} onChange={event => { setText(event.target.value); change({ values: parseValues(rule, kind, event.target.value) }) }} />}
  </>
}

function ExpressionRow({ expression, onChange }: { expression: string; onChange: (expression: string) => void }) {
  const [text, setText] = useState(expression)
  const [error, setError] = useState('')
  const commit = () => {
    if (text === expression) return
    try { parseExpression(text); setError(''); onChange(text) } catch (cause) { setError(cause instanceof Error ? cause.message : '表达式有误') }
  }
  return <>
    <input className="base-filter-expression" aria-label="筛选表达式" value={text} title={error} aria-invalid={Boolean(error)} onChange={event => setText(event.target.value)} onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit() }} />
  </>
}

const MAX_DEPTH = 3

function GroupEditor({ group, depth, properties, kindOf, onChange }: { group: FilterGroup; depth: number; properties: string[]; kindOf: (property: string) => PropertyKind; onChange: (group: FilterGroup) => void }) {
  const { catalog } = useBase()
  const replace = (index: number, item: Item) => onChange({ ...group, items: group.items.map((old, at) => at === index ? item : old) })
  const rule = (): FilterRule => {
    const property = catalog.keys[0] ? bare(catalog.keys[0]) : 'file.name'
    const operator = catalog.keys[0] ? 'isNotEmpty' as const : OPERATORS.text[0]
    return { property, operator, values: NO_VALUE.has(operator) ? [] : [''] }
  }
  return <>
    {(group.items.length > 1 || depth > 1) && <label className="base-field">满足<select value={group.conjunction} onChange={event => onChange({ ...group, conjunction: event.target.value as FilterGroup['conjunction'] })}>
      <option value="and">全部条件</option><option value="or">任一条件</option><option value="not">都不满足</option>
    </select></label>}
    {group.items.map((item, index) => <div className="base-filter-row" key={`${index}:${group.items.length}:${isGroup(item) ? 'group' : 'expression' in item ? 'expression' : `${item.property}:${item.operator}`}`}>
      {isGroup(item) ? <div className="base-filter-group base-filter-expression"><GroupEditor group={item} depth={depth + 1} properties={properties} kindOf={kindOf} onChange={next => replace(index, next)} /></div>
        : 'expression' in item ? <ExpressionRow expression={item.expression} onChange={expression => replace(index, { expression })} />
          : <RuleRow rule={item} properties={properties} kindOf={kindOf} onChange={next => replace(index, next)} />}
      <button type="button" className="base-icon-button" aria-label="删除条件" onClick={() => onChange({ ...group, items: group.items.filter((_, at) => at !== index) })}><X size={14} /></button>
    </div>)}
    <div className="base-editor-actions">
      <button type="button" onClick={() => onChange({ ...group, items: [...group.items, rule()] })}><Plus size={14} aria-hidden="true" />添加条件</button>
      {depth < MAX_DEPTH && <button type="button" onClick={() => onChange({ ...group, items: [...group.items, { conjunction: 'or', items: [rule()] }] })}><Plus size={14} aria-hidden="true" />添加条件组</button>}
    </div>
  </>
}

export function FilterMenu() {
  const { base, view, catalog, configure } = useBase()
  const kindOf = (property: string) => filterKind(catalog, property)
  const group: FilterGroup = view.filters ? toFilterGroup(view.filters, kindOf) : { conjunction: 'and', items: [] }
  const properties = [...catalog.keys, ...FILE_PROPERTIES, 'file', ...Object.keys(base.formulas ?? {}).map(name => `formula.${name}`)]
  const save = (next: FilterGroup) => configure(value => setFilters(value, view.name, next.items.length ? fromFilterGroup(next) : null))
  return <div className="base-filter">
    <GroupEditor group={group} depth={1} properties={properties} kindOf={kindOf} onChange={save} />
    {Boolean(base.filters) && <p className="base-menu-note">另有对所有视图生效的条件，请在源码里修改。</p>}
  </div>
}

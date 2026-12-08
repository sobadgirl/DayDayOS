/* 公式字段：写在 `.base` 的标准 `formulas` 里，Obsidian 也能用。 */
import { X } from 'lucide-react'
import { useState } from 'react'
import { deleteFormula, parseExpression, setFormula } from '@type32/obsidian-bases-parser'
import { useBase } from '../session'

export function FormulaRow({ name }: { name: string }) {
  const { base, configure } = useBase()
  const stored = base.formulas?.[name] ?? ''
  const [text, setText] = useState(stored)
  const [error, setError] = useState('')
  const commit = () => {
    if (text === stored) return
    try { parseExpression(text) } catch (cause) { setError(cause instanceof Error ? cause.message : '公式有误'); return }
    setError('')
    configure(value => setFormula(value, name, text))
  }
  return <div className="base-option-add" title={error}>
    <span className="base-formula-name">ƒ {name}</span>
    <input aria-label={`${name} 的公式`} aria-invalid={Boolean(error)} value={text} onChange={event => setText(event.target.value)} onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit() }} />
    <button type="button" className="base-icon-button" aria-label={`删除公式 ${name}`} onClick={() => configure(value => deleteFormula(value, name))}><X size={13} /></button>
  </div>
}

/* 按字段类型编辑原始值（frontmatter 里写的那个）。单选、多选只从定义的选项里挑，也可以当场新建选项。 */
import { Check, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { parseInput } from '../model/properties'
import { parseRef, refName } from '../model/refs'
import { hasOptions, isMultiple, type FieldType, type Option } from '../model/schema'
import { OptionChip } from './ValueView'

type Props = {
  label: string
  kind: FieldType
  value: unknown
  options: Option[]
  onCommit: (value: unknown) => void
  /** 新建选项写进字段定义；没有字段定义时不提供。 */
  onAddOption?: (name: string) => void
  /** 附件字段：上传一个文件，返回要写入的值。 */
  onUpload?: (file: File) => Promise<string>
  close: () => void
}

const asList = (value: unknown) => Array.isArray(value) ? value.map(String) : value === undefined || value === null || value === '' ? [] : [String(value)]
/** 关联值只显示名字，不带链接写法。 */
const shown = (item: string) => {
  const ref = parseRef(item)
  return !ref ? item : ref.kind === 'wiki' ? ref.label ?? ref.path : refName(ref, null)
}
const composing = (event: KeyboardEvent) => event.nativeEvent.isComposing

function OptionEditor({ label, kind, value, options, onCommit, onAddOption, onUpload, close }: Props) {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const multiple = isMultiple(kind)
  const [selected, setSelected] = useState(() => asList(value))
  const [draft, setDraft] = useState('')
  const text = draft.trim()
  const matches = options.filter(option => option.name.toLowerCase().includes(text.toLowerCase()))
  const creatable = Boolean(onAddOption && text && !options.some(option => option.name === text))
  const colorOf = (name: string) => options.find(option => option.name === name)?.color

  const commit = (next: string[]) => {
    setSelected(next)
    onCommit(next.length ? multiple ? next : next[0] : undefined)
    if (!multiple) close()
  }
  const pick = (name: string) => {
    setDraft('')
    commit(multiple ? selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name] : [name])
  }
  const create = () => { onAddOption!(text); pick(text) }

  return <div className="base-editor">
    {selected.length > 0 && <div className="base-list-value">{selected.map(item => <button type="button" className="base-chip-remove" key={item} aria-label={`移除 ${shown(item)}`} onClick={() => commit(selected.filter(other => other !== item))}><OptionChip text={shown(item)} color={colorOf(item)} /><X size={12} aria-hidden="true" /></button>)}</div>}
    <input autoFocus aria-label={label} value={draft} placeholder={onAddOption ? '查找或新建选项' : '查找选项'} onChange={event => setDraft(event.target.value)}
      onKeyDown={event => {
        if (event.key !== 'Enter' || composing(event) || !text) return
        event.preventDefault()
        const exact = options.find(option => option.name === text)
        if (exact) pick(exact.name)
        else if (creatable) create()
        else if (matches[0]) pick(matches[0].name)
      }} />
    <div className="base-menu-list">
      {matches.map(option => <button type="button" key={option.name} aria-pressed={selected.includes(option.name)} onClick={() => pick(option.name)}>
        <OptionChip text={shown(option.name)} color={option.color} />{selected.includes(option.name) && <Check size={13} aria-hidden="true" />}
      </button>)}
      {creatable && <button type="button" onClick={create}><Plus size={13} aria-hidden="true" />新建“{text}”</button>}
      {!matches.length && !creatable && !onUpload && <p className="base-menu-note">还没有选项，请在“字段”里添加。</p>}
    </div>
    {onUpload && <label className="base-upload">{uploading ? '正在上传…' : '上传文件'}
      <input type="file" disabled={uploading} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setUploading(true); setError('')
        void onUpload(file).then(next => commit(multiple ? [...selected.filter(item => item !== next), next] : [next]),
          cause => setError(cause instanceof Error ? cause.message : '上传失败。')).finally(() => setUploading(false))
      }} />
    </label>}
    {error && <p role="alert" className="base-editor-error">{error}</p>}
  </div>
}

function ScalarEditor({ label, kind, value, onCommit, close }: Props) {
  const initial = value === undefined || value === null ? '' : String(value)
  const [draft, setDraft] = useState(kind === 'datetime' ? initial.replace(' ', 'T').slice(0, 16) : kind === 'date' ? initial.slice(0, 10) : initial)
  const [error, setError] = useState('')
  const start = useRef(draft)
  // 点到浮层外面时也保存（与 Notion 一致）；按 Esc 放弃。
  const settled = useRef(false)
  const pending = useRef(() => {})
  pending.current = () => {
    if (settled.current || draft === start.current) return
    try { onCommit(parseInput(kind, draft)) } catch { /* 无效输入不写入 */ }
  }
  useEffect(() => () => pending.current(), [])
  const submit = (input = draft) => {
    try {
      const next = parseInput(kind, input)
      settled.current = true
      if (next !== value) onCommit(next)
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法保存。')
    }
  }
  const type = kind === 'number' ? 'number' : kind === 'date' ? 'date' : kind === 'datetime' ? 'datetime-local' : kind === 'url' ? 'url' : 'text'
  return <form className="base-editor" noValidate onSubmit={event => { event.preventDefault(); submit() }}>
    <input autoFocus aria-label={label} type={type} value={draft} onKeyDown={event => { if (event.key === 'Escape') settled.current = true }} onChange={event => { setDraft(event.target.value); setError('') }} />
    {error && <p role="alert" className="base-editor-error">{error}</p>}
    <div className="base-editor-actions">
      <button type="submit"><Check size={13} aria-hidden="true" />保存</button>
      <button type="button" onClick={() => submit('')}><X size={13} aria-hidden="true" />清空</button>
    </div>
  </form>
}

export function PropertyEditor(props: Props) {
  return hasOptions(props.kind) || isMultiple(props.kind) ? <OptionEditor {...props} /> : <ScalarEditor {...props} />
}

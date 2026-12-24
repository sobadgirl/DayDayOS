/* `.dbase` 公式编辑：ANTLR4 实时校验、中文标点提示、字段/跨表补全、后端实时预览与分类函数清单。 */
import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { parseBase, type Base } from '@type32/obsidian-bases-parser'
import { BaseScope } from '../context'
import { readNote } from '../data/notes'
import {
  firstFormulaError,
  FORMULA_CATALOG,
  FORMULA_CATEGORIES,
  validateFormula,
  type FormulaCategory,
} from '../formula-antlr'
import { labelOf } from '../model/properties'
import { readSchema, TYPE_LABELS } from '../model/schema'
import { resolveDbaseRef } from '../model/sources'
import { useBase } from '../session'

export function formulaError(source: string): string {
  if (!source.trim()) return '请输入公式。'
  return firstFormulaError(source)
}

type Suggestion = {
  key: string
  label: string
  typeLabel: string
  insert: string
  caretOffset?: number
  hint?: string
}

type AutocompleteTrigger =
  | { kind: 'field'; start: number; end: number; query: string }
  | { kind: 'relation'; relation: string; start: number; end: number; query: string }
  | { kind: 'func'; start: number; end: number; query: string }

const IGNORED_PROPS = new Set(['_id', 'comments', 'icon', 'cover'])

function hasUnclosedQuote(before: string): boolean {
  let quote: string | null = null
  for (let i = 0; i < before.length; i++) {
    const ch = before[i]
    if (quote) {
      if (ch === '\\') { i++; continue }
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    }
  }
  return quote !== null
}

function unescapeBracket(raw: string): string {
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\' && i + 1 < raw.length) {
      out += raw[i + 1]
      i++
    } else {
      out += raw[i]
    }
  }
  return out
}

function detectTrigger(text: string, caret: number): AutocompleteTrigger | null {
  const before = text.slice(0, caret)
  const relMatch = /\[((?:\\.|[^\]\r\n])+)\]\.(?:\[([^\]\r\n]*)|([^\[\].\r\n]*))$/.exec(before)
  if (relMatch) {
    const prefixBefore = before.slice(0, relMatch.index)
    if (hasUnclosedQuote(prefixBefore)) return null
    const relation = unescapeBracket(relMatch[1])
    const hasBracket = relMatch[2] !== undefined
    const query = hasBracket ? relMatch[2] : (relMatch[3] ?? '')
    const afterBracket = text[caret] === ']' ? caret + 1 : caret
    const replaceStart = before.length - query.length - (hasBracket ? 1 : 0)
    return { kind: 'relation', relation, start: replaceStart, end: afterBracket, query }
  }
  const fieldMatch = /\[([^\]\r\n]*)$/.exec(before)
  if (fieldMatch) {
    const prefixBefore = before.slice(0, fieldMatch.index)
    if (hasUnclosedQuote(prefixBefore)) return null
    const afterBracket = text[caret] === ']' ? caret + 1 : caret
    return { kind: 'field', start: fieldMatch.index, end: afterBracket, query: fieldMatch[1] }
  }
  if (!hasUnclosedQuote(before) && text[caret] !== '(') {
    const fnMatch = /(?:^|[^a-zA-Z0-9_.\]])([a-zA-Z_][a-zA-Z0-9_]*)$/.exec(before)
    if (fnMatch) {
      const query = fnMatch[1]
      return { kind: 'func', start: before.length - query.length, end: caret, query }
    }
  }
  return null
}

/** 识别光标当前所处的函数调用，用于展示实时参数签名提示（类似 Excel/飞书）。 */
function detectActiveFunction(text: string, caret: number): string | null {
  let depth = 0
  let quote: string | null = null
  let inBracket = false
  for (let i = Math.min(caret, text.length) - 1; i >= 0; i--) {
    const ch = text[i]
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = null
      continue
    }
    if (inBracket) {
      if (ch === '[' && text[i - 1] !== '\\') inBracket = false
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === ']') { inBracket = true; continue }
    if (ch === ')') { depth++; continue }
    if (ch === '(') {
      if (depth > 0) { depth--; continue }
      const prefix = text.slice(0, i).trimEnd()
      const m = /([a-zA-Z_][a-zA-Z0-9_]*)$/.exec(prefix)
      return m ? m[1].toUpperCase() : null
    }
  }
  return null
}

function formatPreviewValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '（空）'
  if (Array.isArray(val)) return val.length ? val.map(formatPreviewValue).join('、') : '（空）'
  if (typeof val === 'object') return JSON.stringify(val)
  return String(val)
}

function folderPrefix(folder: string | undefined, dbPath: string): string {
  if (!folder) return ''
  const dir = dbPath.includes('/') ? dbPath.slice(0, dbPath.lastIndexOf('/')) : ''
  const resolved = folder.startsWith('./') ? (dir ? `${dir}/${folder.slice(2)}` : folder.slice(2)) : folder
  return resolved.replace(/^\/+|\/+$/g, '')
}

const OPERATOR_CHIPS: { label: string; insert: string; title: string; spaced?: boolean }[] = [
  { label: '[字段]', insert: '[', title: '插入当前表字段引用（触发补全）' },
  { label: '&', insert: '&', title: '文本拼接', spaced: true },
  { label: '=', insert: '=', title: '等于', spaced: true },
  { label: '<>', insert: '<>', title: '不等于', spaced: true },
  { label: 'AND', insert: 'AND', title: '逻辑与', spaced: true },
  { label: 'OR', insert: 'OR', title: '逻辑或', spaced: true },
]

export function FormulaInput({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  const { base, dbPath, vault, recordPaths, recordName, catalog, getCachedDb } = useBase()
  const scope = useContext(BaseScope)
  const containerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const pendingCaretRef = useRef<number | null>(null)

  const [caret, setCaret] = useState(value.length)
  const [acOpen, setAcOpen] = useState(false)
  const [acIndex, setAcIndex] = useState(0)
  const [help, setHelp] = useState(false)
  const [category, setCategory] = useState<'全部' | FormulaCategory>('全部')
  const [filter, setFilter] = useState('')
  const [selectedSample, setSelectedSample] = useState('')
  const [remoteDbs, setRemoteDbs] = useState<Record<string, Base | null>>({})
  const [previewState, setPreviewState] = useState<{ status: 'idle' | 'loading' | 'ok' | 'error'; text: string }>({ status: 'idle', text: '' })

  useEffect(() => {
    if (pendingCaretRef.current === null) return
    const pos = pendingCaretRef.current
    pendingCaretRef.current = null
    const el = textareaRef.current
    if (!el) return
    el.focus()
    try { el.setSelectionRange(pos, pos) } catch { /* jsdom */ }
    setCaret(pos)
  }, [value])

  const diagnostics = useMemo(() => (value.trim() ? validateFormula(value) : []), [value])
  const error = diagnostics[0] ?? null

  const samples = useMemo(() => recordPaths(), [recordPaths])
  const activeSample = samples.includes(selectedSample) ? selectedSample : (samples[0] ?? '')

  // 触发后端实时预览（250ms 防抖；无项目环境或接口失败时明确提示，不做假 JS 计算）。
  useEffect(() => {
    if (!scope?.projectId || !value.trim() || error || !activeSample) {
      setPreviewState({ status: 'idle', text: '' })
      return
    }
    const controller = new AbortController()
    setPreviewState({ status: 'loading', text: '正在预览…' })
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/plugins/daydayos/projects/${encodeURIComponent(scope.projectId!)}/dbase/formula/preview`,
          {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              owner: scope.owner,
              path: `${vault.root.replace(/\/+$/, '')}/${dbPath.replace(/^\/+/, '')}`,
              formula: value,
              samplePath: activeSample,
            }),
            signal: controller.signal,
          },
        )
        const data = await response.json().catch(() => null) as {
          value?: unknown
          result?: unknown
          error?: unknown
          detail?: unknown
          diagnostics?: { message?: string }[]
        } | null
        if (controller.signal.aborted) return
        if (!response.ok) {
          const detail = typeof data?.detail === 'string' && data.detail.trim()
            ? data.detail.trim()
            : typeof data?.error === 'string' && data.error.trim()
              ? data.error.trim()
              : response.status === 404
                ? '后端公式预览接口暂不可用（HTTP 404）'
                : `公式预览失败（HTTP ${response.status}）`
          setPreviewState({ status: 'error', text: detail })
          return
        }
        if (typeof data?.error === 'string' && data.error.trim()) {
          setPreviewState({ status: 'error', text: data.error.trim() })
          return
        }
        if (Array.isArray(data?.diagnostics) && data.diagnostics[0]?.message) {
          setPreviewState({ status: 'error', text: data.diagnostics[0].message })
          return
        }
        const computed = data && Object.prototype.hasOwnProperty.call(data, 'value') ? data.value : data?.result
        setPreviewState({ status: 'ok', text: formatPreviewValue(computed) })
      } catch (cause) {
        if (controller.signal.aborted) return
        setPreviewState({
          status: 'error',
          text: cause instanceof Error ? `预览请求失败：${cause.message}` : '预览请求失败',
        })
      }
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [scope?.projectId, scope?.owner, vault.root, dbPath, value, error, activeSample])

  const trigger = useMemo(() => (acOpen ? detectTrigger(value, caret) : null), [acOpen, value, caret])

  // 若关联字段指向外部 `.dbase` 且尚未缓存，按需读取一次目标 schema。
  useEffect(() => {
    if (trigger?.kind !== 'relation') return
    const relField = catalog.field(trigger.relation)
    if (!relField || relField.type !== 'relation' || !relField.database || !scope?.owner || !vault.root) return
    const targetPath = resolveDbaseRef(relField.database, dbPath, vault)
    if (!targetPath) return
    if (getCachedDb?.(targetPath)?.base) return
    if (Object.prototype.hasOwnProperty.call(remoteDbs, targetPath)) return
    let cancelled = false
    readNote(scope.owner, `${vault.root}/${targetPath}`)
      .then(text => {
        if (cancelled) return
        if (!text) { setRemoteDbs(prev => ({ ...prev, [targetPath]: null })); return }
        try {
          const parsed = parseBase(text)
          setRemoteDbs(prev => ({ ...prev, [targetPath]: parsed.base ?? null }))
        } catch {
          setRemoteDbs(prev => ({ ...prev, [targetPath]: null }))
        }
      })
      .catch(() => {
        if (!cancelled) setRemoteDbs(prev => ({ ...prev, [targetPath]: null }))
      })
    return () => { cancelled = true }
  }, [trigger, catalog, scope?.owner, vault, dbPath, getCachedDb, remoteDbs])

  const currentFields = useMemo<Suggestion[]>(() => {
    return catalog.keys.filter(key => key !== name).map(key => {
      const display = labelOf(base, key)
      const fieldType = catalog.kind(key)
      return {
        key,
        label: key,
        typeLabel: TYPE_LABELS[fieldType] ?? '文本',
        insert: `[${key}]`,
        hint: display !== key ? display : fieldType === 'relation' ? '输入 . 可引用目标字段' : undefined,
      }
    })
  }, [catalog, base, name])

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trigger) return []
    const needle = trigger.query.trim().toLowerCase()
    if (trigger.kind === 'func') {
      return FORMULA_CATALOG
        .filter(item => item.name.toLowerCase().includes(needle) || item.summary.toLowerCase().includes(needle))
        .slice(0, 12)
        .map(item => ({
          key: `fn:${item.name}`,
          label: item.signature,
          typeLabel: item.category,
          insert: item.insertText,
          caretOffset: item.insertText.endsWith('()') ? item.insertText.length : item.insertText.indexOf('(') + 1,
          hint: item.summary,
        }))
    }
    if (trigger.kind === 'field') {
      return currentFields.filter(item =>
        !needle || item.label.toLowerCase().includes(needle) || (item.hint?.toLowerCase().includes(needle) ?? false),
      )
    }
    const relField = catalog.field(trigger.relation)
    const found = new Map<string, Suggestion>()
    if (relField?.type === 'relation' && relField.database) {
      const targetPath = resolveDbaseRef(relField.database, dbPath, vault)
      const targetBase = targetPath ? (getCachedDb?.(targetPath)?.base ?? remoteDbs[targetPath] ?? undefined) : undefined
      const schema = targetBase ? readSchema(targetBase) : null
      for (const item of schema ?? []) {
        found.set(item.name, {
          key: item.name,
          label: item.name,
          typeLabel: TYPE_LABELS[item.type] ?? '文本',
          insert: `[${item.name}]`,
        })
      }
    }
    if (relField?.type === 'relation' && relField.folder) {
      const prefix = folderPrefix(relField.folder, dbPath)
      for (const path of vault.paths) {
        if (!path.toLowerCase().endsWith('.md')) continue
        if (prefix && !path.startsWith(`${prefix}/`)) continue
        const values = vault.file(path)?.values ?? {}
        for (const prop of Object.keys(values)) {
          if (IGNORED_PROPS.has(prop) || found.has(prop)) continue
          found.set(prop, { key: prop, label: prop, typeLabel: '属性', insert: `[${prop}]` })
        }
      }
    }
    return [...found.values()].filter(item => !needle || item.label.toLowerCase().includes(needle))
  }, [trigger, currentFields, catalog, dbPath, vault, getCachedDb, remoteDbs])

  const activeFnInfo = useMemo(() => {
    const name = detectActiveFunction(value, caret)
    if (!name) return null
    return FORMULA_CATALOG.find(item => item.name.toUpperCase() === name) ?? null
  }, [value, caret])

  const safeAcIndex = suggestions.length ? Math.min(acIndex, suggestions.length - 1) : 0

  const replaceRange = (start: number, end: number, text: string, nextCaret = start + text.length) => {
    const next = `${value.slice(0, start)}${text}${value.slice(end)}`
    pendingCaretRef.current = nextCaret
    onChange(next)
  }

  const insertAtCaret = (text: string, caretOffset?: number, spaced = false) => {
    const el = textareaRef.current
    const start = el ? el.selectionStart : value.length
    const end = el ? el.selectionEnd : value.length
    const needLead = spaced && start > 0 && !/\s|\(|\[/.test(value[start - 1])
    const needTrail = spaced && end < value.length && !/\s|\)|\]/.test(value[end])
    const inserted = `${needLead ? ' ' : ''}${text}${needTrail ? ' ' : ''}`
    const offset = caretOffset ?? text.length
    const nextPos = start + (needLead ? 1 : 0) + offset
    replaceRange(start, end, inserted, nextPos)
    if (text === '[') {
      setAcOpen(true)
      setAcIndex(0)
    } else {
      setAcOpen(false)
    }
  }

  const applySuggestion = (item: Suggestion) => {
    if (!trigger) return
    const offset = item.caretOffset ?? item.insert.length
    replaceRange(trigger.start, trigger.end, item.insert, trigger.start + offset)
    setAcOpen(false)
    setAcIndex(0)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (trigger && suggestions.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setAcIndex(curr => (curr + 1) % suggestions.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setAcIndex(curr => (curr - 1 + suggestions.length) % suggestions.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        applySuggestion(suggestions[safeAcIndex])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setAcOpen(false)
        return
      }
    } else if (trigger && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setAcOpen(false)
    }
  }

  const filteredFunctions = useMemo(() => {
    const query = filter.trim().toLowerCase()
    return FORMULA_CATALOG.filter(item => {
      if (category !== '全部' && item.category !== category) return false
      if (!query) return true
      return `${item.name} ${item.signature} ${item.summary} ${item.category}`.toLowerCase().includes(query)
    })
  }, [category, filter])

  return <div
    ref={containerRef}
    className="base-formula-input"
    onBlur={event => {
      if (!containerRef.current?.contains(event.relatedTarget as Node | null)) setAcOpen(false)
    }}
  >
    <div className="base-formula-editor-wrap">
      <textarea
        ref={textareaRef}
        aria-label="公式"
        rows={3}
        value={value}
        spellCheck={false}
        placeholder={'例如 =IF([金额] >= 1000, "VIP｜" & [客户].[城市], "普通")'}
        onChange={event => {
          const next = event.target.value
          const pos = event.target.selectionStart ?? next.length
          onChange(next)
          setCaret(pos)
          const hasTrigger = Boolean(detectTrigger(next, pos))
          setAcOpen(hasTrigger)
          if (hasTrigger) setAcIndex(0)
        }}
        onSelect={event => setCaret(event.currentTarget.selectionStart ?? value.length)}
        onKeyDown={handleKeyDown}
      />
      {trigger && (
        <div role="listbox" aria-label={trigger.kind === 'relation' ? `${trigger.relation} 的目标字段` : trigger.kind === 'func' ? '函数补全' : '字段补全'} className="base-formula-ac">
          {suggestions.length > 0 ? suggestions.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={idx === safeAcIndex}
              className={idx === safeAcIndex ? 'is-active' : undefined}
              onMouseDown={event => event.preventDefault()}
              onClick={() => applySuggestion(item)}
            >
              <span className="base-formula-ac-name">{item.label}</span>
              <span className="base-formula-ac-meta">
                {item.hint && <small>{item.hint}</small>}
                <em>{item.typeLabel}</em>
              </span>
            </button>
          )) : (
            <p className="base-formula-ac-empty">
              {trigger.kind === 'relation' ? '暂未发现可引用的目标字段' : trigger.kind === 'func' ? '没有匹配的函数' : '没有匹配的字段'}
            </p>
          )}
        </div>
      )}
    </div>

    {activeFnInfo && (
      <div className="base-formula-sig-hint" role="note" aria-label="函数参数提示">
        <code>{activeFnInfo.signature}</code>
        <span>{activeFnInfo.summary}</span>
        <small>例：{activeFnInfo.example}</small>
      </div>
    )}

    <p className="base-formula-tip">输入 <code>[</code> 选字段，<code>[关联].</code> 选关联字段，输入字母补全函数；拼接用 <code>&amp;</code></p>

    {error ? (
      <div role="alert" className="base-formula-status is-error">
        <p className="base-editor-error">{error.message}</p>
        {error.hint && <p className="base-formula-hint">建议：{error.hint}</p>}
      </div>
    ) : value.trim() ? (
      <div className="base-formula-status is-ok">
        <span className="base-formula-badge">语法通过</span>
        {scope?.projectId ? (
          activeSample && previewState.text && (
            <span className={previewState.status === 'error' ? 'base-formula-preview is-error' : 'base-formula-preview'}>
              {previewState.status === 'ok' ? `${recordName(activeSample)} → ${previewState.text}` : previewState.text}
            </span>
          )
        ) : (
          <span className="base-formula-preview is-muted">打开项目内数据库后可预览计算结果</span>
        )}
      </div>
    ) : null}

    <div className="base-formula-operators" aria-label="快捷符号">
      {OPERATOR_CHIPS.map(chip => (
        <button
          key={chip.label}
          type="button"
          className="base-formula-chip"
          title={chip.title}
          onMouseDown={event => event.preventDefault()}
          onClick={() => insertAtCaret(chip.insert, undefined, chip.spaced)}
        >{chip.label}</button>
      ))}
    </div>

    <div className="base-formula-tools">
      <select
        aria-label="插入字段"
        value=""
        onChange={event => {
          const field = event.target.value
          if (field) insertAtCaret(`[${field}]`)
        }}
      >
        <option value="">插入字段…</option>
        {currentFields.map(item => <option key={item.key} value={item.key}>{item.label}（{item.typeLabel}）</option>)}
      </select>
      {samples.length > 0 && (
        <select
          aria-label="预览记录"
          className="base-formula-sample"
          value={activeSample}
          onChange={event => setSelectedSample(event.target.value)}
        >
          {samples.map(path => <option key={path} value={path}>预览：{recordName(path)}</option>)}
        </select>
      )}
      <button type="button" className="base-quiet" aria-expanded={help} onClick={() => setHelp(current => !current)}>函数清单</button>
    </div>

    {help && <div className="base-formula-help">
      <div className="base-formula-tabs" role="tablist" aria-label="函数分类">
        {(['全部', ...FORMULA_CATEGORIES] as const).map(tab => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={category === tab}
            className={category === tab ? 'is-active' : undefined}
            onClick={() => setCategory(tab)}
          >{tab}</button>
        ))}
      </div>
      <input aria-label="查找函数" placeholder="查找函数名称或用途" value={filter} onChange={event => setFilter(event.target.value)} />
      <ul>
        {filteredFunctions.map(item => (
          <li key={item.name}>
            <button
              type="button"
              onMouseDown={event => event.preventDefault()}
              onClick={() => {
                const caretPos = item.insertText.endsWith('()')
                  ? item.insertText.length
                  : item.insertText.indexOf('(') + 1
                insertAtCaret(item.insertText, caretPos)
              }}
            >
              <span className="base-formula-fn-head">
                <code>{item.signature}</code>
                {category === '全部' && <small>{item.category}</small>}
              </span>
              <span>{item.summary}</span>
              <span className="base-formula-fn-example">例：{item.example}</span>
            </button>
          </li>
        ))}
        {filteredFunctions.length === 0 && <li className="base-formula-ac-empty">没有匹配的函数</li>}
      </ul>
    </div>}
  </div>
}

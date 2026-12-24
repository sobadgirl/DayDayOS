import { useState } from 'react'
import { AlertTriangle, ChevronRight, CircleCheck } from 'lucide-react'
import type { ChatMessage } from '../../domain/types'
import { parseProcessNotice, type ProcessResult } from './process-notice'

// Hermes injects background results as user rows. Newer rows are typed (`display_kind`); older and live
// ones are recognised by Desktop's prefix, plus the merged form of several results.
const PROCESS_RE = /^\[IMPORTANT: (?:Background process |(\d+) background process results arrived)/

/** The one-line label of a machine notice, or undefined for a message someone actually sent. */
export function noticeLabel(message: Pick<ChatMessage, 'role' | 'text' | 'notice'>): string | undefined {
  if (message.notice === 'delegation') return '后台 Agent 任务已完成'
  if (message.notice === 'model_switch') return '已切换模型'
  if (message.notice === 'auto_continue') return '已继续中断的回复'
  if (message.notice === 'personality_switch') return '已切换性格预设'
  if (message.notice === 'failed_turn') return '本次生成未完成'
  if (message.notice === 'plugin_card') return message.text.trim() ? message.text.trim().split(/\r?\n/)[0].slice(0, 72) : '插件卡片'
  if (message.notice === 'command') {
    const firstLine = message.text.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? ''
    if (!firstLine) return '命令输出'
    return firstLine.length > 72 ? `${firstLine.slice(0, 71)}…` : firstLine
  }
  const match = message.role === 'user' ? PROCESS_RE.exec(message.text.trimStart()) : null
  if (match?.[1]) return `${match[1]} 个后台任务已返回结果`
  return match || message.notice === 'process' ? '后台任务已返回结果' : undefined
}

function Result({ result }: { result: ProcessResult }) {
  const [full, setFull] = useState(false)
  const Icon = result.attention ? AlertTriangle : CircleCheck
  return <li className={result.attention ? 'needs-attention' : undefined}>
    <div className="notice-head"><Icon size={14} aria-hidden="true" /><code title={result.command}>{result.command}</code></div>
    <p>{result.status}</p>
    {result.output && <pre>{full ? result.output : result.tail}</pre>}
    {result.output !== result.tail && <button type="button" aria-expanded={full} onClick={() => setFull(value => !value)}>{full ? '收起输出' : '查看通知内全部输出（可能仅末尾部分）'}</button>}
  </li>
}

/** Folded by default: one entry per task; anything unrecognised falls back to the original text. */
export function SystemNotice({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false)
  const results = parseProcessNotice(text)
  const attention = results.filter(result => result.attention).length
  return <details className="chat-system-notice" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><ChevronRight size={13} aria-hidden="true" />{results.length ? `${results.length} 个后台任务已返回结果` : label}{attention > 0 && <span className="notice-attention">· {attention} 个需要注意</span>}</summary>
    {open && (results.length
      ? <ul>{results.map((result, index) => <Result key={index} result={result} />)}</ul>
      : <pre>{text}</pre>)}
  </details>
}

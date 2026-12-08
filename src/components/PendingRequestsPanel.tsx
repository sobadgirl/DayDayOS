import { useEffect, useState } from 'react'
import type { PendingRequest } from '../app/hooks/usePendingRequests'
import './pending-requests.css'
const labels: Record<string, string> = { once: '允许这一次', session: '允许本次会话', workspace_session: '允许本工作区（本次会话）', always: '始终允许', deny: '拒绝' }
type Answer = { choice?: string; answers?: Record<string, string | null> }
function selectedAnswers(value?: string | null): string[] {
  if (!value?.trim()) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
  } catch { /* A typed answer is one selection, including embedded newlines. */ }
  return [value]
}
function RequestCard({ item, onRespond }: { item: PendingRequest; onRespond: (key: string, result: Answer) => Promise<void> }) {
  const [answers, setAnswers] = useState<Record<string, string | null>>(item.answers ?? {})
  const [error, setError] = useState('')
  // Reconnect replay can add answers locked on another official client. Those
  // native answers are immutable, while our other unsent inputs stay editable.
  useEffect(() => { if (item.answers) setAnswers(current => ({ ...current, ...item.answers })) }, [item.answers])
  const send = async (result: Answer) => {
    try { setError(''); await onRespond(item.key, result) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '回答未能送达。') }
  }
  return <article className="pending-request-card" aria-busy={item.sending}>
    <header><strong>{item.kind === 'approval' ? '操作需要你的确认' : 'BOT 需要补充信息'}</strong></header>
    {item.description && <p>{item.description}</p>}{item.command && <pre>{item.command}</pre>}
    {item.edit != null && <details><summary>查看拟议的文件修改</summary><pre>{typeof item.edit === 'string' ? item.edit : JSON.stringify(item.edit, null, 2)}</pre></details>}
    {item.kind === 'approval' ? <div className="pending-request-actions">{item.choices.map(choice => <button type="button" className={choice === 'deny' ? 'ghost-action' : 'primary-action'} key={choice} disabled={item.sending} onClick={() => void send({ choice })}>{labels[choice] ?? choice}</button>)}</div> : <form onSubmit={event => { event.preventDefault(); void send({ answers }) }}>
      {item.questions.map(question => <fieldset key={question.qid} disabled={item.sending || Object.hasOwn(item.answers ?? {}, question.qid)}><legend>{question.question}</legend>{question.choices.map(choice => <label className="pending-choice" key={choice}><input type={question.multiSelect ? 'checkbox' : 'radio'} name={`${item.key}:${question.qid}`} checked={question.multiSelect ? selectedAnswers(answers[question.qid]).includes(choice) : answers[question.qid] === choice} onChange={event => setAnswers(current => {
        if (!question.multiSelect) return { ...current, [question.qid]: choice }
        const selected = new Set(selectedAnswers(current[question.qid]))
        if (event.target.checked) selected.add(choice); else selected.delete(choice)
        return { ...current, [question.qid]: JSON.stringify([...selected]) }
      })} />{choice}</label>)}<textarea aria-label={`补充回答：${question.question}`} placeholder="也可以直接输入你的回答" value={question.multiSelect ? selectedAnswers(answers[question.qid]).filter(answer => !question.choices.includes(answer)).join('\n') : answers[question.qid] ?? ''} onChange={event => {
        const value = event.target.value
        setAnswers(current => ({ ...current, [question.qid]: question.multiSelect ? JSON.stringify([...selectedAnswers(current[question.qid]).filter(answer => question.choices.includes(answer)), ...(value.trim() ? [value] : [])]) : value }))
      }} rows={2} /></fieldset>)}
      <div className="pending-request-actions"><button type="submit" className="primary-action" disabled={item.sending || item.questions.some(question => !Object.hasOwn(item.answers ?? {}, question.qid) && (question.multiSelect ? selectedAnswers(answers[question.qid]).length === 0 : !answers[question.qid]?.trim()))}>{item.sending ? '正在提交…' : '提交回答'}</button><button type="button" className="ghost-action" disabled={item.sending} onClick={() => void send({ answers: { ...Object.fromEntries(item.questions.map(question => [question.qid, null])), ...item.answers } })}>跳过</button></div>
    </form>}
    {(item.error || error) && <p role="alert" className="pending-request-error">{item.error || error}</p>}
  </article>
}
export function PendingRequestsPanel({ prompts, onRespond }: { prompts: PendingRequest[]; onRespond: (key: string, result: Answer) => Promise<void> }) {
  if (!prompts.length) return null
  return <aside className="pending-requests" aria-label="待你确认的操作"><h2>待你确认{prompts.length > 1 ? ` · ${prompts.length}` : ''}</h2>{prompts.map(item => <RequestCard key={JSON.stringify([item.key, item.generation])} item={item} onRespond={onRespond} />)}</aside>
}

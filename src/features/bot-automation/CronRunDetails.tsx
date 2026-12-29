import { previewTooLarge } from '../../domain/file-limits'
import { FileViewer } from '../../components/FileViewer'
import { useEffect, useRef, useState } from 'react'
import { readRunMessages, readScriptRunOutput, runMessageText, type RunMessage, type ScriptRunOutput } from './run-records'
import type { CronRun } from './types'

type Props = { profile: string; jobId: string; run: CronRun; onClose: () => void }
const roleName: Record<string, string> = { user: '任务输入', assistant: 'BOT', tool: '工具结果', system: '系统记录' }
const messageKey = (row: RunMessage) => row.row_id ?? row.id

function RunDetails({ profile, jobId, run, onClose }: Props) {
  const script = run.source === 'cron_output' || run.id.startsWith('cron_output:')
  const [messages, setMessages] = useState<RunMessage[]>([]), [output, setOutput] = useState<ScriptRunOutput | null>(null)
  const [nextOffset, setNextOffset] = useState<number>(), [busy, setBusy] = useState(true), [error, setError] = useState('')
  const mounted = useRef(true), controller = useRef<AbortController | null>(null), locked = useRef(false)
  const loaded = useRef<RunMessage[]>([]), failedOffset = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const load = async (offset = 0) => {
    if (locked.current) return
    locked.current = true; setBusy(true); setError(''); failedOffset.current = offset
    const request = new AbortController(); controller.current = request
    try {
      if (script) {
        const value = await readScriptRunOutput(profile, jobId, run, request.signal)
        if (!mounted.current || request.signal.aborted) return
        setOutput(value)
      } else {
        const page = await readRunMessages(profile, run.id, offset, request.signal)
        if (!mounted.current || request.signal.aborted) return
        const previous = offset === 0 ? [] : loaded.current
        const known = new Set(previous.map(messageKey).filter(id => id !== undefined))
        const additions = page.messages.filter(row => {
          const id = messageKey(row)
          if (id === undefined) return true
          if (known.has(id)) return false
          known.add(id); return true
        })
        if (page.messages.length && !additions.length) throw new Error('Hermes 重复返回了同一页记录，已保留当前内容，请重试。')
        loaded.current = [...previous, ...additions]; setMessages(loaded.current); setNextOffset(page.nextOffset)
      }
    } catch (cause) {
      if (mounted.current && !request.signal.aborted) setError(cause instanceof Error ? cause.message : '无法读取运行记录，请重试。')
    } finally {
      if (mounted.current && !request.signal.aborted) { locked.current = false; setBusy(false) }
    }
  }
  useEffect(() => {
    mounted.current = true; heading.current?.focus(); void load()
    return () => { mounted.current = false; controller.current?.abort(); locked.current = false }
  }, [])
  const visible = messages.filter(row => row.display_kind !== 'hidden')
  return <section className="cron-run-details" aria-label="运行记录详情" aria-busy={busy}>
    <div className="management-heading"><h3 ref={heading} tabIndex={-1}>{script ? '运行输出' : '运行对话'} · 只读</h3><div className="management-actions"><button type="button" className="ghost-action" disabled={busy} onClick={() => void load(0)}>刷新运行记录</button><button type="button" className="ghost-action" onClick={onClose}>关闭运行详情</button></div></div>
    <p>所属 BOT：{profile}。这里查看 Hermes 保存的执行记录，不能继续发送消息。</p>
    {busy && <p role="status">正在读取运行记录…</p>}
    {error && <div role="alert" className="management-error">{error}<button type="button" className="ghost-action" disabled={busy} onClick={() => void load(failedOffset.current)}>重试读取运行记录</button></div>}
    {script && output && <>
      {output.notice && <p role="status">{output.notice}</p>}
      {output.path && <p className="cron-output-path">{output.path}</p>}
      {output.truncated && <p role="status">{previewTooLarge}<a href={output.downloadUrl} download>下载完整运行结果</a></p>}
      {!output.truncated && (output.text ? <div className="cron-output-text"><FileViewer text={output.text} path="output.md" /></div> : <p className="cron-output-text">没有保存输出正文。</p>)}
    </>}
    {!script && <>
      {!busy && !error && !messages.length && <p>这次执行还没有保存对话内容。</p>}
      <ol className="cron-transcript">{visible.map((message, index) => <li key={`${messageKey(message) ?? index}`}>
        <strong>{roleName[message.role] ?? message.role}{message.tool_name || message.name ? ` · ${message.tool_name || message.name}` : ''}</strong>
        {message.display_commentary?.map((text, i) => <p key={i}>{text}</p>)}
        <pre>{runMessageText(message)}</pre>
        {message.tool_calls != null && <details><summary>工具调用</summary><pre>{JSON.stringify(message.tool_calls, null, 2)}</pre></details>}
        {message.args != null && <details><summary>工具参数</summary><pre>{JSON.stringify(message.args, null, 2)}</pre></details>}
      </li>)}</ol>
      {messages.length > 0 && <p>{nextOffset !== undefined ? `已读取 ${messages.length} 条记录，可继续读取后续内容。` : `已读取全部 ${messages.length} 条记录。`}</p>}
      {nextOffset !== undefined && !error && <button type="button" className="ghost-action" disabled={busy} onClick={() => void load(nextOffset)}>加载后续运行记录</button>}
    </>}
  </section>
}

export function CronRunDetails(props: Props) {
  return <RunDetails key={JSON.stringify([props.profile, props.jobId, props.run.id])} {...props} />
}

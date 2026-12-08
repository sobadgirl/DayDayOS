import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatMessage, ChatToolCall } from '../../domain/types'
import { MarkdownContent } from './MarkdownContent'

/** One assistant turn's reasoning, commentary and tool calls, folded into a single disclosure. */
type Step =
  | { kind: 'reasoning' | 'commentary'; key: string; text: string }
  | { kind: 'tool'; key: string; tool: ChatToolCall }

export function processSteps(messages: ChatMessage[]): Step[] {
  return messages.flatMap(message => [
    ...(message.reasoning?.trim() ? [{ kind: 'reasoning' as const, key: `${message.id}-reasoning`, text: message.reasoning }] : []),
    ...(message.commentary ?? []).flatMap((text, index) => text.trim() ? [{ kind: 'commentary' as const, key: `${message.id}-commentary-${index}`, text }] : []),
    ...(message.toolCalls ?? []).map(tool => ({ kind: 'tool' as const, key: `tool-${tool.id}`, tool })),
  ])
}

type Category = 'edit' | 'search' | 'read' | 'browse' | 'run' | 'delegate' | 'skill' | 'other'
const COPY: Record<Category, { verb: string; unit: string }> = {
  edit: { verb: '修改', unit: '个文件' }, search: { verb: '搜索', unit: '次' }, read: { verb: '读取', unit: '项内容' },
  browse: { verb: '操作浏览器', unit: '次' }, run: { verb: '运行', unit: '条命令' }, delegate: { verb: '委派', unit: '个任务' },
  skill: { verb: '加载', unit: '个技能' }, other: { verb: '调用', unit: '个工具' },
}
const category = (name: string): Category => {
  if (['write_file', 'patch', 'edit_file'].includes(name)) return 'edit'
  if (['web_search', 'search_files', 'session_search', 'session_search_recall'].includes(name)) return 'search'
  if (['read_file', 'list_files', 'web_extract', 'vision_analyze'].includes(name)) return 'read'
  if (name.startsWith('browser_')) return 'browse'
  if (['terminal', 'execute_code'].includes(name)) return 'run'
  if (name === 'delegate_task') return 'delegate'
  if (name === 'skill_view') return 'skill'
  return 'other'
}

function target(tool: ChatToolCall): string {
  let args = tool.args
  if (typeof args === 'string') { try { args = JSON.parse(args) } catch { return '' } }
  if (!args || typeof args !== 'object') return ''
  const input = args as Record<string, unknown>
  const field = (...keys: string[]) => keys.map(key => input[key]).find((value): value is string => typeof value === 'string' && Boolean(value.trim()))
  const path = field('path', 'file_path', 'file')
  const value = path ? path.split('/').filter(Boolean).at(-1) ?? path : field('command', 'code', 'query', 'url', 'name', 'goal') ?? ''
  const line = value.trim().split('\n')[0]
  return line.length > 48 ? `${line.slice(0, 48)}…` : line
}

const toolTitle = (tool: ChatToolCall) => {
  const kind = category(tool.name), subject = target(tool)
  if (kind === 'other') return `调用 ${tool.name}`
  return subject ? `${COPY[kind].verb} ${subject}` : tool.name
}

function summary(steps: Step[]): string {
  const counts = new Map<Category, number>()
  for (const step of steps) if (step.kind === 'tool') counts.set(category(step.tool.name), (counts.get(category(step.tool.name)) ?? 0) + 1)
  return Array.from(counts, ([kind, count]) => `${COPY[kind].verb} ${count} ${COPY[kind].unit}`).join('，')
}

const elapsedLabel = (seconds: number) => seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`

/** Seconds observed by this view only. History carries no turn duration, so none is invented. */
function useElapsed(live: boolean) {
  const started = useRef<number | null>(null)
  const [seconds, setSeconds] = useState<number | null>(null)
  useEffect(() => {
    if (!live) return
    started.current ??= Date.now()
    const tick = () => setSeconds(Math.floor((Date.now() - started.current!) / 1000))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [live])
  return seconds
}

export function ActivityLine({ children }: { children: ReactNode }) {
  return <><span className="process-dither" aria-hidden /><span className="process-shimmer">{children}</span></>
}

const stringify = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value, null, 2)

function ToolStep({ tool }: { tool: ChatToolCall }) {
  const [open, setOpen] = useState(false)
  return <details className="process-tool" data-tool-id={tool.id} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <span className="process-tool-title" title={tool.name}>{toolTitle(tool)}</span>
      <span className={`tool-state ${tool.status}`}>{tool.status === 'running' ? '执行中' : tool.status === 'complete' ? '已完成' : '未收到完成记录'}</span>
    </summary>
    {open && <div className="disclosure-content">
      {tool.progress && <p className="tool-progress">{tool.progress}</p>}
      {tool.args !== undefined && <><h4>输入 · {tool.name}</h4><pre>{stringify(tool.args)}</pre></>}
      <h4>结果{tool.duration !== undefined ? ` · ${tool.duration.toFixed(1)} 秒` : ''}</h4>
      {tool.result !== undefined ? <pre>{stringify(tool.result)}</pre> : <p>{tool.summary || (tool.status === 'running' ? '等待工具返回…' : 'Hermes 未提供完整结果。')}</p>}
    </div>}
  </details>
}

export function ProcessBlock({ steps, live }: { steps: Step[]; live: boolean }) {
  const [open, setOpen] = useState(false)
  const elapsed = useElapsed(live)
  const last = steps.at(-1)
  const running = [...steps].reverse().find(step => step.kind === 'tool' && step.tool.status === 'running')
  const current = running?.kind === 'tool' ? `正在${toolTitle(running.tool)}` : '正在思考…'
  // The one-line ticker under a live header: the newest thing the turn produced.
  const lines = last && last.kind !== 'tool' ? last.text.trim().split('\n').filter(Boolean) : []
  const latest = last?.kind === 'tool' ? toolTitle(last.tool) : lines.at(-1)
  const toolCount = steps.filter(step => step.kind === 'tool').length
  const done = [elapsed ? `思考了 ${elapsedLabel(elapsed)}` : '思考过程', summary(steps)].filter(Boolean).join(' · ')
  return <div className="process-block" data-live={live}>
    <button type="button" className="process-header" aria-expanded={open} onClick={() => setOpen(value => !value)} title={toolCount ? `${toolCount} 次工具调用` : undefined}>
      {live ? <ActivityLine>{current}</ActivityLine> : <span className="process-summary">{done}</span>}
      {live && elapsed !== null && <small>{elapsedLabel(elapsed)}</small>}
      <ChevronRight size={14} aria-hidden="true" />
    </button>
    {live && !open && latest && <div className="process-ticker" key={`${last!.key}:${lines.length}`}>{latest}</div>}
    {open && <div className="process-steps">
      {steps.map(step => step.kind === 'tool'
        ? <ToolStep key={step.key} tool={step.tool} />
        : <div key={step.key} className={`process-text ${step.kind}`}><MarkdownContent text={step.text} /></div>)}
    </div>}
  </div>
}

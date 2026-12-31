import { compressSession } from './session-controls'
import { randomUuid } from '@hermes/shared'
import { projectTranscript, type NativeTranscriptRow } from '../chat-messages/native-transcript'
import type { CommandOutcome, ComposerContext, ComposerRequest } from './types'

type Owner = { profile: string; session_id: string }
type Row = Record<string, unknown>
const object = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(object) : []
const validCounter = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const output = (text: string): CommandOutcome => ({ kind: 'output', text })

// config.get can return a raw effective config on a legacy owner. Mirror Desktop's
// presentation-only sections and filter nested credentials before rendering any values.
const privateKey = /(?:^|_)(?:key|api_?key|token|password|passwd|auth|authorization|secret|bearer|cookie|jwt|credentials?|passwords?)$/i
function presentedConfig(value: unknown): string {
  const config = object(value)
  const projection: Row = {}
  for (const key of ['display', 'approvals', 'paste_collapse_threshold', 'paste_collapse_char_threshold']) {
    if (Object.hasOwn(config, key)) projection[key] = config[key]
  }
  const voice = object(config.voice)
  const fields = Object.entries(voice).filter(([key, value]) => ['record_key', 'submit_mode'].includes(key) && typeof value === 'string')
  if (fields.length) projection.voice = Object.fromEntries(fields)
  const body = JSON.stringify(projection, function (key, child) {
    if (privateKey.test(key.replaceAll('-', '_')) && !(this === projection.voice && key === 'record_key')) return
    return typeof child === 'string' ? child.replace(/([a-z][a-z\d+.-]*:\/\/)[^/?#\s@]*@/gi, '$1') : child
  }, 2)
  return body === '{}' ? '当前使用默认界面设置。' : '当前会话的界面与审批设置\n' + body
}

async function listAgents(request: ComposerRequest, owner: Owner): Promise<string> {
  const [children, processes] = await Promise.all([
    request<Row>('subagent.list', owner), request<Row>('process.list', owner)
  ])
  if (!Array.isArray(children?.subagents) || !Array.isArray(processes?.processes)) {
    throw new Error('Hermes 没有返回完整的子助手和后台进程列表。')
  }
  const agents = rows(children.subagents)
  const active = rows(processes.processes).filter(item => !item.status || item.status === 'running')
  const result: string[] = []
  if (agents.length) {
    result.push(`子助手（${agents.length}）`)
    for (const agent of agents) {
      const indent = '  '.repeat(Math.min(12, Math.max(0, Number(agent.depth ?? 1) - 1)))
      const calls = agent.tool_count ? ` · 调用工具 ${agent.tool_count} 次` : ''
      result.push(`${indent}- [${agent.status || '运行中'}] ${agent.goal || agent.subagent_id || '子助手'}${calls}`)
    }
  }
  if (active.length) {
    result.push(`后台进程（${active.length}）`)
    for (const row of active) result.push(`- ${row.session_id ?? ''} ${row.command ?? ''}`.trimEnd())
  }
  return result.join('\n') || '当前会话没有子助手或运行中的后台进程。'
}

async function checkpoints(request: ComposerRequest, owner: Owner, arg: string): Promise<CommandOutcome> {
  const diff = /^diff\s+([1-9]\d*|[a-f\d]{4,64})$/i.exec(arg)
  if (diff) {
    const result = await request<Row>('rollback.diff', { ...owner, hash: diff[1] })
    if (typeof result?.error === 'string') throw new Error(result.error)
    if (typeof result?.stat !== 'string' && typeof result?.diff !== 'string') throw new Error('Hermes 没有返回文件差异。')
    return output([result.stat, result.diff].filter(Boolean).join('\n') || '没有文件差异。')
  }
  const usage = '用法：/rollback list、/rollback diff <编号或哈希>、/rollback <编号或哈希> [文件路径] [--all]'
  const list = /^(?:list|ls)?$/i.test(arg)
  const words = arg.split(/\s+/)
  const all = words.includes('--all')
  const [reference, ...parts] = words.filter(word => word !== '--all')
  const file = parts.join(' ')
  if (!list && (!/^(?:[1-9]\d*|[\da-f]{4,64})$/i.test(reference) || words.some(word => word.startsWith('-') && word !== '--all'))) {
    throw new Error(usage)
  }
  const result = await request<Row>('rollback.list', owner)
  if (result.enabled === false) return output('当前工作目录没有开启检查点。')
  if (result.enabled !== true || (result.checkpoints !== undefined && !Array.isArray(result.checkpoints))) throw new Error('没有读到当前工作目录的检查点列表。')
  const points = rows(result.checkpoints)
  if (list) {
    if (!points.length) return output('当前还没有可用的检查点。')
    const lines = points.map((row, i) => `${i + 1}. ${String(row.hash ?? '').slice(0, 8)}  ${row.timestamp ?? ''}  ${row.message ?? ''}`.trimEnd())
    return output(['工作目录检查点', ...lines, '输入 /rollback diff <编号或哈希> 查看改动。'].join('\n'))
  }

  // Pin list positions to a hash before asking. While the dialog is open a new
  // checkpoint may become #1; restoring the new row would overwrite the wrong files.
  const index = /^[1-9]\d*$/.test(reference) ? Number(reference) : 0
  const matches = index && index <= points.length ? [points[index - 1]]
    : points.filter(point => typeof point.hash === 'string' && point.hash.toLowerCase().startsWith(reference.toLowerCase()))
  const hash = matches[0]?.hash
  if ((reference.length < 4 && !points[index - 1]) || matches.length !== 1 || typeof hash !== 'string' || !/^[a-f0-9]{4,64}$/i.test(hash)) throw new Error('检查点不存在或哈希不唯一，请先用 /rollback list 核实。')
  const scope = file ? `将覆盖文件「${file}」，包括手动修改的内容。`
    : `将恢复整个工作目录，可能一起撤回后续对话。${all ? '手动修改的文件也会覆盖。' : 'Hermes 会跳过检测到的手动修改。'}`
  if (!window.confirm(`确认将 ${owner.profile} 的工作目录恢复到检查点 ${hash}？\n${scope}`)) {
    return output('已取消恢复。')
  }
  let receipt: Row
  try {
    receipt = await request<Row>('rollback.restore', { ...owner, hash, ...(file && { file_path: file }), ...(all && { all }) })
  } catch {
    throw new Error('恢复结果未确认，请检查文件和会话记录后再决定是否重试。')
  }
  if (receipt?.success !== true) throw new Error(typeof receipt?.error === 'string' ? receipt.error : 'Hermes 没有确认恢复结果，请核对文件。')
  const lines = [`已恢复至检查点 ${receipt.restored_to || hash}。`]
  if (receipt.reason) lines.push(String(receipt.reason))
  for (const [field, label] of [['skipped_user_edits', '保留手动修改'], ['skipped_oversize', '已跳过超大文件'], ['failed_deletes', '未能删除']]) {
    const paths = receipt[field]
    if (Array.isArray(paths) && paths.length) lines.push(`${label}：${paths.join('、')}`)
  }
  const refreshHistory = !file && validCounter(receipt.history_removed) && receipt.history_removed > 0
  if (refreshHistory) lines.push(`已撤回 ${receipt.history_removed} 条消息。`)
  return { kind: 'output', text: lines.join('\n'), refreshHistory }
}

const formats = new Map([['json', 'json'], ['snapshot', 'json'], ['md', 'md'], ['markdown', 'md'], ['html', 'html']])
async function saveSession(request: ComposerRequest, owner: Owner, arg: string): Promise<string> {
  const words = arg.split(/\s+/).filter(Boolean)
  const redact = ['redact', '--redact'].includes(words.at(-1)?.toLowerCase() ?? '')
  if (redact) words.pop()
  const format = formats.get(words[0]?.toLowerCase() ?? 'json')
  if (!format || words.length > 2) throw new Error('用法：/save [json|md|html] [文件名] [--redact]')
  // Render on the owner, download on this device. Never fall back to an unredacted remote save.
  const file = await request<Row>('session.export', { ...owner, format, ...(redact && { redact }) })
  if (file?.format !== format || typeof file.content !== 'string') throw new Error('Hermes 没有返回会话导出内容。')
  const filename = words[1] || (typeof file.filename === 'string' && file.filename) || `hermes_session.${format}`
  const link = document.createElement('a')
  link.download = filename.split(/[\\/]/).pop() || `hermes_session.${format}`
  const type = format === 'json' ? 'application/json' : format === 'html' ? 'text/html' : 'text/markdown'
  const url = URL.createObjectURL(new Blob([file.content], { type: type + ';charset=utf-8' }))
  try {
    link.href = url
    link.click()
    return `已请求下载会话记录：${link.download}`
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

async function transcript(request: ComposerRequest, owner: Owner) {
  const snapshot = await request<Row>('session.resume', { ...owner, source: 'desktop' })
  if (snapshot?.session_id !== owner.session_id || !Array.isArray(snapshot.messages) || snapshot.messages_omitted || snapshot.hydrating) {
    throw new Error('未取得当前会话的完整记录，请稍后重试。')
  }
  return { snapshot, messages: snapshot.messages as NativeTranscriptRow[] }
}

function history(messages: NativeTranscriptRow[]): string {
  const lines = projectTranscript(messages).flatMap(message => {
    const text = message.text.trim()
    if (message.notice || !text || (message.role !== 'user' && message.role !== 'assistant')) return []
    return [`${message.role === 'user' ? '你' : 'Hermes'}：${text.length > 400 ? text.slice(0, 400) + '…' : text}`]
  })
  return lines.length ? [`会话记录（${lines.length} 条）`, ...lines].join('\n') : '当前会话还没有对话记录。'
}

// Retry must reject media, provider scaffolding and annotated parts *before* removing a turn.
function replayText(content: unknown): string | undefined {
  let text = ''
  for (const part of Array.isArray(content) ? content : [content]) {
    if (typeof part === 'string') { text += part; continue }
    const value = object(part)
    if (Object.keys(value).length !== 2 || !['text', 'input_text', 'output_text'].includes(String(value.type)) || typeof value.text !== 'string') return
    text += value.text
  }
  return text.trim() ? text : undefined
}

type RewindFrame = Owner & { request_id: string; expected_revision: number; expected_generation: number; operation: 'rewind'; payload: { target_message_id: number } }
// Deriving again after a timeout could rewind the NEXT user turn. Retain only the exact
// fenced request, per connection and destination, until the owner answers it.
type RewindAttempt = { invocation: string; frame?: RewindFrame; running: boolean }
const retained = new WeakMap<ComposerRequest, Map<string, RewindAttempt>>()

async function rewind(request: ComposerRequest, owner: Owner, name: string, arg: string, connection: ComposerRequest): Promise<CommandOutcome> {
  const retry = name === '/retry'
  if (retry && arg) throw new Error('/retry 不接受参数。')
  if (arg && (!/^[1-9]\d*$/.test(arg) || !Number.isSafeInteger(Number(arg)))) throw new Error('用法：/undo [要撤回的轮数]')
  const count = Number(arg || 1)
  const key = JSON.stringify([owner.profile, owner.session_id])
  const pending = retained.get(connection) ?? new Map<string, RewindAttempt>()
  retained.set(connection, pending)
  const invocation = retry ? '/retry' : `/undo ${count}`
  const attempt = pending.get(key) ?? { invocation, running: false }
  if (attempt.running) throw new Error('当前会话正在核对撤回结果，请稍候。')
  if (attempt.invocation !== invocation) throw new Error(`上次撤回结果未确认，请先用 ${attempt.invocation} 核对回执。`)
  attempt.running = true
  pending.set(key, attempt)
  try {
    if (!attempt.frame) {
      const { snapshot, messages } = await transcript(request, owner)
      if (snapshot.running || (Array.isArray(snapshot.pending) && snapshot.pending.length)) throw new Error('请等会话空闲后再撤回。')
      const turns = messages.filter(row => row.role === 'user' && !row.archived && !row.hidden && (!row.display_kind || row.display_kind === 'steer') &&
        !(typeof row.content === 'string' && /\[(?:CONTEXT COMPACTION|CONTEXT SUMMARY\]:|END OF PRIOR CONTEXT)/.test(row.content)))
      const target = turns.at(-count)
      if (!target) throw new Error(retry ? '没有可重试的上一条消息。' : '会话中的用户消息少于要撤回的轮数。')
      if (!validCounter(target.row_id) || !target.row_id || !validCounter(snapshot.revision) || !validCounter(snapshot.execution_generation)) {
        throw new Error('当前会话缺少消息编号或版本信息，已保留原对话。')
      }
      const hasMedia = [target.attachments, target.images].some(value => Array.isArray(value) ? value.length > 0 : Boolean(value))
      if (retry && (hasMedia || !replayText(target.content ?? target.text))) throw new Error('上一条消息含附件或缺少可重发的纯文本，已保留原对话。')
      attempt.frame = { ...owner, request_id: randomUuid(), expected_revision: snapshot.revision, expected_generation: snapshot.execution_generation,
        operation: 'rewind', payload: { target_message_id: target.row_id } }
    }
    const frame = attempt.frame
    let result: Row
    try {
      result = await request<Row>('session.mutate', frame)
    } catch (cause) {
      if (typeof object(object(cause).data).reason === 'string') {
        pending.delete(key)
        throw cause
      }
      throw new Error('撤回结果未确认，请重试以核对刚才的操作。')
    }
    if (result?.session_id !== owner.session_id || result.operation !== 'rewind' || !validCounter(result.revision) ||
        !validCounter(result.rewound_count) || !result.rewound_count) throw new Error('未收到当前会话的有效撤回回执，请重试核对。')
    pending.delete(key)
    const target = object(result.target_message)
    if (target.id !== frame.payload.target_message_id || (target.role && target.role !== 'user')) {
      return { kind: 'output', text: '已收到撤回回执，但原消息编号不一致。请核对会话记录。', refreshHistory: true }
    }
    const message = replayText(target.content)
    const notice = `已撤回 ${result.rewound_count} 条消息。`
    if (!message) return { ...output(notice), refreshHistory: true }
    return retry ? { kind: 'send', prepared: { text: message, displayText: message }, refreshHistory: true }
      : { kind: 'prefill', message, notice, refreshHistory: true }
  } finally {
    attempt.running = false
    if (!attempt.frame) pending.delete(key)
  }
}

export function isDesktopSessionAction(name: string): boolean {
  return ['/history', '/agents', '/tasks', '/config', '/save', '/compress', '/compact', '/undo', '/retry', '/rollback'].includes(name)
}

export async function runDesktopSessionAction(request: ComposerRequest, context: ComposerContext, name: string, argument: string, connection: ComposerRequest = request): Promise<CommandOutcome> {
  const { profile, sessionId } = context
  if (!sessionId || !profile.trim()) throw new Error('请先创建或恢复当前会话。')
  const owner = { profile, session_id: sessionId }
  const arg = argument.trim()
  switch (name) {
    case '/agents':
    case '/tasks': return output(await listAgents(request, owner))
    case '/config': {
      const settings = await request<{ config?: unknown }>('config.get', { ...owner, key: 'full' })
      const config = settings?.config
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('没有读到当前会话的配置。')
      return output(presentedConfig(config))
    }
    case '/history': return output(history((await transcript(request, owner)).messages))
    case '/save': return output(await saveSession(request, owner, arg))
    case '/rollback': return checkpoints(request, owner, arg)
    case '/compress':
    case '/compact': {
      const result = await compressSession(request, profile, sessionId, arg)
      return { kind: 'output', text: result.lines.join('\n'), refreshHistory: result.changed }
    }
    case '/undo':
    case '/retry': return rewind(request, owner, name, arg, connection)
    default: throw new Error('没有匹配的会话操作。')
  }
}

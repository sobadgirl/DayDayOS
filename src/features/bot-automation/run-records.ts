import { readDesktopText } from '../../services/local-file'
import { previewTooLarge } from '../../domain/file-limits'
import { nativeHttp } from '../../services/native-http'
import type { CronJob, CronRun } from './types'

export type RunMessage = {
  id?: number | string; row_id?: number | string; role: string; content?: unknown; text?: unknown
  display_content?: unknown; display_kind?: string; display_commentary?: string[]
  codex_message_items?: unknown; tool_name?: string; name?: string; tool_calls?: unknown; args?: unknown
}
export type RunMessagePage = { messages: RunMessage[]; nextOffset?: number }
export type ScriptRunOutput = { text: string; path?: string; truncated: boolean; downloadUrl?: string; notice?: string }
const PAGE_SIZE = 100

/** Stored REST reads only: never resumes a scheduler-owned runtime or creates a chat. */
export async function readRunMessages(profile: string, id: string, offset = 0, signal?: AbortSignal): Promise<RunMessagePage> {
  if (!id.trim() || id.startsWith('cron_output:')) throw new Error('这条记录没有运行对话。')
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('运行记录分页位置无效。')
  const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), order: 'oldest', include_compacted: 'true' })
  const page = await nativeHttp<{
    profile?: string; messages: RunMessage[]; pagination?: { limit: number; offset: number; order?: string }
  }>(`/api/sessions/${encodeURIComponent(id)}/messages?${query}`, profile, { signal })
  if (page.profile && page.profile !== profile) throw new Error('运行记录的 BOT 归属不一致，请刷新后重试。')
  if (!Array.isArray(page.messages) || page.messages.some(row => !row || typeof row.role !== 'string')) throw new Error('Hermes 返回的运行对话格式无效。')
  const pagination = page.pagination
  if (!pagination) return { messages: page.messages } // Older native backend returns the complete transcript.
  if (pagination.offset !== offset || !Number.isSafeInteger(pagination.limit) || pagination.limit <= 0 || pagination.order && pagination.order !== 'oldest') {
    throw new Error('Hermes 未按请求返回运行记录分页，请刷新后重试。')
  }
  return {
    messages: page.messages,
    ...(page.messages.length >= pagination.limit ? { nextOffset: offset + page.messages.length } : {})
  }
}

/** cron_output is a native output document, not a SessionDB session. */
export async function readScriptRunOutput(profile: string, jobId: string, run: CronRun, signal?: AbortSignal): Promise<ScriptRunOutput> {
  const prefix = `cron_output:${jobId}:`
  if (!run.id.startsWith(prefix)) throw new Error('这条输出记录不属于当前任务。')
  const stem = run.id.slice(prefix.length)
  // These are ledger-only rows; guessing a timestamp would open a different execution.
  if (stem === 'latest' || /^exec:\d+$/.test(stem)) return {
    text: run.preview ?? '', truncated: false,
    notice: 'Hermes 只保留了这次执行的状态或摘要，没有可读取的完整输出文件。'
  }
  if (!/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(stem) || !/^[a-zA-Z0-9_-]+$/.test(jobId)) throw new Error('运行输出文件标识无效。')
  const job = await nativeHttp<CronJob>(`/api/cron/jobs/${encodeURIComponent(jobId)}`, profile, { signal })
  if (job.id !== jobId || job.profile !== profile || !job.hermes_home || !(/^(\/|[A-Za-z]:[\\/])/).test(job.hermes_home)) {
    throw new Error('无法确认这个 BOT 的任务输出目录，请刷新后重试。')
  }
  const path = `${job.hermes_home.replace(/[\\/]+$/, '')}/cron/output/${jobId}/${stem}.md`
  const query = new URLSearchParams({ path })
  const file = await readDesktopText(path, profile, signal) ??
    await nativeHttp<{ path?: string; text?: string; binary?: boolean; truncated?: boolean }>(`/api/fs/read-text?${query}`, profile, { signal })
      .catch(error => { if (error?.status === 413) throw new Error(previewTooLarge); throw error })
  if (file.binary) throw new Error('这次执行的输出不是可预览的文本文件。')
  if (typeof file.text !== 'string') throw new Error('Hermes 未返回运行输出正文。')
  const download = new URLSearchParams({ path, profile })
  return { text: file.text, path: file.path ?? path, truncated: file.truncated === true, downloadUrl: `/api/fs/download?${download}` }
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(contentText).filter(Boolean).join('\n')
  if (!content || typeof content !== 'object') return ''
  const item = content as Record<string, unknown>
  if (typeof item.text === 'string') return item.text
  if (typeof item.output_text === 'string') return item.output_text
  if (item.content !== undefined) return contentText(item.content)
  return JSON.stringify(content, null, 2)
}

function finalSidecarText(raw: unknown): string {
  let items = raw
  if (typeof items === 'string') {
    try { items = JSON.parse(items) } catch { return '' }
  }
  if (!Array.isArray(items)) return ''
  return items.flatMap(item => {
    if (!item || typeof item !== 'object' || item.type !== 'message' || item.role !== 'assistant') return []
    if (item.phase != null && typeof item.phase !== 'string') return []
    const phase = typeof item.phase === 'string' ? item.phase.trim().toLowerCase() : null
    if (phase !== null && phase !== 'final' && phase !== 'final_answer' || !Array.isArray(item.content)) return []
    const text = item.content.filter((part: unknown): part is { type: 'output_text'; text: string } => Boolean(part && typeof part === 'object' && 'type' in part && part.type === 'output_text' && 'text' in part && typeof part.text === 'string'))
      .map((part: { text: string }) => part.text).join('').trim()
    return text ? [text] : []
  }).join('\n')
}

export function runMessageText(message: RunMessage): string {
  // Prefer the backend's display projection; never recover hidden/reasoning scaffolding.
  if (message.display_kind === 'hidden') return ''
  if (message.display_content !== undefined) return contentText(message.display_content)
  return contentText(message.content) || contentText(message.text) || (message.role === 'assistant' ? finalSidecarText(message.codex_message_items) : '')
}

import { skillInvocationText } from '@hermes/shared'
import type { ChatMessage, ChatToolCall, ContextReferenceItem, MessageContextReferences } from '../../domain/types'

/** Native REST display projection. Opaque provider carriers are never rendered wholesale. */
export type NativeTranscriptRow = Record<string, unknown> & {
  id?: number; row_id?: number; role?: string; timestamp?: number
}
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const parse = (value: unknown): unknown => { if (typeof value !== 'string') return value; try { return JSON.parse(value) } catch { return value } }
const safeOffset = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const validBoundary = (text: string, value: number) => {
  if (value < 0 || value > text.length) return false
  if (value === 0 || value === text.length) return true
  const before = text.charCodeAt(value - 1), after = text.charCodeAt(value)
  return !(before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF)
}
const validRange = (text: string, start: number, end: number, allowEmpty = false) =>
  start <= end && validBoundary(text, start) && validBoundary(text, end) && (allowEmpty || start < end)
const boundedText = (value: unknown, max = 8192): value is string =>
  typeof value === 'string' && value.length <= max

/** Validate the native producer's versioned row manifest. Unknown or damaged metadata is legacy text. */
export function projectContextReferences(value: unknown, text: string): MessageContextReferences | undefined {
  const metadata = record(value)
  if (metadata.producer !== 'hermes.context_references' || metadata.version !== 1) return undefined
  if (metadata.messageLength !== text.length || !Array.isArray(metadata.items) || metadata.items.length > 64) return undefined
  const { questionStart, questionEnd } = metadata
  if (!safeOffset(questionStart) || !safeOffset(questionEnd) || !validRange(text, questionStart, questionEnd, true)) return undefined
  const warnings = metadata.warnings
  if (!Array.isArray(warnings) || warnings.length > 64 || !warnings.every(value => boundedText(value))) return undefined
  if (typeof metadata.injectedTokens !== 'number' || !Number.isSafeInteger(metadata.injectedTokens) || metadata.injectedTokens < 0) return undefined
  if (typeof metadata.expanded !== 'boolean' || typeof metadata.blocked !== 'boolean') return undefined
  const statuses = new Set<ContextReferenceItem['status']>(['attached', 'warning', 'not_expanded', 'blocked'])
  const items: ContextReferenceItem[] = []
  for (const rawItem of metadata.items) {
    const item = record(rawItem)
    if (!boundedText(item.raw) || !boundedText(item.kind, 64) || !boundedText(item.target) || !statuses.has(item.status as ContextReferenceItem['status'])) return undefined
    if (item.warning !== undefined && item.warning !== null && !boundedText(item.warning)) return undefined
    const contentStart = typeof item.contentStart === 'number' ? item.contentStart : item.contentStart === null ? null : undefined
    const contentEnd = typeof item.contentEnd === 'number' ? item.contentEnd : item.contentEnd === null ? null : undefined
    if (contentStart !== undefined && contentStart !== null && !safeOffset(contentStart)) return undefined
    if (contentEnd !== undefined && contentEnd !== null && !safeOffset(contentEnd)) return undefined
    if (contentStart !== null && contentStart !== undefined && contentEnd !== null && contentEnd !== undefined && !validRange(text, contentStart, contentEnd)) return undefined
    if (item.status === 'attached') {
      if (metadata.blocked || !metadata.expanded || typeof contentStart !== 'number' || typeof contentEnd !== 'number' || contentStart < questionEnd) return undefined
    } else if (contentStart !== undefined || contentEnd !== undefined) return undefined
    if (item.lineStart !== undefined && item.lineStart !== null && !safeOffset(item.lineStart)) return undefined
    if (item.lineEnd !== undefined && item.lineEnd !== null && !safeOffset(item.lineEnd)) return undefined
    if (typeof item.lineStart === 'number' && typeof item.lineEnd === 'number' && item.lineEnd < item.lineStart) return undefined
    if (item.tokenEstimate !== undefined && item.tokenEstimate !== null && (!safeOffset(item.tokenEstimate))) return undefined
    items.push({
      raw: item.raw,
      kind: item.kind,
      target: item.target,
      status: item.status as ContextReferenceItem['status'],
      ...(typeof item.warning === 'string' ? { warning: item.warning } : {}),
      ...(typeof item.contentStart === 'number' ? { contentStart: item.contentStart } : {}),
      ...(typeof item.contentEnd === 'number' ? { contentEnd: item.contentEnd } : {}),
      ...(typeof item.lineStart === 'number' ? { lineStart: item.lineStart } : {}),
      ...(typeof item.lineEnd === 'number' ? { lineEnd: item.lineEnd } : {}),
      ...(typeof item.tokenEstimate === 'number' ? { tokenEstimate: item.tokenEstimate } : {})
    })
  }
  return {
    producer: 'hermes.context_references',
    version: 1,
    messageLength: text.length,
    questionStart,
    questionEnd,
    warnings: warnings as string[],
    items,
    injectedTokens: metadata.injectedTokens,
    expanded: metadata.expanded,
    blocked: metadata.blocked
  }
}
export const publicText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map(part => {
    const item = record(part)
    return ['text', 'input_text', 'output_text'].includes(String(item.type)) && typeof item.text === 'string' ? item.text : ''
  }).join('')
}

/** Mirrors Desktop's readable reasoning-details projection, excluding opaque signatures/carriers. */
export function reasoningText(value: unknown): string {
  if (typeof value === 'string') {
    if (!/^[\[{]/.test(value.trim())) return value
    try { value = JSON.parse(value) } catch { return '' }
  }
  const text: string[] = []
  const push = (value: unknown) => { if (typeof value === 'string' && value.trim() && !text.includes(value.trim())) text.push(value.trim()) }
  const nested = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(nested); return }
    const item = record(value)
    if (item.type === 'reasoning.summary') push(item.summary)
    else if (item.type === 'reasoning.text') push(item.text)
    else push(item.thinking)
    for (const [key, child] of Object.entries(item)) if (!['signature', 'projection', 'data', 'type'].includes(key) && typeof child === 'object') nested(child)
  }
  for (const block of Array.isArray(value) ? value : [value]) {
    if (typeof block === 'string') { push(block); continue }
    const item = record(block)
    push([item.summary, item.thinking, item.content, item.text].find(value => typeof value === 'string' && value.trim()))
    nested(block)
  }
  return text.join('\n\n')
}

function finalSidecar(value: unknown): string {
  const parsed = parse(value)
  return (Array.isArray(parsed) ? parsed : []).flatMap(value => {
    const item = record(value)
    if (item.type !== 'message' || item.role !== 'assistant' || ![undefined, null, 'final', 'final_answer'].includes(item.phase as string | null | undefined)) return []
    return Array.isArray(item.content) ? item.content.flatMap(value => {
      const part = record(value)
      return part.type === 'output_text' && typeof part.text === 'string' ? [part.text] : []
    }) : []
  }).join('\n\n')
}

export const hasMessageContent = (message: ChatMessage) => Boolean(message.text.trim() || message.reasoning?.trim() || message.commentary?.some(text => text.trim()) || message.toolCalls?.length || message.contentRefused)

export function projectTranscript(rows: NativeTranscriptRow[]): ChatMessage[] {
  return rows.flatMap((row, index) => {
    const metadata = record(parse(row.display_metadata))
    // Hermes v1.0 micro-compaction merge rows carry model_only and never paint.
    if (row.display_kind === 'hidden' || row.hidden === true || metadata.model_only === true) return []
    const rowId = typeof row.row_id === 'number' ? row.row_id : typeof row.id === 'number' ? row.id : undefined
    const base = { id: `history-${rowId ?? index}`, rowId, createdAt: row.timestamp ? new Date(row.timestamp * 1000).toISOString() : '' }
    if (row.role === 'tool') {
      const result = row.display_content !== undefined ? row.display_content : row.content ?? row.text
      return [{ ...base, role: 'assistant' as const, text: '', toolResultOnly: true, toolCalls: [{
        id: typeof row.tool_call_id === 'string' ? row.tool_call_id : base.id,
        name: typeof row.tool_name === 'string' ? row.tool_name : typeof row.name === 'string' ? row.name : '工具', args: row.args,
        ...(result === undefined || result === null ? {} : { result }), status: 'complete' as const
      }] }]
    }
    if (row.role !== 'assistant' && row.role !== 'user' && row.role !== 'system') return []
    // An explicit empty display_content is authoritative; it must suppress raw/sidecar fallback.
    const rawText = row.display_content !== undefined ? publicText(row.display_content)
      : publicText(row.text ?? row.content) || (row.role === 'assistant' ? finalSidecar(row.codex_message_items) : '')
    // Same shared fallback as Desktop: older REST projections can still carry
    // the model-facing skill scaffold. Render only the user's invocation.
    const text = row.role === 'user' ? skillInvocationText(rawText) ?? rawText : rawText
    const displayText = typeof metadata.display_text === 'string' && metadata.display_text.trim() ? metadata.display_text.trim() : ''
    const result: ChatMessage = { ...base, role: row.role, text }
    if (row.display_kind === 'process_complete') { result.notice = 'process'; if (!result.text.trim() && displayText) result.text = displayText }
    if (row.display_kind === 'async_delegation_complete') { result.notice = 'delegation'; if (!result.text.trim() && displayText) result.text = displayText }
    if (row.display_kind === 'model_switch') { result.notice = 'model_switch'; if (!result.text.trim()) result.text = displayText || '已切换模型' }
    if (row.display_kind === 'auto_continue') { result.notice = 'auto_continue'; if (!result.text.trim()) result.text = displayText || '已继续中断的回复' }
    if (row.display_kind === 'personality_switch') { result.notice = 'personality_switch'; if (!result.text.trim()) result.text = displayText || '已切换性格预设' }
    if (row.display_kind === 'plugin_card') { result.notice = 'plugin_card'; if (displayText) result.text = displayText; else if (!result.text.trim()) result.text = '插件消息' }
    if (row.display_kind === 'failed_turn') {
      result.notice = 'failed_turn'
      const rawError = typeof metadata.error === 'string' && metadata.error.trim() ? metadata.error.trim() : ''
      if (!result.text.trim()) result.text = displayText || rawError || '本次生成未完成。'
    }
    if (row.display_kind === 'content_refused') {
      const refused = record(metadata.content_refused)
      const notice = typeof refused?.notice === 'string' && refused.notice.trim() ? refused.notice.trim() : undefined
      result.contentRefused = notice ? { notice } : {}
    }
    if (row.role === 'user') {
      const contextReferences = projectContextReferences(metadata.context_references_v1, text)
      if (contextReferences) result.contextReferences = contextReferences
    }
    if (row.role === 'assistant') {
      result.reasoning = row.display_reasoning !== undefined ? publicText(row.display_reasoning) : publicText(row.reasoning ?? row.reasoning_content) || reasoningText(row.reasoning_details)
      result.commentary = Array.isArray(row.display_commentary) ? row.display_commentary.filter((value): value is string => typeof value === 'string' && Boolean(value.trim()) && value.trim() !== text.trim()) : []
      const calls = parse(row.tool_calls)
      if (Array.isArray(calls)) result.toolCalls = calls.map((value, i) => {
        const call = record(value), fn = record(call.function)
        return { id: typeof call.id === 'string' ? call.id : `${base.id}-tool-${i}`, name: typeof fn.name === 'string' ? fn.name : '工具', args: parse(fn.arguments), status: 'interrupted' }
      })
    }
    return hasMessageContent(result) ? [result] : []
  })
}

/** Keep durable rows in memory; fold results only for presentation, including across page boundaries. */
export function displayMessages(messages: ChatMessage[]): ChatMessage[] {
  const result: ChatMessage[] = [], calls = new Map<string, { message: ChatMessage; index: number }>()
  for (const original of messages) {
    const message = { ...original, toolCalls: original.toolCalls?.map(tool => ({ ...tool })) }
    if (message.toolResultOnly) {
      const remaining: ChatToolCall[] = []
      for (const tool of message.toolCalls ?? []) {
        const target = calls.get(tool.id)
        if (target) target.message.toolCalls![target.index] = { ...target.message.toolCalls![target.index], ...tool, args: target.message.toolCalls![target.index].args ?? tool.args, name: tool.name === '工具' ? target.message.toolCalls![target.index].name : tool.name }
        else remaining.push(tool)
      }
      message.toolCalls = remaining
    } else message.toolCalls?.forEach((tool, index) => calls.set(tool.id, { message, index }))
    if (hasMessageContent(message)) result.push(message)
  }
  return result
}

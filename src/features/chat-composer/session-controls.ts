import { randomUuid } from '@hermes/shared'
import { loadModelCatalog, type ModelCatalog, type NativeModelRequest } from './model-service'

/** Session controls Desktop keeps next to the composer, over the same owner RPCs. */
export type SpeedTier = 'normal' | 'fast' | 'ultrafast'
export type BusyMode = 'interrupt' | 'steer' | 'queue'
export type CorrectionVerb = 'steer' | 'redirect'
export type CorrectionResult = { status: 'queued' | 'redirected' | 'rejected' | 'voice_stopped'; delivered?: boolean }

export type SessionSettings = {
  showReasoning?: boolean
  catalog: ModelCatalog
  /** Empty when Hermes did not report one. */
  effort: string
  tier: SpeedTier
  /** Speeds this session's route accepts; empty when it has no fast mode. */
  tiers: SpeedTier[]
  canReason: boolean
  canDisableReasoning: boolean
}

const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const speed = (value: unknown): SpeedTier => value === 'fast' || value === 'ultrafast' ? value : 'normal'

export async function readSessionSettings(request: NativeModelRequest, profile: string, sessionId?: string): Promise<SessionSettings> {
  const owner = { profile, ...(sessionId ? { session_id: sessionId } : {}) }
  // A missing optional read must not hide the model picker.
  const optional = async (key: string): Promise<Record<string, unknown>> => {
    try { return record(await request('config.get', { ...owner, key })) } catch { return {} }
  }
  const [catalog, reasoning, service] = await Promise.all([
    loadModelCatalog(request, profile, sessionId),
    optional('reasoning'),
    optional(sessionId ? 'service_tier' : 'fast')
  ])
  const current = catalog.options.find(option => option.current)
  const offered = sessionId
    ? (Array.isArray(service.options) ? service.options : [])
    : current?.fast ? ['normal', 'fast', ...(current.ultrafast ? ['ultrafast'] : [])] : []
  const tiers = (['normal', 'fast', 'ultrafast'] as const).filter(tier => offered.includes(tier))
  return {
    catalog,
    ...(reasoning.display === 'hide' || reasoning.display === 'show' ? { showReasoning: reasoning.display === 'show' } : {}),
    effort: typeof reasoning.value === 'string' ? reasoning.value : '',
    tier: speed(service.value),
    tiers: tiers.length > 1 ? [...tiers] : [],
    canReason: current?.reasoning !== false,
    canDisableReasoning: current?.canDisableReasoning !== false
  }
}

/** Session-scoped, like `/fast`: never writes the profile's config. */
export async function setSessionSpeed(request: NativeModelRequest, profile: string, sessionId: string, tier: SpeedTier): Promise<SpeedTier> {
  const result = record(await request('config.set', { profile, session_id: sessionId, key: 'fast', value: tier }))
  if (typeof result.value !== 'string') throw new Error('Hermes 尚未确认速度设置，请重新打开菜单核对。')
  return speed(result.value)
}

export async function readBusyMode(request: NativeModelRequest, profile: string, sessionId: string): Promise<BusyMode> {
  const result = record(await request('config.get', { profile, session_id: sessionId, key: 'busy' }))
  return result.value === 'steer' || result.value === 'queue' ? result.value : 'interrupt'
}

export type ContextUsage = { used: number; max?: number; compressions: number }

export async function readContextUsage(request: NativeModelRequest, profile: string, sessionId: string): Promise<ContextUsage> {
  const result = record(await request('session.stats', { profile, session_id: sessionId }))
  if (typeof result.context_tokens !== 'number') throw new Error('Hermes 没有返回上下文用量。')
  return {
    used: result.context_tokens,
    ...(typeof result.context_length === 'number' && result.context_length > 0 ? { max: result.context_length } : {}),
    compressions: typeof result.compression_count === 'number' ? result.compression_count : 0
  }
}

export type ContextCategory = { id: string; label: string; color: string; tokens: number }
export type ContextBreakdown = { categories: ContextCategory[]; used?: number; max?: number; estimated: boolean }

/** Desktop's `session.context_breakdown`: a read-only estimate by category, no model call.
 *  Without a resident agent the window figures are zero and stay unset here. */
export async function readContextBreakdown(request: NativeModelRequest, profile: string, sessionId: string): Promise<ContextBreakdown> {
  const result = record(await request('session.context_breakdown', { profile, session_id: sessionId }))
  if (!Array.isArray(result.categories)) throw new Error('Hermes 没有返回上下文明细。')
  const categories = result.categories.map(record).flatMap(item => typeof item.id === 'string' && typeof item.tokens === 'number'
    ? [{ id: item.id, label: typeof item.label === 'string' ? item.label : item.id, color: typeof item.color === 'string' ? item.color : 'var(--mute)', tokens: item.tokens }]
    : [])
  const max = typeof result.context_max === 'number' && result.context_max > 0 ? result.context_max : undefined
  return {
    categories,
    ...(max && typeof result.context_used === 'number' ? { max, used: result.context_used } : {}),
    estimated: result.context_estimated === true
  }
}

export type CompressOutcome = { lines: string[]; changed: boolean }

/** The owner's fenced compress mutation. A lost reply is reported, never replayed under a new identity. */
export async function compressSession(request: NativeModelRequest, profile: string, sessionId: string, focus = ''): Promise<CompressOutcome> {
  const snapshot = record(await request('session.resume', { profile, session_id: sessionId, source: 'desktop', omit_messages: true }))
  if (snapshot.session_id !== sessionId || typeof snapshot.revision !== 'number' || typeof snapshot.execution_generation !== 'number') {
    throw new Error('当前会话缺少压缩所需的版本信息，请重新连接后再试。')
  }
  const result = record(await request('session.mutate', {
    profile, session_id: sessionId, request_id: randomUuid(), expected_revision: snapshot.revision,
    expected_generation: snapshot.execution_generation, operation: 'compress', payload: focus.trim() ? { focus: focus.trim() } : {}
  }))
  const preview = result.status === 'preview' || result.status === 'noop'
  if (result.session_id !== sessionId || result.operation !== 'compress' ||
    (!preview && (!Number.isSafeInteger(result.revision) || (result.status && !['applied', 'compressed'].includes(String(result.status)))))) {
    throw new Error('没有收到当前会话的压缩回执，请先核对会话状态。')
  }
  const summary = record(result.summary)
  const lines = Array.isArray(result.lines) ? result.lines
    : [summary.headline, summary.token_line, summary.note]
  const text = lines.filter((line): line is string => typeof line === 'string' && Boolean(line))
  const report = result.status === 'noop' ? '当前没有需要压缩的内容。' : result.status === 'preview' ? '压缩预览没有提供明细。' : '压缩请求已完成。'
  return { lines: text.length ? text : [report], changed: !preview }
}

export type EditPolicy = 'ask' | 'workspace_session' | 'session'

/** Hermes' per-session file-edit approval policy, read from the resume snapshot's info. */
export async function readEditPolicy(request: NativeModelRequest, profile: string, sessionId: string): Promise<EditPolicy> {
  const snapshot = record(await request('session.resume', { profile, session_id: sessionId, source: 'desktop', omit_messages: true }))
  const value = record(snapshot.info).edit_approval_policy
  return value === 'workspace_session' || value === 'session' ? value : 'ask'
}

/** Revision-fenced like compress: a lost reply is reported, never replayed under a new identity. */
export async function setEditPolicy(request: NativeModelRequest, profile: string, sessionId: string, policy: EditPolicy): Promise<EditPolicy> {
  const snapshot = record(await request('session.resume', { profile, session_id: sessionId, source: 'desktop', omit_messages: true }))
  if (snapshot.session_id !== sessionId || typeof snapshot.revision !== 'number' || typeof snapshot.execution_generation !== 'number') {
    throw new Error('当前会话缺少版本信息，请重新连接后再试。')
  }
  await request('session.mutate', {
    profile, session_id: sessionId, request_id: randomUuid(), expected_revision: snapshot.revision,
    expected_generation: snapshot.execution_generation, operation: 'edit_policy', payload: { policy }
  })
  return policy
}

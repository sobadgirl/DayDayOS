import type { CorrectionResult, CorrectionVerb } from '../../features/chat-composer/session-controls'
import type { QueuedPrompt } from '../../domain/types'
import { randomUuid } from '@hermes/shared'
import { readSessionManagementState } from '../../features/session-management/service'
import type {
  BackgroundProcess,
  BoardItem,
  BoardTask,
  BoardSnapshot,
  Bot,
  BotGroup,
  BotGroupMember,
  ChatMessage,
  ChatHistoryPage,
  FileContent,
  FileItem,
  GroupMessage,
  LiveWorkRosterEntry,
  ProjectBoard,
  ProjectDetail,
  NewProjectInput,
  ProjectItem,
  ProjectMember,
  ProjectSession,
  SessionInflight,
  SessionInterruptResult,
  SessionPendingAdmission,
  SessionPendingPrompt,
  SessionResumeState,
  SessionRuntimeStatus,
  SessionSummary,
  SessionSubmitResult,
  WorkspacePath
} from '../../domain/types'
import { HermesLiteGateway } from './client'
import { ProjectMemberStore } from '../state/project-members'
import { NativeProjectMemberStore, nativeProjectAgents, NATIVE_PROJECT_KEY_OWNER } from '../state/native-projects'
import { projectTranscript, type NativeTranscriptRow } from '../../features/chat-messages/native-transcript'
import { readTags, TAG_NAMESPACE } from '../../features/bot-directory/bot-tags'
import { botAvatarColor } from '../../components/BotAvatar'
import { readTextContent, writeTextContent } from '../file-text'
import { fetchFile, readFailure } from '../file-read'

type ProfileRow = {
  name?: string
  display_name?: string
  ui_meta?: Record<string, unknown> | null
  description?: string
  avatar?: string
  model?: string | null
  provider?: string | null
  skill_count?: number
  has_avatar?: boolean
  last_session?: { preview?: string; last_active?: number; message_count?: number; title?: string } | null
}

type TranscriptRow = NativeTranscriptRow

type SessionRow = {
  id?: string
  profile?: string
  title?: string
  preview?: string
  started_at?: number
  last_active?: number
  message_count?: number
  source?: string
  cwd?: string | null
  branch?: string | null
  project?: { id?: string; name?: string } | null
  session_id?: string
  resolved_id?: string | null
  git_branch?: string | null
  ended_at?: number | null
  running?: boolean
  is_active?: boolean
  unread?: boolean | number
  pinned?: boolean | number
  archived?: boolean | number
}

export type SessionPage = {
  sessions: SessionSummary[]
  total?: number
  nextOffset?: number
  /** Compatibility limits are visible to the caller; absence of a cursor alone is not completeness. */
  notice?: string
}

export type AggregatedSessionPage = {
  unchanged?: true
  etag?: string
  sessions: SessionSummary[]
  total?: number
  profileTotals?: Record<string, number>
  hasMore?: boolean
  nextOffset?: number
  notice?: string
  unavailable?: true
}

export type AggregatedProjectSessionsPage = {
  sessions: SessionSummary[]
  total: number
  hasMore: boolean
  nextOffset?: number
}

export type WorkspaceBootstrap = {
  projects: ProjectItem[]
  projectErrors: Record<string, string>
  groups: BotGroup[]
  groupErrors: Record<string, string>
  nativeProjectSharing?: boolean
}

type ResumeResult = {
  session_id: string
  stored_session_id?: string | null
  messages?: TranscriptRow[]
  display_messages?: TranscriptRow[] | null
  running?: boolean | null
  status?: string | null
  execution_generation?: number
  turn_started_at?: number | null
  inflight?: SessionInflight | null
  queued?: { user: string } | null
  pending?: Array<{ admission_id: string; status: SessionPendingAdmission['status']; text: string; execution_generation?: number | null; controls?: string[] | null; steering?: boolean | null }>
  prompts?: SessionPendingPrompt[]
  info?: { cwd?: string | null; running?: boolean; turn_started_at?: number | null }
}

function queuedPrompts(rows: NonNullable<ResumeResult['pending']>): QueuedPrompt[] {
  return rows.filter(row => row.status === 'queued' || row.steering)
    .map(row => ({ admissionId: row.admission_id, text: row.text, controls: row.controls ?? [], ...(row.steering ? { steering: true } : {}) }))
}
export { queuedPrompts }

async function sessionListError(response: Response): Promise<Error> {
  let detail: unknown
  try { detail = (await response.json() as { detail?: unknown }).detail } catch { /* HTTP status still explains the failure. */ }
  return new Error(typeof detail === 'string' ? detail : `无法读取 Hermes 会话（HTTP ${response.status}）`)
}

function storedFlag(value: boolean | number | undefined): boolean | undefined {
  return typeof value === 'boolean' ? value : value === 0 ? false : value === 1 ? true : undefined
}

function mapSession(row: SessionRow, profile?: string): SessionSummary {
  return {
    id: row.id || row.session_id || '',
    profile: row.profile ?? profile,
    title: row.title?.trim() || '未命名会话',
    preview: row.preview ?? '',
    startedAt: row.started_at,
    lastActive: row.last_active,
    messageCount: row.message_count,
    source: row.source,
    cwd: row.cwd,
    branch: row.git_branch ?? row.branch ?? undefined,
    projectId: row.project?.id,
    projectName: row.project?.name,
    running: typeof row.running === 'boolean' ? row.running : undefined,
    recentlyActive: typeof row.is_active === 'boolean' ? row.is_active : undefined,
    unread: storedFlag(row.unread),
    pinned: storedFlag(row.pinned),
    archived: storedFlag(row.archived),
    endedAt: row.ended_at
  }
}

function runtimeStatus(result: ResumeResult, storedSessionId: string): SessionRuntimeStatus {
  return {
    sessionId: result.session_id,
    storedSessionId: result.stored_session_id ?? storedSessionId,
    running: typeof result.running === 'boolean' ? result.running : result.info?.running,
    cwd: result.info?.cwd ?? undefined,
    status: result.status ?? undefined,
    executionGeneration: result.execution_generation,
    turnStartedAt: result.turn_started_at ?? result.info?.turn_started_at ?? undefined,
    inflight: result.inflight,
    queued: result.queued,
    pending: result.pending?.map(item => ({
      admissionId: item.admission_id,
      status: item.status,
      text: item.text,
      executionGeneration: item.execution_generation
    })),
    pendingPrompts: result.prompts,
    ...(result.pending ? { queue: queuedPrompts(result.pending) } : {})
  }
}


const PINNED_PROJECT_PREFIX = 'hermes.desktop.daydayos.pinnedProject.'
const PINNED_PROJECT_ORDER_KEY = 'hermes.desktop.daydayos.pinnedProjectOrder'

/** `<prefix><profile>.<projectId>` keys to the app's `profile:projectId` identity. Profile names have no dots. */
function pinnedProjectState(snapshot: unknown): { pins: Set<string>; order: string[] } {
  const values = (snapshot as { values?: unknown } | null)?.values
  if (!values || typeof values !== 'object') throw new Error('Hermes 返回的界面偏好格式无效。')
  const keys = new Set<string>()
  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith(PINNED_PROJECT_PREFIX) || value !== '1') continue
    const rest = key.slice(PINNED_PROJECT_PREFIX.length), dot = rest.indexOf('.')
    if (dot > 0 && dot < rest.length - 1) keys.add(`${rest.slice(0, dot)}:${rest.slice(dot + 1)}`)
  }
  const rawOrder = (values as Record<string, unknown>)[PINNED_PROJECT_ORDER_KEY]
  let order: string[] = []
  if (typeof rawOrder === 'string' && rawOrder.trim()) {
    try {
      const parsed = JSON.parse(rawOrder)
      if (Array.isArray(parsed)) order = parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
    } catch { /* Ignore corrupted order preference; fall back to default order. */ }
  }
  return { pins: keys, order }
}

function pinnedProjectKeys(snapshot: unknown): Set<string> {
  return pinnedProjectState(snapshot).pins
}

export class BranchSessionError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message); this.name = 'BranchSessionError' }
}

type BranchAttempt = { frame?: Record<string, unknown>; pending?: Promise<string> }

export class HermesDomainApi {
  // The API lives across logins. An unanswered write belongs only to its original auth scope.
  private readonly branchAttempts = new WeakMap<AbortSignal, Map<string, BranchAttempt>>()

  constructor(
    private readonly gateway: HermesLiteGateway,
    private readonly memberStore = new ProjectMemberStore((method, params) => gateway.request(method, params))
  ) {}

  private readonly nativeMemberStore = new NativeProjectMemberStore((method, params) => this.gateway.request(method, params))

  changeNativeProjectMember(profile: string, projectId: string, member: string, add: boolean): Promise<string[]> {
    return this.nativeMemberStore.change(profile, projectId, member, add)
  }

  async listBots(): Promise<Bot[]> {
    const result = await this.gateway.request<{ profiles?: ProfileRow[] }>('profiles.list', { include_sessions: true })
    return (result.profiles ?? []).map((profile, index) => {
      // Official Bot Mode section membership lives in this exact namespace.
      // Chat group metadata is independent of directory grouping.
      const rawMeta = profile.ui_meta?.['hermes-bots']
      const meta = rawMeta && typeof rawMeta === 'object' && !Array.isArray(rawMeta)
        ? rawMeta as { title?: unknown; sectionId?: unknown; sectionName?: unknown }
        : undefined
      // Bot Mode's shared title takes precedence over the core display name.
      // New native profiles may return an empty display_name.
      const title = typeof meta?.title === 'string' ? meta.title.trim() : ''
      const displayName = typeof profile.display_name === 'string' ? profile.display_name.trim() : ''
      const sectionId = typeof meta?.sectionId === 'string' ? meta.sectionId.trim() || undefined : undefined
      const sectionName = typeof meta?.sectionName === 'string' ? meta.sectionName.trim() || undefined : undefined
      const tags = readTags(profile.ui_meta?.[TAG_NAMESPACE])
      return {
      id: profile.name ?? `profile-${index}`,
      name: title || displayName || profile.name || `Bot ${index + 1}`,
      group: sectionId ? sectionName ?? '未命名分组' : '未分组',
      sectionId,
      sectionName,
      tags: tags.length ? tags : undefined,
      provider: profile.provider ?? undefined,
      model: profile.model ?? undefined,
      subtitle: profile.model ? `${profile.provider ?? 'Hermes'} · ${profile.model}` : 'Hermes profile',
      description: profile.description ?? '一个可以一起工作的 Hermes Agent。',
      emoji: Array.from(title || displayName || profile.name || 'B')[0]?.toUpperCase() ?? '✦',
      accent: botAvatarColor(profile.name ?? `profile-${index}`),
      online: true,
      lastSeen: profile.last_session?.last_active ? new Date(profile.last_session.last_active * 1000).toLocaleString() : '可用'
      }
    })
  }

  /** A live feed reports actual execution state; absent rows remain unknown. */
  private async mergeLiveState(rows: SessionSummary[], profile: string): Promise<SessionSummary[]> {
    try {
      const result = await this.gateway.request<{ scope?: string; sessions?: SessionRow[] }>('session.list', {
        profile, scope: 'live', include_hidden: true, limit: 200
      })
      // Stored/title-lookup rows can use `running` to mean registered, not executing.
      // Only the canonical live scope has the verified execution-state semantics.
      if (result.scope !== 'live') return rows
      const live = new Map<string, boolean>()
      for (const row of result.sessions ?? []) {
        if (typeof row.running !== 'boolean') continue
        for (const id of [row.id, row.session_id, row.resolved_id]) {
          if (id) live.set(id, row.running)
        }
      }
      return rows.map(row => live.has(row.id) ? { ...row, running: live.get(row.id) } : row)
    } catch {
      // A read-only listing stays useful when runtime status is unavailable.
      return rows
    }
  }

  async listSessionPage(profile: string, offset = 0, signal?: AbortSignal, archived: 'exclude' | 'only' = 'exclude'): Promise<SessionPage> {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('会话分页位置无效')
    signal?.throwIfAborted()
    const params = new URLSearchParams({
      limit: '100', offset: String(offset), min_messages: '0', archived, order: 'recent', profile,
      // Native source scoping runs before LIMIT/OFFSET, count and pinned backfill.
      // Cron runs belong to task history; unrelated sources remain visible here.
      exclude_sources: 'cron'
    })
    const response = await fetch(`/api/sessions?${params.toString()}`, { credentials: 'include', signal })
    signal?.throwIfAborted()
    if (!response.ok) {
      if (response.status !== 404 && response.status !== 405) throw await sessionListError(response)
      if (archived === 'only') throw new Error('当前 Hermes 会话接口不支持读取已归档记录，请恢复 Web App 接口后重试。')
      if (offset !== 0) throw new Error('Hermes 当前兼容接口不支持继续分页，请恢复 WebApp 会话接口后重试')
      const result = await this.gateway.request<{ sessions?: SessionRow[] }>('session.list', {
        profile, limit: 200, include_hidden: false, scope: 'stored'
      })
      signal?.throwIfAborted()
      const rows = new Map<string, SessionSummary>()
      for (const row of result.sessions ?? []) {
        // Canonical stored RPC has neither source filters nor pagination. Its
        // capacity check below must use the original window, not the kept rows.
        if (row.source === 'cron') continue
        const session = mapSession({ ...row, running: undefined }, profile)
        if (session.id) rows.set(session.id, session)
      }
      const sessions = await this.mergeLiveState([...rows.values()], profile)
      signal?.throwIfAborted()
      return { sessions, ...((result.sessions?.length ?? 0) >= 200
        ? { notice: '当前兼容接口最多提供 200 条会话，可能还有更早记录；恢复 WebApp 会话接口后才能继续加载。' }
        : { total: sessions.length }) }
    }
    const result = await response.json() as { sessions?: SessionRow[]; total?: number }
    signal?.throwIfAborted()
    const page = result.sessions ?? []
    const rows = new Map<string, SessionSummary>()
    for (const row of page) {
      const session = mapSession(row, profile)
      if (session.id) rows.set(session.id, session)
    }
    const total = Number.isSafeInteger(result.total) && result.total! >= 0 ? result.total : undefined
    // Pins are appended after native LIMIT/OFFSET, so even a >100-row page advances by exactly 100.
    const nextOffset = page.length > 0 && (total !== undefined ? offset + 100 < total : page.length >= 100)
      ? offset + 100 : undefined
    const sessions = await this.mergeLiveState([...rows.values()], profile)
    signal?.throwIfAborted()
    return { sessions, total, nextOffset }
  }

  /** Native cwd-filtered discovery; these rows are directory candidates, not project assignments. */
  async listDirectorySessionsPage(profile: string, root: string, offset = 0, signal?: AbortSignal): Promise<SessionPage> {
    if (!profile.trim()) throw new Error('请先选择要查找的 BOT。')
    if (!root.trim()) throw new Error('项目没有可用于查找对话的工作目录。')
    // Hermes strips trailing separators before building its descendant LIKE arm;
    // a filesystem-only root currently produces //%, not all descendants.
    if (/^[\\/]+$/.test(root)) throw new Error('Hermes 暂不支持从文件系统根目录查找对话，请使用具体项目目录。')
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('目录对话分页位置无效。')
    signal?.throwIfAborted()
    const params = new URLSearchParams({ profile, cwd_prefix: root, limit: '100', offset: String(offset),
      min_messages: '0', archived: 'exclude', order: 'recent', exclude_sources: 'cron' })
    const response = await fetch(`/api/sessions?${params.toString()}`, { credentials: 'include', signal })
    signal?.throwIfAborted()
    // The stored RPC has neither cwd filtering nor pagination. Never substitute it.
    if (!response.ok) throw await sessionListError(response)
    const body: unknown = await response.json()
    signal?.throwIfAborted()
    const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
    const invalid = () => new Error('Hermes 返回的目录对话资料不完整或身份不一致，请重试。')
    if (!record(body) || !Array.isArray(body.sessions) || !Number.isSafeInteger(body.total) || Number(body.total) < 0
      || body.limit !== undefined && body.limit !== 100 || body.offset !== undefined && body.offset !== offset) throw invalid()
    if (body.storage !== undefined) {
      if (!record(body.storage)) throw invalid()
      if (Object.keys(body.storage).length) throw new Error('Hermes 会话存储暂不可用，不能将此结果视为没有对话。请检查 Hermes 后重试。')
    }
    const rows = new Map<string, SessionSummary>()
    for (const value of body.sessions) {
      if (!record(value) || typeof value.id !== 'string' || !value.id.trim() || value.profile !== profile) throw invalid()
      for (const key of ['title', 'preview', 'cwd', 'source', 'branch', 'git_branch']) {
        if (value[key] != null && typeof value[key] !== 'string') throw invalid()
      }
      for (const key of ['started_at', 'last_active', 'ended_at', 'message_count']) {
        if (value[key] != null && (typeof value[key] !== 'number' || !Number.isFinite(value[key]))) throw invalid()
      }
      for (const key of ['running', 'is_active', 'unread', 'pinned', 'archived']) {
        if (value[key] != null && typeof value[key] !== 'boolean' && value[key] !== 0 && value[key] !== 1) throw invalid()
      }
      if (value.project != null && (!record(value.project)
        || ['id', 'name'].some(key => value.project && (value.project as Record<string, unknown>)[key] != null
          && typeof (value.project as Record<string, unknown>)[key] !== 'string'))) throw invalid()
      const row = value as SessionRow
      rows.set(row.id!, mapSession({ ...row, source: row.source ?? undefined, started_at: row.started_at ?? undefined,
        last_active: row.last_active ?? undefined, message_count: row.message_count ?? undefined }))
    }
    const total = body.total as number
    if (!body.sessions.length && total > offset) throw new Error('Hermes 目录会话分页未返回计数中的记录，请刷新后重试。')
    // Pinned rows are backfilled outside the page: preserve their native flags,
    // deduplicate them, and move the SQL cursor by 100 rather than row count.
    return { sessions: [...rows.values()], total, ...(offset + 100 < total ? { nextOffset: offset + 100 } : {}) }
  }

  async listSessions(profile: string): Promise<SessionSummary[]> {
    // Hermes Desktop uses the authenticated REST projection for the sidebar:
    // it reads durable state.db rows, while session.list is a live Gateway
    // registry view and can legitimately be empty after a restart.
    const rows = new Map<string, SessionSummary>()
    let offset = 0
    let total: number | undefined
    for (;;) {
      const params = new URLSearchParams({
        limit: '100', offset: String(offset), min_messages: '0', archived: 'exclude', order: 'recent', profile,
        exclude_sources: 'cron'
      })
      const response = await fetch(`/api/sessions?${params.toString()}`, { credentials: 'include' })
      if (!response.ok) {
        // Only an absent REST route warrants trying the native stored projection.
        // Authentication and server failures must remain visible to the caller.
        if (offset === 0 && (response.status === 404 || response.status === 405)) break
        throw await sessionListError(response)
      }
      const result = await response.json() as { sessions?: SessionRow[]; total?: number }
      const page = result.sessions ?? []
      const previousCount = rows.size
      for (const session of page) if (session.id) rows.set(session.id, mapSession(session, profile))
      if (total === undefined && Number.isSafeInteger(result.total) && result.total! >= 0) total = result.total
      // Native pages back-fill pins *after* LIMIT/OFFSET; page.length can exceed
      // 100 and include the same old pins on every page. Never use it as offset.
      offset += 100
      if (total !== undefined ? offset >= total : page.length < 100) {
        return this.mergeLiveState([...rows.values()], profile)
      }
      if (page.length === 0) return this.mergeLiveState([...rows.values()], profile)
      if (total === undefined && rows.size === previousCount) throw new Error('Hermes 会话分页没有推进，请重试')
    }

    // Canonical stored RPC enforces limit <= 200 and has no offset. It cannot
    // prove completeness at that boundary; do not silently claim it lists all.
    const result = await this.gateway.request<{ sessions?: SessionRow[] }>('session.list', {
      profile, limit: 200, include_hidden: false, scope: 'stored'
    })
    const page = result.sessions ?? []
    if (page.length >= 200) throw new Error('Hermes 当前只提供最多 200 条会话的兼容接口，完整清单需要可用的 WebApp 会话接口')
    const stored = page.filter(session => session.source !== 'cron' && (session.id || session.session_id))
      .map(session => mapSession({ ...session, running: undefined }, profile))
    return this.mergeLiveState(stored, profile)
  }

  async listAllSessions(limit = 100): Promise<SessionSummary[]> {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: '0',
      min_messages: '0',
      archived: 'exclude',
      order: 'recent',
      profile: 'all',
      exclude_sources: 'cron'
    })
    const response = await fetch(`/api/profiles/sessions?${params.toString()}`, { credentials: 'include' })
    if (response.ok) {
      const result = await response.json() as { sessions?: SessionRow[] }
      const rows = (result.sessions ?? []).filter(session => session.id).map(session => mapSession(session))
      const profiles = [...new Set(rows.flatMap(row => row.profile ? [row.profile] : []))]
      const enriched = await Promise.all(profiles.map(profile => this.mergeLiveState(rows.filter(row => row.profile === profile), profile)))
      const byOwner = new Map(enriched.flat().map(row => [JSON.stringify([row.profile, row.id]), row]))
      return rows.map(row => byOwner.get(JSON.stringify([row.profile, row.id])) ?? row)
    }
    if (response.status !== 404 && response.status !== 405) throw await sessionListError(response)

    // A remote/older server may lack the aggregated route. Preserve the same
    // semantics by loading each currently served profile and flattening rows.
    const profiles = await this.listBots()
    const lists = await Promise.all(profiles.map(profile => this.listSessions(profile.id)))
    return lists.flat().sort((left, right) => (right.lastActive ?? right.startedAt ?? 0) - (left.lastActive ?? left.startedAt ?? 0)).slice(0, limit)
  }

  async createSession(profile: string, options: { cwd?: string; title?: string; model?: string; provider?: string; reasoning?: string; serviceTier?: string } = {}): Promise<{ sessionId: string; storedSessionId: string }> {
    const result = await this.gateway.request<{ session_id?: string; stored_session_id?: string }>('session.create', {
      profile,
      request_id: randomUuid(),
      // Canonical Hermes resolves an explicit title before creating a row.
      // A shared default title would reopen the same session on every “new”.
      ...(options.title ? { title: options.title } : {}),
      source: 'gui',
      ...(options.model ? { model: options.model, ...(options.provider ? { provider: options.provider } : {}) } : {}),
      ...(options.reasoning ? { reasoning: options.reasoning } : {}),
      ...(options.serviceTier ? { service_tier: options.serviceTier } : {}),
      ...(options.cwd ? { cwd: options.cwd, cwd_explicit: true } : {})
    })
    const storedSessionId = result.stored_session_id ?? result.session_id ?? ''
    return { sessionId: result.session_id ?? storedSessionId, storedSessionId }
  }

  /** Native message-level branch. Never omit the boundary: Hermes would copy the entire conversation. */
  async branchSession(profile: string, sessionId: string, throughMessageId: number, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted()
    if (!Number.isSafeInteger(throughMessageId) || throughMessageId <= 0) throw new BranchSessionError('这条回复还没有保存，请刷新对话后再试。')
    const key = JSON.stringify([profile, sessionId, throughMessageId])
    const attempts = this.branchAttempts.get(signal) ?? new Map<string, BranchAttempt>()
    this.branchAttempts.set(signal, attempts)
    const attempt = attempts.get(key) ?? {}
    if (attempt.pending) return attempt.pending
    attempts.set(key, attempt)
    try {
      attempt.pending = this.commitBranch(profile, sessionId, throughMessageId, signal, attempt)
      const child = await attempt.pending
      attempts.delete(key)
      return child
    } catch (cause) {
      // Retry only the unanswered frame. A definite refusal needs a fresh version check.
      if (cause instanceof BranchSessionError && cause.uncertain) attempt.pending = undefined
      else attempts.delete(key)
      throw cause
    }
  }

  private async commitBranch(profile: string, sessionId: string, throughMessageId: number, signal: AbortSignal, attempt: BranchAttempt) {
    if (!attempt.frame) {
      const state = await readSessionManagementState(profile, sessionId, signal)
      if (state.generation === null) throw new BranchSessionError('当前会话缺少创建分支所需的运行版本，请重新打开对话。')
      attempt.frame = {
        profile, session_id: sessionId, request_id: randomUuid(),
        expected_revision: state.revision, expected_generation: state.generation,
        operation: 'branch', payload: { through_message_id: throughMessageId }
      }
    }
    signal.throwIfAborted()
    const uncertain = () => new BranchSessionError('尚未确认分支是否创建。请在这条回复上重试以核对同一次请求。', true)
    let result: { session_id?: string; operation?: string; revision?: number; branched_session_id?: string; copied_messages?: number } | null
    try {
      result = await this.gateway.request('session.mutate', attempt.frame)
    } catch (cause) {
      signal.throwIfAborted()
      const reason = (cause as { data?: { reason?: unknown } } | null)?.data?.reason
      if (reason === 'revision_conflict' || reason === 'stale_generation' || reason === 'invalid_params') {
        throw new BranchSessionError('会话或分支位置已变化，请刷新对话后再选择这条回复。')
      }
      if (reason === 'session_busy' || reason === 'unknown_execution') throw new BranchSessionError('会话正在处理任务，请等本轮结束后再创建分支。')
      if (typeof reason === 'string' && ['permission_denied', 'profile_mismatch', 'not_found', 'session_read_only', 'session_history_only', 'runtime_draining', 'runtime_coordination_required'].includes(reason)) {
        throw new BranchSessionError('Hermes 拒绝创建分支，请检查会话权限和连接状态。')
      }
      throw uncertain()
    }
    signal.throwIfAborted()
    const child = result?.branched_session_id
    if (result?.session_id !== sessionId || result.operation !== 'branch' ||
        typeof result.revision !== 'number' || !Number.isSafeInteger(result.revision) || result.revision < 0 ||
        typeof child !== 'string' || !child.trim() || child !== child.trim() || child === sessionId ||
        (result.copied_messages !== undefined && (!Number.isSafeInteger(result.copied_messages) || result.copied_messages <= 0))) throw uncertain()
    return child
  }

  /** Read the selected stored row even when it is outside the paginated list. */
  async getSessionSummary(profile: string, sessionId: string, signal?: AbortSignal): Promise<SessionSummary> {
    const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}?${new URLSearchParams({ profile })}`, { credentials: 'include', signal })
    if (!response.ok) throw await sessionListError(response)
    const row = await response.json() as SessionRow
    if (row.id !== sessionId || row.profile !== profile) throw new Error('会话信息与当前 BOT 不一致，请重新选择会话。')
    return mapSession(row, profile)
  }

  /** Ask Hermes for attribution. The UI must not invent a path/project relationship. */
  async getProjectForCwd(profile: string, cwd: string): Promise<ProjectItem | null> {
    if (!cwd.trim()) return null
    const result = await this.gateway.request<{ project?: { id: string; name: string; description?: string; primary_path?: string; folders?: Array<{ path: string }>; board_slug?: string; color?: string; slug?: string; archived?: boolean; agents?: unknown } | null }>('projects.for_cwd', { profile, cwd })
    const project = result.project
    if (!project) return null
    return { id: project.id, ownerProfile: profile, ...(nativeProjectAgents(project.agents) ? { nativeAgents: nativeProjectAgents(project.agents) } : {}), name: project.name, description: project.description ?? '', primaryPath: project.primary_path, folderPaths: project.folders?.map(folder => folder.path), folders: project.folders?.length ?? 0, sessions: 0, boardSlug: project.board_slug, color: project.color ?? 'var(--accent)', slug: project.slug, archived: project.archived }
  }

  async resumeSession(profile: string, sessionId: string): Promise<SessionResumeState> {
    const result = await this.gateway.request<ResumeResult>('session.resume', {
      profile,
      session_id: sessionId,
      source: 'desktop',
      omit_messages: true
    })
    const historyPage = await this.historyPage(profile, result.stored_session_id ?? sessionId)
    return { ...runtimeStatus(result, sessionId), messages: historyPage.messages, historyPage }
  }

  /** Refreshes the attached session snapshot without downloading its transcript.
   * `session.status` is a human-readable report, not a structured running flag.
   */
  async getSessionStatus(profile: string, sessionId: string): Promise<SessionRuntimeStatus> {
    const result = await this.gateway.request<ResumeResult>('session.resume', {
      profile, session_id: sessionId, source: 'desktop', omit_messages: true
    })
    return runtimeStatus(result, sessionId)
  }

  /** Cancels the native turn. A canonical generation fences Stop to that turn. */
  async interrupt(profile: string, sessionId: string, executionGeneration?: number, intent?: 'slash'): Promise<SessionInterruptResult & { runtimeId?: string }> {
    const current = executionGeneration === undefined ? await this.getSessionStatus(profile, sessionId) : undefined
    const generation = executionGeneration ?? current?.executionGeneration
    const result = await this.gateway.request<{
      status?: string; interrupted?: boolean; execution_state?: string; execution_generation?: number
    }>('session.interrupt', {
      profile,
      session_id: current?.sessionId ?? sessionId,
      ...(generation === undefined ? {} : { execution_generation: generation })
    })
    // The slash command must use the same owner runtime if a status read resolved a new ID.
    // An accepted Stop can still be settling. The terminal event owns running=false.
    return {
      ...(intent === 'slash' && { runtimeId: current?.sessionId ?? sessionId }),
      status: result.status,
      interrupted: result.interrupted,
      executionState: result.execution_state,
      executionGeneration: result.execution_generation
    }
  }

  /** Native latest pages are already chronological. Never eagerly read the complete transcript. */
  async historyPage(profile: string, sessionId: string, offset = 0): Promise<ChatHistoryPage> {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('消息分页位置无效')
    const limit = 50
    const query = new URLSearchParams({ profile, limit: String(limit), offset: String(offset), order: 'latest', include_compacted: 'true', inline_images: 'false' })
    const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/messages?${query}`, { credentials: 'include' })
    if (!response.ok) throw await sessionListError(response)
    const data = await response.json() as { profile?: string; messages?: NativeTranscriptRow[]; pagination?: { returned?: number; offset?: number; limit?: number; order?: string; has_more?: boolean } }
    if (data.profile !== profile) throw new Error('Hermes 返回了其他 BOT 的消息，已拒绝展示。')
    if (!Array.isArray(data.messages)) throw new Error('Hermes 消息分页格式无效')
    const page = data.pagination
    if (page && (page.order !== 'latest' || page.offset !== offset || page.limit !== limit || page.returned !== data.messages.length)) throw new Error('Hermes 消息分页没有按请求返回，已停止加载。')
    if (data.messages.length > limit || data.messages.some(row => !Number.isSafeInteger(row.id ?? row.row_id))) throw new Error('Hermes 消息缺少稳定标识，无法安全分页。')
    const rawCount = data.messages.length
    const hasMore = typeof page?.has_more === 'boolean' ? page.has_more : rawCount >= limit
    return { messages: projectTranscript(data.messages), rawCount,
      rowIds: data.messages.flatMap(row => typeof row.id === 'number' ? [row.id] : typeof row.row_id === 'number' ? [row.row_id] : []),
      ...(hasMore ? { nextOffset: offset + rawCount } : {}) }
  }

  async history(profile: string, sessionId: string): Promise<ChatMessage[]> {
    return (await this.historyPage(profile, sessionId)).messages
  }

  async submit(profile: string, sessionId: string, text: string, options: { goalResume?: string; apiText?: string; attachments?: { path: string; mime: string }[]; queued?: boolean } = {}): Promise<SessionSubmitResult> {
    const params = {
      profile, session_id: sessionId, text, submission_id: randomUuid(),
      ...(options.attachments?.length ? { attachments: options.attachments } : {}),
      ...(options.goalResume && { goal_resume: options.goalResume }),
      ...(options.queued ? { queued: true } : {})
    }
    const submit = (payload: Record<string, unknown>) => this.gateway.request<{
      status?: SessionSubmitResult['status']; admission_id?: string; outcome?: string | null
      execution_generation?: number | null; voice_stopped?: boolean; user_row_id?: number | null
    }>('prompt.submit', payload)
    const result = options.apiText
      ? await submit({ ...params, api_text: options.apiText }).catch(error => {
        // Only a pre-admission schema rejection is safe to retry on an older gateway.
        if (error?.code !== 4000 || !String(error.message).startsWith('invalid params for prompt.submit: api_text:')) throw error
        return submit({ ...params, text: options.apiText })
      })
      : await submit(params)
    return {
      status: result.status,
      admissionId: result.admission_id,
      outcome: result.outcome,
      executionGeneration: result.execution_generation,
      voiceStopped: result.voice_stopped,
      userRowId: result.user_row_id
    }
  }

  /** Desktop's busy-turn corrections, fenced to the turn the user is looking at. */
  async correct(profile: string, sessionId: string, verb: CorrectionVerb, text: string, executionGeneration: number): Promise<CorrectionResult> {
    const result = await this.gateway.request<{ status?: string; delivered?: boolean; voice_stopped?: boolean }>(`session.${verb}`, {
      profile, session_id: sessionId, text, execution_generation: executionGeneration
    })
    if (result.voice_stopped) return { status: 'voice_stopped' }
    if (result.status !== 'queued' && result.status !== 'redirected' && result.status !== 'rejected') throw new Error('Hermes 尚未确认这次引导，请核对对话后再试。')
    return { status: result.status, delivered: result.delivered }
  }

  async cancelQueued(profile: string, sessionId: string, admissionId: string): Promise<void> {
    await this.gateway.request('prompt.cancel', { profile, session_id: sessionId, admission_id: admissionId })
  }

  async steerQueued(profile: string, sessionId: string, admissionId: string): Promise<void> {
    await this.gateway.request('prompt.steer_queued', { profile, session_id: sessionId, admission_id: admissionId })
  }

  async replaceQueued(profile: string, sessionId: string, admissionId: string, text: string, requestId: string): Promise<void> {
    await this.gateway.request('prompt.replace_queued', { profile, session_id: sessionId, admission_id: admissionId, text, submission_id: requestId })
  }

  /** Background processes owned by this session (same contract as official Desktop's status stack). */
  async listProcesses(profile: string, sessionId: string): Promise<BackgroundProcess[]> {
    const result = await this.gateway.request<{
      processes?: Array<{
        session_id?: string
        command?: string
        status?: string
        exit_code?: number | null
        output_tail?: string | null
        output_preview?: string | null
        uptime_seconds?: number | null
        pid?: number | null
      }>
    }>('process.list', { profile, session_id: sessionId })
    return (result.processes ?? []).flatMap(entry => {
      if (!entry.session_id) return []
      const exitCode = typeof entry.exit_code === 'number' ? entry.exit_code : undefined
      const exited = entry.status === 'exited'
      const outputTail = typeof entry.output_tail === 'string' && entry.output_tail
        ? entry.output_tail
        : typeof entry.output_preview === 'string' && entry.output_preview
          ? entry.output_preview
          : undefined
      return [{
        id: entry.session_id,
        command: typeof entry.command === 'string' ? entry.command : '',
        status: exited ? (exitCode ? 'failed' : 'done') : 'running',
        ...(exitCode !== undefined ? { exitCode } : {}),
        ...(outputTail ? { outputTail } : {}),
        ...(typeof entry.uptime_seconds === 'number' ? { uptimeSeconds: entry.uptime_seconds } : {}),
        ...(typeof entry.pid === 'number' ? { pid: entry.pid } : {}),
      }]
    })
  }

  /** /stop reaches only processes and background delegations this runtime owns. */
  async stopProcesses(profile: string, sessionId: string) {
    const result = await this.gateway.request<{ killed: number; delegations?: number }>('process.stop', { profile, session_id: sessionId })
    const { killed, delegations } = result ?? {}
    if (!Number.isSafeInteger(killed) || killed < 0 || (delegations !== undefined && (!Number.isSafeInteger(delegations) || delegations < 0))) {
      throw new Error('Hermes 没有返回有效的后台任务停止数量。')
    }
    return { killed, delegations }
  }

  /** Kill one background process scoped to the caller's session. */
  async killProcess(profile: string, sessionId: string, processId: string): Promise<{ status: 'killed' | 'already_exited' | 'not_found' | 'error'; error?: string }> {
    const result = await this.gateway.request<{ status?: string; error?: string | null }>('process.kill', {
      profile, session_id: sessionId, process_id: processId,
    })
    if (result.status === 'killed' || result.status === 'already_exited' || result.status === 'not_found') {
      return { status: result.status }
    }
    return { status: 'error', error: typeof result.error === 'string' && result.error ? result.error : undefined }
  }

  /** Per-conversation counts of live delegated children and running background processes for one profile. */
  async liveWorkRoster(profile: string): Promise<LiveWorkRosterEntry[]> {
    const result = await this.gateway.request<{
      sessions?: Array<{
        session_id?: string
        subagents?: number
        background?: number
        tasks?: Array<{ subagent_id?: string; goal?: string; status?: string; started_at?: number }>
      }>
    }>('subagent.roster', { profile })
    return (result.sessions ?? []).flatMap(entry => {
      if (!entry.session_id) return []
      return [{
        sessionId: entry.session_id,
        subagents: typeof entry.subagents === 'number' ? entry.subagents : 0,
        background: typeof entry.background === 'number' ? entry.background : 0,
        tasks: (entry.tasks ?? []).flatMap(task => task.subagent_id ? [{
          subagentId: task.subagent_id,
          goal: typeof task.goal === 'string' ? task.goal : '',
          status: typeof task.status === 'string' ? task.status : 'running',
          startedAt: typeof task.started_at === 'number' ? task.started_at : 0,
        }] : []),
      }]
    })
  }

  async getWorkspacePath(profile?: string): Promise<WorkspacePath> {
    const profileQuery = profile ? `?profile=${encodeURIComponent(profile)}` : ''
    const cwdResponse = await fetch(`/api/fs/default-cwd${profileQuery}`, { credentials: 'include' })
    if (!cwdResponse.ok) throw new Error('无法读取 Hermes 工作目录')
    const cwdPayload = await cwdResponse.json() as { cwd?: string; branch?: string }
    return { cwd: cwdPayload.cwd ?? '.', branch: cwdPayload.branch }
  }

  async listFiles(profile?: string, path?: string): Promise<FileItem[]> {
    const workspace = path ? undefined : await this.getWorkspacePath(profile)
    const cwd = path ?? workspace?.cwd ?? '.'
    const profileQuery = profile ? `&profile=${encodeURIComponent(profile)}` : ''
    const query = `?path=${encodeURIComponent(cwd)}${profileQuery}`
    const response = await fetchFile(`/api/fs/list${query}`)
    if (!response.ok) throw readFailure(response.status, '读取目录')
    const result = await response.json().catch(() => null) as { error?: string; entries?: Array<{ name: string; path?: string; is_dir?: boolean; isDirectory?: boolean; size?: number }> } | null
    if (result?.error) throw new Error('Hermes 未能列出目录内容，请刷新目录后重试。')
    if (!Array.isArray(result?.entries)) throw new Error('未收到完整的文件列表，请刷新目录后重试。')
    return result.entries.map(entry => ({
      name: entry.name,
      path: entry.path,
      kind: entry.is_dir || entry.isDirectory ? 'folder' : 'file',
      meta: entry.is_dir || entry.isDirectory ? '文件夹' : typeof entry.size !== 'number' ? '文件' : entry.size < 1024 ? `${entry.size} B` : `${Math.round(entry.size / 1024)} KB`,
      color: entry.is_dir || entry.isDirectory ? 'var(--accent)' : 'var(--mute)'
    }))
  }

  async readFile(path: string, profile?: string): Promise<{ text: string; truncated: boolean; binary: boolean }> {
    const { text, truncated, binary } = await readTextContent(path, profile)
    return { text, truncated, binary }
  }

  async readFileContent(path: string, profile?: string): Promise<FileContent> {
    return readTextContent(path, profile)
  }

  async writeFile(path: string, content: string, profile?: string, sessionId?: string): Promise<{ path: string; byteSize?: number }> {
    return writeTextContent(path, content, profile, sessionId)
  }

  async listProjects(profile?: string): Promise<ProjectItem[]> {
    const result = await this.gateway.request<{ projects?: Array<{ id: string; name: string; slug?: string; description?: string | null; color?: string | null; icon?: string | null; board_slug?: string | null; primary_path?: string | null; archived?: boolean; created_at?: number; agents?: unknown; folders?: Array<{ path?: string }> }>; active_id?: string | null }>('projects.list', profile ? { profile } : {})
    return (result.projects ?? []).map(project => ({
      id: project.id,
      ownerProfile: profile,
      ...(nativeProjectAgents(project.agents) ? { nativeAgents: nativeProjectAgents(project.agents) } : {}),
      name: project.name,
      description: project.description ?? 'Hermes project',
      color: project.color ?? 'var(--accent)',
      folders: project.folders?.length ?? 0,
      sessions: 0,
      slug: project.slug,
      icon: project.icon,
      boardSlug: project.board_slug,
      primaryPath: project.primary_path,
      archived: project.archived,
      active: result.active_id === project.id,
      folderPaths: project.folders?.flatMap(folder => folder.path ? [folder.path] : []),
      ...(typeof project.created_at === 'number' ? { createdAt: project.created_at } : {})
    }))
  }

  /** Desktop picks folders with a native chooser; a typed path has to be checked instead. */
  /** One directory's folders for the project folder chooser; the native listing reports an unreadable path in `error`. */
  async browseDirectory(profile: string, path?: string): Promise<{ path: string; folders: { name: string; path: string }[] }> {
    const at = path ?? (await this.getWorkspacePath(profile)).cwd
    const response = await fetch(`/api/fs/list?${new URLSearchParams({ profile, path: at })}`, { credentials: 'include' })
    if (!response.ok) throw new Error('无法读取这个目录。')
    const result = await response.json() as { error?: string; entries?: Array<{ name: string; path?: string; is_dir?: boolean; isDirectory?: boolean }> }
    if (result.error) throw new Error(`Hermes 读不到这个目录（${result.error}）。`)
    const base = at.replace(/[/\\]+$/, '')
    return { path: at, folders: (result.entries ?? []).filter(entry => entry.is_dir || entry.isDirectory).map(entry => ({ name: entry.name, path: entry.path ?? `${base}/${entry.name}` })) }
  }

  async assertDirectory(profile: string, path: string): Promise<void> {
    const query = new URLSearchParams({ profile, path })
    const response = await fetch(`/api/fs/list?${query}`, { credentials: 'include' })
    if (!response.ok) throw new Error('无法核对这个目录，项目没有创建。')
    // The native listing answers 200 with `error` for a path it cannot read.
    const result = await response.json() as { error?: string }
    if (result.error) throw new Error(`Hermes 读不到这个目录（${result.error}），项目没有创建。`)
  }

  /** Same RPC as Desktop's New project. `use` stays off: Lite never switches a profile's active project. */
  async createProject(input: NewProjectInput): Promise<ProjectItem> {
    const { owner, name, path, description } = input
    const result = await this.gateway.request<{ project?: { id: string } | null }>('projects.create', {
      profile: owner, name, folders: [path], primary_path: path, ...(description ? { description } : {}), use: false
    })
    const id = result.project?.id
    // Re-read the registry so the new row carries exactly what every other listed project carries.
    const created = id ? (await this.listProjects(owner)).find(project => project.id === id) : undefined
    if (!created) throw new Error('Hermes 没有返回新建的项目。')
    return created
  }

  /**
   * Pinned projects live in the machine-wide UI preference store that Desktop and the WebApp share,
   * one key per project so two windows pinning different projects cannot overwrite each other.
   * The store only accepts Desktop key prefixes (`hermes.desktop.`, `hermes-desktop-`, `hermes-onboarding-`).
   */
  async listPinnedProjects(): Promise<Set<string>> {
    const response = await fetch('/api/ui-preferences', { credentials: 'include' })
    if (!response.ok) throw new Error(`无法读取项目固定状态（HTTP ${response.status}）。`)
    return pinnedProjectKeys(await response.json())
  }

  async listPinnedProjectState(): Promise<{ pins: Set<string>; order: string[] }> {
    const response = await fetch('/api/ui-preferences', { credentials: 'include' })
    if (!response.ok) throw new Error(`无法读取项目固定状态（HTTP ${response.status}）。`)
    return pinnedProjectState(await response.json())
  }

  async setProjectPinned(owner: string, id: string, pinned: boolean, nativeAgents?: string[]): Promise<Set<string>> {
    const pinOwner = nativeAgents ? NATIVE_PROJECT_KEY_OWNER : owner
    const values: Record<string, string | null> = { [`${PINNED_PROJECT_PREFIX}${pinOwner}.${id}`]: pinned ? '1' : null }
    // Shared native IDs have one pin. Remove existing aliases (including former agents),
    // only for this native project on this machine, atomically with the new UI preference.
    if (nativeAgents) {
      const previous = await this.listPinnedProjectState()
      for (const key of previous.pins) {
        const colon = key.indexOf(':')
        if (colon > 0 && key.slice(colon + 1) === id && key.slice(0, colon) !== pinOwner) {
          values[`${PINNED_PROJECT_PREFIX}${key.slice(0, colon)}.${id}`] = null
        }
      }
    }
    const response = await fetch('/api/ui-preferences', {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values })
    })
    if (!response.ok) throw new Error(`Hermes 未保存（HTTP ${response.status}）。`)
    const pins = pinnedProjectKeys(await response.json())
    if (pins.has(`${pinOwner}:${id}`) !== pinned || (!pinned && nativeAgents && [...pins].some(key => key.slice(key.indexOf(':') + 1) === id))) throw new Error('Hermes 返回的固定状态与操作不一致。')
    return pins
  }

  async setPinnedProjectOrder(order: string[]): Promise<string[]> {
    const response = await fetch('/api/ui-preferences', {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: { [PINNED_PROJECT_ORDER_KEY]: order.length ? JSON.stringify(order) : null } })
    })
    if (!response.ok) throw new Error(`Hermes 未保存（HTTP ${response.status}）。`)
    return pinnedProjectState(await response.json()).order
  }

  /** Native project record edits, the same RPCs as Desktop. Folders and files are never touched. */
  async renameProject(profile: string, id: string, name: string): Promise<void> {
    await this.gateway.request('projects.update', { profile, id, name })
  }

  async deleteProject(profile: string, id: string): Promise<void> {
    await this.gateway.request('projects.delete', { profile, id })
  }

  /** Match the native recent-page window without hydrating every project's file/worktree lanes. */
  async getRecentSessionProjects(profile: string): Promise<Map<string, string | null>> {
    const result = await this.gateway.request<{
      projects: Array<{ id: string; isAuto?: boolean; isNoProject?: boolean; sessionIds?: string[]; previewSessions?: Array<{ id: string; profile?: string }> }>
    }>('projects.tree', { profile, session_limit: 100, preview_limit: 1 })
    const matches = new Map<string, string | null>()
    for (const project of result.projects) {
      const projectId = project.isAuto || project.isNoProject ? null : project.id
      // sessionIds covers every claimed row, including sibling worktrees beyond the preview.
      const ids = project.sessionIds ?? (project.previewSessions ?? []).filter(row => !row.profile || row.profile === profile).map(row => row.id)
      for (const id of ids) if (id) matches.set(id, projectId)
    }
    return matches
  }

  /** A full ordinary page can contain mostly empty or automated sessions. Apply both filters before LIMIT. */
  async getRecentSessionWindow(profile: string, signal?: AbortSignal): Promise<SessionSummary[]> {
    const params = new URLSearchParams({
      profile, order: 'recent', offset: '0', limit: '8', min_messages: '1', archived: 'exclude',
      exclude_sources: 'cron,kanban,oneshot',
    })
    const response = await fetch(`/api/sessions?${params}`, { credentials: 'include', signal })
    if (!response.ok) throw await sessionListError(response)
    const result = await response.json() as { sessions: SessionRow[] }
    return result.sessions.filter(row => !row.profile || row.profile === profile).map(row => mapSession(row, profile))
  }

  async getProject(profile: string | undefined, projectId: string): Promise<ProjectDetail | null> {
    const result = await this.gateway.request<{ project?: { id: string; slug?: string; name: string; description?: string | null; color?: string | null; icon?: string | null; board_slug?: string | null; primary_path?: string | null; archived?: boolean; created_at?: number; agents?: unknown; folders?: Array<{ path: string; label?: string | null; is_primary?: boolean }> } }>('projects.get', { ...(profile ? { profile } : {}), id: projectId })
    const project = result.project
    if (!project) return null
    return {
      id: project.id,
      ownerProfile: profile,
      ...(nativeProjectAgents(project.agents) ? { nativeAgents: nativeProjectAgents(project.agents) } : {}),
      name: project.name,
      description: project.description ?? 'Hermes project',
      color: project.color ?? 'var(--accent)',
      folders: project.folders?.length ?? 0,
      sessions: 0,
      slug: project.slug,
      icon: project.icon,
      boardSlug: project.board_slug,
      primaryPath: project.primary_path,
      archived: project.archived,
      folderPaths: project.folders?.map(folder => folder.path),
      foldersDetail: project.folders?.map(folder => ({ path: folder.path, label: folder.label, isPrimary: folder.is_primary })) ?? [],
      createdAt: project.created_at
    }
  }

  private mapProjectBoardSession(row: Record<string, unknown>): ProjectSession {
    return {
      id: String(row.id ?? ''),
      title: typeof row.title === 'string' && row.title.trim() ? row.title : '未命名会话',
      preview: typeof row.preview === 'string' ? row.preview : '',
      startedAt: typeof row.started_at === 'number' ? row.started_at : undefined,
      lastActive: typeof row.last_active === 'number' ? row.last_active : undefined,
      messageCount: typeof row.message_count === 'number' ? row.message_count : 0,
      source: typeof row.source === 'string' ? row.source : undefined,
      cwd: typeof row.cwd === 'string' ? row.cwd : null,
      profile: typeof row.profile === 'string' ? row.profile : ''
    }
  }

  async getProjectBoard(profile: string | undefined, projectId: string, sessionLimit = 5000): Promise<ProjectBoard | null> {
    const result = await this.gateway.request<{ project?: { id: string; label: string; path?: string | null; sessionCount?: number; lastActive?: number; totalTokens?: number; totalCostUsd?: number; previewSessions?: Array<Record<string, unknown>>; repos?: Array<{ groups?: Array<{ id: string; label: string; path?: string | null; isMain?: boolean; isGit?: boolean; sessions?: Array<Record<string, unknown>> }> }> } | null }>('projects.project_sessions', {
      ...(profile ? { profile } : {}), project_id: projectId, session_limit: sessionLimit
    })
    const project = result.project
    if (!project) return null
    if (project.id !== projectId) throw new Error('Hermes 返回了其他项目的会话。')
    const lanes = (project.repos ?? []).flatMap(repo => (repo.groups ?? []).map(group => ({
      id: group.id,
      label: group.label,
      path: group.path,
      isMain: group.isMain,
      isGit: group.isGit,
      sessions: (group.sessions ?? []).map(row => this.mapProjectBoardSession(row))
    })))
    const previewSessions = (project.previewSessions ?? []).map(row => this.mapProjectBoardSession(row))
    return {
      id: project.id,
      label: project.label,
      path: project.path,
      sessionCount: project.sessionCount ?? previewSessions.length,
      ...(typeof project.lastActive === 'number' && project.lastActive > 0 ? { lastActive: project.lastActive } : {}),
      ...(typeof project.totalTokens === 'number' ? { totalTokens: project.totalTokens } : {}),
      ...(typeof project.totalCostUsd === 'number' ? { totalCostUsd: project.totalCostUsd } : {}),
      lanes,
      previewSessions
    }
  }

  /** Uses Hermes paged `projects.project_sessions` (`limit` / `cursor`) so each project loads its own page directly. */
  async getProjectSessionsPage(profile: string | undefined, projectId: string, limit = 5, cursor?: string): Promise<{
    sessions: ProjectSession[]
    hasMore: boolean
    nextCursor?: string
    sessionCount: number
  } | null> {
    const result = await this.gateway.request<{
      project?: {
        id: string
        sessionCount?: number
        hasMore?: boolean | null
        nextCursor?: string | null
        previewSessions?: Array<Record<string, unknown>>
        repos?: Array<{ groups?: Array<{ sessions?: Array<Record<string, unknown>> }> }>
      } | null
    }>('projects.project_sessions', {
      ...(profile ? { profile } : {}),
      project_id: projectId,
      limit,
      ...(cursor ? { cursor } : {})
    })
    const project = result.project
    if (!project) return null
    if (project.id !== projectId) throw new Error('Hermes 返回了其他项目的会话。')
    const laneSessions = (project.repos ?? []).flatMap(repo => (repo.groups ?? []).flatMap(group => (group.sessions ?? []).map(row => this.mapProjectBoardSession(row))))
    const previewSessions = (project.previewSessions ?? []).map(row => this.mapProjectBoardSession(row))
    const owner = profile ?? ''
    const deduped = [...new Map([...laneSessions, ...previewSessions].map(session => {
      const sessionOwner = session.profile || owner
      return [JSON.stringify([sessionOwner, session.id]), { ...session, profile: sessionOwner }]
    })).values()].sort((a, b) => (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0))
    return {
      sessions: deduped,
      hasMore: Boolean(project.hasMore),
      ...(typeof project.nextCursor === 'string' && project.nextCursor ? { nextCursor: project.nextCursor } : {}),
      sessionCount: typeof project.sessionCount === 'number' ? Math.max(project.sessionCount, deduped.length) : deduped.length
    }
  }

  loadProjectMembers(owner: string, projectIds: string[]): Promise<Record<string, ProjectMember[]>> {
    return this.memberStore.load(owner, projectIds)
  }

  replaceProjectMembers(projectKey: string, members: ProjectMember[]): Promise<ProjectMember[]> {
    return this.memberStore.replace(projectKey, members)
  }

  upsertProjectMember(projectKey: string, member: ProjectMember): Promise<ProjectMember[]> {
    return this.memberStore.upsert(projectKey, member)
  }

  removeProjectMember(projectKey: string, memberId: string): Promise<ProjectMember[]> {
    return this.memberStore.remove(projectKey, memberId)
  }

  async listGroups(profile?: string): Promise<BotGroup[]> {
    const rooms = new Map<string, BotGroup>()
    let offset = 0
    for (;;) {
      const result = await this.gateway.request<{
        rooms?: Array<{ room_id: string; name: string; members?: Array<{ profile?: string | null; display_name?: string | null; member_id?: string | null }>; updated_at?: number }>
        next_offset?: number | null
      }>('groups.list', {
        ...(profile ? { profile } : {}), include_disbanded: false, limit: 100, offset
      })
      for (const room of result.rooms ?? []) rooms.set(room.room_id, {
        roomId: room.room_id,
        name: room.name,
        ownerProfile: profile,
        updatedAt: room.updated_at,
        members: (room.members ?? []).map(member => ({ profile: member.profile ?? undefined, displayName: member.display_name ?? undefined, memberId: member.member_id ?? undefined }))
      })
      if (result.next_offset == null) return [...rooms.values()]
      if (!Number.isSafeInteger(result.next_offset) || result.next_offset <= offset) throw new Error('Hermes 群聊分页没有推进，请重试')
      offset = result.next_offset
    }
  }

  /** Unified native room catalog on newer Hermes. Fall back only for method-not-found. */
  async listAllGroups(): Promise<{ groups: BotGroup[]; groupErrors: Record<string, string> } | null> {
    const rooms = new Map<string, BotGroup>()
    const groupErrors: Record<string, string> = {}
    let offset = 0
    for (;;) {
      let result: { rooms: Array<{ profile: string; room_id: string; name: string; members?: Array<{ profile?: string | null; display_name?: string | null; member_id?: string | null }>; updated_at?: number }>; next_offset?: number | null; unread_profiles?: string[] | null }
      try {
        result = await this.gateway.request<typeof result>('groups.list_all', { include_disbanded: false, limit: 100, offset })
      } catch (cause) {
        if (offset === 0 && (cause as { code?: number } | null)?.code === -32601) return null
        throw cause
      }
      if (!Array.isArray(result.rooms) || result.rooms.some(room => !room.profile || !room.room_id)) throw new Error('Hermes 返回的原生群聊目录格式无效。')
      for (const room of result.rooms) rooms.set(JSON.stringify([room.profile, room.room_id]), {
        roomId: room.room_id, name: room.name, ownerProfile: room.profile, updatedAt: room.updated_at,
        members: (room.members ?? []).map(member => ({ profile: member.profile ?? undefined, displayName: member.display_name ?? undefined, memberId: member.member_id ?? undefined }))
      })
      for (const profile of result.unread_profiles ?? []) groupErrors[profile] = `暂时无法读取 ${profile} 的群聊。`
      if (result.next_offset == null) return { groups: [...rooms.values()], groupErrors }
      if (!Number.isSafeInteger(result.next_offset) || result.next_offset <= offset) throw new Error('Hermes 群聊分页没有推进，请重试')
      offset = result.next_offset
    }
  }

  async groupLog(profile: string | undefined, roomId: string): Promise<GroupMessage[]> {
    const messages = new Map<string, GroupMessage>()
    let cursor = 0
    let snapshotEnd: number | undefined
    for (;;) {
      const result = await this.gateway.request<{
        events?: Array<{ event_id: string; kind: string; actor?: { profile?: string | null; display_name?: string | null; id?: string }; payload?: { text?: string }; created_at?: number }>
        cursor?: number; latest_seq?: number; has_more?: boolean
      }>('groups.log', {
        ...(profile ? { profile } : {}), room_id: roomId, since_seq: cursor, limit: 200
      })
      if (snapshotEnd === undefined && Number.isSafeInteger(result.latest_seq)) snapshotEnd = result.latest_seq
      for (const event of result.events ?? []) {
        const text = event.payload?.text
        if (!text) continue
        const role = event.kind === 'message.user' ? 'user' : event.kind === 'message.member' ? 'assistant' : 'system'
        messages.set(event.event_id, { id: event.event_id, role, text, author: event.actor?.display_name ?? event.actor?.profile ?? event.actor?.id, createdAt: event.created_at ? new Date(event.created_at * 1000).toISOString() : new Date().toISOString() })
      }
      // Native pages can be short because they are bounded by bytes as well as
      // count. has_more/cursor, never events.length, governs replay completion.
      if (!result.has_more) return [...messages.values()]
      if (!Number.isSafeInteger(result.cursor) || result.cursor! <= cursor) throw new Error('Hermes 群聊记录分页没有推进，请重试')
      cursor = result.cursor!
      // A room may keep receiving messages during a read. Finish the snapshot
      // known at the first page; the next native refresh obtains later events.
      if (snapshotEnd !== undefined && cursor >= snapshotEnd) return [...messages.values()]
    }
  }

  async sendGroupMessage(profile: string | undefined, roomId: string, text: string): Promise<void> {
    const eventId = randomUuid()
    await this.gateway.request('groups.send', { ...(profile ? { profile } : {}), room_id: roomId, event_id: eventId, payload: { text, thread_id: eventId } })
  }

  async listBoards(): Promise<BoardItem[]> {
    const response = await fetch('/api/plugins/kanban/boards?include_archived=false', { credentials: 'include' })
    if (!response.ok) throw new Error('Hermes Kanban 插件不可用或未启用')
    const result = await response.json() as { boards?: Array<{ slug: string; name?: string; description?: string; color?: string; project_id?: string | null; project_name?: string | null; is_current?: boolean; total?: number }> }
    return (result.boards ?? []).map(board => ({ id: board.slug, slug: board.slug, name: board.name ?? board.slug, description: board.description ?? 'Hermes 原生看板', color: board.color ?? 'var(--accent)', projectCount: board.project_id ? 1 : 0, projectId: board.project_id, projectName: board.project_name, current: board.is_current, total: board.total }))
  }

  async getBoard(slug?: string): Promise<BoardSnapshot> {
    const response = await fetch(`/api/plugins/kanban/board${slug ? `?board=${encodeURIComponent(slug)}` : ''}`, { credentials: 'include' })
    if (!response.ok) throw new Error('无法读取 Hermes 看板')
    const result = await response.json() as { columns?: Array<{ name: string; tasks?: BoardTask[] }>; latest_event_id?: number; now?: number }
    return { columns: (result.columns ?? []).map(column => ({ name: column.name, tasks: column.tasks ?? [] })), latestEventId: result.latest_event_id, now: result.now }
  }

  async listAggregatedSessionsPage(options: {
    profiles?: string
    limit?: number
    offset?: number
    archived?: 'exclude' | 'only' | 'include'
    minMessages?: number
    excludeSources?: string
    order?: 'recent' | 'created'
    search?: string
    cwdPrefix?: string
    ifNoneMatch?: string
    signal?: AbortSignal
  } = {}): Promise<AggregatedSessionPage> {
    const offset = options.offset ?? 0
    const limit = options.limit ?? 100
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('会话分页位置无效')
    options.signal?.throwIfAborted()
    const params = new URLSearchParams({
      profiles: options.profiles?.trim() || 'all',
      limit: String(limit),
      offset: String(offset),
      min_messages: String(options.minMessages ?? 0),
      archived: options.archived ?? 'exclude',
      order: options.order ?? 'recent',
      exclude_sources: options.excludeSources ?? 'cron',
    })
    if (options.search?.trim()) params.set('search', options.search.trim())
    if (options.cwdPrefix?.trim()) params.set('cwd_prefix', options.cwdPrefix.trim())
    const headers: Record<string, string> = {}
    if (options.ifNoneMatch) headers['If-None-Match'] = options.ifNoneMatch
    const response = await fetch(`/api/plugins/daydayos/sessions?${params.toString()}`, {
      credentials: 'include',
      signal: options.signal,
      ...(Object.keys(headers).length ? { headers } : {}),
    })
    options.signal?.throwIfAborted()
    const etag = response.headers?.get?.('etag') ?? response.headers?.get?.('ETag') ?? undefined
    if (response.status === 304) {
      return { unchanged: true, etag: etag ?? options.ifNoneMatch, sessions: [] }
    }
    if (response.status === 404 || response.status === 405) {
      return { unavailable: true, sessions: [] }
    }
    if (!response.ok) throw await sessionListError(response)
    const body = await response.json() as {
      sessions?: SessionRow[]
      total?: number
      profileTotals?: Record<string, number>
      hasMore?: boolean
      nextOffset?: number | null
      errors?: Array<{ profile?: string; error?: string }>
      storage?: Record<string, string>
    }
    options.signal?.throwIfAborted()
    const rows = new Map<string, SessionSummary>()
    for (const row of body.sessions ?? []) {
      const session = mapSession(row)
      if (session.id) rows.set(JSON.stringify([session.profile ?? '', session.id]), session)
    }
    const notices: string[] = []
    if (Array.isArray(body.errors) && body.errors.length) {
      notices.push(body.errors.map(item => `${item.profile ?? '未知'}: ${item.error ?? '读取失败'}`).join('；'))
    }
    if (body.storage && typeof body.storage === 'object' && Object.keys(body.storage).length) {
      notices.push('部分会话存储暂不可用。')
    }
    const total = Number.isSafeInteger(body.total) && body.total! >= 0 ? body.total : undefined
    const nextOffset = typeof body.nextOffset === 'number' && Number.isSafeInteger(body.nextOffset) && body.nextOffset >= 0
      ? body.nextOffset
      : undefined
    const hasMore = typeof body.hasMore === 'boolean' ? body.hasMore : nextOffset !== undefined
    return {
      ...(etag ? { etag } : {}),
      sessions: [...rows.values()],
      total,
      profileTotals: body.profileTotals && typeof body.profileTotals === 'object' ? body.profileTotals : undefined,
      hasMore,
      nextOffset,
      ...(notices.length ? { notice: notices.join('；') } : {}),
    }
  }

  async getAggregatedProjectSessionsPage(
    owner: string,
    projectId: string,
    options: {
      offset?: number
      limit?: number
      includeDirectory?: boolean
      minMessages?: number
      excludeSources?: string[]
      search?: string
      signal?: AbortSignal
    } = {},
  ): Promise<AggregatedProjectSessionsPage | null> {
    options.signal?.throwIfAborted()
    const response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/sessions`, {
      method: 'POST',
      credentials: 'include',
      signal: options.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        owner,
        offset: options.offset ?? 0,
        limit: options.limit ?? 5,
        includeDirectory: options.includeDirectory ?? true,
        minMessages: options.minMessages ?? 1,
        excludeSources: options.excludeSources ?? ['cron', 'kanban', 'oneshot'],
        search: options.search ?? null,
      }),
    })
    options.signal?.throwIfAborted()
    if (response.status === 404 || response.status === 405) return null
    if (!response.ok) throw await sessionListError(response)
    const body = await response.json() as {
      sessions?: SessionRow[]
      total?: number
      hasMore?: boolean
      nextOffset?: number | null
    }
    options.signal?.throwIfAborted()
    const deduped = new Map<string, SessionSummary>()
    for (const row of body.sessions ?? []) {
      const session = mapSession(row, row.profile ?? owner)
      if (session.id) deduped.set(JSON.stringify([session.profile ?? owner, session.id]), session)
    }
    const sessions = [...deduped.values()]
    const total = Number.isSafeInteger(body.total) && body.total! >= 0 ? body.total! : sessions.length
    const nextOffset = typeof body.nextOffset === 'number' && Number.isSafeInteger(body.nextOffset) && body.nextOffset >= 0
      ? body.nextOffset
      : undefined
    const hasMore = typeof body.hasMore === 'boolean' ? body.hasMore : nextOffset !== undefined
    return { sessions, total, hasMore, nextOffset }
  }

  async getWorkspaceBootstrap(signal?: AbortSignal): Promise<WorkspaceBootstrap | null> {
    signal?.throwIfAborted()
    const response = await fetch('/api/plugins/daydayos/workspace/bootstrap', { credentials: 'include', signal })
    signal?.throwIfAborted()
    if (response.status === 404 || response.status === 405) return null
    if (!response.ok) throw await sessionListError(response)
    const body = await response.json() as {
      projects?: Array<Partial<ProjectItem> & { id: string; name?: string }>
      projectErrors?: Record<string, string>
      groups?: BotGroup[]
      groupErrors?: Record<string, string>
      nativeProjectSharing?: boolean
    }
    signal?.throwIfAborted()
    const projects: ProjectItem[] = (body.projects ?? []).map(project => ({
      id: project.id,
      ownerProfile: project.ownerProfile,
      ...(nativeProjectAgents(project.nativeAgents) ? { nativeAgents: nativeProjectAgents(project.nativeAgents) } : {}),
      name: project.name ?? project.id,
      description: project.description ?? 'Hermes project',
      color: project.color ?? 'var(--accent)',
      folders: typeof project.folders === 'number' ? project.folders : (project.folderPaths?.length ?? 0),
      sessions: typeof project.sessions === 'number' ? project.sessions : 0,
      slug: project.slug,
      icon: project.icon,
      boardSlug: project.boardSlug,
      primaryPath: project.primaryPath,
      archived: project.archived,
      active: project.active,
      folderPaths: project.folderPaths,
      ...(typeof project.createdAt === 'number' ? { createdAt: project.createdAt } : {}),
    }))
    let groups = Array.isArray(body.groups) ? body.groups : []
    let groupErrors = body.groupErrors && typeof body.groupErrors === 'object' ? body.groupErrors : {}
    if (body.nativeProjectSharing) {
      // Keep the legacy plugin data as a compatibility fallback only if the official catalog is absent.
      try {
        const native = await this.listAllGroups()
        signal?.throwIfAborted()
        if (native) { groups = native.groups; groupErrors = native.groupErrors }
      } catch (cause) {
        signal?.throwIfAborted()
        groupErrors = { ...groupErrors, native: cause instanceof Error ? cause.message : String(cause) }
      }
    }
    return {
      projects,
      projectErrors: body.projectErrors && typeof body.projectErrors === 'object' ? body.projectErrors : {},
      groups, groupErrors, nativeProjectSharing: body.nativeProjectSharing === true,
    }
  }

  onEvent(handler: Parameters<HermesLiteGateway['onEvent']>[0]): () => void {
    return this.gateway.onEvent(handler)
  }
}


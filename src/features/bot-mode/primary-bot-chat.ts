import type { SessionSummary } from '../../domain/types'
import { PRIMARY_BOT_CHAT_TITLE, PRIMARY_BOT_PROFILE } from './app-config'

export type PrimaryBotChatApi = {
  listSessions(profile: string): Promise<SessionSummary[]>
  getWorkspacePath(profile: string): Promise<{ cwd: string }>
}

export type PrimaryBotChatController = {
  ensure(profile: string, sessionId: string, force?: boolean): Promise<void>
  create(
    profile: string,
    cwd?: string,
    options?: { title?: string; model?: string; provider?: string; reasoning?: string; serviceTier?: string },
  ): Promise<{ id: string; runtimeSessionId?: string }>
}

export function findPrimaryBotChatSession(sessions: readonly SessionSummary[]): SessionSummary | undefined {
  const matches = sessions.filter(session => !session.archived && (session.title ?? '').trim() === PRIMARY_BOT_CHAT_TITLE)
  if (!matches.length) return undefined
  return [...matches].sort((a, b) => (b.lastActive ?? b.startedAt ?? 0) - (a.lastActive ?? a.startedAt ?? 0))[0]
}

/**
 * Shared locator for Hermes' canonical `"Bot Chat"` session (`default` profile).
 * Hermes stores `"Bot Chat"` with `hidden = 1`, which `/api/sessions` hides by default.
 * Uses the read-only DayDayOS plugin route first (works identically for Home and future
 * Desktop Pet clients), then falls back to `listSessions` if the plugin route is unavailable.
 */
export async function resolveExistingPrimaryBotChat(
  api: Pick<PrimaryBotChatApi, 'listSessions'>,
  profile: string = PRIMARY_BOT_PROFILE,
): Promise<SessionSummary | undefined> {
  try {
    const response = await fetch(`/api/plugins/daydayos/primary-bot-chat?profile=${encodeURIComponent(profile)}`, {
      credentials: 'include',
      cache: 'no-store',
    })
    if (response.ok) {
      const payload = await response.json() as {
        session?: {
          id?: string
          profile?: string
          title?: string
          cwd?: string | null
          startedAt?: number | null
          lastActive?: number | null
          messageCount?: number | null
          hidden?: boolean
          archived?: boolean
        } | null
      }
      if (payload.session?.id) {
        return {
          id: payload.session.id,
          profile: payload.session.profile ?? profile,
          title: payload.session.title ?? PRIMARY_BOT_CHAT_TITLE,
          preview: '',
          ...(payload.session.cwd ? { cwd: payload.session.cwd } : {}),
          ...(typeof payload.session.startedAt === 'number' ? { startedAt: payload.session.startedAt } : {}),
          ...(typeof payload.session.lastActive === 'number' ? { lastActive: payload.session.lastActive } : {}),
          ...(typeof payload.session.messageCount === 'number' ? { messageCount: payload.session.messageCount } : {}),
          ...(typeof payload.session.archived === 'boolean' ? { archived: payload.session.archived } : {}),
        }
      }
      return undefined
    }
  } catch { /* fall back to standard session listing */ }
  const sessions = await api.listSessions(profile)
  return findPrimaryBotChatSession(sessions)
}

/**
 * Attaches to the existing canonical `"Bot Chat"` if present (including `hidden = 1` rows),
 * or atomically resolves/creates it via `session.create { title: "Bot Chat" }` (Hermes
 * resolves explicit titles before insert, preventing duplicate rows when Home and Pet race).
 */
export async function ensurePrimaryBotChat(
  api: PrimaryBotChatApi,
  conversations: PrimaryBotChatController,
  options: {
    profile?: string
    knownSessionId?: string
    model?: string
    provider?: string
    reasoning?: string
    serviceTier?: string
  } = {},
): Promise<{ profile: string; sessionId: string; runtimeSessionId?: string; created: boolean }> {
  const profile = options.profile ?? PRIMARY_BOT_PROFILE
  if (options.knownSessionId) {
    await conversations.ensure(profile, options.knownSessionId)
    return { profile, sessionId: options.knownSessionId, created: false }
  }
  const existing = await resolveExistingPrimaryBotChat(api, profile).catch(() => undefined)
  if (existing) {
    await conversations.ensure(profile, existing.id)
    return { profile, sessionId: existing.id, created: false }
  }
  const cwd = (await api.getWorkspacePath(profile).catch(() => ({ cwd: '' }))).cwd || undefined
  const created = await conversations.create(profile, cwd, {
    title: PRIMARY_BOT_CHAT_TITLE,
    ...(options.model ? { model: options.model, ...(options.provider ? { provider: options.provider } : {}) } : {}),
    ...(options.reasoning ? { reasoning: options.reasoning } : {}),
    ...(options.serviceTier ? { serviceTier: options.serviceTier } : {}),
  })
  return { profile, sessionId: created.id, runtimeSessionId: created.runtimeSessionId, created: true }
}

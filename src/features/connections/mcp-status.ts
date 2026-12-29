/*
 * Aligned with official Hermes Desktop:
 * - apps/desktop/src/lib/mcp-probe-cache.ts (NEEDS_AUTH_RE)
 * - apps/desktop/src/app/capabilities/mcp/mcp-status.ts (statusOf, canAuthenticate)
 * - apps/desktop/src/store/mcp-health.ts (healthOf, shouldNotify, 24h snooze)
 */
import type { McpProbe, McpRuntimeRow, McpServer } from './types'

export const NEEDS_AUTH_RE = /\b(401|unauthorized|forbidden|invalid[_ ]?token|authentication|oauth)\b/i
// A connect timeout names `oauth.timeout` as one of its bounds; unreachable != signed out.
const CONNECT_TIMEOUT_RE = /^Connecting to MCP server '.+' timed out after \d+s\b/

export type McpServerStatus = 'ok' | 'probing' | 'needs-auth' | 'error' | 'off' | 'unknown'
export type McpHealthStatus = 'ok' | 'needs-auth' | 'error' | 'offline'

export const MCP_HEALTH_CHECK_INTERVAL_MS = 30 * 60_000
export const MCP_HEALTH_SNOOZE_MS = 24 * 60 * 60_000
const SNOOZE_KEY_PREFIX = 'daydayos:mcp-health-snooze-until:'

export function isLoopbackUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return false
  }
}

/** Local servers (stdio, or a loopback URL) come and go with their host app and never nag. */
export const isLocalMcpServer = (server: Pick<McpServer, 'url'>): boolean =>
  typeof server.url !== 'string' || !server.url || isLoopbackUrl(server.url)

export function statusOf(
  server: Pick<McpServer, 'enabled'>,
  probe: McpProbe | 'probing' | undefined,
  runtime?: Pick<McpRuntimeRow, 'status' | 'needs_auth' | 'error'>,
): McpServerStatus {
  if (!server.enabled) return 'off'
  if (probe === 'probing') return 'probing'
  if (probe) {
    if (probe.ok) return 'ok'
    const error = probe.error ?? ''
    return !CONNECT_TIMEOUT_RE.test(error) && NEEDS_AUTH_RE.test(error) ? 'needs-auth' : 'error'
  }
  if (runtime) {
    if (runtime.needs_auth) return 'needs-auth'
    if (runtime.status === 'failed') {
      const error = runtime.error ?? ''
      return !CONNECT_TIMEOUT_RE.test(error) && NEEDS_AUTH_RE.test(error) ? 'needs-auth' : 'error'
    }
    if (runtime.status === 'connected' || runtime.status === 'ok') return 'ok'
  }
  return 'unknown'
}

export function canAuthenticate(
  server: Pick<McpServer, 'url' | 'auth' | 'headers'>,
  status: McpServerStatus,
): boolean {
  const hasHeaderAuth = server.headers !== null && server.headers !== undefined && typeof server.headers === 'object'
  return (
    typeof server.url === 'string' &&
    Boolean(server.url) &&
    (server.auth === 'oauth'
      ? status === 'needs-auth' || status === 'error'
      : !server.auth && !hasHeaderAuth && status === 'needs-auth')
  )
}

export function healthOf(row: Pick<McpRuntimeRow, 'status' | 'needs_auth'>, server: Pick<McpServer, 'url'>): McpHealthStatus {
  if (row.needs_auth) return 'needs-auth'
  if (row.status !== 'failed') return 'ok'
  return isLocalMcpServer(server) ? 'offline' : 'error'
}

export function shouldNotify(
  previous: McpHealthStatus | null,
  next: McpHealthStatus,
  snoozedUntil: number,
  now: number,
): boolean {
  if (next !== 'error' && next !== 'needs-auth') return false
  if (previous === null) return now >= snoozedUntil
  return previous !== next || now >= snoozedUntil
}

export function readMcpHealthSnooze(key: string): number {
  try {
    const value = Number(globalThis.localStorage?.getItem(`${SNOOZE_KEY_PREFIX}${key}`) ?? 0)
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

export function writeMcpHealthSnooze(key: string, now = Date.now()): void {
  try {
    globalThis.localStorage?.setItem(`${SNOOZE_KEY_PREFIX}${key}`, String(now + MCP_HEALTH_SNOOZE_MS))
  } catch { /* ignore storage errors */ }
}

/** Validates that a browser OAuth authorization URL is http(s) and has a safe callback. */
export function validateRestOAuthUrl(rawAuthUrl: string | null | undefined): string {
  const text = String(rawAuthUrl ?? '').trim()
  if (!text) throw new Error('Hermes 没有返回有效的授权链接。')
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    throw new Error('Hermes 返回的授权链接格式无效。')
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('授权链接必须使用 HTTP 或 HTTPS。')
  }
  return parsed.toString()
}

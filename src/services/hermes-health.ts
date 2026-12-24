export type HermesConnectionPhase =
  | 'connecting'
  | 'connected'
  | 'restarting'
  | 'auth_required'
  | 'plugin_missing'
  | 'error'

export type HermesHealthInfo = {
  ok: boolean
  version?: string
  displayVersion?: string
  commit?: string
  authRequired?: boolean
}

export type HermesHealthProbe =
  | { status: 'ok'; info: HermesHealthInfo }
  | { status: 'unreachable'; reason: string }
  | { status: 'unavailable' }

/**
 * Probes Hermes's public `/api/health` endpoint (no session cookie required).
 * Returns `unavailable` for 404/non-JSON/relative-URL test environments so older
 * backends and unmocked unit tests can fall through gracefully.
 */
export async function probeHermesHealth(signal?: AbortSignal): Promise<HermesHealthProbe> {
  let response: Response
  try {
    response = await fetch('/api/health', { method: 'GET', credentials: 'include', signal, cache: 'no-store' })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    if (cause instanceof TypeError && /parse URL|Invalid URL/i.test(cause.message)) {
      return { status: 'unavailable' }
    }
    return { status: 'unreachable', reason: '无法连接 Hermes 后端，服务可能正在重启或未启动。' }
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return { status: 'unreachable', reason: `Hermes 后端暂时不可用（HTTP ${response.status}），可能正在重启。` }
  }
  if (response.status === 404 || response.status === 405) {
    return { status: 'unavailable' }
  }
  if (!response.ok) {
    return { status: 'unreachable', reason: `Hermes 健康检查失败（HTTP ${response.status}）。` }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { status: 'unavailable' }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 'unavailable' }
  }
  const data = payload as Record<string, unknown>
  if (data.ok === false) {
    return { status: 'unreachable', reason: 'Hermes 后端尚未就绪，正在等待恢复。' }
  }
  if (data.ok !== true) {
    return { status: 'unavailable' }
  }
  return {
    status: 'ok',
    info: {
      ok: true,
      version: typeof data.version === 'string' ? data.version : undefined,
      displayVersion: typeof data.displayVersion === 'string' ? data.displayVersion : undefined,
      commit: typeof data.commit === 'string' ? data.commit : undefined,
      authRequired: typeof data.auth_required === 'boolean' ? data.auth_required : undefined,
    },
  }
}

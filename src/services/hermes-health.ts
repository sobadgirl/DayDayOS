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

export function connectionTimeout(signal?: AbortSignal): AbortSignal | undefined {
  if (!AbortSignal.timeout || !AbortSignal.any) return signal
  const timeout = AbortSignal.timeout(12_000)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/**
 * Probes Hermes's public `/api/health` endpoint (no session cookie required).
 * Returns `unavailable` for 404/non-JSON/relative-URL test environments so older
 * backends and unmocked unit tests can fall through gracefully.
 */
export async function probeHermesHealth(signal?: AbortSignal): Promise<HermesHealthProbe> {
  let response: Response
  try {
    response = await fetch('/api/health', { method: 'GET', credentials: 'include', signal: connectionTimeout(signal), cache: 'no-store' })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    if (cause instanceof TypeError && /parse URL|Invalid URL/i.test(cause.message)) {
      return { status: 'unavailable' }
    }
    return { status: 'unreachable', reason: '暂时连不上工作台，请重新连接。' }
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return { status: 'unreachable', reason: '工作台暂时不可用，请稍后重试。' }
  }
  if (response.status === 404 || response.status === 405) {
    return { status: 'unavailable' }
  }
  if (!response.ok) {
    return { status: 'unreachable', reason: '无法确认工作台状态，请重新连接。' }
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
    return { status: 'unreachable', reason: '工作台尚未就绪，请稍后重试。' }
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

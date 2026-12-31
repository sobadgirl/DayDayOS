import { HermesAuthError } from './auth'
import { connectionTimeout } from './hermes-health'

export type PluginHealth = { ok: boolean; plugin: string; version?: string }

export class PluginMissingError extends Error {
  constructor(message = '暂时无法打开工作台，请重新连接。') {
    super(message)
    this.name = 'PluginMissingError'
  }
}

export class PluginTransientError extends Error {
  constructor(message = '暂时连不上工作台，请稍后重试。', readonly status?: number) {
    super(message)
    this.name = 'PluginTransientError'
  }
}

export async function checkPluginHealth(signal?: AbortSignal): Promise<PluginHealth> {
  let response: Response
  try {
    response = await fetch('/api/plugins/daydayos/health', { method: 'GET', credentials: 'include', signal: connectionTimeout(signal), cache: 'no-store' })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    throw new PluginTransientError()
  }
  if (response.status === 401 || response.status === 403) {
    throw new HermesAuthError('请先登录工作台。', response.status)
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new PluginTransientError('工作台暂时不可用，请稍后重试。', response.status)
  }
  if (!response.ok) throw new PluginMissingError()
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new PluginMissingError()
  }
  const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : null
  if (!data || data.ok !== true || data.plugin !== 'daydayos') {
    throw new PluginMissingError()
  }
  return { ok: true, plugin: 'daydayos', version: typeof data.version === 'string' ? data.version : undefined }
}

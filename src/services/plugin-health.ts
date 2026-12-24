import { HermesAuthError } from './auth'

export type PluginHealth = { ok: boolean; plugin: string; version?: string }

export class PluginMissingError extends Error {
  constructor(message = '未检测到 DayDayOS 后端插件（/api/plugins/daydayos/health）。请先安装并启用 daydayos 插件后重启 Hermes gateway。') {
    super(message)
    this.name = 'PluginMissingError'
  }
}

export class PluginTransientError extends Error {
  constructor(message = '无法访问 DayDayOS 插件健康接口，Hermes 可能正在重启。', readonly status?: number) {
    super(message)
    this.name = 'PluginTransientError'
  }
}

export async function checkPluginHealth(signal?: AbortSignal): Promise<PluginHealth> {
  let response: Response
  try {
    response = await fetch('/api/plugins/daydayos/health', { method: 'GET', credentials: 'include', signal, cache: 'no-store' })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    throw new PluginTransientError()
  }
  if (response.status === 401 || response.status === 403) {
    throw new HermesAuthError('当前 Hermes 后端需要 Webapp 认证，请先完成认证。', response.status)
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new PluginTransientError(`Hermes 后端暂时不可用（HTTP ${response.status}），可能正在重启。`, response.status)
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

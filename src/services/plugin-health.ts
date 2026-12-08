export type PluginHealth = { ok: boolean; plugin: string; version?: string }

export class PluginMissingError extends Error {
  constructor(message = '未检测到 DayDayOS 后端插件（/api/plugins/daydayos/health）。请先安装并启用 daydayos 插件后再重新连接。') {
    super(message)
    this.name = 'PluginMissingError'
  }
}

export async function checkPluginHealth(signal?: AbortSignal): Promise<PluginHealth> {
  let response: Response
  try {
    response = await fetch('/api/plugins/daydayos/health', { method: 'GET', credentials: 'include', signal })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    throw new PluginMissingError()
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

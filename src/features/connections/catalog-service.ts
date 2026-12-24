import { nativeHttp } from '../../services/native-http'
import type { McpCatalogEntry, McpCatalogResponse, McpServer } from './types'

const isHttpStatus = (error: unknown, status: number) =>
  typeof error === 'object' && error !== null && 'status' in error && (error as { status?: unknown }).status === status

const POLL_INTERVAL = 1500
const INSTALL_TIMEOUT = 10 * 60_000
export class McpCatalogInstallError extends Error {
  constructor(message: string, public readonly uncertain: boolean) { super(message); this.name = 'McpCatalogInstallError' }
}
const invalid = () => new Error('Hermes 返回的连接器目录格式无效，请刷新重试。')
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string')
function isEntry(value: unknown): value is McpCatalogEntry {
  if (!record(value)) return false
  return ['name', 'description', 'source', 'transport', 'auth_type', 'post_install'].every(key => typeof value[key] === 'string')
    && Boolean(value.name) && ['installed', 'enabled', 'needs_install'].every(key => typeof value[key] === 'boolean')
    && strings(value.args) && strings(value.bootstrap)
    && ['command', 'url', 'install_url', 'install_ref'].every(key => value[key] === null || typeof value[key] === 'string')
    && (value.default_enabled === null || strings(value.default_enabled))
    && Array.isArray(value.required_env) && value.required_env.every(field => record(field)
      && typeof field.name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(field.name)
      && typeof field.prompt === 'string' && typeof field.required === 'boolean')
}
function aborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('已停止等待安装结果。', 'AbortError')
}
function delay(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    aborted(signal)
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('已停止等待安装结果。', 'AbortError')) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, POLL_INTERVAL)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function list(profile: string, signal?: AbortSignal): Promise<McpCatalogResponse> {
  let result: unknown
  try {
    result = await nativeHttp<unknown>('/api/mcp/catalog', profile, { sensitive: true, signal })
  } catch (error) {
    if (isHttpStatus(error, 410)) {
      throw new McpCatalogInstallError('Hermes v1.0 已移除内置 MCP 目录，请在“已安装”中添加自定义 MCP。', false)
    }
    throw error
  }
  aborted(signal)
  if (!record(result) || !Array.isArray(result.entries) || !result.entries.every(isEntry)
    || !Array.isArray(result.diagnostics) || !result.diagnostics.every(item => record(item)
      && ['name', 'kind', 'message'].every(key => typeof item[key] === 'string'))) throw invalid()
  return result as McpCatalogResponse
}

/** Uses the same native installation and background-action protocol as Desktop.
 * Aborting only stops this client's observation; it does not cancel installation.
 * A failed POST may already have written native credentials: never auto-retry it.
 */
async function install(profile: string, entry: McpCatalogEntry, env: Record<string, string>, signal?: AbortSignal, onBackground?: (action: string) => void): Promise<void> {
  aborted(signal)
  const [catalog, configured] = await Promise.all([
    list(profile, signal),
    nativeHttp<{ servers: McpServer[] }>('/api/mcp/servers', profile, { sensitive: true, signal }),
  ])
  aborted(signal)
  const current = catalog.entries.find(item => item.name === entry.name)
  if (!current) throw new Error('此连接器已不在 Hermes 目录中，请刷新后重试。')
  if (!configured || !Array.isArray(configured.servers) || configured.servers.some(server => !server || typeof server.name !== 'string')) throw invalid()
  if (current.installed || configured.servers.some(server => server.name === current.name)) throw new Error('此 MCP 已有配置，请刷新后在“已安装”中管理，避免覆盖现有设置。')
  const allowed = new Set(current.required_env.map(field => field.name))
  if (Object.keys(env).some(key => !allowed.has(key) || typeof env[key] !== 'string')) throw new Error('配置字段已变化，请重新打开连接器填写。')
  if (current.required_env.some(field => field.required && !env[field.name]?.trim())) throw new Error('请填写所有必填配置。')
  const values = Object.fromEntries(Object.entries(env).filter(([, value]) => value.trim()))
  aborted(signal)
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  let timedOut = false
  let confirmedFailure = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, INSTALL_TIMEOUT)
  const verifyInstalled = async () => {
    // Native action names are shared across profiles. Exit code alone cannot establish
    // that this BOT received the configuration; reconcile both native projections.
    const [updated, inventory] = await Promise.all([
      list(profile, controller.signal),
      nativeHttp<{ servers: McpServer[] }>('/api/mcp/servers', profile, { sensitive: true, signal: controller.signal }),
    ])
    aborted(controller.signal)
    if (!updated.entries.some(item => item.name === current.name && item.installed)
      || !Array.isArray(inventory?.servers) || !inventory.servers.some(server => server?.name === current.name)) {
      throw new Error('尚未在当前 BOT 中确认安装配置。')
    }
  }
  try {
    const result = await nativeHttp<{ ok: boolean; background?: boolean; action?: string }>('/api/mcp/catalog/install', profile, {
      method: 'POST', body: { name: current.name, env: values, enable: true }, sensitive: true, signal: controller.signal,
    })
    aborted(controller.signal)
    if (!result || result.ok !== true || typeof result.background !== 'boolean') throw new Error('Hermes 未确认安装结果，请先刷新目录和 MCP 配置。')
    if (!result.background) { await verifyInstalled(); return }
    if (!result.action || typeof result.action !== 'string') throw new Error('Hermes 未返回后台安装任务，请先刷新目录和 MCP 配置。')
    onBackground?.(result.action)
    for (;;) {
      aborted(controller.signal)
      const status = await nativeHttp<{ running: boolean; exit_code: number | null }>(`/api/actions/${encodeURIComponent(result.action)}/status?lines=1`, profile, { sensitive: true, signal: controller.signal })
      aborted(controller.signal)
      if (!status || typeof status.running !== 'boolean') throw new Error('暂时无法确认后台安装状态，请刷新目录核对配置后重试。')
      if (!status.running) {
        if (status.exit_code !== 0) {
          confirmedFailure = typeof status.exit_code === 'number'
          throw new Error('Hermes 后台安装未成功。请检查 Hermes 的安装日志，并刷新目录核对配置。')
        }
        await verifyInstalled()
        return
      }
      await delay(controller.signal)
    }
  } catch (error) {
    if (isHttpStatus(error, 410)) {
      throw new McpCatalogInstallError('Hermes v1.0 已移除内置 MCP 目录，请在“已安装”中添加自定义 MCP。', false)
    }
    if (timedOut) throw new McpCatalogInstallError('等待安装超时，Hermes 可能仍在安装。请稍后刷新目录核对结果，不要重复添加。', true)
    // DOMException can come from another realm and need not be instanceof Error.
    aborted(controller.signal)
    throw new McpCatalogInstallError(`${error instanceof Error ? error.message : '安装结果暂时无法确认。'} 安装可能已写入部分配置，请先刷新核对结果，不要直接重复添加。`, !confirmedFailure)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

export const mcpCatalogService = { list, install }

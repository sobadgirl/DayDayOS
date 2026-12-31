import type { NativeModelRequest } from '../chat-composer/model-service'

export type SetupOptions = { request: NativeModelRequest; origin: string; profile?: string; isCurrent: () => boolean; onVerify?: () => void }

export class ProviderSetupError extends Error {
  constructor(message: string, readonly action: 'help' | 'retry' | 'reconnect' | 'choose' = 'retry') {
    super(message)
    this.name = 'ProviderSetupError'
  }
}

export type Row = Record<string, unknown>
export const record = (value: unknown): Row | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Row : undefined
export const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
export const aborted = () => new DOMException('已取消设置。', 'AbortError')
export const invalid = () => new ProviderSetupError('暂时无法读取 AI 服务设置，请重新检查。')
export const denied = () => new ProviderSetupError('当前账号无法管理这台电脑的模型服务。', 'help')
export const loopback = (host: string) => /^(?:127\.0\.0\.1|localhost|\[::1\])$/.test(host)
// On the HTTP endpoints "current" aliases the launch profile, even if an
// actual profile of that name exists. Never risk writing to the wrong one.
export const validProfile = (id: string) => typeof id === 'string' && id !== 'current' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)

function localTarget(origin: string) {
  try {
    const url = new URL(origin)
    if (loopback(url.hostname) && /^https?:$/.test(url.protocol) && url.pathname === '/' &&
      !url.username && !url.password && !url.search && !url.hash) return url.origin
  } catch { /* Report only the local setup boundary. */ }
  throw new ProviderSetupError('请在工作台所在的电脑上设置 AI 服务。', 'help')
}

function failed(status?: unknown) {
  if (status === 401) return new ProviderSetupError('登录已过期，请重新连接工作台。', 'reconnect')
  if (status === 403) return denied()
  if (status === 409) return new ProviderSetupError('工作台连接已变化，请重新连接。', 'reconnect')
  if (status === 404 || status === 405) return new ProviderSetupError('当前版本暂时无法完成这项设置。', 'help')
  return new ProviderSetupError('暂时无法确认设置结果，请重新检查。')
}

/** One local connection and one gateway identity per setup attempt. Gateway requests cannot
 * be withdrawn after dispatch. Always discard late results, including on an identity change. */
export function nativeSetup(options: SetupOptions, signal: AbortSignal) {
  const profile = options.profile === undefined ? 'default' : options.profile
  const guard = () => {
    if (signal.aborted || !options.isCurrent()) throw aborted()
    if (!validProfile(profile)) throw invalid()
    return localTarget(options.origin)
  }

  async function invoke<T>(work: (stop: AbortSignal) => Promise<T>, timeout = 35_000): Promise<T> {
    guard()
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(cancel, timeout)
    try {
      const result = await Promise.race([
        new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(failed()), { once: true })),
        work(controller.signal),
      ])
      guard()
      return result
    } catch (error) {
      guard()
      if (error instanceof ProviderSetupError) throw error
      const failure = record(error)
      const reason = record(failure?.data)?.reason
      if (reason === 'permission_denied' || reason === 'profile_mismatch') throw denied()
      throw failed(failure?.status ?? failure?.code)
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }

  async function rpc(method: string, params: Row = {}, timeout?: number) {
    // runtime.describe is connection-scoped and rejects all parameters.
    const args = method === 'runtime.describe' ? {} : { ...params, profile }
    // A brand-new gateway may still be loading its provider catalog. Extend
    // only these reads. A timeout must never replay a write or the greeting.
    const catalogRead = method === 'profiles.list' || method === 'model.options'
    const data = await invoke(() => options.request(method, args), timeout ?? (catalogRead ? 120_000 : undefined))
    const row = record(data)
    if (!row) throw invalid()
    return row
  }

  async function http(path: string, method = 'GET', body?: Row, timeout?: number) {
    const target = guard()
    const url = new URL(path, target)
    // Import runs in the launch plugin. Both named profiles are checked
    // together there, never via a secondary plugin host.
    const importing = path === '/api/plugins/daydayos/providers/import-options' || path === '/api/plugins/daydayos/providers/import'
    if (!importing) url.searchParams.set('profile', profile)
    return invoke(async stop => {
      // Never send credentials to an absolute URL or to a newly selected backend.
      const response = await fetch(url.pathname + url.search, {
        method, mode: 'same-origin', credentials: 'include', cache: 'no-store', redirect: 'error', signal: stop,
        headers: { 'x-daydayos-target': target, ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      })
      if (importing && (response.status === 404 || response.status === 405)) {
        throw new ProviderSetupError('请先更新这台电脑上的 DayDayOS 插件，再导入 AI 服务。', 'help')
      }
      if (importing && response.status === 412) throw new ProviderSetupError('助手的设置已变化，请重新选择要导入的服务。', 'choose')
      if (!response.ok) throw failed(response.status)
      const row = record(await response.json())
      if (!row) throw invalid()
      return row
    }, timeout)
  }

  async function delay(ms: number) {
    guard()
    await new Promise<void>((resolve, reject) => {
      const cancel = () => { clearTimeout(timer); reject(aborted()) }
      const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve() }, ms)
      signal.addEventListener('abort', cancel, { once: true })
    })
    guard()
  }

  // An abort can happen while a request is already running on Hermes. Only
  // release resources on the same connection, even during a stop.
  function release(method: 'prompt.cancel' | 'session.detach', params: Row) {
    if (!options.isCurrent()) return
    const cleanup = nativeSetup(options, new AbortController().signal)
    void cleanup.rpc(method, params, 3_000).catch(() => {})
  }

  return { profile, rpc, http, guard, delay, signal, release }
}
export type NativeSetup = ReturnType<typeof nativeSetup>

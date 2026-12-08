export class NativeHttpError extends Error {
  constructor(message: string, public readonly status: number, public readonly detail?: unknown) { super(message); this.name = 'NativeHttpError' }
}
/** Same-origin WebApp API shared by the official Desktop renderer. No browser business storage. */
export async function nativeHttp<T>(path: string, profile: string, options: { method?: string; body?: unknown; signal?: AbortSignal; sensitive?: boolean } = {}): Promise<T> {
  if (!profile.trim()) throw new Error('请选择明确的 BOT。')
  const url = new URL(path, window.location.origin)
  url.searchParams.set('profile', profile)
  let response: Response
  try {
    response = await fetch(`${url.pathname}${url.search}`, { method: options.method ?? 'GET', credentials: 'include', signal: options.signal, ...(options.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) }) })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    throw new NativeHttpError('无法连接 Hermes，请检查连接后重试。', 0)
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('Hermes 登录已失效或没有权限，请重新连接。')
    // Credential-bearing endpoints can echo rejected inputs. Never surface their response body.
    if (options.sensitive) throw new Error(`操作未完成（HTTP ${response.status}）。请检查配置后重试，凭据不会回显。`)
    let detail: unknown
    try { detail = (await response.json() as { detail?: unknown }).detail } catch { /* retain status */ }
    throw new NativeHttpError(typeof detail === 'string' ? detail : `操作未完成（HTTP ${response.status}），请重试。`, response.status, detail)
  }
  if (response.status === 204) return undefined as T
  try { return await response.json() as T } catch { throw new NativeHttpError('Hermes 返回的数据格式无效，请刷新重试。', response.status) }
}

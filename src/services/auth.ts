import { desktopBridge } from './desktop'
import { connectionTimeout, type HermesHealthInfo } from './hermes-health'

export const DEFAULT_HERMES_API_ORIGIN = 'http://127.0.0.1:9120'
const HERMES_ORIGIN_STORAGE_KEY = 'daydayos.hermesOrigin'
const HERMES_TARGET_COOKIE = 'daydayos_target'

export type HermesAuthProvider = {
  name: string
  displayName: string
  supportsPassword: boolean
}

export type HermesIdentity = {
  userId: string
  displayName: string
  email?: string
  provider: string
}

export class HermesAuthError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'HermesAuthError'
  }
}

/** IPC、命令行和 cookie 验证的原始错误不得进入界面。 */
export class LocalHermesAuthError extends Error {
  constructor() {
    super('暂时无法连接本机 Hermes。')
    this.name = 'LocalHermesAuthError'
  }
}

export function describeAuthFailure(status: number | undefined, rawMessage: string | undefined, fallback: string): string {
  const detail = (rawMessage ?? '').trim()
  const lower = detail.toLowerCase()
  if (lower.includes('gateway_not_ready') || status === 503) {
    return '工作台暂时无法连接，请稍后重试。'
  }
  if (status === 401 || lower.includes('invalid credential') || lower.includes('invalid username') || lower.includes('wrong password')) {
    return '用户名或密码不正确，请重新输入。'
  }
  if (status === 403) {
    return '当前账号没有访问这个工作台的权限。'
  }
  if (status === 429) {
    return '尝试过于频繁，请稍后再试。'
  }
  if (status === 502 || status === 504) {
    return '暂时连不上工作台，请稍后重试。'
  }
  if (status === 404) {
    return '没有找到工作台，请核对地址后重试。'
  }
  return fallback
}

async function readError(response: Response, fallback: string): Promise<string> {
  let raw = ''
  try {
    const payload = await response.json() as { detail?: string; error?: string; message?: string; state?: string }
    raw = payload.detail || payload.error || payload.message || ''
    if (raw === 'gateway_not_ready' && payload.state === 'starting') {
      return '工作台正在启动，请稍后重试。'
    }
  } catch {
    try { raw = (await response.text()).slice(0, 120) } catch { raw = '' }
  }
  return describeAuthFailure(response.status, raw, fallback)
}

export function normalizeHermesApiOrigin(input: string): string {
  const text = input.trim()
  if (!text) throw new HermesAuthError('请填写 http:// 或 https:// 开头的 Hermes 地址。')
  const withScheme = /^[a-z]+:\/\//i.test(text)
    ? text
    : /^(localhost|127\.0\.0\.1|\[::1\]|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(text)
      ? `http://${text}`
      : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new HermesAuthError('请填写 http:// 或 https:// 开头的 Hermes 地址。')
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new HermesAuthError('请填写 http:// 或 https:// 开头的 Hermes 地址。')
  }
  return url.href.replace(/\/$/, '')
}

function syncHermesTargetCookie(origin: string): void {
  if (typeof document === 'undefined') return
  if (origin === DEFAULT_HERMES_API_ORIGIN) {
    document.cookie = `${HERMES_TARGET_COOKIE}=; path=/; max-age=0; SameSite=Lax`
    return
  }
  document.cookie = `${HERMES_TARGET_COOKIE}=${encodeURIComponent(origin)}; path=/; SameSite=Lax`
}

export function getSavedHermesApiOrigin(): string {
  if (typeof window === 'undefined') return DEFAULT_HERMES_API_ORIGIN
  try {
    const raw = window.localStorage.getItem(HERMES_ORIGIN_STORAGE_KEY)
    return raw ? normalizeHermesApiOrigin(raw) : DEFAULT_HERMES_API_ORIGIN
  } catch {
    return DEFAULT_HERMES_API_ORIGIN
  }
}

export function saveHermesApiOrigin(origin: string): string {
  const normalized = normalizeHermesApiOrigin(origin)
  if (typeof window !== 'undefined') {
    try {
      if (normalized === DEFAULT_HERMES_API_ORIGIN) window.localStorage.removeItem(HERMES_ORIGIN_STORAGE_KEY)
      else window.localStorage.setItem(HERMES_ORIGIN_STORAGE_KEY, normalized)
    } catch { /* ignore storage quota/privacy restrictions */ }
  }
  syncHermesTargetCookie(normalized)
  return normalized
}

export function syncSavedHermesApiOrigin(): string {
  const saved = getSavedHermesApiOrigin()
  syncHermesTargetCookie(saved)
  return saved
}

export async function connectHermesApi(input: string): Promise<string> {
  const normalized = normalizeHermesApiOrigin(input)
  const bridge = desktopBridge()
  if (bridge?.connectApi) {
    const result = await bridge.connectApi(normalized)
    if (result?.error) throw new HermesAuthError(result.error)
    return saveHermesApiOrigin(result?.url ?? normalized)
  }
  const response = await fetch('/__hermes/target', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: normalized })
  })
  if (response.status === 404) {
    if (normalized !== DEFAULT_HERMES_API_ORIGIN && normalized !== window.location.origin) {
      throw new HermesAuthError('请在 DayDayOS 桌面版中切换工作台。', 404)
    }
    return saveHermesApiOrigin(normalized)
  }
  if (!response.ok) {
    throw new HermesAuthError(await readError(response, '连接失败，请核对工作台地址后重试。'), response.status)
  }
  return saveHermesApiOrigin(normalized)
}

export async function listAuthProviders(signal?: AbortSignal): Promise<HermesAuthProvider[]> {
  const response = await fetch('/api/auth/providers', {
    credentials: 'include', cache: 'no-store', signal: connectionTimeout(signal),
  })
  if (!response.ok) throw new HermesAuthError('暂时无法读取登录方式。', response.status)
  const payload = await response.json()
  if (!Array.isArray(payload?.providers)) throw new HermesAuthError('登录信息不完整。')
  return payload.providers.map((provider: Record<string, unknown>) => {
    if (typeof provider?.name !== 'string' || !provider.name.trim() || typeof provider.supports_password !== 'boolean') {
      throw new HermesAuthError('登录信息不完整。')
    }
    return {
      name: provider.name,
      displayName: typeof provider.display_name === 'string' && provider.display_name.trim() || provider.name,
      supportsPassword: provider.supports_password,
    }
  })
}

/** 只有服务明确提供的登录方式才可用。多个账号来源时，优先选择 Hermes 内置账号。 */
export function preferredLogin(providers: HermesAuthProvider[]): HermesAuthProvider | undefined {
  const passwords = providers.filter(item => item.supportsPassword)
  return passwords.find(item => item.name === 'basic')
    ?? (passwords.length === 1 ? passwords[0] : undefined)
    ?? (providers.length === 1 ? providers[0] : undefined)
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin)
    return /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(url.hostname)
  } catch {
    return false
  }
}

export async function resolveActiveHermesOrigin(signal?: AbortSignal): Promise<string> {
  const bridge = desktopBridge()
  if (!bridge && typeof window !== 'undefined') {
    if (window.location.pathname.startsWith('/dashboard-plugins/daydayos/app/')) return window.location.origin
    // The development/preview proxy can be started against a different port or a remote host.
    try {
      const response = await fetch('/__hermes/target', { cache: 'no-store', signal: connectionTimeout(signal) })
      const target = response.ok && (await response.json())?.url
      if (typeof target === 'string') return normalizeHermesApiOrigin(target)
    } catch { signal?.throwIfAborted() }
    if (!isLoopbackOrigin(window.location.origin)) return window.location.origin
  }
  if (bridge?.getApiOrigin) {
    try {
      const origin = await bridge.getApiOrigin()
      if (origin) return normalizeHermesApiOrigin(origin)
    } catch { /* 已保存的地址仅用于显示，不足以证明当前目标是本机。 */ }
  }
  return bridge?.authenticateLocal ? '' : getSavedHermesApiOrigin()
}

async function readIdentity(response: Response): Promise<HermesIdentity> {
  try {
    const payload = await response.json() as Record<string, unknown>
    const { user_id: userId, provider } = payload
    if (typeof userId !== 'string' || !userId.trim() || typeof provider !== 'string' || !provider.trim()) {
      throw new Error()
    }
    const displayName = typeof payload.display_name === 'string' && payload.display_name ? payload.display_name : userId
    return {
      userId,
      displayName,
      email: typeof payload.email === 'string' && payload.email ? payload.email : undefined,
      provider,
    }
  } catch {
    throw new HermesAuthError('暂时无法确认登录状态。')
  }
}

type SessionCheck = {
  origin?: string
  health?: HermesHealthInfo
  signal?: AbortSignal
  onIdentity?: (identity: HermesIdentity) => void
}

export function canAuthenticateLocal({ health, origin }: SessionCheck): boolean {
  return health?.ok === true && health.authRequired === false && Boolean(origin && isLoopbackOrigin(origin) && desktopBridge()?.authenticateLocal)
}

export async function currentHermesUser(options: SessionCheck = {}): Promise<boolean> {
  const { signal, onIdentity } = options
  const request = () => fetch('/api/auth/me', { credentials: 'include', cache: 'no-store', signal: connectionTimeout(signal) })
  signal?.throwIfAborted()
  const response = await request()
  signal?.throwIfAborted()
  if (response.ok) {
    const identity = await readIdentity(response)
    signal?.throwIfAborted()
    onIdentity?.(identity)
    return true
  }
  if (response.status === 401 && canAuthenticateLocal(options)) {
    try {
      const result = await desktopBridge()?.authenticateLocal?.()
      signal?.throwIfAborted()
      if (result?.native === false) return false
      if (!result?.native || result.ok !== true) throw new LocalHermesAuthError()
      // 主进程只报告交换结果。必须由当前渲染窗口确认它拿到了本机身份。
      const verified = await request()
      if (!verified.ok) throw new LocalHermesAuthError()
      const identity = await readIdentity(verified)
      signal?.throwIfAborted()
      if (identity.provider !== 'loopback') throw new LocalHermesAuthError()
      onIdentity?.(identity)
      return true
    } catch {
      signal?.throwIfAborted()
      throw new LocalHermesAuthError()
    }
  }
  if (response.status === 401) return false
  if (response.status === 403) throw new HermesAuthError('当前账号没有访问权限。', 403)
  throw new HermesAuthError(await readError(response, '无法确认 Hermes 登录状态'), response.status)
}

export async function passwordLogin(provider: string, username: string, password: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch('/auth/password-login', {
    method: 'POST',
    credentials: 'include',
    signal: connectionTimeout(signal),
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, username, password, next: '/' })
  })
  if (!response.ok) throw new HermesAuthError(await readError(response, 'Hermes 登录失败'), response.status)
  const payload = await response.json() as { ok?: boolean }
  if (!payload.ok) throw new HermesAuthError('Hermes 登录没有完成')
}

export async function logoutHermes(): Promise<void> {
  const response = await fetch('/auth/logout', { method: 'POST', credentials: 'include' })
  if (!response.ok) throw new HermesAuthError(await readError(response, 'Hermes 退出登录失败'), response.status)
}

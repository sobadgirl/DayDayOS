import { desktopBridge } from './desktop'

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

type ProviderPayload = {
  name?: string
  display_name?: string
  supports_password?: boolean
}

export class HermesAuthError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'HermesAuthError'
  }
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const payload = await response.json() as { detail?: string; error?: string }
    return payload.detail || payload.error || fallback
  } catch {
    return fallback
  }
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
      throw new HermesAuthError('当前网页环境不支持动态切换远程 Hermes 地址，请使用桌面端或通过代理配置。', 404)
    }
    return saveHermesApiOrigin(normalized)
  }
  if (!response.ok) {
    throw new HermesAuthError(await readError(response, '无法连接这个 Hermes 地址，请确认地址正确且服务已启动。'), response.status)
  }
  return saveHermesApiOrigin(normalized)
}

export async function listAuthProviders(): Promise<HermesAuthProvider[]> {
  const response = await fetch('/api/auth/providers', { credentials: 'include' })
  if (!response.ok) throw new HermesAuthError(await readError(response, '无法读取 Hermes 登录方式'), response.status)
  const payload = await response.json() as { providers?: ProviderPayload[] }
  return (payload.providers ?? []).flatMap(provider => provider.name ? [{
    name: provider.name,
    displayName: provider.display_name || provider.name,
    supportsPassword: Boolean(provider.supports_password)
  }] : [])
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin)
    return /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(url.hostname)
  } catch {
    return false
  }
}

export async function resolveActiveHermesOrigin(): Promise<string> {
  const bridge = desktopBridge()
  if (bridge?.getApiOrigin) {
    try {
      const origin = await bridge.getApiOrigin()
      if (origin) return normalizeHermesApiOrigin(origin)
    } catch { /* fall through to saved origin */ }
  }
  return getSavedHermesApiOrigin()
}

export async function currentHermesIdentity(): Promise<HermesIdentity | null> {
  const response = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' })
  if (response.ok) {
    try {
      const payload = await response.json() as Record<string, unknown>
      const userId = typeof payload.user_id === 'string' ? payload.user_id : 'user'
      const provider = typeof payload.provider === 'string' ? payload.provider : ''
      const displayName = typeof payload.display_name === 'string' && payload.display_name ? payload.display_name : userId
      return {
        userId,
        displayName,
        email: typeof payload.email === 'string' && payload.email ? payload.email : undefined,
        provider,
      }
    } catch {
      return { userId: 'user', displayName: '已认证用户', provider: '' }
    }
  }
  if (response.status === 401 || response.status === 403) return null
  throw new HermesAuthError(await readError(response, '无法确认 Hermes 认证状态'), response.status)
}

export async function currentHermesUser(): Promise<boolean> {
  const response = await fetch('/api/auth/me', { credentials: 'include' })
  if (response.ok) return true
  if (response.status === 401 || response.status === 403) return false
  throw new HermesAuthError(await readError(response, '无法确认 Hermes 登录状态'), response.status)
}

export async function passwordLogin(provider: string, username: string, password: string): Promise<void> {
  const response = await fetch('/auth/password-login', {
    method: 'POST',
    credentials: 'include',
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

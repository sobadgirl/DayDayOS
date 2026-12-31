import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectHermesApi, currentHermesUser, HermesAuthError, listAuthProviders, LocalHermesAuthError, logoutHermes, normalizeHermesApiOrigin, passwordLogin, resolveActiveHermesOrigin } from '../src/services/auth'

afterEach(() => vi.unstubAllGlobals())

describe('native Hermes authentication', () => {
  it('区分服务未配置登录方式与读取异常，不把损坏的密码配置当作外部授权', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ providers: [] }))
      .mockResolvedValueOnce(Response.json({ providers: [{ name: 'basic', supports_password: 'false' }] }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response(null, { status: 503 })))
    await expect(listAuthProviders()).resolves.toEqual([])
    await expect(listAuthProviders()).rejects.toBeInstanceOf(HermesAuthError)
    await expect(listAuthProviders()).rejects.toBeInstanceOf(HermesAuthError)
    await expect(listAuthProviders()).rejects.toMatchObject({ status: 503 })
  })

  it('不把 HTML 或缺少用户身份的成功响应当作已登录', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html>')).mockResolvedValueOnce(Response.json({})))
    await expect(currentHermesUser()).rejects.toBeInstanceOf(HermesAuthError)
    await expect(currentHermesUser()).rejects.toBeInstanceOf(HermesAuthError)
  })

  it('原生插件页面以自己的地址为准，不把远程网页误认成本机', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://work.example.org', pathname: '/dashboard-plugins/daydayos/app/' } })
    await expect(resolveActiveHermesOrigin()).resolves.toBe('https://work.example.org')
  })

  it('surfaces unsuccessful logout instead of pretending the cookie was cleared', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ detail: 'Session could not be cleared' }, { status: 500 })))
    await expect(logoutHermes()).rejects.toMatchObject({ name: 'HermesAuthError', message: 'Session could not be cleared（HTTP 500）', status: 500 })
  })

  it('accepts an empty successful logout response', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    await logoutHermes()
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/auth/logout', { method: 'POST', credentials: 'include' })
  })

  it('distinguishes an unauthenticated session from a failed auth service', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(new Response(null, { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    expect(await currentHermesUser()).toBe(false)
    await expect(currentHermesUser()).rejects.toBeInstanceOf(HermesAuthError)
  })

  it('requires native login success before declaring the user signed in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false })))
    await expect(passwordLogin('local', 'fixture-user', 'fixture-password')).rejects.toThrow('没有完成')
  })

  it('normalizes remote Hermes API origins and rejects credentials or query strings', () => {
    expect(normalizeHermesApiOrigin('http://127.0.0.1:9120/')).toBe('http://127.0.0.1:9120')
    expect(normalizeHermesApiOrigin('hermes.example.com:9120/')).toBe('https://hermes.example.com:9120')
    expect(normalizeHermesApiOrigin('192.168.1.50:9120')).toBe('http://192.168.1.50:9120')
    expect(() => normalizeHermesApiOrigin('https://user:pass@hermes.example.com')).toThrow('http:// 或 https://')
    expect(() => normalizeHermesApiOrigin('https://hermes.example.com?token=1')).toThrow('http:// 或 https://')
  })

  it('connects via desktop bridge when available and surfaces bridge errors', async () => {
    const connectApi = vi.fn().mockResolvedValueOnce({ ok: true, url: 'https://hermes.example.com' }).mockResolvedValueOnce({ error: '连接不上这个地址' })
    vi.stubGlobal('hermesLiteDesktop', { pickFolder: vi.fn(), connectApi })
    await expect(connectHermesApi('https://hermes.example.com/')).resolves.toBe('https://hermes.example.com')
    await expect(connectHermesApi('https://hermes.example.com')).rejects.toThrow('连接不上这个地址')
  })
})

describe('Desktop 本机免登录', () => {
  const origin = 'http://127.0.0.1:9120'
  const health = { ok: true, authRequired: false }
  const verified = () => Response.json({ user_id: 'local', display_name: 'Local', provider: 'loopback' })
  const expired = () => new Response(null, { status: 401 })

  it('仅在 401 后交换一次，重新读取同源身份且不传递凭据或目标地址给 IPC', async () => {
    const authenticateLocal = vi.fn(async () => ({ native: true, ok: true }))
    const fetch = vi.fn().mockResolvedValueOnce(expired()).mockResolvedValueOnce(verified())
    const onIdentity = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', { authenticateLocal })
    vi.stubGlobal('fetch', fetch)
    expect(await currentHermesUser({ origin, health, onIdentity })).toBe(true)
    expect(authenticateLocal).toHaveBeenCalledExactlyOnceWith()
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe('/api/auth/me')
      expect(init.method ?? 'GET').toBe('GET')
      expect(init).toMatchObject({ cache: 'no-store', credentials: 'include' })
    }
    expect(onIdentity).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: 'local', provider: 'loopback' }))
  })

  it.each([
    ['已登录', 200, origin, health],
    ['强制登录', 401, origin, { ok: true, authRequired: true }],
    ['未声明认证方式', 401, origin, { ok: true }],
    ['服务未就绪', 401, origin, { ok: false, authRequired: false }],
    ['健康检查不可用', 401, origin, undefined],
    ['远程后端', 401, 'https://remote.example.org', health],
    ['名称相似的域名', 401, 'https://localhost.example.org', health],
  ] as const)('%s 时不发起本机认证', async (_, status, target, info) => {
    const authenticateLocal = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', { authenticateLocal })
    const fetch = vi.fn(async () => status === 200 ? verified() : new Response(null, { status }))
    vi.stubGlobal('fetch', fetch)
    expect(await currentHermesUser({ origin: target, health: info })).toBe(status === 200)
    expect(authenticateLocal).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('无权限时不尝试本机认证或要求重新输入密码', async () => {
    const authenticateLocal = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', { authenticateLocal })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })))
    await expect(currentHermesUser({ origin, health })).rejects.toMatchObject({ status: 403 })
    expect(authenticateLocal).not.toHaveBeenCalled()
  })

  it('无法核实实际后台时不把默认地址当作本机证明', async () => {
    const authenticateLocal = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', { authenticateLocal, getApiOrigin: vi.fn().mockRejectedValue(new Error('bridge failed')) })
    vi.stubGlobal('fetch', vi.fn(async () => expired()))
    expect(await currentHermesUser({ origin: await resolveActiveHermesOrigin(), health })).toBe(false)
    expect(authenticateLocal).not.toHaveBeenCalled()
  })

  it('Web 和主进程明确不适用时沿用常规登录流程', async () => {
    const fetch = vi.fn(async () => expired())
    vi.stubGlobal('fetch', fetch)
    expect(await currentHermesUser({ origin, health })).toBe(false)
    vi.stubGlobal('hermesLiteDesktop', { authenticateLocal: async () => ({ native: false }) })
    expect(await currentHermesUser({ origin, health })).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each(['IPC 拒绝', '交换失败', '复核仍为 401', '复核异常', '复核非本机身份'])('%s 给出固定本机提示，不显示原始错误或再次交换', async reason => {
    const authenticateLocal = vi.fn(async () => {
      if (reason === 'IPC 拒绝') throw new Error('internal-cli-detail')
      return { native: true, ok: reason !== '交换失败', error: 'internal-cli-detail' }
    })
    vi.stubGlobal('hermesLiteDesktop', { authenticateLocal })
    const fetch = vi.fn().mockResolvedValueOnce(expired()).mockImplementationOnce(async () => {
      if (reason === '复核异常') throw new Error('internal-cli-detail')
      return reason === '复核非本机身份' ? Response.json({ user_id: 'other', provider: 'basic' }) : expired()
    })
    vi.stubGlobal('fetch', fetch)
    const onIdentity = vi.fn()
    const attempt = currentHermesUser({ origin, health, onIdentity })
    await expect(attempt).rejects.toBeInstanceOf(LocalHermesAuthError)
    await expect(attempt).rejects.toMatchObject({ message: '暂时无法连接本机 Hermes。' })
    expect(onIdentity).not.toHaveBeenCalled()
    expect(authenticateLocal).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(reason.startsWith('复核') ? 2 : 1)
  })
})

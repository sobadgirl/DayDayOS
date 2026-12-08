import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectHermesApi, currentHermesUser, HermesAuthError, logoutHermes, normalizeHermesApiOrigin, passwordLogin } from '../src/services/auth'

afterEach(() => vi.unstubAllGlobals())

describe('native Hermes authentication', () => {
  it('surfaces unsuccessful logout instead of pretending the cookie was cleared', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ detail: 'Session could not be cleared' }, { status: 500 })))
    await expect(logoutHermes()).rejects.toMatchObject({ name: 'HermesAuthError', message: 'Session could not be cleared', status: 500 })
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

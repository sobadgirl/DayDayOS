// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { privateWebappLink } from '../desktop/hermes.mjs'
import { registerWebappAuth } from '../desktop/webapp-auth.mjs'

const origin = 'http://127.0.0.1:5181'
const local = 'http://127.0.0.1:9120'
const secret = 'temporary-test-value'
const ticket = 's'.repeat(43)
const link = local + '/webapp/launch#ticket=' + ticket
const api = '/api/webapp/socket-ticket?socket=gateway'
const success = { native: true, ok: true }
const current = () => true

function fixture() {
  let connect: (event: any) => Promise<any>
  let intercept: (details: any, done: (r: any) => void) => void
  let target = local, isLocal = true, required: unknown = false, status = 401, token = secret
  const frame = { isDestroyed: () => false }
  const fetch = vi.fn(async () => Response.json({ ok: true }))
  const sender = { id: 33, mainFrame: frame, session: { fetch } }
  const event = { sender, senderFrame: frame }
  const launch = vi.fn(async () => link)
  const request = vi.fn(async (url: string, options: RequestInit) => {
    expect(options.redirect).toBe('error')
    if (url === local + '/api/health') return Response.json({ ok: true, auth_required: required })
    if (url === local + '/api/auth/me') {
      return new Headers(options.headers).get('x-hermes-session-token') === token
        ? Response.json({ provider: 'loopback' }) : Response.json({}, { status })
    }
    if (url === local + '/webapp/window-session') {
      expect(options).toMatchObject({ method: 'POST', headers: { Origin: local, 'X-Hermes-Window-Ticket': ticket } })
      expect(options.body).toBeUndefined()
      return Response.json({ token })
    }
    throw new Error('unexpected request')
  })
  const bridge = registerWebappAuth({
    origin, getTarget: () => target, isLocalBackend: () => isLocal, request, launch,
    assertAppSender: (received: any) => { if (received.senderFrame !== frame) throw new Error('wrong window') },
    ipcMain: { handle(name: string, fn: typeof connect) { expect(name).toBe('desktop:authenticate-local'); connect = fn } },
    webRequest: { onBeforeSendHeaders(_filter: unknown, fn: typeof intercept) { intercept = fn } },
  })
  function appRequest(overrides = {}): any {
    let result: any
    intercept({
      frame, webContentsId: sender.id, url: origin + api, method: 'POST', initiatorOrigin: origin,
      resourceType: 'xhr', requestHeaders: {}, ...overrides,
    }, r => { result = r })
    return { headers: result.requestHeaders, method: 'POST', url: api }
  }
  return {
    bridge, launch, request, sender, fetch, appRequest,
    login: () => connect(event),
    connectForeign: () => connect({ ...event, senderFrame: {} }),
    setTarget: (value: string) => { target = value },
    setLocal: (value: boolean) => { isLocal = value },
    health: (value: unknown) => { required = value },
    identity: (value: number) => { status = value },
    rotate: () => { token = 'renewed-test-value' },
  }
}

describe('Desktop 私有 Webapp 的一次性窗口会话', () => {
  it('只为正在提供服务的同源 Webapp 取链接，不弹浏览器或触发构建', async () => {
    const run = vi.fn().mockResolvedValueOnce({ code: 0, stdout: 'Serving at ' + local + '\n' })
      .mockResolvedValueOnce({ code: 0, stdout: 'Open within 60 seconds:\n  ' + link + '\n' })
    expect(await privateWebappLink(local, current, run, async () => 'hermes')).toBe(link)
    expect(run.mock.calls.map(([, args]) => args)).toEqual([
      ['-p', 'default', 'webapp', '--status'], ['-p', 'default', 'webapp', '--no-open', '--skip-build'],
    ])
  })

  it.each(['starting', 'Serving at ' + local + '1', 'Serving at ' + local + '\nconfig no longer turns the Webapp on'])(
    'CLI 未就绪或当前端口不匹配时不启动服务 %s', async stdout => {
      const run = vi.fn().mockResolvedValue({ code: 0, stdout })
      expect(await privateWebappLink(local, current, run, async () => 'hermes')).toBeUndefined()
      expect(run).toHaveBeenCalledOnce()
    })

  it('并发只兑换一次，复核 loopback 身份后复用，IPC 不传递凭据', async () => {
    const f = fixture()
    expect(await Promise.all([f.login(), f.login()])).toEqual([success, success])
    expect(await f.login()).toEqual(success)
    expect(f.launch).toHaveBeenCalledOnce()
    expect(f.request.mock.calls.filter(([url]) => url.endsWith('/window-session'))).toHaveLength(1)
    expect(() => f.connectForeign()).toThrow('wrong window')
  })

  it.each([true, undefined, null, 0, 'false'])('健康探测 auth_required=%s 不启动 CLI', async flag => {
    const f = fixture()
    f.health(flag)
    expect(await f.login()).toEqual({ native: false })
    expect(f.launch).not.toHaveBeenCalled()
  })

  it.each([200, 403, 500])('首次身份检查为 %d 时不启动 CLI', async status => {
    const f = fixture()
    f.identity(status)
    expect((await f.login()).ok).toBe(status === 200)
    expect(f.launch).not.toHaveBeenCalled()
  })

  it.each(['https://example.org', 'http://example.org//127.0.0.1:9120', local + '/proxy', 'http://user@127.0.0.1:9120', 'https://127.0.0.1:9120'])(
    '非本机或非直接来源不请求凭据 %s', async target => {
      const f = fixture()
      f.setTarget(target)
      expect(await f.login()).toEqual({ native: false })
      f.setTarget(local)
      f.setLocal(false)
      expect(await f.login()).toEqual({ native: false })
      expect(f.request).not.toHaveBeenCalled()
      expect(f.launch).not.toHaveBeenCalled()
    })

  it.each([local + '/', link.replace('9120', '9220'), link.replace('/launch', '/other'), link + '&ticket=' + ticket, link.slice(0, -1)])(
    '拒绝普通登录地址、不同源或格式错误的链接 %#', async invalid => {
      const f = fixture()
      f.launch.mockResolvedValueOnce(invalid)
      expect(await f.login()).toMatchObject({ native: true, ok: false })
      expect(f.request).toHaveBeenCalledTimes(2)
    })

  it('不回显命令异常、兑换失败或身份不符的结果，可以重新连接', async () => {
    const f = fixture()
    f.launch.mockRejectedValueOnce(new Error(link))
    const error = await f.login()
    expect(error.ok).toBe(false)
    expect(JSON.stringify(error)).not.toContain(ticket)
    const ordinary = f.request.getMockImplementation()!
    f.request.mockImplementationOnce(ordinary).mockImplementationOnce(ordinary)
      .mockResolvedValueOnce(Response.json({}, { status: 403 }))
    expect((await f.login()).ok).toBe(false)
    f.request.mockImplementationOnce(ordinary).mockImplementationOnce(ordinary).mockImplementationOnce(ordinary)
      .mockResolvedValueOnce(Response.json({ provider: 'basic' }))
    expect((await f.login()).ok).toBe(false)
    expect(f.appRequest().headers).toEqual({})
    expect(await f.login()).toEqual(success)
  })

  it('切换连接并返回原目标后，旧的启动链接仍失效', async () => {
    const f = fixture()
    f.launch.mockImplementationOnce(async () => {
      f.bridge.close()
      f.setTarget('https://example.org')
      f.setTarget(local)
      return link
    })
    expect((await f.login()).ok).toBe(false)
    expect(f.request).toHaveBeenCalledTimes(2)
    expect(f.appRequest().headers).toEqual({})
    expect(await f.login()).toEqual(success)
  })

  it('仅给当前窗口匹配的单次 HTTP 请求授权，WS、其他窗口和裸代理均拿不到认证', async () => {
    const f = fixture()
    await f.login()
    for (const other of [{ frame: {} }, { webContentsId: 34 }, { initiatorOrigin: 'null' }, { resourceType: 'subFrame' },
      { url: origin + '/api/webapp/window-ticket' }, { url: origin + '/api/health' }, { url: 'ws://127.0.0.1:5181/api/ws' },
      { url: local + api }, { url: 'https://example.org/api/auth/me' }]) {
      expect(f.appRequest(other).headers).toEqual({})
    }
    const external = { headers: {}, url: api, method: 'POST' }
    expect(f.bridge.authorize(external, local)).toBe(true)
    expect(external.headers).toEqual({})
    const req = f.appRequest()
    const replay = structuredClone(req)
    expect(JSON.stringify(req)).not.toContain(secret)
    expect(f.bridge.authorize(req, local)).toBe(true)
    expect(req.headers).toEqual({ 'x-hermes-session-token': secret })
    expect(f.bridge.authorize(replay, local)).toBe(false)
    expect(f.bridge.authorize({ ...f.appRequest(), method: 'GET' }, local)).toBe(false)
    expect(f.bridge.authorize({ ...f.appRequest(), url: '/api/other' }, local)).toBe(false)
    expect(f.bridge.authorize(f.appRequest(), 'https://example.org')).toBe(false)
    const late = f.appRequest()
    f.bridge.close()
    expect(f.bridge.authorize(late, local)).toBe(false)
    expect(f.appRequest().headers).toEqual({})
  })

  it('多个 Windows 文件同时遇到会话过期，共享一次本机认证，各自重新核对原路径', async () => {
    const f = fixture()
    await f.login()
    f.rotate()
    const seen: string[] = []
    f.fetch.mockImplementation(async (...args: any[]) => {
      const [url, options] = args
      const parsed = new URL(url)
      const request = { method: 'GET', url: parsed.pathname + parsed.search, headers: options.headers }
      expect(f.bridge.authorize(request, local)).toBe(true)
      seen.push(parsed.searchParams.get('path')!)
      return Response.json({}, { status: request.headers['x-hermes-session-token'] === 'renewed-test-value' ? 200 : 401 })
    })
    const files = ['D:\\木恩\\爆款文章\\速查手册.md', 'D:\\木恩\\爆款文章\\金句 & 复盘.txt']
    const result = await Promise.all(files.map(path => f.bridge.fetchForWindow(f.sender,
      origin + '/api/fs/stat?' + new URLSearchParams({ path, profile: 'default' }), {})))
    expect(result.map(r => r.status)).toEqual([200, 200])
    expect(seen.sort()).toEqual([...files, ...files].sort())
    expect(f.launch).toHaveBeenCalledTimes(2)
  })

  it('权限拒绝、要求登录或已切换连接时不重新发送文件请求', async () => {
    const f = fixture()
    await f.login()
    const read = () => f.bridge.fetchForWindow(f.sender, origin + '/api/fs/stat?path=a', {})
    f.fetch.mockResolvedValueOnce(Response.json({}, { status: 403 }))
    expect((await read()).status).toBe(403)
    f.health(true)
    f.fetch.mockResolvedValueOnce(Response.json({}, { status: 401 }))
    expect((await read()).status).toBe(401)
    f.fetch.mockImplementationOnce(async () => {
      f.bridge.close()
      return Response.json({}, { status: 401 })
    })
    expect((await read()).status).toBe(401)
    expect(f.fetch).toHaveBeenCalledTimes(3)
    expect(f.launch).toHaveBeenCalledOnce()
  })

  it('受信的主进程文件请求也能核对身份，切换后旧请求不能转给其他服务', async () => {
    const f = fixture()
    await f.login()
    const path = '/api/fs/stat?path=a%20b'
    await f.bridge.fetchForWindow(f.sender, origin + path, { method: 'GET' })
    const request = { url: path, method: 'GET', headers: (f.fetch.mock.calls[0] as any)[1].headers }
    expect(f.bridge.authorize(request, local)).toBe(true)
    expect(request.headers).toEqual({ 'x-hermes-session-token': secret })
    const previous = f.appRequest()
    f.setTarget('https://example.org')
    expect(f.bridge.authorize(previous, 'https://example.org')).toBe(false)
    expect(previous.headers).toEqual({})
  })
})

// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { registerLocalConnection, windowsHermesCandidates } from '../desktop/hermes.mjs'

const origin = 'http://127.0.0.1:9120'
const stopped = { code: 1, stdout: 'The gateway is not running. Run hermes webapp to start it.\n' }
const serving = { code: 0, stdout: `Serving at ${origin}\n` }
const refused = () => new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })

function fixture() {
  const settings = { enabled: true, host: '127.0.0.1', port: 9120, public_url: '', isolate_listener: false }
  const state = {
    target: origin, local: true, unpinned: false, settings, owner: 'absent', status: stopped, afterStart: serving,
    ensure: { code: 0, stdout: '{"state":"ready"}' },
  }
  const frame = { isDestroyed: () => false }
  const event = { senderFrame: frame, sender: { mainFrame: frame } }
  const handles = new Map<string, (e: typeof event) => unknown>()
  const find = vi.fn(async (): Promise<string | null> => '/test/bin/hermes')
  const onDiscovered = vi.fn((address: string) => { state.local = address === state.target })
  const request = vi.fn(async () => {
    if (state.status === stopped) throw refused()
    return Response.json({ ok: true })
  })
  const execute = vi.fn(async (_command: string, args: string[]) => {
    switch (args.join(' ')) {
      case '-p default config get webapp --json':
        return { code: 0, stdout: JSON.stringify(state.settings) }
      case '-p default webapp --status':
        return state.status
      case '-p default gateway tickets --serve --json':
        return { code: 5, stdout: JSON.stringify({ type: 'error', error: { code: state.owner } }) }
      case '-p default gateway ensure --no-replace --json':
        state.status = state.afterStart
        return state.ensure
      default:
        throw new Error('Unexpected command')
    }
  })
  const controls = registerLocalConnection({
    ipcMain: { handle: (name: string, handler: (e: typeof event) => unknown) => handles.set(name, handler) },
    assertAppSender: (source: typeof event) => { if (source !== event) throw new Error('wrong window') },
    getTarget: () => state.target, isLocalBackend: () => state.local, execute, request, find,
    canRediscover: () => state.unpinned, onDiscovered,
  })
  return {
    state, execute, request, find, event, controls, onDiscovered,
    getOrigin: async () => handles.get('desktop:api-origin')!(event),
    inspect: async () => handles.get('desktop:local-connection')!(event),
    start: async (source = event) => handles.get('desktop:start-local-connection')!(source),
    starts: () => execute.mock.calls.filter(([, args]) => args.includes('ensure')).length,
  }
}

describe('本机启动与连接', () => {
  it('Windows 优先找安装根的 bin，避开 PATH 中同名的桌面应用', () => {
    const root = String.raw`C:\Users\Test User\AppData\Local\hermes`
    const path = String.raw`C:\Program Files\Hermes;D:\Agent\bin`
    const commands = windowsHermesCandidates(root, String.raw`C:\Program Files\Hermes\Hermes.exe`, path)
    expect(commands).toEqual([
      root + String.raw`\bin\hermes.exe`, root + String.raw`\bin\hermes.cmd`,
      String.raw`D:\Agent\bin\hermes.exe`, String.raw`D:\Agent\bin\hermes.cmd`,
    ])
  })

  it('仅检查时不启动，用户重复点击合并为一次，启动后复核地址和服务', async () => {
    const f = fixture()
    expect(await f.inspect()).toBe('stopped')
    expect(f.starts()).toBe(0)
    expect(await Promise.all([f.start(), f.start()])).toEqual([{ ok: true }, { ok: true }])
    expect(f.starts()).toBe(1)
    expect(await f.inspect()).toBe('running')
    expect(await f.start()).toEqual({ ok: true })
    expect(f.starts()).toBe(1)
    expect(f.request).toHaveBeenLastCalledWith(origin + '/api/health', expect.objectContaining({
      redirect: 'error', credentials: 'omit', cache: 'no-store',
    }))
  })

  it('拒绝其他窗口、远程服务和本机转发路径', async () => {
    const f = fixture()
    await expect(f.start({ ...f.event })).rejects.toThrow('wrong window')
    for (const target of ['https://example.org', origin + '/proxy', 'http://127.0.0.1:9120@other.invalid']) {
      f.state.target = target
      expect(await f.start()).toEqual({ ok: false })
    }
    f.state.target = origin
    f.state.local = false
    expect(await f.inspect()).toBe('unavailable')
    expect(f.find).not.toHaveBeenCalled()
  })

  it.each([{ enabled: false }, { port: 9121 }, { host: '0.0.0.0' }, { public_url: 'https://example.org' }])(
    '配置不符合当前本机连接时禁止启动 %j', async config => {
      const f = fixture()
      Object.assign(f.state.settings, config)
      expect(await f.start()).toEqual({ ok: false })
      expect(f.starts()).toBe(0)
    })

  it('已配置的非默认端口支持 Hermes 变量展开后的十进制文本', async () => {
    const f = fixture()
    Object.assign(f.state.settings, { port: '45672' })
    f.state.target = 'http://127.0.0.1:45672'
    f.state.afterStart = { code: 0, stdout: 'Serving at ' + f.state.target }
    expect(await f.inspect()).toBe('stopped')
    expect(await f.start()).toEqual({ ok: true })
    expect(f.request).toHaveBeenLastCalledWith(f.state.target + '/api/health', expect.any(Object))
  })

  it('启动回执不明确时结束当前尝试，不重复启动', async () => {
    const f = fixture()
    f.state.ensure = { code: 5, stdout: '{"state":"starting"}' }
    expect(await f.start()).toEqual({ ok: false })
    expect(await f.inspect()).toBe('running')
    expect(f.starts()).toBe(1)
  })

  it.each(['starting', 'draining', 'conflict', 'inaccessible'])('控制面报告 %s 时仅可复检', async owner => {
    const f = fixture()
    f.state.owner = owner
    expect(await f.inspect()).toBe('unavailable')
    expect(await f.start()).toEqual({ ok: false })
    expect(f.starts()).toBe(0)
  })

  it('地址被占用、请求超时或状态不明确时不启动', async () => {
    const f = fixture()
    f.request.mockResolvedValueOnce(new Response('other app', { status: 404 }))
    expect(await f.start()).toEqual({ ok: false })
    f.request.mockRejectedValueOnce(new Error('timeout'))
    expect(await f.start()).toEqual({ ok: false })
    f.state.status = { code: 1, stdout: 'unknown error' }
    expect(await f.start()).toEqual({ ok: false })
    expect(f.starts()).toBe(0)
  })

  it('服务启动回执不能替代对同一地址与健康状态的复核', async () => {
    const f = fixture()
    f.state.afterStart = { code: 0, stdout: 'Serving at http://127.0.0.1:9199' }
    expect(await f.start()).toEqual({ ok: false })
    const unhealthy = fixture()
    unhealthy.request.mockRejectedValueOnce(refused()).mockResolvedValueOnce(Response.json({ ok: false }))
    expect(await unhealthy.start()).toEqual({ ok: false })
    expect(unhealthy.starts()).toBe(1)
  })

  it('检测中切走再切回同地址，旧点击失效', async () => {
    const f = fixture()
    const pending = f.start()
    f.controls.invalidate()
    expect(await pending).toEqual({ ok: false })
    expect(f.starts()).toBe(0)
  })

  it('从远端明确切回已停止的本机，只核实候选，选中后仍需用户点启动', async () => {
    const f = fixture()
    f.state.target = 'https://remote.invalid'
    f.state.local = false
    expect(await f.controls.canSelect(f.event, origin)).toBe(true)
    expect(f.state.target).toBe('https://remote.invalid')
    expect(await f.start()).toEqual({ ok: false })
    expect(f.starts()).toBe(0)
    f.state.target = origin
    f.state.local = true
    expect(await f.inspect()).toBe('stopped')
    expect(f.starts()).toBe(0)
    expect(await f.start()).toEqual({ ok: true })
    expect(f.starts()).toBe(1)
  })

  it('远端和转发路径不走本机探测，已可连接的目标不额外调用 CLI', async () => {
    const f = fixture()
    expect(await f.controls.canSelect(f.event, 'https://remote.invalid')).toBe(false)
    expect(await f.controls.canSelect(f.event, origin + '/proxy')).toBe(false)
    f.request.mockResolvedValueOnce(Response.json({ providers: [] }))
    expect(await f.controls.canSelect(f.event, 'https://remote.invalid')).toBe(true)
    expect(f.find).not.toHaveBeenCalled()
  })

  it('不切换到错误端口、关闭 Web 访问、控制状态不明或窗口已失效的候选', async () => {
    const f = fixture()
    expect(await f.controls.canSelect(f.event, 'http://127.0.0.1:9191')).toBe(false)
    f.state.settings.enabled = false
    expect(await f.controls.canSelect(f.event, origin)).toBe(false)
    f.state.settings.enabled = true
    f.state.owner = 'draining'
    expect(await f.controls.canSelect(f.event, origin)).toBe(false)
    f.state.owner = 'absent'
    const pending = f.controls.canSelect(f.event, origin)
    f.controls.invalidate()
    expect(await pending).toBe(false)
    expect(f.starts()).toBe(0)
  })

  it.each([stopped, serving])('初次未找到安装，重试只读发现同一默认本机 %j', async status => {
    const f = fixture()
    Object.assign(f.state, { local: false, unpinned: true, status })
    f.find.mockResolvedValueOnce(null)
    expect(await f.getOrigin()).toBe(origin)
    expect(f.onDiscovered).not.toHaveBeenCalled()
    expect(await Promise.all([f.getOrigin(), f.getOrigin()])).toEqual([origin, origin])
    expect(f.find).toHaveBeenCalledTimes(2)
    expect(f.onDiscovered).toHaveBeenCalledExactlyOnceWith(origin)
    expect(await f.getOrigin()).toBe(origin)
    expect(f.find).toHaveBeenCalledTimes(2)
    expect(await f.inspect()).toBe(status === serving ? 'running' : 'stopped')
    expect(f.starts()).toBe(0)
  })

  it('检测不到本机时不覆盖指定连接，也不采纳其他端口或已过期的结果', async () => {
    const f = fixture()
    f.state.local = false
    expect(await f.getOrigin()).toBe(origin)
    f.state.unpinned = true
    f.state.target = 'https://remote.invalid'
    expect(await f.getOrigin()).toBe(f.state.target)
    expect(f.find).not.toHaveBeenCalled()
    f.state.target = origin
    f.state.settings.port = 9121
    expect(await f.getOrigin()).toBe(origin)
    f.state.settings.port = 9120
    const pending = f.getOrigin()
    f.controls.invalidate()
    expect(await pending).toBe(origin)
    const pinned = f.getOrigin()
    f.state.unpinned = false
    expect(await pinned).toBe(origin)
    expect(f.onDiscovered).not.toHaveBeenCalled()
    expect(f.starts()).toBe(0)
  })
})

// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { request, type RequestOptions, Server } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { duplexPair } from 'node:stream'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerLocalFileIpc } from '../desktop/local-file-ipc.mjs'

const profile = '研发 & 设计'
const chunk = 4 * 1024 ** 2
const preloadSource = readFileSync(new URL('../desktop/preload.cjs', import.meta.url), 'utf8')
const servers: Server[] = []
const release: Array<() => void> = []
let dir: string
function fixture(name: string, data: string | Uint8Array) {
  const file = join(dir, name)
  writeFileSync(file, data)
  return file
}
function stat(file: string) {
  const { size, mtimeMs } = statSync(file)
  return { path: realpathSync(file), size, mtimeMs: Math.floor(mtimeMs) }
}
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'daydayos-local-ipc-')) })
afterEach(async () => {
  for (const close of release.splice(0)) close()
  vi.useRealTimers()
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  rmSync(dir, { recursive: true, force: true })
})

// 测试只替代 Electron 外壳及已登录的 Hermes 元数据响应。正文、媒体流均来自本次临时目录。
function connect(origin = 'http://127.0.0.1:5181') {
  const fetch = vi.fn(async (url: string, _options: RequestInit) => {
    const request = new URL(url)
    const file = request.searchParams.get('path')
    if (request.origin !== origin || request.pathname !== '/api/fs/stat' ||
      request.searchParams.get('profile') !== profile || !file?.startsWith(dir + sep)) return new Response(null, { status: 403 })
    return Response.json(stat(file))
  })
  function windowEvent() {
    const frame = { isDestroyed: vi.fn(() => false) }
    return { senderFrame: frame, sender: { mainFrame: frame, session: { fetch } } }
  }
  type Event = ReturnType<typeof windowEvent>
  type Handler = (event: Event, arg: unknown) => any
  const handlers = new Map<string, Handler>()
  const event = windowEvent()
  const target = vi.fn(() => 'http://127.0.0.1:9120')
  const local = vi.fn(() => true)
  const assertAppSender = vi.fn((owner: Event) => {
    if (owner.senderFrame !== owner.sender.mainFrame) throw new Error('拒绝子框架')
  })
  const bridge = registerLocalFileIpc({
    ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
    assertAppSender, getTarget: target, isLocalBackend: local, origin,
  })
  release.push(bridge.close)
  const call = async (channel: string, arg: unknown, owner = event) => handlers.get(channel)!(owner, arg)
  const read = (path: string, binary = false) => call('desktop:file-read', { path, profile, binary })
  const openMedia = (path: string) => call('desktop:media-open', { path, profile })
  const closeMedia = (id: string, owner = event) => call('desktop:media-close', id, owner)
  return { ...bridge, event, windowEvent, fetch, target, local, handlers, call, read, openMedia, closeMedia }
}

function preload(invoke: (channel: string, arg: unknown) => Promise<any>) {
  let api: Record<string, (...args: any[]) => Promise<any>> = {}
  runInNewContext(preloadSource, {
    process: { platform: process.platform }, location: new URL('http://127.0.0.1:5181/'), Uint8Array,
    require: (name: string) => {
      if (name !== 'electron') throw new Error('未知模块')
      return {
        contextBridge: { exposeInMainWorld: (name: string, value: typeof api) => { if (name === 'hermesLiteDesktop') api = value } },
        ipcRenderer: { invoke: async (channel: string, arg: unknown) => structuredClone(await invoke(channel, structuredClone(arg))) },
      }
    },
  })
  return api
}

describe('Desktop 只读本机 IPC 与实际 preload', () => {
  it('只通过当前会话和 profile 请求 stat，不上传正文，不注册本机文件写入', async () => {
    const file = fixture('页面 #1.html', '\uFEFF<h1>本机正文</h1>\r\n')
    const ipc = connect()
    const desktop = preload(ipc.call)
    const data = await desktop.readLocalFile({ path: file, profile })
    expect(data).toMatchObject({ native: true, ok: true, text: readFileSync(file, 'utf8'), byteSize: stat(file).size, binary: false })
    expect(data).not.toHaveProperty('token')
    expect(data).not.toHaveProperty('revision')
    expect(Object.keys(desktop).filter(name => /(?:write|save)LocalFile/i.test(name))).toEqual([])
    expect([...ipc.handlers.keys()].sort()).toEqual(['desktop:file-next', 'desktop:file-read', 'desktop:media-close', 'desktop:media-open'])
    expect(ipc.fetch).toHaveBeenCalledOnce()
    const [url, options] = ipc.fetch.mock.calls[0]
    const query = new URL(url)
    expect(query.pathname).toBe('/api/fs/stat')
    expect(Object.fromEntries(query.searchParams)).toEqual({ path: file, profile })
    expect(options).toMatchObject({ credentials: 'include', redirect: 'error', cache: 'no-store' })
    expect(options.method ?? 'GET').toBe('GET')
    expect(options.body).toBeUndefined()
  })

  it('只允许可信主框架，远程、SSH、旧后端以及缺少身份的请求不直读', async () => {
    const file = fixture('文件.md', '本机正文')
    const ipc = connect()
    await expect(ipc.call('desktop:file-read', { path: file, profile },
      { ...ipc.event, senderFrame: ipc.windowEvent().senderFrame })).rejects.toThrow('拒绝子框架')
    expect(await ipc.call('desktop:file-read', { path: file, profile: ' ' })).toEqual({ native: false })
    expect(await ipc.read('相对.md')).toEqual({ native: false })
    ipc.local.mockReturnValueOnce(false)
    expect(await ipc.read(file)).toEqual({ native: false })
    ipc.target.mockReturnValueOnce('https://remote.example.invalid')
    expect(await ipc.read(file, true)).toEqual({ native: false })
    expect(ipc.fetch).not.toHaveBeenCalled()
    ipc.fetch.mockResolvedValueOnce(Response.json({ path: file, size: stat(file).size, stamp: 'ssh' }))
    expect(await ipc.read(file)).toEqual({ native: false })
    for (const status of [405, 501]) {
      ipc.fetch.mockResolvedValueOnce(new Response(null, { status }))
      expect(await ipc.read(file)).toEqual({ native: false })
    }
  })

  it('明确拒绝和元数据冲突不能回退，也不暴露响应详情或文件正文', async () => {
    const file = fixture('拒绝.md', '私有正文')
    const ipc = connect()
    for (const [status, reason] of [
      [400, '请求无效'], [401, '身份验证'], [403, '拒绝读取'], [404, '找不到文件'],
      [409, '冲突'], [422, '请求'], [429, '频繁'], [500, '检查文件状态失败'], [503, '服务暂时不可用'], [504, '超时'],
    ] as const) {
      ipc.fetch.mockResolvedValueOnce(new Response('内部详情', { status }))
      const result = await ipc.read(file)
      expect(result).toMatchObject({ native: true, ok: false, status })
      expect(result.error).toContain(reason)
      expect(result.error).toContain(`HTTP ${status}`)
      expect(JSON.stringify(result)).not.toMatch(/内部详情|私有正文/)
    }
    ipc.fetch.mockResolvedValueOnce(Response.json({ ...stat(file), size: 1 }))
    expect(await ipc.read(file, true)).toMatchObject({ native: true, ok: false, status: 409 })
  })

  it('连接失败、超时和非 JSON 响应分别提示，不回显异常详情或回退直读', async () => {
    const file = fixture('状态.md', '私有正文')
    const ipc = connect()
    ipc.fetch.mockRejectedValueOnce(Object.assign(new Error('内部详情'), { status: 500 }))
    ipc.fetch.mockRejectedValueOnce(new DOMException('内部详情', 'TimeoutError'))
    ipc.fetch.mockResolvedValueOnce(new Response('<html>内部详情</html>'))
    for (const [status, reason] of [[503, '无法连接'], [504, '超时'], [502, '格式异常']] as const) {
      const result = await ipc.read(file)
      expect(result).toMatchObject({ native: true, ok: false, status, error: expect.stringContaining(reason) })
      expect(JSON.stringify(result)).not.toMatch(/内部详情|私有正文/)
    }
  })

  it('连接切换丢弃在途结果，窗口销毁后不再核对或返回正文', async () => {
    const file = fixture('正文.md', '正文')
    const ipc = connect()
    const before = await ipc.read(file)
    const late = ipc.read(file)
    ipc.close()
    expect(await late).toMatchObject({ ok: false, status: 409 })
    expect((await ipc.read(file)).connection).not.toBe(before.connection)
    ipc.event.senderFrame.isDestroyed.mockReturnValue(true)
    expect(await ipc.read(file)).toMatchObject({ ok: false, status: 409 })
    expect(ipc.fetch).toHaveBeenCalledTimes(3)
  })

  it('preload 无损拼接被分在两段的 emoji 和多段 PPTX，二进制每段仅携带本段字节', async () => {
    const text = 'x'.repeat(chunk - 1) + '🚀中文尾部'
    const html = fixture('大型.html', text)
    const bytes = Buffer.alloc(chunk * 2 + 37, 0xff)
    bytes.set([1, 2, 3, 4], chunk - 2)
    bytes.set([9, 8, 7], bytes.length - 3)
    const pptx = fixture('大型.pptx', bytes)
    const ipc = connect()
    const sizes: number[] = []
    const desktop = preload(async (name, arg) => {
      const part = await ipc.call(name, arg)
      sizes.push(part.bytes?.buffer.byteLength ?? part.text.length)
      return part
    })
    const page = await desktop.readLocalFile({ path: html, profile })
    expect(page.text === text).toBe(true)
    expect(page.more).toBeUndefined()
    expect(sizes.splice(0)).toEqual([chunk, text.length - chunk])
    const deck = await desktop.readLocalFile({ path: pptx, profile, binary: true })
    expect(bytes.equals(deck.bytes)).toBe(true)
    expect(deck.more).toBeUndefined()
    expect(sizes).toEqual([chunk, chunk, 37])
    expect(ipc.fetch).toHaveBeenCalledTimes(2)
  })

  it('分段只能由原窗口顺序领取，领完、超时、目标变化后均失效', async () => {
    const file = fixture('多段.txt', 'x'.repeat(chunk) + '尾段')
    const ipc = connect()
    const next = (id: string, owner = ipc.event) => ipc.call('desktop:file-next', id, owner)
    const { more } = await ipc.read(file)
    expect(await next(more, ipc.windowEvent())).toMatchObject({ ok: false, status: 409 })
    expect(await next(more)).toMatchObject({ ok: true, text: '尾段' })
    expect(await next(more)).toMatchObject({ ok: false, status: 409 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const expired = await ipc.read(file)
    vi.advanceTimersByTime(61_000)
    expect(await next(expired.more)).toMatchObject({ ok: false, status: 409 })
    const another = await ipc.read(file)
    ipc.target.mockReturnValue('http://localhost:9000')
    expect(await next(another.more)).toMatchObject({ ok: false, status: 409 })
  })

  it('拼接中途切换连接时 preload 丢弃全部片段', async () => {
    const file = fixture('大文件.zip', Buffer.alloc(chunk + 1))
    const ipc = connect()
    const desktop = preload(async (name, payload) => {
      if (name === 'desktop:file-next') ipc.close()
      return ipc.call(name, payload)
    })
    const result = await desktop.readLocalFile({ path: file, profile, binary: true })
    expect(result).toMatchObject({ ok: false, status: 409 })
    expect(result.bytes).toBeUndefined()
  })
})

// 仅安装了 Web 依赖时，Desktop 私有 HTTP 依赖可能尚未安装。
const requireDesktop = createRequire(new URL('../desktop/server.mjs', import.meta.url))
const hasDesktopServer = ['http-proxy-3', 'sirv'].every(name => {
  try { requireDesktop.resolve(name); return true } catch { return false }
})
const mediaHeaders = { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'video' }
// FFmpeg 生成的 8 kHz 单声道静音 WAV 和 16×16 单帧黑屏 VP8 WebM，运行测试无需额外编解码器。
const wav = Buffer.from('UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YRAAAACAgICAgICAgICAgICAgICA', 'base64')
const webm = Buffer.from([
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1Or',
  'hBZUrmtTrIG7TbuMU6uEElTDZ1OsggEI7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmlSrX',
  'sYMPQkBNgIRMYXZmV0GETGF2ZhZUrmvIrgEAAAAAAAA/14EBc8WIAAAAAAAAAAGcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPj',
  'g4Q7msoA4JCwgRC6gRCagQJVsIRVuYEBElTDZ6xzc6ljwItjxYgAAAAAAAAAAWfImEWjh0VOQ09ERVJEh4tMYXZjIGxpYnZw',
  'eB9DtnWo54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiJmEiAICAAwNYAD+/6tQgA==',
].join(''), 'base64')
async function mediaServer() {
  const { startServer } = await import('../desktop/server.mjs')
  const root = join(dir, 'web')
  mkdirSync(root)
  let ipc: ReturnType<typeof connect>
  const start = (port: number) => startServer({
    root, port, api: () => { throw new Error('媒体请求不应转发') },
    media: (...args: unknown[]) => ipc.serveMedia(...args),
  })
  let transport: RequestOptions = { agent: false }
  const { origin, server } = await start(0).catch(async (error: NodeJS.ErrnoException) => {
    if (error.syscall !== 'listen' || !['EPERM', 'EACCES'].includes(error.code ?? '')) throw error
    // 受限环境不监听端口，改用一对进程内双向流。仍走 Node 的 HTTP 解析器以及真正的 server.mjs 路由。
    const listen = vi.spyOn(Server.prototype, 'listen').mockImplementationOnce(function (this: Server, ...args: unknown[]) {
      const ready = args.at(-1) as () => void
      ready()
      return this
    })
    const internal = await start(5181).finally(() => listen.mockRestore())
    transport = { createConnection: () => {
      const [peer, client] = duplexPair()
      peer.once('close', () => client.destroy())
      internal.server.emit('connection', peer)
      return client
    } }
    return internal
  })
  servers.push(server)
  ipc = connect(origin)
  const url = (id: string) => origin + '/__daydayos_media/' + id
  function get(id: string, headers: Record<string, string> = {}, method = 'GET') {
    return new Promise<{ status: number; body: string; headers: import('node:http').IncomingHttpHeaders }>((resolve, reject) => {
      request(url(id), { ...transport, method, headers: { ...mediaHeaders, ...headers } }, response => {
        const data: Buffer[] = []
        response.on('data', part => data.push(part))
        response.on('error', reject)
        response.on('end', () => resolve({ status: response.statusCode!, body: Buffer.concat(data).toString(), headers: response.headers }))
      }).on('error', reject).end()
    })
  }
  return { ...ipc, get, url, transport }
}

describe.skipIf(!hasDesktopServer)('Desktop 实际同源 HTTP 媒体路由', () => {
  it('GET、HEAD、单一区间、尾部和越界区间都返回正确的字节与响应头', async () => {
    const ipc = await mediaServer()
    const media = fixture('视频.mp4', '0123456789')
    const { id } = await ipc.openMedia(media)
    expect(id).toMatch(/^[a-f0-9-]{36}$/)
    const full = await ipc.get(id)
    expect(full).toMatchObject({ status: 200, body: '0123456789', headers: {
      'content-type': 'video/mp4', 'content-length': '10', 'accept-ranges': 'bytes', 'cache-control': 'no-store',
      'cross-origin-resource-policy': 'same-origin', 'x-content-type-options': 'nosniff',
    } })
    expect(await ipc.get(id, {}, 'HEAD')).toMatchObject({ status: 200, body: '', headers: { 'content-length': '10' } })
    expect(await ipc.get(id, { range: 'bytes=2-5' }, 'HEAD')).toMatchObject({ status: 206, body: '',
      headers: { 'content-length': '4', 'content-range': 'bytes 2-5/10' } })
    for (const [range, body, bounds] of [
      ['bytes=2-5', '2345', '2-5'], ['bytes=7-', '789', '7-9'], ['bytes=-2', '89', '8-9'], ['bytes=9-90', '9', '9-9'],
    ]) {
      expect(await ipc.get(id, { range })).toMatchObject({ status: 206, body,
        headers: { 'content-length': String(body.length), 'content-range': 'bytes ' + bounds + '/10' } })
    }
    for (const range of ['bytes=10-', 'bytes=4-2', 'bytes=-0', 'bytes=0-1,3-4', 'bytes=-']) {
      expect(await ipc.get(id, { range })).toMatchObject({ status: 416, body: '', headers: { 'content-range': 'bytes */10' } })
    }
    expect(ipc.fetch).toHaveBeenCalledTimes(13)
  })

  it('媒体只接受同源播放请求，逐次复核权限，外窗口不能关闭，关闭或连接切换后失效', async () => {
    const ipc = await mediaServer()
    const media = fixture('静音.wav', wav)
    const desktop = preload(ipc.call)
    const { id } = await desktop.openLocalMedia({ path: media, profile })
    const audio = { 'sec-fetch-dest': 'audio' }
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-dest': 'empty' },
      { origin: 'https://elsewhere.invalid' }, { host: 'example.invalid' }]) {
      expect((await ipc.get(id, headers)).status).toBe(403)
    }
    expect((await ipc.get(id, audio, 'POST')).status).toBe(403)
    expect(ipc.fetch).toHaveBeenCalledOnce()
    ipc.fetch.mockResolvedValueOnce(new Response(null, { status: 403 }))
    expect((await ipc.get(id, audio)).status).toBe(403)
    await ipc.closeMedia(id, ipc.windowEvent())
    expect(await ipc.get(id, { ...audio, range: 'bytes=8-11' })).toMatchObject({
      status: 206, body: 'WAVE', headers: { 'content-type': 'audio/wav' },
    })
    await desktop.closeLocalMedia(id)
    expect((await ipc.get(id, audio)).status).toBe(403)
    const fresh = await ipc.openMedia(media)
    ipc.close()
    expect((await ipc.get(fresh.id, audio)).status).toBe(403)
  })

  it('媒体重新核对权限期间关闭后不再回送正文', async () => {
    const ipc = await mediaServer()
    const media = fixture('片段.webm', webm)
    const { id } = await ipc.openMedia(media)
    const offset = webm.indexOf('webm')
    expect(await ipc.get(id, { range: 'bytes=' + offset + '-' + (offset + 3) })).toMatchObject({
      status: 206, body: 'webm', headers: { 'content-type': 'video/webm' },
    })
    let enter!: () => void, done!: (response: Response) => void
    const started = new Promise<void>(resolve => { enter = resolve })
    ipc.fetch.mockImplementationOnce(() => new Promise(resolve => { done = resolve; enter() }))
    const pending = ipc.get(id, { range: 'bytes=1-2' })
    await started
    await ipc.closeMedia(id)
    done(Response.json(stat(media)))
    expect(await pending).toMatchObject({ status: 403, body: '' })
  })

  it('关闭播放会中断进行中的媒体流并撤销 URL', async () => {
    const ipc = await mediaServer()
    const media = fixture('长视频.mov', '')
    truncateSync(media, 16 * 1024 ** 2)
    const { id } = await ipc.openMedia(media)
    const result = await new Promise<{ complete: boolean; count: number }>((resolve, reject) => {
      request(ipc.url(id), { ...ipc.transport, headers: mediaHeaders }, res => {
        let count = 0
        res.on('data', data => {
          if (!count) void ipc.closeMedia(id)
          count += data.length
        })
        res.on('error', error => { if (!res.aborted) reject(error) })
        res.on('close', () => resolve({ complete: res.complete, count }))
      }).on('error', reject).end()
    })
    expect(result.complete).toBe(false)
    expect(result.count).toBeGreaterThan(0)
    expect(result.count).toBeLessThan(stat(media).size)
    expect((await ipc.get(id)).status).toBe(403)
  })
})

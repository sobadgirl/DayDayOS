// @vitest-environment jsdom
import { createHash, webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BinaryViewer from '../src/features/viewers/BinaryViewers'

// 这里只检查宿主的下载、授权和专用通信通道。文稿校验与 iframe 内的引擎另测。
const assertPptx = vi.hoisted(() => vi.fn())
vi.mock('../src/features/viewers/ppt-save', async importOriginal => ({
  ...await importOriginal<typeof import('../src/features/viewers/ppt-save')>(), assertPptx,
}))
const payload = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
const MiB = 1024 ** 2
const report = '/work/报告.pptx'
const head = (size?: number, status = 200) => new Response(null, {
  status, headers: size === undefined ? {} : { 'Content-Length': String(size) },
})

function preview(respond: (method: string) => Response | Promise<Response>, path = report) {
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => respond(init?.method ?? 'GET'))
  vi.stubGlobal('fetch', fetch)
  const view = render(<BinaryViewer path={path} profile="设计" kind="pptx" />)
  const methods = () => fetch.mock.calls.map(([, init]) => init?.method ?? 'GET')
  return { ...view, fetch, methods }
}

function open(path = report, size = payload.byteLength) {
  return preview(method => method === 'HEAD' ? head(size)
    : new Response(payload, { headers: { 'Content-Length': String(payload.byteLength) } }), path)
}

const ports: MessagePort[] = []
async function connect() {
  const frame = await screen.findByTitle('PowerPoint') as HTMLIFrameElement
  const send = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  fireEvent.load(frame)
  fireEvent.load(frame)
  expect(send).toHaveBeenCalledOnce()
  const [message, , transfer] = send.mock.calls[0] as unknown as [
    { type: string; name: string; bytes: ArrayBuffer; editable: boolean; local: boolean; notice?: string }, string, [MessagePort, ArrayBuffer],
  ]
  const port = transfer[0]
  ports.push(port)
  const replies: unknown[] = []
  port.onmessage = event => { replies.push(event.data) }
  return { message, port, replies }
}

function desktop() {
  vi.stubGlobal('crypto', webcrypto)
  const bridge = {
    readLocalFile: vi.fn(async (): Promise<{ native: boolean; ok?: boolean; bytes?: Uint8Array }> =>
      ({ native: true, ok: true, bytes: payload })),
    openPpt: vi.fn(async (): Promise<{ ok: boolean; token?: string }> => ({ ok: true, token: 'grant-a' })),
    savePpt: vi.fn(async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true })),
    closePpt: vi.fn(async () => {}),
  }
  vi.stubGlobal('hermesLiteDesktop', bridge)
  return bridge
}

afterEach(() => {
  cleanup()
  for (const port of ports.splice(0)) port.close()
  assertPptx.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PowerPoint 宿主', () => {
  it('在宿主按 profile 鉴权下载，仅允许独立 iframe 执行脚本', async () => {
    const { fetch, methods, rerender } = open()
    const frame = await screen.findByTitle('PowerPoint')
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '大纲' })).toBeNull()
    for (const [url, options] of fetch.mock.calls) {
      expect(url).toBe('/api/fs/download?path=%2Fwork%2F%E6%8A%A5%E5%91%8A.pptx&profile=%E8%AE%BE%E8%AE%A1')
      expect(options?.credentials).toBe('include')
    }
    rerender(<BinaryViewer path={report} profile="设计" kind="pptx" onDirtyChange={vi.fn()} />)
    expect(screen.getByTitle('PowerPoint')).toBe(frame)
    expect(methods()).toEqual(['HEAD', 'GET'])
  })

  it('Web 只读，忽略编辑、保存和下载请求，不触发离开警告', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { rerender, methods } = open()
    const change = vi.fn()
    rerender(<BinaryViewer path={report} profile="设计" kind="pptx" onDirtyChange={change} />)
    const { message, port, replies } = await connect()
    expect(message).toMatchObject({ type: 'open', name: '报告.pptx', editable: false })
    expect(new Uint8Array(message.bytes)).toEqual(payload)
    port.postMessage({ type: 'dirty', value: true })
    port.postMessage({ type: 'save', bytes: payload.buffer })
    port.postMessage({ type: 'download', bytes: payload.buffer })
    // 同一通道的 loaded 在上述消息之后到达。
    port.postMessage({ type: 'loaded' })
    await waitFor(() => expect(screen.queryByText('正在加载幻灯片…')).toBeNull())
    expect(change).not.toHaveBeenCalledWith(true)
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
    expect(assertPptx).not.toHaveBeenCalled()
    expect(click).not.toHaveBeenCalled()
    expect(methods()).toEqual(['HEAD', 'GET'])
    expect(replies).not.toContainEqual(expect.objectContaining({ ok: true }))
  })

  it('同路径换 profile 时先移除已打开的 iframe，新的读取被拒绝也不恢复旧内容', async () => {
    let owner = true
    const { methods, rerender } = preview(method =>
      method === 'HEAD' ? head(payload.byteLength) : owner ? new Response(payload) : new Response(null, { status: 403 }))
    const first = await screen.findByTitle('PowerPoint')
    owner = false
    rerender(<BinaryViewer path={report} profile="产品" kind="pptx" />)
    expect(first.isConnected).toBe(false)
    expect((await screen.findByRole('alert')).textContent).toContain('Hermes 无法读取')
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
    expect(methods()).toEqual(['HEAD', 'GET', 'HEAD', 'GET'])
  })

  it('切换文件中止旧探测，迟到的 HEAD 不会下载旧文件或盖掉新视图', async () => {
    let resolve!: (response: Response) => void
    let first = true
    const { fetch, methods, rerender } = preview(method => {
      if (first) {
        first = false
        return new Promise<Response>(finish => { resolve = finish })
      }
      return method === 'HEAD' ? head(payload.byteLength) : new Response(payload)
    })
    await waitFor(() => expect(methods()).toEqual(['HEAD']))
    const signal = fetch.mock.calls[0][1]?.signal
    rerender(<BinaryViewer path="/work/第二份.pptx" profile="设计" kind="pptx" />)
    expect(signal?.aborted).toBe(true)
    const frame = await screen.findByTitle('PowerPoint')
    await act(async () => { resolve(head(payload.byteLength)) })
    expect(methods()).toEqual(['HEAD', 'HEAD', 'GET'])
    expect(screen.getByTitle('PowerPoint')).toBe(frame)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('Desktop 演示文稿编辑授权', () => {
  it('远程连接使用 Hermes 下载，即使有桥接也不能申请本机编辑授权', async () => {
    const bridge = desktop()
    bridge.readLocalFile.mockResolvedValueOnce({ native: false })
    const { methods } = open()
    expect((await connect()).message).toMatchObject({ local: false, editable: false })
    expect(methods()).toEqual(['HEAD', 'GET'])
    expect(bridge.openPpt).not.toHaveBeenCalled()
  })

  it('本机读取出错不回退到网络，也不申请编辑授权', async () => {
    const bridge = desktop()
    bridge.readLocalFile.mockResolvedValueOnce({ native: true, ok: false })
    const { methods } = open()
    expect((await screen.findByRole('alert')).textContent).toContain('读取')
    expect(methods()).toEqual([])
    expect(bridge.openPpt).not.toHaveBeenCalled()
  })

  it.each([100 * MiB, 100 * MiB + 1, 500 * MiB + 1])('本机 %s 字节仍可直接预览，只有超过写入上限才说明只读', async size => {
    const bridge = desktop()
    // 保持真实的 ArrayBuffer 和 TypedArray，仅模拟长度，不分配大文稿。
    const bytes = payload.slice()
    Object.defineProperty(bytes, 'byteLength', { value: size })
    Object.defineProperty(bytes.buffer, 'byteLength', { value: size })
    bridge.readLocalFile.mockResolvedValueOnce({ native: true, ok: true, bytes })
    const { methods } = open()
    const { message } = await connect()
    expect(message.local).toBe(true)
    expect(message.bytes.byteLength).toBe(size)
    expect(methods()).toEqual([])
    expect(message.editable).toBe(size <= 100 * MiB)
    if (size > 100 * MiB) {
      expect(message.notice).toContain('100 MiB 写入上限')
      expect(bridge.openPpt).not.toHaveBeenCalled()
      expect(assertPptx).not.toHaveBeenCalled()
    } else expect(message.notice).toBeUndefined()
  })

  it.each(['旧版 PPT', '桥接不完整', '原件校验失败', '本机未授权'])('%s 时保持只读，即使收到保存请求也不写盘', async reason => {
    const bridge = desktop()
    if (reason === '桥接不完整') vi.stubGlobal('hermesLiteDesktop', { ...bridge, closePpt: undefined })
    if (reason === '原件校验失败') assertPptx.mockImplementationOnce(() => { throw new Error('不是有效的文稿') })
    if (reason === '本机未授权') bridge.openPpt.mockResolvedValueOnce({ ok: false })
    const { methods } = open(reason === '旧版 PPT' ? '/work/旧稿.PPT' : report)
    const { message, port } = await connect()
    expect(methods()).toEqual([])
    expect(message.editable).toBe(false)
    expect(bridge.openPpt).toHaveBeenCalledTimes(reason === '本机未授权' ? 1 : 0)
    port.postMessage({ type: 'save', bytes: payload.buffer })
    port.postMessage({ type: 'loaded' })
    await waitFor(() => expect(screen.queryByText('正在加载幻灯片…')).toBeNull())
    expect(bridge.savePpt).not.toHaveBeenCalled()
  })

  it('使用原文件的路径、profile 和内容摘要授权，仅凭宿主持有的令牌保存', async () => {
    const bridge = desktop()
    const { rerender, methods, unmount } = open()
    const change = vi.fn()
    rerender(<BinaryViewer path={report} profile="设计" kind="pptx" onDirtyChange={change} />)
    const { message, port, replies } = await connect()
    expect(bridge.readLocalFile).toHaveBeenCalledExactlyOnceWith({ path: report, profile: '设计', binary: true })
    expect(bridge.openPpt).toHaveBeenCalledExactlyOnceWith({
      path: report, profile: '设计', sha256: createHash('sha256').update(payload).digest('hex'),
    })
    expect(message).toMatchObject({ type: 'open', name: '报告.pptx', editable: true })
    expect(message).not.toHaveProperty('token')
    expect(message).not.toHaveProperty('path')
    fireEvent(window, new MessageEvent('message', { data: { type: 'dirty', value: true } }))
    expect(change).not.toHaveBeenCalledWith(true)
    port.postMessage({ type: 'dirty', value: true })
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(true))
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
    const edited = new Uint8Array([1, 2, 3, 4, 5])
    port.postMessage({ type: 'save', bytes: edited.buffer, token: 'wrong-token', path: '/work/另存.pptx' })
    await waitFor(() => expect(replies).toContainEqual(expect.objectContaining({ type: 'saved', ok: true })))
    expect(assertPptx).toHaveBeenCalledTimes(2)
    expect(assertPptx).toHaveBeenNthCalledWith(1, payload.buffer)
    expect(assertPptx).toHaveBeenNthCalledWith(2, edited.buffer)
    expect(bridge.savePpt).toHaveBeenCalledExactlyOnceWith('grant-a', edited)
    expect(methods()).toEqual([])
    port.postMessage({ type: 'dirty', value: false })
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(false))
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
    unmount()
    expect(bridge.closePpt).toHaveBeenCalledExactlyOnceWith('grant-a')
  })

  it.each(['校验失败', '磁盘冲突'])('%s 时返回保存失败并保留未保存提示', async reason => {
    const bridge = desktop()
    const { unmount } = open()
    const { port, replies } = await connect()
    if (reason === '校验失败') assertPptx.mockImplementationOnce(() => { throw new Error('不是有效的文稿') })
    else bridge.savePpt.mockResolvedValueOnce({ ok: false, error: '磁盘上的文件已变动' })
    port.postMessage({ type: 'dirty', value: true })
    port.postMessage({ type: 'save', bytes: payload.buffer })
    await waitFor(() => expect(replies).toContainEqual(expect.objectContaining({ type: 'saved', ok: false })))
    expect(bridge.savePpt).toHaveBeenCalledTimes(reason === '校验失败' ? 0 : 1)
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
    unmount()
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
  })

  it('更换路径释放旧授权，原通道不能写入新文件', async () => {
    const bridge = desktop()
    const { rerender, unmount } = open()
    const old = await connect()
    bridge.openPpt.mockResolvedValueOnce({ ok: true, token: 'grant-b' })
    rerender(<BinaryViewer path="/work/新版.PPTX" profile="设计" kind="pptx" />)
    const next = await connect()
    expect(next.message.editable).toBe(true)
    expect(bridge.closePpt).toHaveBeenCalledExactlyOnceWith('grant-a')
    old.port.postMessage({ type: 'save', bytes: payload.buffer })
    next.port.postMessage({ type: 'save', bytes: payload.buffer })
    await waitFor(() => expect(next.replies).toContainEqual(expect.objectContaining({ type: 'saved', ok: true })))
    expect(bridge.savePpt).toHaveBeenCalledExactlyOnceWith('grant-b', payload)
    unmount()
    expect(bridge.closePpt).toHaveBeenLastCalledWith('grant-b')
  })

  it('旧 profile 的授权迟到时立即释放，不改变新 profile 的只读状态', async () => {
    const bridge = desktop()
    let finish!: (result: { ok: boolean; token: string }) => void
    bridge.openPpt.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce({ ok: false })
    const { rerender } = open()
    await waitFor(() => expect(bridge.openPpt).toHaveBeenCalledOnce())
    rerender(<BinaryViewer path={report} profile="产品" kind="pptx" />)
    const { message } = await connect()
    expect(message.editable).toBe(false)
    await act(async () => { finish({ ok: true, token: 'late-grant' }) })
    await waitFor(() => expect(bridge.closePpt).toHaveBeenCalledExactlyOnceWith('late-grant'))
    expect(bridge.savePpt).not.toHaveBeenCalled()
  })
})

describe('PPT 预览边界', () => {
  it.each([
    [403, 0, 'Hermes 无法读取'],
    [200, 500 * MiB + 1, '500 MiB。文件过大，无法预览，请在文件所在电脑上打开。'],
    [413, 0, '文件过大，无法预览，请在文件所在电脑上打开。'],
  ] as const)('HEAD 已拒绝读取时不下载正文（HTTP %s，字节 %s）', async (status, size, message) => {
    const { methods } = preview(() => head(size, status))
    expect((await screen.findByRole('alert')).textContent).toContain(message)
    expect(methods()).toEqual(['HEAD'])
    expect(screen.queryByRole('button', { name: '继续预览' })).toBeNull()
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
  })

  it('100 MiB 仍直接预览', async () => {
    const { methods } = open(report, 100 * MiB)
    await screen.findByTitle('PowerPoint')
    expect(methods()).toEqual(['HEAD', 'GET'])
  })

  it.each([[100 * MiB + 1, report], [500 * MiB, '/work/旧稿.PPT']] as const)('大小为 %s 时，确认后才读取 %s 的正文', async (size, path) => {
    const { methods } = open(path, size)
    const proceed = await screen.findByRole('button', { name: '继续预览' })
    expect(methods()).toEqual(['HEAD'])
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
    fireEvent.click(proceed)
    await screen.findByTitle('PowerPoint')
    expect(methods()).toEqual(['HEAD', 'GET'])
  })

  it('取消不会下载，重新检查按最新文件大小决定是否继续', async () => {
    let size = 120 * MiB
    const { methods } = preview(method => method === 'HEAD' ? head(size) : new Response(payload))
    fireEvent.click(await screen.findByRole('button', { name: /取消/ }))
    const check = await screen.findByRole('button', { name: '重新检查' })
    expect(methods()).toEqual(['HEAD'])
    size = 1024
    fireEvent.click(check)
    await screen.findByTitle('PowerPoint')
    expect(methods()).toEqual(['HEAD', 'HEAD', 'GET'])
  })

  it.each([['产品', report], ['设计', '/work/另一个.pptx']])('已确认的下载不授权另一个 profile 或文件（%s、%s）', async (profile, path) => {
    let finish!: (response: Response) => void
    const { fetch, methods, rerender } = preview(method => method === 'HEAD'
      ? head(150 * MiB) : new Promise<Response>(resolve => { finish = resolve }))
    fireEvent.click(await screen.findByRole('button', { name: '继续预览' }))
    await waitFor(() => expect(methods()).toEqual(['HEAD', 'GET']))
    const signal = fetch.mock.calls[1][1]?.signal
    rerender(<BinaryViewer path={path} profile={profile} kind="pptx" />)
    expect(signal?.aborted).toBe(true)
    finish(new Response(payload))
    await screen.findByRole('button', { name: '继续预览' })
    expect(methods()).toEqual(['HEAD', 'GET', 'HEAD'])
    const query = new URL(fetch.mock.calls[2][0], 'http://localhost').searchParams
    expect(query.get('profile')).toBe(profile)
    expect(query.get('path')).toBe(path)
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
  })

  it.each([405, 501, 200])('HEAD 不支持或没有长度（HTTP %s）时，用 GET 头判断大小，不消费待确认的正文', async status => {
    const cancel = vi.fn()
    const { methods } = preview(method => method === 'HEAD' ? head(undefined, status)
      : new Response(new ReadableStream({ cancel }), { headers: { 'Content-Length': String(101 * MiB) } }))
    await screen.findByRole('button', { name: '继续预览' })
    expect(methods()).toEqual(['HEAD', 'GET'])
    expect(cancel).toHaveBeenCalledOnce()
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
  })

  it.each([200, 413])('HEAD 之后文件变大，GET 超过上限时立即中止响应（HTTP %s）', async status => {
    const cancel = vi.fn()
    const { methods } = preview(method => method === 'HEAD' ? head(2048)
      : new Response(new ReadableStream({ cancel }), { status, headers: status === 413 ? {} : { 'Content-Length': String(500 * MiB + 1) } }))
    expect((await screen.findByRole('alert')).textContent).toContain('500 MiB。文件过大，无法预览')
    expect(methods()).toEqual(['HEAD', 'GET'])
    expect(cancel).toHaveBeenCalledOnce()
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
  })

  it('无长度流超过 100 MiB 时中止并询问，继续后超过 500 MiB 再中止且不打开查看器', async () => {
    // 每次读复用同一份数据，模拟累计大小，避免分配大文件。
    const chunk = new Uint8Array(MiB)
    const cancel = vi.fn()
    const { methods } = preview(method => {
      if (method === 'HEAD') return head()
      let sent = 0
      return new Response(new ReadableStream({
        pull(controller) {
          if (sent++ >= 501) controller.error(new Error('已超出限制，仍在读取'))
          else controller.enqueue(chunk)
        },
        cancel,
      }, { highWaterMark: 0 }))
    })
    const proceed = await screen.findByRole('button', { name: '继续预览' })
    expect(cancel).toHaveBeenCalledOnce()
    fireEvent.click(proceed)
    expect((await screen.findByRole('alert')).textContent).toContain('500 MiB。文件过大，无法预览')
    expect(methods()).toEqual(['HEAD', 'GET', 'GET'])
    expect(cancel).toHaveBeenCalledTimes(2)
    expect(screen.queryByTitle('PowerPoint')).toBeNull()
  })
})

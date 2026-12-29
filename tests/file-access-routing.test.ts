// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiveFileSync } from '../src/features/live-file/sync-engine'
import { readTextContent, writeTextContent } from '../src/services/file-text'
import { readDesktopBytes } from '../src/services/local-file'

const limit = 8 * 1024 ** 2
const profile = '设计 & QA'
const path = '/work/大文件.html'
const source = (text: string, connection = 'local') => ({
  ok: true, native: true, connection, text, binary: false, byteSize: Buffer.byteLength(text),
})
afterEach(() => vi.unstubAllGlobals())

describe('本机读取，Hermes 保存', () => {
  it.each(['md', 'html', 'csv', 'canvas', 'dbase', 'ts'])('Desktop .%s 读本机，保存完整文本和当前身份到 Hermes', async ext => {
    const file = '/work/原件.' + ext
    const readLocalFile = vi.fn(async () => source('原稿\r\n'))
    const saveLocalFile = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', { readLocalFile, saveLocalFile })
    const fetch = vi.fn(async () => Response.json({ ok: true, path: file }))
    vi.stubGlobal('fetch', fetch)
    const read = () => readTextContent(file, profile)
    const initial = await read()
    expect(initial.text).toBe('原稿\r\n')
    expect(fetch).not.toHaveBeenCalled()
    const sync = new LiveFileSync(initial.text, { read, write: async text => {
      await writeTextContent(file, text, profile, 'session-1')
    } }, { localScope: initial.localScope })
    sync.edit('已修改\r\n')
    await sync.flush()
    expect(sync.getState().status).toBe('saved')
    expect(readLocalFile).toHaveBeenCalledTimes(2)
    expect(readLocalFile).toHaveBeenCalledWith({ path: file, profile })
    expect(saveLocalFile).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/plugins/daydayos/files/write-text', expect.objectContaining({
      method: 'POST', credentials: 'include', body: JSON.stringify({ path: file, content: '已修改\r\n', owner: profile, session_id: 'session-1' }),
    }))
    await sync.dispose()
  })

  it('切换后端或文件变大时不把旧稿提交到新连接', async () => {
    for (const changed of [source('原稿', 'other'), { ...source('原稿'), byteSize: limit + 1 }]) {
      const readLocalFile = vi.fn().mockResolvedValueOnce(source('原稿')).mockResolvedValue(changed)
      vi.stubGlobal('hermesLiteDesktop', { readLocalFile })
      const read = () => readTextContent(path, profile)
      const file = await read()
      const write = vi.fn()
      const sync = new LiveFileSync(file.text, { read, write }, { localScope: file.localScope })
      sync.edit('不能覆盖')
      await sync.flush()
      expect(sync.getState().status).toBe('readonly')
      expect(write).not.toHaveBeenCalled()
      await sync.dispose()
    }
  })

  it('远程 Desktop 继续使用 Hermes，但拒绝本机读取时不切通道', async () => {
    const readLocalFile = vi.fn().mockResolvedValueOnce({ native: false }).mockResolvedValue({ native: true, ok: false, status: 403 })
    vi.stubGlobal('hermesLiteDesktop', { readLocalFile })
    const fetch = vi.fn(async () => Response.json({ text: '远程' }))
    vi.stubGlobal('fetch', fetch)
    expect((await readTextContent(path, profile)).text).toBe('远程')
    await expect(readTextContent(path, profile)).rejects.toMatchObject({ status: 403 })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('超过写入上限时显示 413，已达到上限时仍可提交。读取 413 提示在本机打开', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ path })).mockResolvedValue(new Response(null, { status: 413 }))
    vi.stubGlobal('fetch', fetch)
    const exact = '中'.repeat(Math.floor(limit / 3)) + 'ab'
    expect(Buffer.byteLength(exact)).toBe(limit)
    await writeTextContent(path, exact, profile)
    for (const file of [path, '/work/a.md']) {
      await expect(writeTextContent(file, exact + '1', profile)).rejects.toMatchObject({ status: 413, message: expect.stringContaining('8 MiB') })
    }
    expect(fetch).toHaveBeenCalledOnce()
    await expect(readTextContent('/work/a.md', profile)).rejects.toMatchObject({ status: 413, message: expect.stringMatching(/文件过大.*电脑/) })
  })

  it('字节视图只返回有效区间，分段不完整不能当成原件', async () => {
    const bytes = Uint8Array.from([0, 1, 2, 3]).subarray(1, 3)
    const readLocalFile = vi.fn().mockResolvedValueOnce({ native: true, ok: true, bytes, byteSize: 2 }).mockResolvedValue({ native: true, ok: true, bytes, byteSize: 4 })
    vi.stubGlobal('hermesLiteDesktop', { readLocalFile })
    const read = () => readDesktopBytes('/work/a.pptx', profile, new AbortController().signal)
    expect([...new Uint8Array((await read())!)]).toEqual([1, 2])
    await expect(read()).rejects.toThrow('不完整')
  })
})

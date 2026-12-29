// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileEditor } from '../src/components/FileEditor'
import type { FileContent } from '../src/domain/types'
import { HtmlPreview } from '../src/features/chat-messages/DeliveryBlocks'
import { readTextContent } from '../src/services/file-text'

Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

const limit = 8 * 1024 ** 2
const html = '<main>正文</main><footer>末尾标记</footer>'
const profile = '设计 & QA'
const path = '/work/报告 #1.html'
function reply(file: Partial<FileContent>) {
  const fetch = vi.fn(async (_url: string, _options?: RequestInit) => Response.json(file))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
function open(overrides: Partial<FileContent>, fullscreen = false) {
  const file = { path, text: html, binary: false, truncated: false, ...overrides }
  const io = { read: vi.fn(async () => file), write: vi.fn(async () => {}) }
  render(<FileEditor file={file} live={{ io }} defaultView="live" previewProfile={profile}
    previewFullscreen={fullscreen} onPreviewFullscreenChange={vi.fn()} />)
  return io
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('HTML 完整读取', () => {
  it.each([[path, true], ['/work/页面.HTM', true], ['/work/x.html.txt', false], ['/work/icon.svg', false]] as const)(
    '按扩展名请求 %s，完整 HTML 标志为 %s', async (name, full) => {
      const fetch = reply({ text: html, byteSize: limit + 1, truncated: false })
      expect(await readTextContent(name, profile)).toMatchObject({ path: name, text: html, byteSize: limit + 1, truncated: false })
      const [url, options] = fetch.mock.calls[0]
      const { pathname, searchParams } = new URL(url, location.href)
      expect(pathname).toBe('/api/fs/read-text')
      expect(searchParams.get('path')).toBe(name)
      expect(searchParams.get('profile')).toBe(profile)
      expect(searchParams.get('full_html')).toBe(full ? 'true' : null)
      expect(options?.credentials).toBe('include')
    })

  it('Hermes 拒绝完整读取时保留 413 和原因，不自动重试截断预览', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 413 }))
    vi.stubGlobal('fetch', fetch)
    await expect(readTextContent(path, profile)).rejects.toMatchObject({
      status: 413, message: expect.stringMatching(/文件过大.*无法预览/),
    })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('聊天点击预览才按会话目录和 profile 取完整 HTML，收起即移除沙箱', async () => {
    const fetch = reply({ text: html, byteSize: limit + 1, truncated: false })
    render(<HtmlPreview path="./报告 #1.html" files={{ profile, cwd: '/work/' }} />)
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '预览' }))
    const frame = await screen.findByTitle('预览 报告 #1.html')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('srcdoc')).toContain(html)
    const url = new URL(fetch.mock.calls[0][0], location.href)
    expect(url.pathname).toBe('/api/fs/read-text')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ path, profile, full_html: 'true' })
    fireEvent.click(screen.getByRole('button', { name: '收起预览' }))
    expect(frame.isConnected).toBe(false)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('聊天收到旧后端的截断响应时不创建 iframe', async () => {
    reply({ text: '<script>/* 片段 */</script>', truncated: true })
    render(<HtmlPreview path="旧版.HTM" files={{ profile, cwd: '/work' }} />)
    fireEvent.click(screen.getByRole('button', { name: '预览' }))
    await screen.findByText(/文件过大.*无法预览/)
    expect(document.querySelector('iframe')).toBeNull()
  })
})

describe('HTML 预览和写入边界', () => {
  it('完整的 8 MiB 文件允许用户确认后进入编辑', async () => {
    open({ byteSize: limit })
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    fireEvent.click(screen.getByRole('button', { name: '仍要直接编辑' }))
    const editor = await screen.findByRole('textbox', { name: `编辑文件 ${path}` }, { timeout: 3000 })
    expect(editor.getAttribute('contenteditable')).toBe('true')
  })

  it('超出一字节时完整预览，点源码才打开只读编辑器', async () => {
    const io = open({ path: '/work/页面.HTM', byteSize: limit + 1 })
    expect(screen.getByTitle('预览 页面.HTM').getAttribute('srcdoc')).toContain(html)
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(document.querySelector('.cm-editor')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '源码' }))
    const source = await screen.findByRole('textbox', { name: '查看文件 /work/页面.HTM' }, { timeout: 3000 })
    expect(source.getAttribute('aria-readonly')).toBe('true')
    expect(source.textContent).toContain('末尾标记')
    expect(document.querySelector('iframe')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '预览' }))
    expect(screen.getByTitle('预览 页面.HTM').getAttribute('srcdoc')).toContain(html)
    expect(io.write).not.toHaveBeenCalled()
  })

  it('缺 byteSize 时按 UTF-8 字节数限制编辑，完整保留中文长文末尾', () => {
    const text = '文'.repeat(Math.ceil(limit / 3)) + html
    open({ text })
    expect(document.querySelector('iframe')?.srcdoc.endsWith(html)).toBe(true)
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(document.querySelector('.cm-editor')).toBeNull()
  })

  it.each([false, true])('旧后端截断时不显示片段，也不执行 HTML（全屏 %s）', async fullscreen => {
    const io = open({ text: '<script>/* 片段 */</script>', truncated: true }, fullscreen)
    expect(screen.getByRole('alert').textContent).toMatch(/文件过大.*所在电脑/)
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.body.textContent).not.toContain('片段')
    expect(io.write).not.toHaveBeenCalled()
  })
})

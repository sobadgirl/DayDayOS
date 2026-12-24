// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileEditor } from '../src/components/FileEditor'
import type { FileContent } from '../src/domain/types'
import {
  HtmlFilePreview,
  MOBILE_VIEWPORT_WIDTH,
  PC_VIEWPORT_WIDTH,
} from '../src/features/viewers/HtmlPreview'
import { previewDocument } from '../src/features/chat-messages/DeliveryBlocks'
import type { LiveFileSource } from '../src/features/live-file/useLiveFile'

Range.prototype.getClientRects ??= function () {
  return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList
}

const sizeMap = new WeakMap<Element, { width: number; height: number }>()
const observers = new Set<{ target: Element; callback: ResizeObserverCallback }>()

function setElementSize(element: Element, width: number, height: number) {
  sizeMap.set(element, { width, height })
  Object.defineProperty(element, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => height })
  for (const entry of observers) {
    if (entry.target === element) {
      entry.callback([] as ResizeObserverEntry[], {} as ResizeObserver)
    }
  }
}

globalThis.ResizeObserver = class {
  private readonly callback: ResizeObserverCallback
  private readonly tracked = new Set<Element>()
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
  }
  observe(target: Element) {
    this.tracked.add(target)
    observers.add({ target, callback: this.callback })
  }
  unobserve(target: Element) {
    this.tracked.delete(target)
    for (const entry of observers) {
      if (entry.target === target && entry.callback === this.callback) observers.delete(entry)
    }
  }
  disconnect() {
    for (const entry of observers) {
      if (entry.callback === this.callback) observers.delete(entry)
    }
    this.tracked.clear()
  }
} as never

afterEach(() => {
  cleanup()
  observers.clear()
  document.body.style.overflow = ''
  vi.restoreAllMocks()
})

const sampleHtml = '<!doctype html><html lang="zh-CN"><head><title>演示页面</title><style>@media (max-width: 720px){body{font-size:14px}}</style></head><body><h1>你好世界</h1><button id="go">点击</button></body></html>'

const liveSource = (text: string): LiveFileSource => ({
  io: {
    read: vi.fn(async () => ({ text })),
    write: vi.fn(async () => {}),
  },
})

describe('HTML file preview', () => {
  it('opens .html files in preview mode with sandboxed iframe, PC/Mobile switch, and PC-only fullscreen button', async () => {
    const file: FileContent = { path: '/work/11-网页.html', text: sampleHtml, binary: false, truncated: false }
    render(<FileEditor file={file} live={liveSource(sampleHtml)} defaultView="live" />)

    const previewTab = screen.getByRole('button', { name: '预览', exact: true })
    expect(previewTab.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '编辑', exact: true })).toBeTruthy()
    expect(screen.getByRole('button', { name: '源码', exact: true })).toBeTruthy()

    const iframe = screen.getByTitle('预览 11-网页.html') as HTMLIFrameElement
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe.getAttribute('srcdoc')).toContain('你好世界')
    expect(iframe.getAttribute('srcdoc')).toContain("connect-src https:; form-action 'none'")

    const pcBtn = screen.getByRole('button', { name: 'PC 端' })
    const mobileBtn = screen.getByRole('button', { name: '移动端' })
    const fullscreenBtn = screen.getByRole('button', { name: '全屏查看' }) as HTMLButtonElement
    const deviceGroup = screen.getByRole('group', { name: '预览设备' })
    expect(pcBtn.getAttribute('aria-pressed')).toBe('true')
    expect(mobileBtn.getAttribute('aria-pressed')).toBe('false')
    expect(fullscreenBtn.disabled).toBe(false)
    // 全屏入口位于 PC/移动端切换组左侧。
    expect(fullscreenBtn.compareDocumentPosition(deviceGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // 切换到移动端后保持同一个 iframe 实例，不丢失页面状态，且将全屏按钮置为禁用。
    fireEvent.click(mobileBtn)
    expect(mobileBtn.getAttribute('aria-pressed')).toBe('true')
    expect(pcBtn.getAttribute('aria-pressed')).toBe('false')
    expect(fullscreenBtn.disabled).toBe(true)

    const iframeAfterToggle = screen.getByTitle('预览 11-网页.html') as HTMLIFrameElement
    expect(iframeAfterToggle).toBe(iframe)
    expect(iframeAfterToggle.style.width).toBe(`${MOBILE_VIEWPORT_WIDTH}px`)
    expect(document.querySelector('.html-preview-stage')?.getAttribute('data-device')).toBe('mobile')

    // 切回 PC 端恢复全屏按钮可用。
    fireEvent.click(pcBtn)
    expect(fullscreenBtn.disabled).toBe(false)
    expect(document.querySelector('.html-preview-stage')?.getAttribute('data-device')).toBe('pc')
  })

  it('scales PC preview from a 1280px desktop viewport inside narrow panes without a nested chrome bar or overflow', () => {
    render(<HtmlFilePreview text={sampleHtml} title="demo.html" />)
    const stage = document.querySelector('.html-preview-stage') as HTMLElement
    const iframe = screen.getByTitle('预览 demo.html') as HTMLIFrameElement

    act(() => { setElementSize(stage, 666, 600) })
    expect(stage.getAttribute('data-scaled')).toBe('true')
    expect(document.querySelector('.html-preview-chrome')).toBeNull()
    expect(iframe.style.width).toBe(`${PC_VIEWPORT_WIDTH}px`)
    expect(iframe.style.transform).toContain('scale(0.5)')
    const frameSlot = document.querySelector('.html-preview-frame-slot') as HTMLElement
    expect(parseInt(frameSlot.style.width, 10)).toBeLessThanOrEqual(666 - 24 - 2)
    expect(parseInt(frameSlot.style.height, 10)).toBeLessThanOrEqual(600 - 24 - 2)

    act(() => { setElementSize(stage, 1440, 800) })
    expect(stage.getAttribute('data-scaled')).toBeNull()
    expect(iframe.style.transform).toBe('')
  })

  it('opens PC fullscreen portal, supports refresh, closes on Escape or iframe postMessage, and restores focus', async () => {
    const file: FileContent = { path: '/work/demo.html', text: sampleHtml, binary: false, truncated: false }
    render(<FileEditor file={file} live={liveSource(sampleHtml)} defaultView="live" />)

    const enterBtn = screen.getByRole('button', { name: '全屏查看' })
    enterBtn.focus()
    fireEvent.click(enterBtn)

    const dialog = screen.getByRole('dialog', { name: 'demo.html PC 端全屏预览' })
    expect(document.body.style.overflow).toBe('hidden')
    const fullscreenIframe = within(dialog).getByTitle('全屏预览 demo.html') as HTMLIFrameElement
    expect(fullscreenIframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(fullscreenIframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(screen.getByText('正在全屏查看 PC 端预览')).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '退出全屏' }))

    // 刷新会重新挂载 iframe 以重置页面脚本状态。
    fireEvent.click(within(dialog).getByRole('button', { name: '刷新全屏预览' }))
    const reloadedIframe = within(dialog).getByTitle('全屏预览 demo.html') as HTMLIFrameElement
    expect(reloadedIframe).not.toBe(fullscreenIframe)

    // 按 Esc 关闭全屏并恢复焦点。
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'demo.html PC 端全屏预览' })).toBeNull()
    expect(document.body.style.overflow).toBe('')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '全屏查看' })))

    // 验证来自全屏 iframe 内部的 Escape 转发消息（token 匹配时关闭，不匹配时忽略）。
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const reopenedDialog = screen.getByRole('dialog', { name: 'demo.html PC 端全屏预览' })
    const reopenedFrame = within(reopenedDialog).getByTitle('全屏预览 demo.html') as HTMLIFrameElement
    const srcdoc = reopenedFrame.getAttribute('srcdoc') ?? ''
    const match = /token:"([^"]+)",type:'escape'/.exec(srcdoc)
    expect(match?.[1]).toBeTruthy()
    const token = match![1]

    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        source: reopenedFrame.contentWindow,
        data: { token: 'wrong-token', type: 'escape' },
      }))
    })
    expect(screen.getByRole('dialog', { name: 'demo.html PC 端全屏预览' })).toBeTruthy()

    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        source: reopenedFrame.contentWindow,
        data: { token, type: 'escape' },
      }))
    })
    expect(screen.queryByRole('dialog', { name: 'demo.html PC 端全屏预览' })).toBeNull()
  })

  it('reloads inline preview on refresh click and hides HTML preview controls in source mode', async () => {
    const file: FileContent = { path: '/work/demo.html', text: sampleHtml, binary: false, truncated: false }
    render(<FileEditor file={file} live={liveSource(sampleHtml)} defaultView="live" />)

    const iframe = screen.getByTitle('预览 demo.html')
    fireEvent.click(screen.getByRole('button', { name: '刷新预览' }))
    expect(screen.getByTitle('预览 demo.html')).not.toBe(iframe)

    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(screen.queryByRole('group', { name: '预览设备' })).toBeNull()
    expect(screen.queryByRole('button', { name: '全屏查看' })).toBeNull()
    expect(screen.getByText('HTML')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '预览', exact: true }))
    expect(screen.getByRole('group', { name: '预览设备' })).toBeTruthy()
  })

  it('keeps chat previewDocument escape forwarding opt-in', () => {
    expect(previewDocument(sampleHtml, 'tok-a')).not.toContain("type:'escape'")
    expect(previewDocument(sampleHtml, 'tok-b', { forwardEscape: true })).toContain('token:"tok-b",type:\'escape\'')
  })

  it('supports controlled URL-backed fullscreen transitions (refresh in fullscreen, back exits, source clears)', () => {
    const file: FileContent = { path: '/work/demo.html', text: sampleHtml, binary: false, truncated: false }
    const onChange = vi.fn()
    const { rerender } = render(
      <FileEditor file={file} live={liveSource(sampleHtml)} defaultView="live" previewFullscreen onPreviewFullscreenChange={onChange} />,
    )

    // 刷新时 URL 带 fullscreen=1 直接恢复全屏。
    expect(screen.getByRole('dialog', { name: 'demo.html PC 端全屏预览' })).toBeTruthy()

    // 浏览器返回导致 previewFullscreen 变为 false 时立即退出全屏。
    rerender(
      <FileEditor file={file} live={liveSource(sampleHtml)} defaultView="live" previewFullscreen={false} onPreviewFullscreenChange={onChange} />,
    )
    expect(screen.queryByRole('dialog', { name: 'demo.html PC 端全屏预览' })).toBeNull()

    // 点击全屏按钮仅通知外部更新 URL，不私自绕过受控状态。
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    expect(onChange).toHaveBeenLastCalledWith(true)
    expect(screen.queryByRole('dialog', { name: 'demo.html PC 端全屏预览' })).toBeNull()

    // 受控全屏态下切到源码会通知外部清除 fullscreen 参数。
    rerender(
      <FileEditor file={file} live={liveSource(sampleHtml)} defaultView="live" previewFullscreen onPreviewFullscreenChange={onChange} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(onChange).toHaveBeenLastCalledWith(false)
  })

  it('keeps non-HTML files from clearing URL fullscreen while controlled', () => {
    const onChange = vi.fn()
    const mdFile: FileContent = { path: '/work/note.md', text: '# Hello', binary: false, truncated: false }
    render(<FileEditor file={mdFile} previewFullscreen onPreviewFullscreenChange={onChange} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('supports .htm extension and keeps SVG rendering as static img without HTML device controls', () => {
    const { rerender } = render(<FileEditor file={{ path: '/work/page.HTM', text: sampleHtml, binary: false, truncated: false }} />)
    expect(screen.getByRole('button', { name: '预览', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('group', { name: '预览设备' })).toBeTruthy()

    rerender(<FileEditor file={{ path: '/work/icon.svg', text: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', binary: false, truncated: false }} />)
    expect(screen.getByRole('button', { name: '预览', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('group', { name: '预览设备' })).toBeNull()
    expect(screen.getByAltText('icon.svg')).toBeTruthy()
  })
})

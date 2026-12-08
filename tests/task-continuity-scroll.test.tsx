// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { FileEditor } from '../src/components/FileEditor'
import { createFileEditorState, ProjectFileEditorState } from '../src/components/file-editor-state'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element> }>()
class TestResizeObserver {
  entry: { callback: ResizeObserverCallback; targets: Set<Element> }
  constructor(callback: ResizeObserverCallback) { this.entry = { callback, targets: new Set() }; observers.add(this.entry) }
  observe(target: Element) { this.entry.targets.add(target) }
  unobserve(target: Element) { this.entry.targets.delete(target) }
  disconnect() { observers.delete(this.entry) }
}
function resized(node: HTMLElement) {
  act(() => { for (const observer of [...observers]) if (observer.targets.has(node)) observer.callback([{ target: node, contentRect: node.getBoundingClientRect() } as ResizeObserverEntry], {} as ResizeObserver) })
}
const rect = (top: number, height: number, width = 600) => ({ top, bottom: top + height, left: 0, right: width, width, height, x: 0, y: top, toJSON() {} })
function layout(node: HTMLElement, blocks: Record<string, [number, number]>, total = 2200) {
  const size = { width: 1000, height: 400, total, blocks }
  Object.defineProperties(node, {
    clientWidth: { configurable: true, get: () => size.width }, clientHeight: { configurable: true, get: () => size.height },
    scrollHeight: { configurable: true, get: () => size.total }, scrollTop: { configurable: true, writable: true, value: 0 },
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    if (this === node) return rect(0, size.height, size.width)
    const block = size.blocks[this.textContent?.trim() ?? '']
    return block && node.contains(this) ? rect(block[0] - node.scrollTop, block[1], size.width) : rect(0, 0)
  })
  resized(node)
  return size
}
function props(): ChatViewProps {
  return { bot: { id: 'dev', name: '开发', group: '', subtitle: '', description: '', emoji: 'D', accent: '#fff', online: true, lastSeen: '' },
    session: { id: 'a', profile: 'dev', title: '任务', preview: '' }, messages: [{ id: 'message-a', role: 'assistant', text: '前段\n\n正在核对的段落\n\n后段', createdAt: '' }], isStreaming: false,
    sessions: [], onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn() }
}
beforeEach(() => {
  clearConversationDrafts(); observers.clear(); vi.stubGlobal('ResizeObserver', TestResizeObserver)
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn(function (this: HTMLElement, options: ScrollToOptions) { this.scrollTop = Math.max(0, Math.min(options.top ?? 0, this.scrollHeight - this.clientHeight)) }) })
})
afterEach(() => { cleanup(); clearConversationDrafts(); vi.restoreAllMocks(); vi.unstubAllGlobals(); observers.clear() })

describe('reading continuity when the mounted workspace changes size', () => {
  it('keeps the visible message paragraph and draft when earlier paragraphs reflow', () => {
    render(<ChatView {...props()} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    const input = screen.getByRole('textbox', { name: '发送消息给 开发' })
    fireEvent.change(input, { target: { value: '尚未发送的问题' } })
    node.scrollTop = 180; fireEvent.scroll(node)
    size.width = 500; size.total = 2600; size.blocks = { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }
    resized(node)
    expect(node.scrollTop).toBe(580)
    expect(input).toHaveProperty('value', '尚未发送的问题')
  })

  it('keeps a relative place inside one long paragraph instead of its old pixel offset', () => {
    const p = props(); p.messages[0].text = '长段正文'
    render(<ChatView {...p} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 长段正文: [100, 1000] })
    node.scrollTop = 500; fireEvent.scroll(node)
    size.width = 500; size.total = 3200; size.blocks = { 长段正文: [100, 2000] }; resized(node)
    expect(node.scrollTop).toBe(900)
  })

  it('keeps following the latest only when it was already following before the resize', () => {
    render(<ChatView {...props()} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    size.height = 250; size.total = 2700; resized(node)
    expect(node.scrollTop).toBe(2450)
    expect(screen.queryByRole('button', { name: '回到最新消息 ↓' })).toBeNull()
  })

  it('does not replace a reading anchor with a hidden zero-size scroll or streamed suffix', () => {
    const p = props(), view = render(<div><ChatView {...p} /></div>)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    view.rerender(<div hidden><ChatView {...p} messages={[...p.messages, { id: 'suffix', role: 'assistant', text: '后台追加', createdAt: '' }]} /></div>)
    size.width = 0; size.height = 0; node.scrollTop = 0; resized(node); fireEvent.scroll(node)
    size.width = 500; size.height = 400; size.blocks = { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }
    view.rerender(<div><ChatView {...p} /></div>); resized(node)
    expect(node.scrollTop).toBe(580)
  })

  it('handles a layout scroll arriving before ResizeObserver without loading older history', () => {
    const onLoadOlder = vi.fn(async () => {})
    render(<ChatView {...props()} hasOlder onLoadOlder={onLoadOlder} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    size.width = 500; size.blocks = { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }
    node.scrollTop = 0; fireEvent.scroll(node); resized(node)
    expect(node.scrollTop).toBe(580)
    expect(onLoadOlder).not.toHaveBeenCalled()
  })

  it('lets a real wheel after reflow establish the new reading position before the observer runs', () => {
    render(<ChatView {...props()} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    size.width = 500; size.blocks = { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }
    fireEvent.wheel(node, { deltaY: 100 })
    node.scrollTop += 100; fireEvent.scroll(node); resized(node)
    expect(node.scrollTop).toBe(680)
  })

  it('does not double compensate when a prepend and a resize share a render', () => {
    const p = props(), onLoadOlder = vi.fn(() => new Promise<void>(() => {})), view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node); fireEvent.click(screen.getByRole('button', { name: '加载更早消息' }))
    size.width = 500; size.total = 3000; size.blocks = { 前段: [400, 580], 正在核对的段落: [1000, 180], 后段: [1200, 180] }
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'older', role: 'user', text: '更早内容', createdAt: '' }, ...p.messages]} />)
    resized(node)
    expect(node.scrollTop).toBe(980)
  })

  it('keeps the position when the older message joins the same assistant turn', () => {
    const p = props(), onLoadOlder = vi.fn(() => new Promise<void>(() => {})), view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node); fireEvent.click(screen.getByRole('button', { name: '加载更早消息' }))
    size.width = 500; size.total = 3000; size.blocks = { 前段: [400, 580], 正在核对的段落: [1000, 180], 后段: [1200, 180] }
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'older', role: 'assistant', text: '更早内容', createdAt: '' }, ...p.messages]} />)
    resized(node)
    expect(node.scrollTop).toBe(980)
  })

  it('clears the old message anchor when the native identity changes', () => {
    const p = props(), view = render(<ChatView {...p} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    view.rerender(<ChatView {...p} session={{ ...p.session!, id: 'b' }} />)
    size.width = 500; size.total = 2700; resized(node)
    expect(node.scrollTop).toBe(2300)
    expect(screen.queryByRole('button', { name: '回到最新消息 ↓' })).toBeNull()
  })

  it('does not apply an old long-block ratio to replacement content', () => {
    const p = props(); p.messages[0].text = '长段正文'
    const view = render(<ChatView {...p} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 长段正文: [100, 1000] })
    node.scrollTop = 500; fireEvent.scroll(node)
    size.width = 500; size.total = 3200; size.blocks = { 新正文: [100, 2000] }
    view.rerender(<ChatView {...p} messages={[{ ...p.messages[0], text: '新正文' }]} />); resized(node)
    expect(node.scrollTop).toBe(500)
  })

  it('does not resume following when resize makes a manual reading position near the new bottom', () => {
    const p = props(), view = render(<ChatView {...p} />)
    const node = screen.getByRole('region', { name: '对话记录' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    size.width = 1400; size.total = 620; resized(node); fireEvent.scroll(node)
    expect(node.scrollTop).toBe(180)
    size.total = 1000
    view.rerender(<ChatView {...p} messages={[...p.messages, { id: 'new', role: 'assistant', text: '新的回复', createdAt: '' }]} />)
    expect(node.scrollTop).toBe(180)
    expect(screen.getByRole('button', { name: '回到最新消息 ↓' })).toBeTruthy()
  })

  it('keeps a file paragraph nearby after resize even when keyboard focus remains in a chat input', () => {
    render(<><textarea aria-label="聊天草稿" /><FileEditor file={{ path: '/work/read.md', text: '前段\n\n正在核对的段落\n\n后段', binary: false, truncated: false }} /></>)
    const node = screen.getByRole('region', { name: 'Markdown 阅读内容' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    const input = screen.getByRole('textbox', { name: '聊天草稿' }); input.focus()
    node.scrollTop = 180; fireEvent.wheel(node, { deltaY: 180 }); fireEvent.scroll(node)
    size.width = 500; size.blocks = { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }; resized(node)
    expect(node.scrollTop).toBe(580)
    expect(document.activeElement).toBe(input)
  })

  it('anchors source by original lines without altering the source text or edit draft', () => {
    const text = '前段\r\n正在核对的源代码\r\n后段\r\n'
    const onSave = vi.fn()
    render(<FileEditor file={{ path: '/work/read.md', text, binary: false, truncated: false }} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    const node = screen.getByRole('region', { name: '文件源码内容' }), size = layout(node, { 前段: [0, 180], 正在核对的源代码: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    size.width = 500; size.blocks = { 前段: [0, 580], 正在核对的源代码: [600, 180], 后段: [800, 180] }; resized(node)
    expect(node.scrollTop).toBe(580)
    expect(node.textContent).toBe(text)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    // The native textarea DOM normalizes line endings; merely opening/canceling
    // it must not change the preserved source or produce a write.
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/read.md' })).toHaveProperty('value', text.replace(/\r\n/g, '\n'))
    fireEvent.click(screen.getByRole('button', { name: '取消编辑' }))
    expect(screen.getByRole('region', { name: '文件源码内容' }).textContent).toBe(text)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('keeps the file anchor through hidden zero sizes and a layout scroll before observation', () => {
    const file = { path: '/work/read.md', text: '前段\n\n正在核对的段落\n\n后段', binary: false, truncated: false }
    const view = render(<div><FileEditor file={file} /></div>)
    const node = screen.getByRole('region', { name: 'Markdown 阅读内容' }), size = layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    view.rerender(<div hidden><FileEditor file={file} /></div>)
    size.width = 0; size.height = 0; node.scrollTop = 0; resized(node); fireEvent.scroll(node)
    size.width = 500; size.height = 400; size.blocks = { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }
    view.rerender(<div><FileEditor file={file} /></div>); fireEvent.scroll(node); resized(node)
    expect(node.scrollTop).toBe(580)
  })

  it('does not restore another file owner or path into the new file', () => {
    const file = { path: '/work/read.md', text: '前段\n\n正在核对的段落\n\n后段', binary: false, truncated: false }
    const view = render(<FileEditor file={file} contextKey="owner-a" />)
    const node = screen.getByRole('region', { name: 'Markdown 阅读内容' })
    layout(node, { 前段: [0, 180], 正在核对的段落: [200, 180], 后段: [400, 180] })
    node.scrollTop = 180; fireEvent.scroll(node)
    view.rerender(<FileEditor file={{ ...file, path: '/other/read.md' }} contextKey="owner-b" />)
    const next = screen.getByRole('region', { name: 'Markdown 阅读内容' })
    layout(next, { 前段: [0, 580], 正在核对的段落: [600, 180], 后段: [800, 180] }); resized(next)
    expect(next).not.toBe(node)
    expect(next.scrollTop).toBe(0)
  })

  it('keeps the active editing caret reachable after resize without changing draft or selection', () => {
    const text = 'line\n'.repeat(80)
    render(<FileEditor file={{ path: '/work/edit.md', text, binary: false, truncated: false }} onSave={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    const input = screen.getByRole('textbox', { name: '编辑文件 /work/edit.md' }) as HTMLTextAreaElement
    const size = layout(input, {}, 2000)
    input.focus(); input.setSelectionRange(300, 305, 'forward'); fireEvent.select(input)
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function () {
      if (this === input) return rect(0, size.height, size.width)
      if (this.tagName === 'SPAN' && this.parentElement?.getAttribute('aria-hidden') === 'true') return rect(900, 20)
      return rect(0, 0)
    })
    size.width = 400; size.height = 100; resized(input)
    expect(input.scrollTop).toBeGreaterThan(800)
    expect(input.value).toBe(text)
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([300, 305, 'forward'])
    expect(document.activeElement).toBe(input)
    expect(document.querySelector('div[aria-hidden="true"][style*="visibility"]')).toBeNull()
  })

  it('does not focus or scroll to the caret of an inactive editor while another task is active', () => {
    const text = 'line\n'.repeat(80)
    render(<><textarea aria-label="另一个任务" /><FileEditor file={{ path: '/work/edit.md', text, binary: false, truncated: false }} onSave={vi.fn()} /></>)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    const input = screen.getByRole('textbox', { name: '编辑文件 /work/edit.md' }) as HTMLTextAreaElement, other = screen.getByRole('textbox', { name: '另一个任务' })
    const size = layout(input, {}, 2000)
    input.scrollTop = 180; input.setSelectionRange(300, 305); fireEvent.scroll(input); other.focus()
    size.width = 400; resized(input)
    expect(document.activeElement).toBe(other)
    expect(input.scrollTop).toBe(180)
    expect(input.value).toBe(text)
  })

  it('restores an existing shared edit selection on first reveal, then respects newer selection on resize', () => {
    const text = 'line\n'.repeat(80), editor = createFileEditorState(text)
    editor.update({ editing: true, draft: text + '保留的草稿' })
    editor.editPosition.selection = { start: 20, end: 28, direction: 'backward' }
    const body = <ProjectFileEditorState.Provider value={editor}><FileEditor file={{ path: '/work/edit.md', text, binary: false, truncated: false }} onSave={vi.fn()} /></ProjectFileEditorState.Provider>
    const view = render(<div hidden>{body}</div>)
    const input = screen.getByRole('textbox', { hidden: true }) as HTMLTextAreaElement, size = layout(input, {}, 2000)
    view.rerender(<div>{body}</div>); resized(input)
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([20, 28, 'backward'])
    input.setSelectionRange(42, 49, 'forward'); fireEvent.select(input)
    size.width = 500; resized(input)
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([42, 49, 'forward'])
    expect(input.value).toBe(text + '保留的草稿')
  })
})

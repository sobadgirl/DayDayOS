// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { FileEditor } from '../src/components/FileEditor'
import { createFileEditorState, ProjectFileEditorState } from '../src/components/file-editor-state'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'
import type { LiveFileSource } from '../src/features/live-file/useLiveFile'

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }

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

  it('keeps an open file mounted without stealing keyboard focus from a chat input', async () => {
    render(<><textarea aria-label="聊天草稿" /><FileEditor file={{ path: '/work/read.md', text: '前段\n\n正在核对的段落\n\n后段', binary: false, truncated: false }} /></>)
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/read.md' }, { timeout: 3000 })
    const input = screen.getByRole('textbox', { name: '聊天草稿' }); input.focus()
    expect(viewer.textContent).toContain('正在核对的段落')
    expect(document.activeElement).toBe(input)
  })

  it('preserves original CRLF source lines across reading/source/editing switches without writing', async () => {
    const text = '前段\r\n正在核对的源代码\r\n后段\r\n'
    const write = vi.fn(async () => {})
    const live: LiveFileSource = { io: { read: vi.fn(async () => ({ text })), write } }
    render(<FileEditor file={{ path: '/work/read.md', text, binary: false, truncated: false }} live={live} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/read.md' }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    const sourceNode = await screen.findByRole('textbox', { name: '编辑文件 /work/read.md' })
    expect(EditorView.findFromDOM(sourceNode)!.state.doc.toString()).toBe('前段\n正在核对的源代码\n后段\n')
    fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
    const editNode = await screen.findByRole('textbox', { name: '编辑文件 /work/read.md' })
    expect(EditorView.findFromDOM(editNode)!.state.doc.toString()).toBe('前段\n正在核对的源代码\n后段\n')
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(write).not.toHaveBeenCalled()
  })

  it('keeps the mounted file editor instance through hidden zero-size toggles', async () => {
    const file = { path: '/work/read.md', text: '前段\n\n正在核对的段落\n\n后段', binary: false, truncated: false }
    const view = render(<div><FileEditor file={file} /></div>)
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/read.md' }, { timeout: 3000 })
    const cm = EditorView.findFromDOM(viewer)!
    view.rerender(<div hidden><FileEditor file={file} /></div>)
    view.rerender(<div><FileEditor file={file} /></div>)
    expect(screen.getByRole('textbox', { name: '查看文件 /work/read.md' })).toBe(viewer)
    expect(EditorView.findFromDOM(viewer)).toBe(cm)
  })

  it('mounts a fresh editor when file owner contextKey or path changes', async () => {
    const file = { path: '/work/read.md', text: '前段\n\n正在核对的段落\n\n后段', binary: false, truncated: false }
    const view = render(<FileEditor file={file} contextKey="owner-a" />)
    const node = await screen.findByRole('textbox', { name: '查看文件 /work/read.md' }, { timeout: 3000 })
    const firstView = EditorView.findFromDOM(node)!
    act(() => { firstView.dispatch({ selection: { anchor: 5, head: 10 } }) })
    view.rerender(<FileEditor file={{ ...file, path: '/other/read.md' }} contextKey="owner-b" />)
    const next = await screen.findByRole('textbox', { name: '查看文件 /other/read.md' }, { timeout: 3000 })
    expect(next).not.toBe(node)
    expect(EditorView.findFromDOM(next)!.state.selection.main.from).toBe(0)
  })

  it('keeps an active CodeMirror draft and selection without stealing focus from another active input', async () => {
    const text = 'line\n'.repeat(40)
    const live: LiveFileSource = { io: { read: vi.fn(async () => ({ text })), write: vi.fn(async () => {}) } }
    render(<><textarea aria-label="另一个任务" /><FileEditor file={{ path: '/work/edit.md', text, binary: false, truncated: false }} live={live} /></>)
    await screen.findByRole('textbox', { name: '查看文件 /work/edit.md' }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
    const dom = await screen.findByRole('textbox', { name: '编辑文件 /work/edit.md' })
    const editor = EditorView.findFromDOM(dom)!, other = screen.getByRole('textbox', { name: '另一个任务' })
    act(() => { editor.dispatch({ selection: { anchor: 40, head: 45 } }) })
    other.focus()
    expect(document.activeElement).toBe(other)
    expect(editor.state.selection.main.from).toBe(40)
    expect(editor.state.selection.main.to).toBe(45)
  })

  it('keeps shared markdownView mode across hidden toggles without resetting unsaved live selection or text', async () => {
    const text = 'line\n'.repeat(40), editorState = createFileEditorState()
    editorState.update({ markdownView: 'live' })
    const live: LiveFileSource = { io: { read: vi.fn(async () => ({ text })), write: vi.fn(async () => {}) } }
    const body = <ProjectFileEditorState.Provider value={editorState}><FileEditor file={{ path: '/work/edit.md', text, binary: false, truncated: false }} live={live} /></ProjectFileEditorState.Provider>
    const view = render(<div hidden>{body}</div>)
    const dom = await screen.findByRole('textbox', { hidden: true, name: '编辑文件 /work/edit.md' }, { timeout: 3000 })
    const cm = EditorView.findFromDOM(dom)!
    act(() => { cm.dispatch({ changes: { from: cm.state.doc.length, insert: '保留的草稿' }, selection: { anchor: 20, head: 28 } }) })
    view.rerender(<div>{body}</div>)
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/edit.md' })).toBe(dom)
    expect(cm.state.selection.main.from).toBe(20)
    expect(cm.state.selection.main.to).toBe(28)
    expect(cm.state.doc.toString()).toBe(text + '保留的草稿')
  })
})

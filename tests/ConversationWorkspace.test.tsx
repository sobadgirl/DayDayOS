// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConversationWorkspace } from '../src/components/ConversationWorkspace'

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }

let resizeObservers: Array<{ callback: ResizeObserverCallback; nodes: Set<Element> }>
beforeEach(() => {
  resizeObservers = []
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1038 } as DOMRect)
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })))
  vi.stubGlobal('ResizeObserver', class {
    row: (typeof resizeObservers)[number]
    constructor(callback: ResizeObserverCallback) { this.row = { callback, nodes: new Set() }; resizeObservers.push(this.row) }
    observe(node: Element) { this.row.nodes.add(node) }
    unobserve(node: Element) { this.row.nodes.delete(node) }
    disconnect() { this.row.nodes.clear() }
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const document = { path: '/work/a.md', text: '# 工作材料\n\n继续原来的讨论。', binary: false, truncated: false }
const fileItem = { name: 'a.md', path: document.path, kind: 'file' as const, meta: '' }
function setup(initialFile = true) {
  const props = {
    cwd: '/work', path: '/work', files: [fileItem], contextKey: 'designer:session', loading: false, fileLoading: false,
    onRetry: vi.fn(), onRetryFile: vi.fn(), onNavigate: vi.fn(), onOpenFile: vi.fn(), onCloseFile: vi.fn(),
    loadFolder: vi.fn(async () => []), onSave: vi.fn(), onDirtyChange: vi.fn(),
  }
  const content = (hasFile: boolean) => <ConversationWorkspace {...props} filePath={hasFile ? document.path : undefined} file={hasFile ? document : null}>
    {({ onOpenFiles }) => <div><textarea aria-label="聊天草稿" defaultValue="讨论这份材料" /><button type="button" onClick={onOpenFiles}>查看目录</button></div>}
  </ConversationWorkspace>
  const view = render(content(initialFile))
  return { ...view, ...props, changeFile: (hasFile: boolean) => view.rerender(content(hasFile)) }
}
function resize(node: Element, width: number) {
  act(() => { for (const observer of resizeObservers) if (observer.nodes.has(node)) observer.callback([{ target: node, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver) })
}
describe('conversation materials on laptop space', () => {
  it('keeps conversation and files available together, then switches their outer tabs at compact width', async () => {
    const subject = setup(false)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '查看目录' }))
    expect(screen.getByRole('button', { name: 'a.md', exact: true })).toBeTruthy()
    const workspace = subject.container.querySelector('.conversation-workspace')!
    resize(workspace, 780)
    const tabs = within(screen.getByRole('navigation', { name: '工作区面板' }))
    expect(tabs.getAllByRole('button').map(tab => tab.textContent)).toEqual(['对话', '产物与文件'])
    fireEvent.click(tabs.getByRole('button', { name: '对话', exact: true }))
    expect(screen.queryByRole('button', { name: 'a.md', exact: true })).toBeNull()
    fireEvent.click(tabs.getByRole('button', { name: '产物与文件', exact: true }))
    expect(screen.getByRole('button', { name: 'a.md', exact: true })).toBeTruthy()
    subject.changeFile(true)
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    expect(viewer.textContent).toContain('继续原来的讨论。')
    expect(viewer.getAttribute('aria-readonly')).toBe('true')
  })

  it('keeps the side bar closed until reopened and returns from a file without writing', async () => {
    const subject = setup()
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    expect(viewer.textContent).toContain('继续原来的讨论。')
    fireEvent.click(screen.getByRole('button', { name: '返回文件树' }))
    expect(subject.onCloseFile).toHaveBeenCalledTimes(1)
    subject.changeFile(false)
    fireEvent.click(screen.getByRole('button', { name: '关闭侧栏' }))
    expect(screen.queryByRole('button', { name: 'a.md', exact: true })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '查看目录' }))
    expect(screen.getByRole('button', { name: 'a.md', exact: true })).toBeTruthy()
    expect(subject.onSave).not.toHaveBeenCalled()
  })

  it('switches by actual available width without unmounting the read-only document or conversation draft', async () => {
    const subject = setup()
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    expect(viewer.getAttribute('aria-readonly')).toBe('true')
    const chat = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '聊天草稿' })
    fireEvent.change(chat, { target: { value: '请保留讨论草稿' } })
    const workspace = subject.container.querySelector('.conversation-workspace')!
    resize(workspace, 780)
    expect(workspace.getAttribute('data-compact')).toBe('true')
    expect(screen.getByRole('textbox', { name: '查看文件 /work/a.md' })).toBe(viewer)
    expect(screen.queryByRole('textbox', { name: '聊天草稿' })).toBeNull()
    const tabs = within(screen.getByRole('navigation', { name: '工作区面板' }))
    fireEvent.click(tabs.getByRole('button', { name: '对话', exact: true }))
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBe(chat)
    expect(chat.value).toBe('请保留讨论草稿')
    resize(workspace, 1038)
    expect(screen.getByRole('textbox', { name: '查看文件 /work/a.md' })).toBe(viewer)
    expect(subject.onSave).not.toHaveBeenCalled()
  })
})

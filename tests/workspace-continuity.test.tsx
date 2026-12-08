// @vitest-environment jsdom
import { useRef } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspacePanels, WorkspacePane, WorkspacePanelTabs, type WorkspacePanelState } from '../src/components/WorkspacePanels'
import { ProjectWorkspaceView, type ProjectWorkspaceViewProps } from '../src/components/ProjectWorkspaceView'
import { FilesView } from '../src/components/FilesView'
import { ConversationWorkspace } from '../src/components/ConversationWorkspace'
import { ImmersiveWorkspaceView, type ImmersiveWorkspaceViewProps } from '../src/components/ImmersiveWorkspaceView'

let observers: Array<{ callback: ResizeObserverCallback; nodes: Set<Element> }>
let compactMedia: boolean
let treeMedia: boolean
let mediaListeners: Set<() => void>
const originalScrollTo = HTMLElement.prototype.scrollTo
beforeEach(() => {
  observers = []; compactMedia = false; treeMedia = false; mediaListeners = new Set()
  vi.stubGlobal('PointerEvent', MouseEvent)
  HTMLElement.prototype.scrollTo = vi.fn(function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (typeof options === 'object') this.scrollTop = options.top ?? this.scrollTop
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1200, height: 600, x: 0, y: 0, top: 0, left: 0, right: 1200, bottom: 600 } as DOMRect)
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    get matches() { return query === '(max-width: 1440px)' ? treeMedia : compactMedia }, addEventListener: (_event: string, listener: () => void) => mediaListeners.add(listener), removeEventListener: (_event: string, listener: () => void) => mediaListeners.delete(listener),
  })))
  vi.stubGlobal('ResizeObserver', class {
    row: (typeof observers)[number]
    constructor(callback: ResizeObserverCallback) { this.row = { callback, nodes: new Set() }; observers.push(this.row) }
    observe(node: Element) { this.row.nodes.add(node) }
    unobserve(node: Element) { this.row.nodes.delete(node) }
    disconnect() { this.row.nodes.clear() }
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); HTMLElement.prototype.scrollTo = originalScrollTo })
function resize(node: Element, width: number) {
  act(() => { for (const row of observers) if (row.nodes.has(node)) row.callback([{ target: node, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver) })
}
function setCompact(value: boolean) { act(() => { compactMedia = value; mediaListeners.forEach(listener => listener()) }) }
function setTreeDefault(value: boolean) { act(() => { treeMedia = value; mediaListeners.forEach(listener => listener()) }) }
function pointer(target: Element) { fireEvent.pointerDown(target, { button: 0 }) }
function outerTabs() { return within(screen.getByRole('navigation', { name: '工作区面板' })) }
function immersiveFileTabs() { return within(screen.getByRole('navigation', { name: '沉浸文件面板' })) }

function Workbench({ state, onChange, routeKey = 'owner:session:a.md', initial = 'editor', autoTree = false }: { state?: WorkspacePanelState; onChange?: (state: WorkspacePanelState) => void; routeKey?: string; initial?: string; autoTree?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const panels = useWorkspacePanels(initial, { state, onChange, containerRef: ref, continuityKey: routeKey, availablePanels: ['editor', 'tree', 'chat'], autoCollapsed: autoTree ? { tree: '(max-width: 1440px)' } : undefined })
  return <section ref={ref} aria-label="测试工作区">
    <WorkspacePanelTabs panels={panels} items={[{ id: 'chat', label: '聊天页' }, { id: 'tree', label: '目录页' }, { id: 'editor', label: '文件页' }]} />
    <WorkspacePane panels={panels} id="chat" label="聊天" collapsible><textarea aria-label="聊天草稿" defaultValue="已有草稿" /></WorkspacePane>
    <WorkspacePane panels={panels} id="tree" label="目录" collapsible>
      <input aria-label="目录搜索" defaultValue="已有搜索" />
      <button type="button" onClick={() => panels.show('editor')} onKeyDown={event => { if (event.key === 'Enter') panels.show('editor') }}>打开材料</button>
    </WorkspacePane>
    <WorkspacePane panels={panels} id="editor" label="材料"><article aria-label="材料正文">已有材料</article><button type="button" onClick={() => panels.show('chat')}>加入讨论</button></WorkspacePane>
  </section>
}

describe('last explicit workspace task across available widths', () => {
  it('keeps the initial surface without treating hover, focus, resize or programmatic scrolling as a task', () => {
    render(<Workbench />)
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    fireEvent.mouseOver(chat); act(() => chat.focus()); fireEvent.scroll(chat)
    fireEvent.wheel(chat, { deltaY: 20, ctrlKey: true })
    resize(screen.getByRole('region', { name: '测试工作区' }), 800)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '聊天草稿' })).toBeNull()
  })

  it('keeps a clicked or typed conversation, including the same draft DOM, while narrowing and widening', () => {
    render(<Workbench />)
    const workspace = screen.getByRole('region', { name: '测试工作区' })
    const chat = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '聊天草稿' })
    pointer(chat); fireEvent.keyDown(chat, { key: '你' }); fireEvent.change(chat, { target: { value: '继续现有工作' } })
    resize(workspace, 800)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBe(chat)
    expect(chat.value).toBe('继续现有工作')
    resize(workspace, 1200); resize(workspace, 800)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBe(chat)
  })

  it('gives a later file wheel gesture priority over the previously focused conversation', () => {
    render(<Workbench />)
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    pointer(chat); act(() => chat.focus())
    fireEvent.wheel(screen.getByRole('article', { name: '材料正文' }), { deltaY: 60 })
    const focus = vi.spyOn(screen.getByRole('region', { name: '材料' }), 'focus')
    resize(screen.getByRole('region', { name: '测试工作区' }), 800)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('region', { name: '材料' }))
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('records Tab arriving in a pane but does not record an ordinary programmatic focus', () => {
    render(<Workbench />)
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    act(() => chat.focus()); fireEvent.keyUp(chat, { key: 'Tab' })
    resize(screen.getByRole('region', { name: '测试工作区' }), 800)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBe(chat)
  })

  it.each(['pointer', 'keyboard'] as const)('lets an explicit file destination win over the source pane %s capture', kind => {
    render(<Workbench initial="tree" />)
    const file = screen.getByRole('button', { name: '打开材料' })
    if (kind === 'pointer') { pointer(file); fireEvent.click(file) }
    else fireEvent.keyDown(file, { key: 'Enter' })
    resize(screen.getByRole('region', { name: '测试工作区' }), 800)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '打开材料' })).toBeNull()
  })

  it('keeps interaction temporary and lets a new routed file with the same active value replace it', () => {
    const onChange = vi.fn()
    const state = { active: 'editor', collapsed: {} }
    const view = render(<Workbench state={state} onChange={onChange} />)
    pointer(screen.getByRole('textbox', { name: '聊天草稿' }))
    fireEvent.wheel(screen.getByRole('textbox', { name: '聊天草稿' }), { deltaY: 80 })
    expect(onChange).not.toHaveBeenCalled()
    const workspace = screen.getByRole('region', { name: '测试工作区' })
    resize(workspace, 800)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
    view.rerender(<Workbench state={state} onChange={onChange} routeKey="owner:session:b.md" />)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
    view.rerender(<Workbench state={state} onChange={onChange} routeKey="owner:session:a.md" />)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '聊天草稿' })).toBeNull()
  })

  it('honors an explicit collapse across resizing and cannot reopen it via focus or events in the hidden body', () => {
    render(<Workbench />)
    const workspace = screen.getByRole('region', { name: '测试工作区' })
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    pointer(chat)
    fireEvent.click(screen.getByRole('button', { name: '收起聊天' }))
    act(() => chat.focus()); fireEvent.wheel(chat, { deltaY: 60 })
    resize(workspace, 800)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
    resize(workspace, 1200)
    expect(screen.getByRole('button', { name: '展开聊天面板' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '聊天草稿' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '展开聊天面板' }))
    resize(workspace, 800)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBe(chat)
  })

  it('records touch reading without requiring a focused input', () => {
    render(<Workbench initial="chat" />)
    fireEvent.touchStart(screen.getByRole('article', { name: '材料正文' }))
    resize(screen.getByRole('region', { name: '测试工作区' }), 800)
    expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
  })

  it('keeps a used automatic directory open through a laptop breakpoint without route writes or repeated layout changes', () => {
    const onChange = vi.fn()
    render(<Workbench autoTree onChange={onChange} />)
    const search = screen.getByRole('textbox', { name: '目录搜索' })
    pointer(search); act(() => search.focus())
    fireEvent.keyDown(search, { key: '文' })
    setTreeDefault(true)
    const workspace = screen.getByRole('region', { name: '测试工作区' })
    resize(workspace, 1036)
    expect(screen.getByRole('textbox', { name: '目录搜索' })).toBe(search)
    expect(document.activeElement).toBe(search)
    fireEvent.wheel(screen.getByRole('textbox', { name: '聊天草稿' }), { deltaY: 50 })
    expect(screen.getByRole('textbox', { name: '目录搜索' })).toBe(search)
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '收起目录' }))
    expect(screen.queryByRole('textbox', { name: '目录搜索' })).toBeNull()
    resize(workspace, 800)
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
    resize(workspace, 1200)
    expect(screen.getByRole('button', { name: '展开目录面板' })).toBeTruthy()
  })

  it('keeps untouched automatic defaults and moves any programmatic hidden focus to the visible rail', () => {
    render(<Workbench autoTree />)
    const search = screen.getByRole('textbox', { name: '目录搜索' })
    act(() => search.focus())
    setTreeDefault(true)
    expect(screen.queryByRole('textbox', { name: '目录搜索' })).toBeNull()
    expect(document.activeElement?.closest('[hidden]')).toBeNull()
    expect(screen.getByRole('button', { name: '展开目录面板' })).toBeTruthy()
  })
})

function NestedWorkbench() {
  const ref = useRef<HTMLElement>(null)
  const panels = useWorkspacePanels('list', { containerRef: ref, availablePanels: ['list', 'conversation'] })
  return <section ref={ref} aria-label="外层工作区">
    <WorkspacePanelTabs panels={panels} items={[{ id: 'list', label: '会话目录页' }, { id: 'conversation', label: '会话内容页' }]} />
    <WorkspacePane panels={panels} id="list" label="外层目录"><button type="button" {...panels.controlProps} onClick={() => panels.show('conversation')}>选择会话</button></WorkspacePane>
    <WorkspacePane panels={panels} id="conversation" label="外层内容" heading={false}><Workbench /></WorkspacePane>
  </section>
}
it('keeps outer conversation and inner file selection independent in nested workspaces', () => {
  render(<NestedWorkbench />)
  pointer(screen.getByRole('button', { name: '选择会话' })); fireEvent.click(screen.getByRole('button', { name: '选择会话' }))
  pointer(screen.getByRole('textbox', { name: '聊天草稿' }))
  fireEvent.wheel(screen.getByRole('article', { name: '材料正文' }), { deltaY: 50 })
  resize(screen.getByRole('region', { name: '外层工作区' }), 800)
  resize(screen.getByRole('region', { name: '测试工作区' }), 800)
  expect(screen.getByRole('button', { name: '会话内容页' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: '文件页' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('article', { name: '材料正文' })).toBeTruthy()
})

const project = { id: 'p', name: '当前项目', ownerProfile: 'owner', primaryPath: '/work', folderPaths: ['/work'] }
const file = { path: '/work/a.md', text: '# 工作材料', binary: false, truncated: false }
function projectProps(): ProjectWorkspaceViewProps {
  return { projects: [project], selectedProject: project, members: [], bots: [], files: [], selectedFilePath: file.path, fileContent: file,
    onSelectProject: vi.fn(), onOpenFile: vi.fn(), onCloseFile: vi.fn(), onOpenFolder: vi.fn(), onEnterImmersive: vi.fn(), onAddMember: vi.fn(), onRemoveMember: vi.fn() }
}

it('keeps project details through resizing without updating its controlled route', () => {
  const onPanelStateChange = vi.fn()
  render(<ProjectWorkspaceView {...projectProps()} panelState={{ active: 'details', collapsed: {} }} onPanelStateChange={onPanelStateChange} />)
  const workspace = screen.getByRole('region', { name: '项目工作区' })
  const details = screen.getByRole('region', { name: '项目详情' })
  expect(screen.queryByRole('region', { name: '文件预览' })).toBeNull()
  resize(workspace, 800)
  expect(screen.getByRole('region', { name: '项目详情' })).toBe(details)
  resize(workspace, 1200)
  expect(screen.getByRole('region', { name: '项目详情' })).toBe(details)
  expect(onPanelStateChange).not.toHaveBeenCalled()
})

it('treats a routed file close as directory intent even while old file content is still present', () => {
  const props = { files: [], onOpenFile: vi.fn(), onClose: vi.fn(), contextKey: 'owner', path: '/work', fileContent: file, fileError: '旧文件读取失败' }
  const view = render(<FilesView {...props} selectedFilePath={file.path} />)
  view.rerender(<FilesView {...props} selectedFilePath={null} />)
  resize(view.container.querySelector('.file-workspace-panel')!, 500)
  const tabs = within(screen.getByRole('navigation', { name: '工作区面板' }))
  expect(tabs.getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('textbox', { name: '搜索当前目录文件' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: '工作材料' })).toBeNull()
})

function immersiveProps(): ImmersiveWorkspaceViewProps {
  return { title: '工作', files: [{ name: 'docs', kind: 'folder', path: '/work/docs', meta: '' }], path: '/work', routePath: '/work', fileContent: file, selectedFilePath: file.path, fileContextKey: 'owner',
    messages: [], isStreaming: false, sessions: [], onOpenFile: vi.fn(), onOpenFolder: vi.fn(() => true), onSaveFile: vi.fn(), onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(() => true), onNewSession: vi.fn(() => true), onExit: vi.fn() }
}

it('keeps a committed immersive directory destination after file removal and later native directory loading', () => {
  const props = immersiveProps()
  const view = render(<ImmersiveWorkspaceView {...props} />)
  const folder = screen.getByRole('button', { name: 'docs 文件夹' })
  pointer(folder); fireEvent.click(folder)
  expect(props.onOpenFolder).toHaveBeenCalled()
  view.rerender(<ImmersiveWorkspaceView {...props} routePath="/work/docs" selectedFilePath={null} />)
  resize(view.container.querySelector('.immersive-workspace')!, 800)
  resize(view.container.querySelector('.immersive-file-workspace')!, 500)
  expect(immersiveFileTabs().getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
  view.rerender(<ImmersiveWorkspaceView {...props} routePath="/work/docs" selectedFilePath={null} path="/work/docs" fileContent={null} />)
  expect(immersiveFileTabs().getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

it('keeps initial immersive defaults when only a native directory result arrives', () => {
  const props = immersiveProps()
  const view = render(<ImmersiveWorkspaceView {...props} routePath={null} selectedFilePath={null} path="" fileContent={null} />)
  view.rerender(<ImmersiveWorkspaceView {...props} routePath={null} selectedFilePath={null} path="/work" fileContent={null} />)
  resize(view.container.querySelector('.immersive-workspace')!, 800)
  expect(outerTabs().getByRole('button', { name: '文件', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

it.each([true, false])('stays on the files side after returning to the tree and navigating (accepted=%s)', accepted => {
  const props = { cwd: '/work', path: '/work/docs', routePath: '/work', files: [], file, filePath: file.path, contextKey: 'owner:session', loading: false, fileLoading: false,
    onRetry: vi.fn(), onRetryFile: vi.fn(), onNavigate: vi.fn(() => accepted), onOpenFile: vi.fn(), onCloseFile: vi.fn(), loadFolder: vi.fn(async () => []), onSave: vi.fn(), onDirtyChange: vi.fn() }
  const content = (filePath: string | undefined) => <ConversationWorkspace {...props} filePath={filePath}>{() => <textarea aria-label="会话草稿" defaultValue="保留草稿" />}</ConversationWorkspace>
  const view = render(content(file.path))
  const back = screen.getByRole('button', { name: '返回文件树' })
  pointer(back); fireEvent.click(back)
  expect(props.onCloseFile).toHaveBeenCalledOnce()
  view.rerender(content(undefined))
  const root = screen.getByRole('button', { name: '根目录' })
  pointer(root); fireEvent.click(root)
  expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/work')
  resize(view.container.querySelector('.conversation-workspace')!, 800)
  expect(outerTabs().getByRole('button', { name: '产物与文件', exact: true }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(outerTabs().getByRole('button', { name: '对话', exact: true }))
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '会话草稿' }).value).toBe('保留草稿')
})

const chatBot = { id: 'owner', name: '工作 BOT', group: '', subtitle: '', description: '', emoji: '✦', accent: '#7155bb', online: true, lastSeen: '' }
it('keeps a successfully requested chat through late summary hydration and first durable session identity', () => {
  const props = immersiveProps()
  const view = render(<ImmersiveWorkspaceView {...props} />)
  fireEvent.click(screen.getByRole('button', { name: '新建会话', exact: true }))
  expect(props.onNewSession).toHaveBeenCalledOnce()
  view.rerender(<ImmersiveWorkspaceView {...props} bot={chatBot} />)
  resize(view.container.querySelector('.immersive-workspace')!, 800)
  expect(outerTabs().getByRole('button', { name: '聊天', exact: true }).getAttribute('aria-pressed')).toBe('true')
  const session = { id: 'native-created-id', title: '已创建的会话', preview: '' }
  view.rerender(<ImmersiveWorkspaceView {...props} bot={chatBot} session={session} sessions={[session]} />)
  expect(outerTabs().getByRole('button', { name: '聊天', exact: true }).getAttribute('aria-pressed')).toBe('true')
  const next = { id: 'another-native-session', title: '后续会话', preview: '' }
  view.rerender(<ImmersiveWorkspaceView {...props} bot={chatBot} session={session} sessions={[session, next]} />)
  fireEvent.click(screen.getByRole('combobox', { name: '切换工作区会话' }))
  fireEvent.click(screen.getByRole('option', { name: '后续会话' }))
  expect(props.onSessionChange).toHaveBeenCalledExactlyOnceWith(next.id)
  view.rerender(<ImmersiveWorkspaceView {...props} bot={chatBot} session={next} sessions={[session, next]} />)
  expect(outerTabs().getByRole('button', { name: '聊天', exact: true }).getAttribute('aria-pressed')).toBe('true')
  view.rerender(<ImmersiveWorkspaceView key="other-owner" {...props} fileContextKey="other-owner" />)
  resize(view.container.querySelector('.immersive-workspace')!, 800)
  expect(outerTabs().getByRole('button', { name: '文件', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

it('does not force a chat destination from a rejected navigation callback without a recorded interaction', () => {
  const props = immersiveProps()
  props.onNewSession = vi.fn(() => false)
  const view = render(<ImmersiveWorkspaceView {...props} />)
  fireEvent.click(screen.getByRole('button', { name: '新建会话', exact: true }))
  resize(view.container.querySelector('.immersive-workspace')!, 800)
  expect(outerTabs().getByRole('button', { name: '文件', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

it('keeps a real header interaction with the current conversation even when its route does not change', async () => {
  const props = immersiveProps()
  const session = { id: 'same-session', title: '当前原生会话', preview: '' }
  props.onSessionChange = vi.fn(() => false)
  const view = render(<ImmersiveWorkspaceView {...props} bot={chatBot} session={session} sessions={[session]} />)
  const chooser = screen.getByRole('combobox', { name: '切换工作区会话' })
  pointer(chooser); fireEvent.click(chooser)
  fireEvent.click(screen.getByRole('option', { name: '当前原生会话' }))
  // Select intentionally avoids onChange for its current value. The real
  // header gesture still expresses a task, without inventing navigation.
  expect(props.onSessionChange).not.toHaveBeenCalled()
  resize(view.container.querySelector('.immersive-workspace')!, 800)
  expect(outerTabs().getByRole('button', { name: '聊天', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

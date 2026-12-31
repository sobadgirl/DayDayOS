// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileDisplayRootsContext, formatProjectFilePath } from '../src/components/FileEditor'
import { ImmersiveWorkspaceView, type ImmersiveWorkspaceViewProps } from '../src/components/ImmersiveWorkspaceView'
import { ProjectWorkspaceView, type ProjectWorkspaceViewProps } from '../src/components/ProjectWorkspaceView'
import FilePeek from '../src/features/peek/FilePeek'
import { useLiveFile, type LiveFileSource } from '../src/features/live-file/useLiveFile'
import {
  FILE_TABS_STORAGE_KEY,
  applyFileTabMove,
  closeFileTab,
  closeFileTabs,
  createEmptyFileTabsState,
  getActiveFileTab,
  navigateFileTabHistory,
  openBlankFileTab,
  openFileTab,
  readFileTabs,
  reorderFileTab,
  syncExternalFile,
  togglePinFileTab,
  updateStoredFileTabsForMove,
  writeFileTabs,
} from '../src/features/file-tabs/file-tabs'
import type { Bot, ChatMessage, FileContent, FileItem } from '../src/domain/types'

const fileItem = (path: string): FileItem => ({
  name: path.split('/').at(-1) ?? path,
  path,
  kind: 'file',
  meta: '',
  color: 'var(--mute)',
})

const fileDoc = (path: string, text = '# 内容'): FileContent => ({
  path,
  text,
  binary: false,
  truncated: false,
})

const testBot: Bot = {
  id: 'assistant',
  name: '助手',
  description: '',
  emoji: '🤖',
  accent: '#ea580c',
  online: true,
}

const replyWithFiles = (...paths: string[]): ChatMessage[] => [
  {
    id: 'm1',
    role: 'assistant',
    text: paths.map(p => `[${p.split('/').at(-1)}](${p})`).join('\n\n'),
    timestamp: 1,
  },
]

const baseProps = (overrides: Partial<ImmersiveWorkspaceViewProps> = {}): ImmersiveWorkspaceViewProps => ({
  title: '测试项目',
  files: [fileItem('/work/a.md'), fileItem('/work/b.md'), fileItem('/work/c.md')],
  path: '/work',
  fileContent: fileDoc('/work/a.md'),
  selectedFilePath: '/work/a.md',
  bot: testBot,
  messages: replyWithFiles('/tmp/chat1.md', '/tmp/chat2.md'),
  isStreaming: false,
  sessions: [],
  onOpenFile: vi.fn(),
  onClearFile: vi.fn(),
  onOpenFolder: vi.fn(),
  onSend: vi.fn(),
  onStop: vi.fn(),
  onSessionChange: vi.fn(),
  onNewSession: vi.fn(),
  onExit: vi.fn(),
  ...overrides,
})

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  if (!HTMLElement.prototype.scrollTo) HTMLElement.prototype.scrollTo = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('file-tabs state logic', () => {
  it('同源替换当前标签，异源新开标签，并维护标签内前进后退历史', () => {
    let state = createEmptyFileTabsState()

    // 目录树打开 A
    state = openFileTab(state, '/work/a.md', { origin: 'tree' }).state
    expect(state.tabs).toHaveLength(1)
    expect(getActiveFileTab(state)).toMatchObject({ path: '/work/a.md', source: 'tree' })

    // 目录树点击 B：同源替换
    state = openFileTab(state, '/work/b.md', { origin: 'tree' }).state
    expect(state.tabs).toHaveLength(1)
    expect(getActiveFileTab(state)).toMatchObject({ path: '/work/b.md', source: 'tree', historyIndex: 1 })

    // AI 对话点击 C：异源新开
    state = openFileTab(state, '/tmp/c.md', { origin: 'chat' }).state
    expect(state.tabs).toHaveLength(2)
    expect(getActiveFileTab(state)).toMatchObject({ path: '/tmp/c.md', source: 'chat' })

    // AI 对话点击 D：同源替换
    state = openFileTab(state, '/tmp/d.md', { origin: 'chat' }).state
    expect(state.tabs).toHaveLength(2)
    expect(state.tabs.map(tab => tab.path)).toEqual(['/work/b.md', '/tmp/d.md'])

    // 标签内后退 / 前进
    const back = navigateFileTabHistory(state, 'back')
    expect(back.changed).toBe(true)
    expect(back.path).toBe('/tmp/c.md')
    const forward = navigateFileTabHistory(back.state, 'forward')
    expect(forward.changed).toBe(true)
    expect(forward.path).toBe('/tmp/d.md')
  })

  it('普通点击已有标签时聚焦去重，Alt/新标签强制开副本', () => {
    let state = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    state = openFileTab(state, '/tmp/chat.md', { origin: 'chat' }).state
    const firstId = state.tabs[0].id
    const secondId = state.tabs[1].id
    expect(state.activeId).toBe(secondId)

    // 普通点击已在后台打开的 /work/a.md：聚焦原标签并保持原来源
    const dedup = openFileTab(state, '/work/a.md', { origin: 'chat' })
    expect(dedup.state.tabs).toHaveLength(2)
    expect(dedup.state.activeId).toBe(firstId)
    expect(getActiveFileTab(dedup.state)?.source).toBe('tree')

    // Alt 点击强制新开副本
    const dup = openFileTab(dedup.state, '/work/a.md', { origin: 'tree', newTab: true })
    expect(dup.state.tabs).toHaveLength(3)
    expect(dup.state.activeId).not.toBe(firstId)
    expect(getActiveFileTab(dup.state)).toMatchObject({ path: '/work/a.md', source: 'tree' })
  })

  it('空白标签会被首次点击占用；正文链接替换当前标签并保留来源', () => {
    let state = openBlankFileTab(createEmptyFileTabsState())
    expect(state.tabs).toHaveLength(1)
    expect(getActiveFileTab(state)?.path).toBeNull()

    state = openFileTab(state, '/tmp/reply.md', { origin: 'chat' }).state
    expect(state.tabs).toHaveLength(1)
    expect(getActiveFileTab(state)).toMatchObject({ path: '/tmp/reply.md', source: 'chat' })

    // 正文链接替换当前标签，并继承 chat 来源
    state = openFileTab(state, '/work/linked.md', { origin: 'link' }).state
    expect(state.tabs).toHaveLength(1)
    expect(getActiveFileTab(state)).toMatchObject({ path: '/work/linked.md', source: 'chat' })

    // Alt 点击正文链接新开标签，并继承 chat 来源
    state = openFileTab(state, '/work/linked2.md', { origin: 'link', newTab: true }).state
    expect(state.tabs).toHaveLength(2)
    expect(getActiveFileTab(state)).toMatchObject({ path: '/work/linked2.md', source: 'chat' })
  })

  it('当前标签存在冲突/保存异常时，原应替换的操作改为保留原标签并新开标签', () => {
    const initial = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    const result = openFileTab(initial, '/work/b.md', { origin: 'tree', protectActive: true })
    expect(result.preservedDirtyTab).toBe(true)
    expect(result.state.tabs.map(tab => tab.path)).toEqual(['/work/a.md', '/work/b.md'])
    expect(getActiveFileTab(result.state)?.path).toBe('/work/b.md')
  })

  it('关闭当前标签优先切到右侧，无则左侧；全部关闭回到空态', () => {
    let state = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    state = openFileTab(state, '/tmp/b.md', { origin: 'chat' }).state
    state = openFileTab(state, '/work/c.md', { origin: 'tree', newTab: true }).state
    const [a, b, c] = state.tabs

    // 关闭中间的 b（先聚焦 b）
    state = { ...state, activeId: b.id }
    const afterCloseMiddle = closeFileTab(state, b.id)
    expect(afterCloseMiddle.nextPath).toBe('/work/c.md')
    expect(afterCloseMiddle.state.activeId).toBe(c.id)

    // 关闭末尾的 c，切到左侧 a
    const afterCloseLast = closeFileTab(afterCloseMiddle.state, c.id)
    expect(afterCloseLast.nextPath).toBe('/work/a.md')
    expect(afterCloseLast.state.activeId).toBe(a.id)

    // 关闭最后的 a
    const afterCloseAll = closeFileTab(afterCloseLast.state, a.id)
    expect(afterCloseAll.nextPath).toBeNull()
    expect(afterCloseAll.state.tabs).toHaveLength(0)
  })

  it('第 31 个文件、空白页或外部路径不自动关闭未完成编辑，全部受保护时优先保稿', () => {
    const paths = Array.from({ length: 30 }, (_, index) => '/chapter/' + index + '.md')
    const full = paths.reduce((state, path) => openFileTab(state, path, { origin: 'tree', newTab: true }).state, createEmptyFileTabsState())
    const protectedPaths = new Set(paths.slice(0, 2))
    for (const next of [
      openFileTab(full, '/more.md', { origin: 'tree', newTab: true, protectedPaths }).state,
      openBlankFileTab(full, protectedPaths),
      syncExternalFile(full, '/external.md', protectedPaths),
    ]) {
      expect(next.tabs).toHaveLength(30)
      expect(next.tabs.slice(0, 3).map(tab => tab.path)).toEqual([paths[0], paths[1], paths[3]])
      expect(getActiveFileTab(next)).toBe(next.tabs.at(-1))
    }
    const busy = openBlankFileTab(full, new Set(paths))
    expect(busy.tabs).toHaveLength(31)
    expect(getActiveFileTab(busy)?.path).toBeNull()
    expect(syncExternalFile(busy, '/after-save.md').tabs).toHaveLength(30)
  })

  it('syncExternalFile、move 重命名同步与 localStorage 持久化正常', () => {
    let state = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    state = openFileTab(state, '/work/b.md', { origin: 'tree', newTab: true }).state
    writeFileTabs('project:default:p1', state)

    // 重命名同步更新存储里的标签和历史
    updateStoredFileTabsForMove('project:default:p1', path => path === '/work/a.md' ? '/work/a-renamed.md' : path)
    const reloaded = readFileTabs('project:default:p1')
    expect(reloaded.tabs.map(t => t.path)).toEqual(['/work/a-renamed.md', '/work/b.md'])
    expect(reloaded.tabs[0].history[0].path).toBe('/work/a-renamed.md')

    // 外部清空 file 时保留标签但取消选中；非空白标签才会失活
    const cleared = syncExternalFile(reloaded, null)
    expect(cleared.tabs).toHaveLength(2)
    expect(cleared.activeId).toBeNull()

    // 空白标签不会被 syncExternalFile(null) 取消激活
    const withBlank = openBlankFileTab(cleared)
    expect(syncExternalFile(withBlank, null).activeId).toBe(withBlank.activeId)

    // 坏 JSON 不会抛错
    localStorage.setItem(FILE_TABS_STORAGE_KEY, '{broken')
    expect(readFileTabs('project:default:p1')).toEqual(createEmptyFileTabsState())

    // applyFileTabMove 仅在变化时返回新引用
    expect(applyFileTabMove(reloaded, path => path)).toBe(reloaded)
  })
})

describe('ImmersiveWorkspaceView file tabs integration', () => {
  const tabsIn = () => {
    const list = screen.getByRole('tablist', { name: '已打开的文件标签' })
    return within(list).getAllByRole('tab')
  }

  it('在目录树内切换替换当前标签，点击 AI 对话文件异源新开标签，Alt 点击强制新开，中键关闭', () => {
    const onOpenFile = vi.fn(() => true)
    const onClearFile = vi.fn(() => true)
    render(<ImmersiveWorkspaceView {...baseProps({ onOpenFile, onClearFile })} tabsStorageKey="project:default:p_test" />)

    // 初始：a.md（来自目录树）
    expect(tabsIn().map(t => t.textContent)).toEqual(['a.md'])
    expect(tabsIn()[0].getAttribute('aria-selected')).toBe('true')

    // 点击目录树 b.md：同源替换
    fireEvent.click(screen.getByRole('button', { name: 'b.md' }))
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md'])
    expect(onOpenFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/work/b.md' }))

    // 点击 AI 对话文件卡片 chat1.md：异源新开
    const openButtons = screen.getAllByRole('button', { name: '打开' })
    fireEvent.click(openButtons[0])
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md', 'chat1.md'])
    expect(tabsIn()[1].getAttribute('aria-selected')).toBe('true')

    // 再点击 AI 对话文件卡片 chat2.md：同源替换
    fireEvent.click(openButtons[1])
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md', 'chat2.md'])
    expect(tabsIn()[1].getAttribute('aria-selected')).toBe('true')

    // Alt + 点击目录树 c.md：强制新开
    fireEvent.click(screen.getByRole('button', { name: 'c.md' }), { altKey: true })
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md', 'chat2.md', 'c.md'])
    expect(tabsIn()[2].getAttribute('aria-selected')).toBe('true')

    // 中键关闭 chat2.md（后台标签）
    fireEvent(tabsIn()[1], new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md', 'c.md'])

    // 点击 + 新建空白标签，再点击目录树 a.md 占用空白标签
    fireEvent.click(screen.getByRole('button', { name: '新建空白标签' }))
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md', 'c.md', '新标签页'])
    expect(onClearFile).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'a.md' }))
    expect(tabsIn().map(t => t.textContent)).toEqual(['b.md', 'c.md', 'a.md'])
  })

  it('原标签 dirty 时取消导航不会改动标签；允许导航则保留原标签并提示', () => {
    const onOpenFile = vi.fn(() => false)
    const view = render(<ImmersiveWorkspaceView {...baseProps({ onOpenFile, fileDirty: true })} />)
    expect(tabsIn().map(t => t.textContent)).toEqual(['a.md'])

    // 取消导航
    fireEvent.click(screen.getByRole('button', { name: 'b.md' }))
    expect(tabsIn().map(t => t.textContent)).toEqual(['a.md'])

    // 允许导航：保护原标签并新开
    onOpenFile.mockReturnValue(true)
    view.rerender(<ImmersiveWorkspaceView {...baseProps({ onOpenFile, fileDirty: true })} />)
    fireEvent.click(screen.getByRole('button', { name: 'b.md' }))
    expect(tabsIn().map(t => t.textContent)).toEqual(['a.md', 'b.md'])
    expect(screen.getByText(/已保留原标签及编辑内容/)).toBeTruthy()
  })

  it('重命名文件时同时更新 routeFile 和 movedFileEvent 不产生重复标签', () => {
    const props = baseProps({ tabsStorageKey: 'project:default:p_rename' })
    const view = render(<ImmersiveWorkspaceView {...props} />)
    expect(tabsIn().map(t => t.textContent)).toEqual(['a.md'])

    view.rerender(
      <ImmersiveWorkspaceView
        {...props}
        selectedFilePath="/work/a-new.md"
        fileContent={fileDoc('/work/a-new.md')}
        movedFileEvent={{ version: 1, mapPath: p => p === '/work/a.md' ? '/work/a-new.md' : p }}
      />,
    )
    expect(tabsIn().map(t => t.textContent)).toEqual(['a-new.md'])
  })

  it('近期标签切回时复用编辑器，且保留各自视图模式与滚动位置', async () => {
    const readFile = vi.fn(async (path: string) => fileDoc(path, `# ${path}\n\n${'正文行\n'.repeat(10)}`))
    const writeFile = vi.fn(async () => undefined)
    const tabIo = { identity: 1, readFile, writeFile }

    const { container } = render(
      <ImmersiveWorkspaceView
        {...baseProps({ fileContent: null, liveFile: null, fileTabsIo: tabIo })}
        tabsStorageKey="project:default:p_keepalive"
      />,
    )

    // 等 a.md 首次加载完成
    const aEditor = await screen.findByRole('textbox', { name: '编辑文件 /work/a.md' }, { timeout: 3000 })
    expect(readFile).toHaveBeenCalledTimes(1)
    expect(readFile).toHaveBeenCalledWith('/work/a.md')

    // 把 a.md 切到「源码」模式，并改动文档光标/内容
    const paneA = container.querySelector<HTMLElement>('[data-tab-path="/work/a.md"]')!
    fireEvent.click(within(paneA).getByRole('button', { name: '源码', exact: true }))
    expect(within(paneA).getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    const slotA = paneA.querySelector<HTMLElement>('.live-file-editor-slot')
    if (slotA) {
      slotA.scrollTop = 120
      fireEvent.scroll(slotA)
    }
    const cmA = EditorView.findFromDOM(aEditor)!
    cmA.dispatch({ selection: { anchor: 5 } })

    // 点击 AI 对话文件打开新标签 chat1.md
    const openButtons = screen.getAllByRole('button', { name: '打开' })
    fireEvent.click(openButtons[0])
    await screen.findByRole('textbox', { name: '编辑文件 /tmp/chat1.md' }, { timeout: 3000 })
    expect(readFile).toHaveBeenCalledTimes(2)
    expect(readFile).toHaveBeenLastCalledWith('/tmp/chat1.md')

    // 两个标签的 DOM 实例都保持常驻挂载：a.md 隐藏、chat1.md 显示
    const paneB = container.querySelector<HTMLElement>('[data-tab-path="/tmp/chat1.md"]')!
    expect(paneA.hidden).toBe(true)
    expect(paneB.hidden).toBe(false)
    // chat1.md 拥有独立的视图状态（仍为默认「编辑」）
    expect(within(paneB).getByRole('button', { name: '编辑', exact: true }).getAttribute('aria-pressed')).toBe('true')

    // 切回 a.md：零新增 readFile 请求，保持同一 DOM 实例、视图模式与光标位置
    fireEvent.click(tabsIn()[0])
    expect(paneA.hidden).toBe(false)
    expect(paneB.hidden).toBe(true)
    expect(readFile).toHaveBeenCalledTimes(2)
    expect(within(paneA).getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(EditorView.findFromDOM(aEditor)!.state.selection.main.anchor).toBe(5)
    if (slotA) expect(slotA.scrollTop).toBe(120)

    // 关闭后台标签 chat1.md 后释放其常驻实例，a.md 仍保持挂载
    fireEvent.click(screen.getByRole('button', { name: '关闭 chat1.md' }))
    expect(container.querySelector('[data-tab-path="/tmp/chat1.md"]')).toBeNull()
    expect(paneA.hidden).toBe(false)
  })

  it('useLiveFile 后台标签暂停定时轮询，切回前台时立即检查一次', async () => {
    vi.useFakeTimers()
    try {
      const read = vi.fn(async () => fileDoc('/work/a.md', 'hello'))
      const io = { read, write: vi.fn(async () => undefined) }
      function Harness({ active }: { active: boolean }) {
        const source: LiveFileSource = { io, active }
        const { state } = useLiveFile('/work/a.md', 'hello', source)
        return <div>{state?.status ?? 'init'}</div>
      }
      const view = render(<Harness active={false} />)
      await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
      expect(read).toHaveBeenCalledTimes(0)

      view.rerender(<Harness active />)
      await act(async () => { await Promise.resolve() })
      expect(read).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('文件头路径：项目内从根目录名开始并悬停显示完整路径，非项目文件默认完整路径，且不显示“实时保存已开启”', async () => {
    const projectRoot = '/Users/bin.chen/workspace/personal-assistant/陈斌的个人商业/AI+OPT 提效/独立教师工作台(演示版)'
    const projectFile = `${projectRoot}/06 学生管理/初二 陈思齐/学生情况及薄弱分析.md`
    const outsideFile = '/tmp/chat1.md'

    expect(formatProjectFilePath(projectFile, [{ path: projectRoot }]))
      .toBe('独立教师工作台(演示版)/06 学生管理/初二 陈思齐/学生情况及薄弱分析.md')
    expect(formatProjectFilePath(projectFile, [{ path: `${projectRoot}/` }]))
      .toBe('独立教师工作台(演示版)/06 学生管理/初二 陈思齐/学生情况及薄弱分析.md')
    expect(formatProjectFilePath('/work/proj/src/a.ts', [{ path: '/work/proj', label: '代码库' }]))
      .toBe('代码库/src/a.ts')
    expect(formatProjectFilePath('/work/proj/sub/a.md', [{ path: '/work/proj' }, { path: '/work/proj/sub' }]))
      .toBe('sub/a.md')
    expect(formatProjectFilePath('/work/proj-other/a.md', [{ path: '/work/proj' }]))
      .toBe('/work/proj-other/a.md')
    expect(formatProjectFilePath('/etc/hosts', [{ path: '/' }]))
      .toBe('/etc/hosts')
    expect(formatProjectFilePath(outsideFile, [])).toBe(outsideFile)

    const readFile = vi.fn(async (path: string) => fileDoc(path, '# 原文'))
    const writeFile = vi.fn(async () => undefined)
    const tabIo = { identity: 1, readFile, writeFile }

    const { container, rerender } = render(
      <ImmersiveWorkspaceView
        {...baseProps({
          path: projectRoot,
          roots: [{ path: projectRoot }],
          projectRoots: [{ path: projectRoot }],
          files: [fileItem(projectFile)],
          fileContent: null,
          selectedFilePath: projectFile,
          liveFile: null,
          fileTabsIo: tabIo,
          messages: replyWithFiles(outsideFile),
        })}
        tabsStorageKey="project:teacher:p_path_display"
      />,
    )

    const editor = await screen.findByRole('textbox', { name: `编辑文件 ${projectFile}` }, { timeout: 3000 })
    const paneProject = container.querySelector<HTMLElement>(`[data-tab-path="${projectFile}"]`)!
    const projectHeaderPath = paneProject.querySelector('header strong')!
    expect(projectHeaderPath.textContent).toBe('独立教师工作台(演示版)/06 学生管理/初二 陈思齐/学生情况及薄弱分析.md')
    expect(projectHeaderPath.getAttribute('title')).toBe(projectFile)
    expect(within(paneProject).queryByText('实时保存已开启')).toBeNull()
    expect(paneProject.querySelector('header small.live-file-status')).toBeNull()

    // 打开 AI 对话中的非项目文件：默认显示完整路径。
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    await screen.findByRole('textbox', { name: `编辑文件 ${outsideFile}` }, { timeout: 3000 })
    const paneOutside = container.querySelector<HTMLElement>(`[data-tab-path="${outsideFile}"]`)!
    const outsideHeaderPath = paneOutside.querySelector('header strong')!
    expect(outsideHeaderPath.textContent).toBe(outsideFile)
    expect(outsideHeaderPath.getAttribute('title')).toBe(outsideFile)
    expect(within(paneOutside).queryByText('实时保存已开启')).toBeNull()

    // 切回项目文件并修改：自动保存状态仍正常出现。
    fireEvent.click(tabsIn()[0])
    const cm = EditorView.findFromDOM(editor)!
    act(() => { cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: '# 已更新' } }) })
    await within(paneProject).findByText(/已自动保存/, {}, { timeout: 3000 })

    // 非项目目录沉浸（未传 projectRoots）：默认显示完整路径。
    rerender(
      <ImmersiveWorkspaceView
        {...baseProps({
          path: projectRoot,
          roots: [{ path: projectRoot }],
          projectRoots: undefined,
          files: [fileItem(projectFile)],
          fileContent: null,
          selectedFilePath: projectFile,
          liveFile: null,
          fileTabsIo: tabIo,
        })}
        tabsStorageKey="files:teacher:dir_path_display"
      />,
    )
    // 项目和目录工作区各自读取同一路径，不复用上个工作区的正文或视图快照。
    await screen.findByRole('textbox', { name: `编辑文件 ${projectFile}` }, { timeout: 3000 })
    const paneDir = container.querySelector<HTMLElement>(`[data-tab-path="${projectFile}"]`)!
    expect(paneDir).not.toBe(paneProject)
    expect(paneDir.querySelector('header strong')!.textContent).toBe(projectFile)
    expect(paneDir.querySelector('header strong')!.getAttribute('title')).toBe(projectFile)
  })

  it('引用文件弹窗与项目文件预览沿用与主编辑区一致的文件头路径格式', async () => {
    const projectRoot = '/Users/bin.chen/workspace/personal-assistant'
    const projectFile = `${projectRoot}/陈斌的个人商业/AI+OPT 提效/独立教师工作台(演示版)/06 学生管理/初三 沈知远/专项练习/沈知远 - 二次函数图象与标点专项练习题.md`
    const outsideFile = '/tmp/outside-note.md'
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      const target = url.searchParams.get('path') ?? ''
      return new Response(JSON.stringify({ path: target, text: '# 专项练习\n\n正文内容', truncated: false, binary: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      // 1) 在项目作用域内通过 FilePeek 打开项目内文件：与主标签页一致，从项目根目录名开始显示，悬停保留完整路径。
      const peekView = render(
        <FileDisplayRootsContext.Provider value={[{ path: projectRoot }]}>
          <FilePeek path={projectFile} profile="teacher" onExpand={vi.fn()} onClose={vi.fn()} />
        </FileDisplayRootsContext.Provider>,
      )
      const dialog = await screen.findByRole('dialog', { name: '文件 沈知远 - 二次函数图象与标点专项练习题.md' })
      await within(dialog).findByRole('textbox', { name: `编辑文件 ${projectFile}` }, { timeout: 3000 })
      const peekHeaderPath = dialog.querySelector('.peek-file header strong')!
      expect(peekHeaderPath.textContent).toBe(
        'personal-assistant/陈斌的个人商业/AI+OPT 提效/独立教师工作台(演示版)/06 学生管理/初三 沈知远/专项练习/沈知远 - 二次函数图象与标点专项练习题.md',
      )
      expect(peekHeaderPath.getAttribute('title')).toBe(projectFile)
      peekView.unmount()

      // 2) 项目作用域内弹窗打开项目外文件，以及无项目根目录作用域时打开文件：回退为完整路径。
      const outsidePeek = render(
        <FileDisplayRootsContext.Provider value={[{ path: projectRoot }]}>
          <FilePeek path={outsideFile} profile="teacher" onExpand={vi.fn()} onClose={vi.fn()} />
        </FileDisplayRootsContext.Provider>,
      )
      const outsideDialog = await screen.findByRole('dialog', { name: '文件 outside-note.md' })
      await within(outsideDialog).findByRole('textbox', { name: `编辑文件 ${outsideFile}` }, { timeout: 3000 })
      expect(outsideDialog.querySelector('.peek-file header strong')!.textContent).toBe(outsideFile)
      outsidePeek.unmount()

      const plainPeek = render(
        <FilePeek path={projectFile} profile="teacher" onExpand={vi.fn()} onClose={vi.fn()} />,
      )
      const plainDialog = await screen.findByRole('dialog', { name: '文件 沈知远 - 二次函数图象与标点专项练习题.md' })
      await within(plainDialog).findByRole('textbox', { name: `编辑文件 ${projectFile}` }, { timeout: 3000 })
      expect(plainDialog.querySelector('.peek-file header strong')!.textContent).toBe(projectFile)
      plainPeek.unmount()

      // 3) 非沉浸项目文件预览同样从项目根目录名开始显示，悬停保留完整路径。
      const projectProps: ProjectWorkspaceViewProps = {
        projects: [],
        selectedProject: {
          id: 'p1',
          name: '独立教师工作台',
          ownerProfile: 'teacher',
          color: '#6858e2',
          description: '',
          folders: 1,
          sessions: 0,
          folderPaths: [projectRoot],
        },
        members: [],
        bots: [testBot],
        files: [fileItem(projectFile)],
        path: projectRoot,
        roots: [{ path: projectRoot }],
        selectedFilePath: projectFile,
        fileContent: fileDoc(projectFile, '# 专项练习'),
        onSelectProject: vi.fn(),
        onOpenFile: vi.fn(),
        onOpenFolder: vi.fn(),
        onCloseFile: vi.fn(),
        onEnterImmersive: vi.fn(),
        onAddMember: vi.fn(),
        onRemoveMember: vi.fn(),
      }
      const { container: projectContainer } = render(<ProjectWorkspaceView {...projectProps} />)
      await screen.findByRole('textbox', { name: `查看文件 ${projectFile}` }, { timeout: 3000 })
      const projectPreviewPath = projectContainer.querySelector('.prj-file-workspace .fw-file-editor header strong')!
      expect(projectPreviewPath.textContent).toBe(
        'personal-assistant/陈斌的个人商业/AI+OPT 提效/独立教师工作台(演示版)/06 学生管理/初三 沈知远/专项练习/沈知远 - 二次函数图象与标点专项练习题.md',
      )
      expect(projectPreviewPath.getAttribute('title')).toBe(projectFile)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('closeFileTabs 和 reorderFileTab 正确处理左侧、右侧、其他与拖动重排', () => {
    let state = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    state = openFileTab(state, '/work/b.md', { origin: 'chat' }).state
    state = openFileTab(state, '/work/c.md', { origin: 'tree', newTab: true }).state
    const [a, b, c] = state.tabs

    // 关闭左侧（从 b 开始）：激活的 c 仍在右侧，保持激活。
    const closeLeft = closeFileTabs(state, b.id, 'left')
    expect(closeLeft.closedIds).toEqual([a.id])
    expect(closeLeft.state.tabs.map(tab => tab.id)).toEqual([b.id, c.id])
    expect(closeLeft.state.activeId).toBe(c.id)

    // 关闭右侧（从 b 开始）：激活的 c 被关闭，切回 b。
    const closeRight = closeFileTabs(state, b.id, 'right')
    expect(closeRight.closedIds).toEqual([c.id])
    expect(closeRight.state.tabs.map(tab => tab.id)).toEqual([a.id, b.id])
    expect(closeRight.state.activeId).toBe(b.id)
    expect(closeRight.nextPath).toBe('/work/b.md')

    // 关闭其他（从 a 开始）：只留 a 并切到 a。
    const closeOthers = closeFileTabs(state, a.id, 'others')
    expect(closeOthers.closedIds).toEqual([b.id, c.id])
    expect(closeOthers.state.tabs.map(tab => tab.id)).toEqual([a.id])
    expect(closeOthers.state.activeId).toBe(a.id)

    // 拖动排序保持激活项不变。
    const movedAfter = reorderFileTab(state, a.id, c.id, 'after')
    expect(movedAfter.tabs.map(tab => tab.id)).toEqual([b.id, c.id, a.id])
    expect(movedAfter.activeId).toBe(c.id)

    const movedBefore = reorderFileTab(movedAfter, a.id, b.id, 'before')
    expect(movedBefore.tabs.map(tab => tab.id)).toEqual([a.id, b.id, c.id])
    expect(movedBefore.activeId).toBe(c.id)

    expect(reorderFileTab(state, b.id, b.id, 'after')).toBe(state)
  })

  it('文件标签支持右键菜单批量关闭与拖动排序并持久化', async () => {
    const key = 'files:teacher:tab_menu_drag'
    let initial = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    initial = openFileTab(initial, '/work/b.md', { origin: 'chat' }).state
    initial = openFileTab(initial, '/work/c.md', { origin: 'tree', newTab: true }).state
    writeFileTabs(key, initial)
    const onOpenFile = vi.fn()
    render(
      <ImmersiveWorkspaceView
        {...baseProps({ selectedFilePath: '/work/c.md', fileContent: fileDoc('/work/c.md'), onOpenFile })}
        tabsStorageKey={key}
      />,
    )
    const tabLabels = () => screen.getAllByRole('tab').map(el => el.textContent?.trim())
    expect(tabLabels()).toEqual(['a.md', 'b.md', 'c.md'])

    // 拖动 a.md 到 c.md 右侧，重排为 b.md / c.md / a.md 并写入 localStorage。
    const tabWraps = () => [...document.querySelectorAll<HTMLElement>('.ftb-tab')]
    const dtData = new Map<string, string>()
    const dt = {
      effectAllowed: 'move',
      dropEffect: 'move',
      types: ['application/x-daydayos-file-tab'],
      setData: (type: string, value: string) => { dtData.set(type, value) },
      getData: (type: string) => dtData.get(type) ?? '',
    }
    const makeDragEvent = (type: string, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX })
      Object.defineProperty(event, 'dataTransfer', { value: dt })
      return event
    }
    vi.spyOn(tabWraps()[2], 'getBoundingClientRect').mockReturnValue({ left: 200, width: 100, top: 0, right: 300, bottom: 27, height: 27, x: 200, y: 0, toJSON: () => ({}) })
    fireEvent(tabWraps()[0], makeDragEvent('dragstart', 50))
    fireEvent(tabWraps()[2], makeDragEvent('dragover', 290))
    fireEvent(tabWraps()[2], makeDragEvent('drop', 290))
    expect(tabLabels()).toEqual(['b.md', 'c.md', 'a.md'])
    expect(readFileTabs(key).tabs.map(tab => tab.path)).toEqual(['/work/b.md', '/work/c.md', '/work/a.md'])

    // 右键第一个标签 b.md：关闭左侧不可用，关闭右侧可用并保留 b.md。
    fireEvent.contextMenu(tabWraps()[0])
    const leftItem = await screen.findByRole('menuitem', { name: '关闭左侧标签页' })
    expect(leftItem.getAttribute('aria-disabled')).toBe('true')
    const rightItem = screen.getByRole('menuitem', { name: '关闭右侧标签页' })
    expect(rightItem.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(rightItem)
    expect(tabLabels()).toEqual(['b.md'])
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/work/b.md' }))
  })

  it('固定标签始终在最前且按固定顺序排列，不被替换或批量关闭，可右键取消固定', async () => {
    let state = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    state = openFileTab(state, '/work/b.md', { origin: 'tree', newTab: true }).state
    state = openFileTab(state, '/work/c.md', { origin: 'tree', newTab: true }).state
    const [a, b, c] = state.tabs

    // 先固定 c，再固定 a -> 顺序必须是 [c, a, b]。
    state = togglePinFileTab(state, c.id)
    state = togglePinFileTab(state, a.id)
    expect(state.tabs.map(t => t.id)).toEqual([c.id, a.id, b.id])
    expect(state.tabs.map(t => Boolean(t.pinned))).toEqual([true, true, false])

    // 激活固定标签 c 后，同源或链接打开新文件 d 都不能替换 c，而是新开在末尾。
    state = { ...state, activeId: c.id }
    const openedSame = openFileTab(state, '/work/d.md', { origin: 'tree' })
    expect(openedSame.preservedDirtyTab).toBe(false)
    expect(openedSame.state.tabs.map(t => t.path)).toEqual(['/work/c.md', '/work/a.md', '/work/b.md', '/work/d.md'])
    const openedLink = openFileTab({ ...openedSame.state, activeId: a.id }, '/work/e.md', { origin: 'link' })
    expect(openedLink.state.tabs.map(t => t.path)).toEqual(['/work/c.md', '/work/a.md', '/work/b.md', '/work/d.md', '/work/e.md'])

    // 单独关闭与批量关闭都跳过固定标签。
    expect(closeFileTab(openedLink.state, c.id).state.tabs.map(t => t.path)).toEqual(['/work/c.md', '/work/a.md', '/work/b.md', '/work/d.md', '/work/e.md'])
    const afterOthers = closeFileTabs(openedLink.state, b.id, 'others')
    expect(afterOthers.state.tabs.map(t => t.path)).toEqual(['/work/c.md', '/work/a.md', '/work/b.md'])

    // 禁止跨固定/非固定边界拖拽。
    expect(reorderFileTab(afterOthers.state, b.id, c.id, 'before')).toBe(afterOthers.state)
    expect(reorderFileTab(afterOthers.state, c.id, b.id, 'after')).toBe(afterOthers.state)
    // 组内排序允许。
    expect(reorderFileTab(afterOthers.state, a.id, c.id, 'before').tabs.map(t => t.id)).toEqual([a.id, c.id, b.id])

    // 持久化恢复后保持固定顺序。
    const key = 'files:teacher:pinned_tabs'
    writeFileTabs(key, afterOthers.state)
    const reloaded = readFileTabs(key)
    expect(reloaded.tabs.map(t => [t.path, Boolean(t.pinned)])).toEqual([
      ['/work/c.md', true],
      ['/work/a.md', true],
      ['/work/b.md', false],
    ])

    // UI 右键菜单：固定、隐藏关闭按钮、禁用关闭/左侧无非固定项、取消固定后回到非固定区开头。
    const plainKey = 'files:teacher:pinned_ui'
    let uiInit = openFileTab(createEmptyFileTabsState(), '/work/a.md', { origin: 'tree' }).state
    uiInit = openFileTab(uiInit, '/work/b.md', { origin: 'tree', newTab: true }).state
    writeFileTabs(plainKey, uiInit)
    render(
      <ImmersiveWorkspaceView
        {...baseProps({ selectedFilePath: '/work/b.md', fileContent: fileDoc('/work/b.md'), onOpenFile: vi.fn(() => true) })}
        tabsStorageKey={plainKey}
      />,
    )
    const tabWraps = () => [...document.querySelectorAll<HTMLElement>('.ftb-tab')]
    const tabLabels = () => screen.getAllByRole('tab').map(el => el.textContent?.trim())
    fireEvent.contextMenu(tabWraps()[1])
    fireEvent.click(await screen.findByRole('menuitem', { name: '固定标签页' }))
    expect(tabLabels()).toEqual(['b.md', 'a.md'])
    expect(tabWraps()[0].getAttribute('data-pinned')).toBe('true')
    expect(within(tabWraps()[0]).getByLabelText('已固定')).toBeTruthy()
    expect(within(tabWraps()[0]).queryByRole('button', { name: '关闭 b.md' })).toBeNull()

    fireEvent.contextMenu(tabWraps()[0])
    expect(screen.getByRole('menuitem', { name: '关闭标签页' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('menuitem', { name: '关闭左侧标签页' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('menuitem', { name: '关闭右侧标签页' }).getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: '取消固定' }))
    expect(tabWraps()[0].getAttribute('data-pinned')).toBeNull()
    expect(within(tabWraps()[0]).getByRole('button', { name: '关闭 b.md' })).toBeTruthy()
  })
})

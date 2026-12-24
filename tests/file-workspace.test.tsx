// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { FileEditor, FileNavigation } from '../src/components/FileEditor'
import { createFileEditorState, ProjectFileEditorState } from '../src/components/file-editor-state'
import { FilesView } from '../src/components/FilesView'
import { ProjectWorkspaceView, type ProjectWorkspaceViewProps } from '../src/components/ProjectWorkspaceView'
import { ImmersiveWorkspaceView, type ImmersiveWorkspaceViewProps } from '../src/components/ImmersiveWorkspaceView'
import { ChatView } from '../src/components/ChatView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'
import type { Bot, FileContent, FileItem } from '../src/domain/types'
import type { LiveFileSource } from '../src/features/live-file/useLiveFile'

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

const file = (path = '/work/a.md'): FileContent => ({ path, text: '原文', binary: false, truncated: false })
const liveIo = (text = '原文', write = vi.fn(async () => {})) => ({ read: vi.fn(async () => ({ text })), write })
const bot = (id: string, name: string, tags?: string[]): Bot => ({ id, name, group: '', ...(tags ? { tags } : {}), subtitle: '', description: '', emoji: '✦', accent: '#6858e2', online: true, lastSeen: '' })
const projectProps = (): ProjectWorkspaceViewProps => ({
  projects: [], selectedProject: { id: 'project', name: '产品项目', ownerProfile: 'owner', color: '#6858e2', description: '', folders: 2, sessions: 0, folderPaths: ['/work', '/docs'], boardSlug: 'product-board' },
  members: [{ id: 'member', profileId: 'designer', addedAt: '' }], bots: [bot('owner', '负责人'), bot('designer', '设计师')], files: [],
  onSelectProject: vi.fn(), onOpenFile: vi.fn(), onOpenFolder: vi.fn(), onCloseFile: vi.fn(), onEnterImmersive: vi.fn(), onAddMember: vi.fn(), onRemoveMember: vi.fn()
})
const immersiveProps = (): ImmersiveWorkspaceViewProps => ({ title: '产品项目', files: [], fileContent: file(), messages: [], isStreaming: false, sessions: [], onOpenFile: vi.fn(), onOpenFolder: vi.fn(), onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn(), onExit: vi.fn() })
beforeEach(() => { Element.prototype.scrollTo = vi.fn() })
afterEach(() => { cleanup(); clearConversationDrafts(); vi.unstubAllGlobals() })

it('preserves shared markdownView across project and immersive transitions while keeping project preview read-only', async () => {
  const document = { ...file(), text: '项目文件\n'.repeat(20) }
  const editor = createFileEditorState()
  const renderMode = (immersive: boolean) => <ProjectFileEditorState.Provider value={editor}>
    {immersive ? <ImmersiveWorkspaceView {...immersiveProps()} liveFile={liveIo(document.text)} fileContent={document} /> : <ProjectWorkspaceView {...projectProps()} fileContent={document} />}
  </ProjectFileEditorState.Provider>
  const view = render(renderMode(false))
  await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
  expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
  expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
  view.rerender(renderMode(true))
  await screen.findByRole('textbox', { name: '编辑文件 /work/a.md' }, { timeout: 3000 })
  expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
  const editable = await screen.findByRole('textbox', { name: '编辑文件 /work/a.md' })
  expect(editable.getAttribute('contenteditable')).toBe('true')
  expect(editable.getAttribute('aria-readonly')).toBeNull()
})

function selectOption(label: string, name: string, value: string) {
  const select = screen.getByRole('combobox', { name: label })
  if (select.tagName === 'SELECT') fireEvent.change(select, { target: { value } })
  else { fireEvent.click(select); fireEvent.click(screen.getByRole('option', { name, exact: true })) }
}

async function editDraft(text: string, path = '/work/a.md') {
  const editButton = await screen.findByRole('button', { name: '编辑', exact: true }, { timeout: 3000 })
  if (editButton.getAttribute('aria-pressed') !== 'true') fireEvent.click(editButton)
  const dom = await screen.findByRole('textbox', { name: `编辑文件 ${path}` }, { timeout: 3000 })
  const view = EditorView.findFromDOM(dom)!
  act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }) })
  return { dom, view }
}

describe('safe real-file editing', () => {
  it.each(['truncated', 'binary'] as const)('does not expose edit or save for a %s preview', async kind => {
    const io = liveIo()
    const live: LiveFileSource = { io }
    render(<FileEditor file={{ ...file(), [kind]: true }} live={live} />)
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    if (kind === 'binary') {
      expect(screen.queryByRole('textbox')).toBeNull()
    } else {
      const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
      expect(viewer.getAttribute('aria-readonly')).toBe('true')
    }
    expect(screen.getByText(kind === 'truncated' ? /预览已截断，不能直接编辑/ : /这是二进制文件/)).toBeTruthy()
    expect(io.write).not.toHaveBeenCalled()
  })

  it('auto-saves a captured live snapshot once and remains clean', async () => {
    let finish!: () => void
    const write = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const io = liveIo('原文', write)
    const dirty = vi.fn()
    render(<FileEditor file={file()} live={{ io }} onDirtyChange={dirty} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    const { view } = await editDraft('保存的新内容')
    await waitFor(() => expect(write).toHaveBeenCalledExactlyOnceWith('保存的新内容'), { timeout: 3000 })
    expect(screen.getByRole('status').textContent).toBe('正在保存…')
    await act(async () => finish())
    await screen.findByText(/已自动保存/)
    expect(dirty).not.toHaveBeenCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '阅读', exact: true }))
    expect(view.state.doc.toString()).toBe('保存的新内容')
  })

  it('preserves the draft after a failed write and retries the same file', async () => {
    const write = vi.fn().mockRejectedValueOnce(Object.assign(new Error('磁盘写入失败'), { status: 400 })).mockResolvedValueOnce(undefined)
    const io = liveIo('原文', write)
    const dirty = vi.fn(); render(<FileEditor file={file()} live={{ io }} onDirtyChange={dirty} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    const { view } = await editDraft('不能丢失的草稿')
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain('磁盘写入失败')
    expect(view.state.doc.toString()).toBe('不能丢失的草稿')
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    await screen.findByText(/已自动保存/)
    expect(write).toHaveBeenNthCalledWith(2, '不能丢失的草稿')
    expect(dirty).toHaveBeenLastCalledWith(false)
  })

  it('never applies a late save result to a subsequently selected file', async () => {
    let finish!: () => void
    const write = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const view = render(<FileEditor file={file('/work/a.md')} live={{ io: liveIo('原文', write) }} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    await editDraft('A 的草稿', '/work/a.md')
    await waitFor(() => expect(write).toHaveBeenCalledExactlyOnceWith('A 的草稿'), { timeout: 3000 })
    view.rerender(<FileEditor file={{ ...file('/work/b.md'), text: 'B 的原文' }} live={{ io: liveIo('B 的原文', write) }} />)
    await act(async () => finish())
    const bViewer = await screen.findByRole('textbox', { name: '查看文件 /work/b.md' }, { timeout: 3000 })
    expect(EditorView.findFromDOM(bViewer)!.state.doc.toString()).toBe('B 的原文')
    expect(screen.queryByText('A 的草稿')).toBeNull()
    const { view: bEditor } = await editDraft('B 的草稿', '/work/b.md')
    expect(bEditor.state.doc.toString()).toBe('B 的草稿')
  })

  it('keeps unsaved edits through a same-file refresh or read failure', async () => {
    const write = vi.fn().mockRejectedValueOnce(Object.assign(new Error('磁盘忙碌'), { status: 400 }))
    const io = liveIo('原文', write)
    const view = render(<FileEditor file={file()} live={{ io }} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    const { view: editor } = await editDraft('正在编辑')
    await screen.findByRole('alert', {}, { timeout: 3000 })
    view.rerender(<FileEditor file={file()} live={{ io }} loading />)
    expect(editor.state.doc.toString()).toBe('正在编辑')
    view.rerender(<FileEditor file={{ ...file(), text: '后台新内容' }} live={{ io }} error="读取失败" />)
    expect(editor.state.doc.toString()).toBe('正在编辑')
    expect(screen.getByText('读取失败')).toBeTruthy()
  })

  it('uses the same editing protections in ordinary and immersive project workspaces', () => {
    const normal = projectProps(); const view = render(<ProjectWorkspaceView {...normal} fileContent={{ ...file(), truncated: true }} />)
    expect(screen.getByText(/预览已截断，不能直接编辑/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '编辑文件' })).toBeNull()
    const immersive = immersiveProps()
    view.rerender(<ImmersiveWorkspaceView {...immersive} fileContent={{ ...file(), binary: true }} />)
    expect(screen.getByText(/这是二进制文件/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '编辑文件' })).toBeNull()
  })
})

describe('workspace navigation and relationship entrances', () => {
  it('navigates up inside a project and switches between native project roots', () => {
    const navigate = vi.fn(); const roots = [{ path: '/work', label: '代码' }, { path: '/docs', label: '文档' }]
    const view = render(<FileNavigation path="/work/src/components" roots={roots} onNavigatePath={navigate} />)
    fireEvent.click(screen.getByRole('button', { name: '上一级' }))
    expect(navigate).toHaveBeenLastCalledWith('/work/src')
    fireEvent.click(screen.getByRole('button', { name: '根目录' }))
    expect(navigate).toHaveBeenLastCalledWith('/work')
    selectOption('选择项目根目录', '文档/docs', '/docs')
    expect(navigate).toHaveBeenLastCalledWith('/docs')
    view.rerender(<FileNavigation path="/docs" roots={roots} onNavigatePath={navigate} />)
    expect((screen.getByRole('button', { name: '上一级' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens actual folders from Files and distinguishes loading, failure, and empty directories', () => {
    const open = vi.fn(); const retry = vi.fn(); const common = { files: [{ name: 'src', path: '/work/src', kind: 'folder' as const, meta: '', color: '' }], onOpenFile: vi.fn(), onOpenFolder: open, onClose: vi.fn(), onRetry: retry }
    const view = render(<FilesView {...common} />)
    fireEvent.click(screen.getByRole('button', { name: /src/ }))
    expect(open).toHaveBeenCalledExactlyOnceWith(common.files[0])
    view.rerender(<FilesView {...common} files={[]} loading />)
    expect(screen.getByText(/正在读取文件列表/)).toBeTruthy()
    view.rerender(<FilesView {...common} files={[]} error="没有读取权限" />)
    expect(screen.getByRole('alert').textContent).toContain('没有读取权限')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledOnce()
    view.rerender(<FilesView {...common} files={[]} />)
    expect(screen.getByText(/这个目录目前没有文件/)).toBeTruthy()
  })

  it('shows project files as a read-only tree whose folders expand in place', async () => {
    const entries: FileItem[] = [
      { name: 'guide', path: '/work/guide', kind: 'folder', meta: '文件夹', color: '' },
      { name: 'alpha.md', path: '/work/alpha.md', kind: 'file', meta: '4 KB', color: '' }
    ]
    const loadFolder = vi.fn().mockResolvedValue([{ name: 'intro.md', path: '/work/guide/intro.md', kind: 'file', meta: '1 KB', color: '' }])
    const props = projectProps()
    const view = render(<ProjectWorkspaceView {...props} files={entries} path="/work" loadFolder={loadFolder} />)
    fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name: '文件', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: 'guide 文件夹' }))
    expect(loadFolder).toHaveBeenCalledExactlyOnceWith('/work/guide')
    fireEvent.click(await screen.findByRole('button', { name: 'intro.md', exact: true }))
    expect(props.onOpenFolder).not.toHaveBeenCalled()
    expect(props.onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/work/guide/intro.md' }))
    view.rerender(<ProjectWorkspaceView {...props} files={entries} path="/work" loadFolder={loadFolder} selectedFilePath="/work/guide/intro.md" fileContent={file('/work/guide/intro.md')} />)
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/guide/intro.md' }, { timeout: 3000 })
    expect(viewer.textContent).toContain('原文')
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: /编辑文件/ })).toBeNull()
  })

  it('opens owner and member profiles and the single native linked board', () => {
    const props = projectProps(); const openBot = vi.fn(); const openBoard = vi.fn()
    const board = { id: 'owner:product-board', name: '产品看板', description: '', color: '', projectCount: 1 }
    render(<ProjectWorkspaceView {...props} onOpenBot={openBot} linkedBoard={board} onOpenBoard={openBoard} />)
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '负责人 · 负责人' }))
    expect(openBot).toHaveBeenLastCalledWith(props.bots[0])
    fireEvent.click(screen.getByRole('button', { name: '查看 设计师 的资料' }))
    expect(openBot).toHaveBeenLastCalledWith(props.bots[1])
    fireEvent.click(screen.getByRole('button', { name: '项目详情', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '产品看板' }))
    fireEvent.click(screen.getByRole('button', { name: '在看板页打开' }))
    expect(openBoard).toHaveBeenCalledExactlyOnceWith(board)
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    editMembers()
    const members = screen.getByRole('combobox', { name: '添加项目成员' }) as HTMLButtonElement
    expect(members.disabled).toBe(true)
  })

  it('groups project members by BOT tag with multi-tag membership and trailing untagged group', () => {
    const props = projectProps()
    const ownerBot = bot('owner', '负责人', ['管理'])
    const writer = bot('writer', '文案', ['内容', ' 调研 '])
    const researcher = bot('researcher', '研究员', ['调研'])
    const designer = bot('designer', '设计师', ['设计'])
    const helper = bot('helper', '助理')
    const extra = bot('extra', '候补')
    const view = render(<ProjectWorkspaceView
      {...props}
      bots={[ownerBot, writer, researcher, designer, helper, extra]}
      members={[
        { id: 'm1', profileId: 'writer', addedAt: '' },
        { id: 'm2', profileId: 'researcher', addedAt: '' },
        { id: 'm3', profileId: 'designer', addedAt: '' },
        { id: 'm4', profileId: 'helper', addedAt: '' },
        { id: 'm5', profileId: 'missing', addedAt: '' },
      ]}
      panelState={{ active: 'members', collapsed: {} }}
    />)

    const panel = screen.getByRole('region', { name: '项目成员面板', exact: true })
    // 顶部总数按去重后的项目成员计数（含 1 位负责人 + 5 位成员 = 6）。
    expect(within(panel).getByText('6 位成员')).toBeTruthy()
    expect(within(panel).getByRole('heading', { name: '成员5' })).toBeTruthy()
    // 负责人独立在顶部，不混入标签分组。
    expect(within(panel).queryByRole('region', { name: '标签 管理' })).toBeNull()

    const groups = within(panel).getAllByRole('heading', { level: 4 }).map(heading => heading.textContent)
    expect(groups).toEqual(['调研2', '内容1', '设计1', '未打标签2'])

    const researchList = within(within(panel).getByRole('region', { name: '标签 调研' })).getByRole('list', { name: '标签 调研 的成员' })
    expect(Array.from(researchList.querySelectorAll('.prj-member-text strong')).map(node => node.textContent)).toEqual(['文案', '研究员'])
    const contentList = within(within(panel).getByRole('region', { name: '标签 内容' })).getByRole('list', { name: '标签 内容 的成员' })
    expect(Array.from(contentList.querySelectorAll('.prj-member-text strong')).map(node => node.textContent)).toEqual(['文案'])
    const untaggedList = within(within(panel).getByRole('region', { name: '未打标签' })).getByRole('list', { name: '未打标签的成员' })
    expect(Array.from(untaggedList.querySelectorAll('.prj-member-text strong')).map(node => node.textContent)).toEqual(['助理', 'missing'])

    // 编辑模式下“添加项目成员”只出现一次，且从任意分组移除成员都会走确认对话框。
    editMembers()
    expect(within(panel).getAllByRole('combobox', { name: '添加项目成员' })).toHaveLength(1)
    fireEvent.click(within(researchList).getByRole('button', { name: '移除成员 文案' }))
    expect(props.onRemoveMember).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '移除', exact: true }))
    expect(props.onRemoveMember).toHaveBeenCalledExactlyOnceWith('m1')

    // 所有成员都无标签时回退为平铺列表，不显示多余的“未打标签”标题。
    view.rerender(<ProjectWorkspaceView
      {...props}
      bots={[ownerBot, bot('designer', '设计师')]}
      members={[{ id: 'm3', profileId: 'designer', addedAt: '' }]}
      panelState={{ active: 'members', collapsed: {} }}
    />)
    expect(within(panel).queryByRole('heading', { level: 4 })).toBeNull()
    expect(within(panel).getByRole('list', { name: '成员' })).toBeTruthy()
  })

  it('hides and restores member tag groups per project while reporting hidden-only members', () => {
    window.localStorage.removeItem('daydayos.project-member-hidden-groups.v1')
    try {
      const props = projectProps()
      const projectA = { ...props.selectedProject!, id: 'proj-hide-a' }
      const projectB = { ...props.selectedProject!, id: 'proj-hide-b' }
      const bots = [
        bot('owner', '负责人'),
        bot('writer', '文案', ['内容', '调研']),
        bot('researcher', '研究员', ['调研']),
        bot('designer', '设计师', ['设计']),
      ]
      const members = [
        { id: 'm1', profileId: 'writer', addedAt: '' },
        { id: 'm2', profileId: 'researcher', addedAt: '' },
        { id: 'm3', profileId: 'designer', addedAt: '' },
      ]
      const view = render(<ProjectWorkspaceView {...props} selectedProject={projectA} bots={bots} members={members} panelState={{ active: 'members', collapsed: {} }} />)
      const panel = screen.getByRole('region', { name: '项目成员面板', exact: true })

      // 隐藏“调研”分组：文案仍留在“内容”，研究员仅在已隐藏分组中，总人数保持去重后的 3；底部默认折叠。
      fireEvent.click(within(panel).getByRole('button', { name: '隐藏分组 调研' }))
      expect(within(panel).queryByRole('region', { name: '标签 调研' })).toBeNull()
      expect(within(panel).getByRole('region', { name: '标签 内容' })).toBeTruthy()
      expect(within(panel).getByRole('heading', { name: '成员3' })).toBeTruthy()
      const hiddenRegion = within(panel).getByRole('region', { name: '已隐藏的分组' })
      expect(hiddenRegion.textContent).toContain('另有 1 位成员仅在已隐藏分组中')
      const hiddenToggle = within(hiddenRegion).getByRole('button', { name: /已隐藏 1 个分组/ })
      expect(hiddenToggle.getAttribute('aria-expanded')).toBe('false')
      expect(within(hiddenRegion).queryByRole('button', { name: '显示分组 调研' })).toBeNull()
      expect(document.activeElement).toBe(hiddenToggle)
      // 已隐藏分组区位于可见分组之后（最底部）。
      expect(Boolean(within(panel).getByRole('region', { name: '标签 设计' }).compareDocumentPosition(within(panel).getByRole('region', { name: '已隐藏的分组' })) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

      // 展开后可见隐藏标签及恢复按钮；再隐藏“内容”后焦点直接落在“显示分组 内容”，且出现“显示全部”。
      fireEvent.click(hiddenToggle)
      expect(hiddenToggle.getAttribute('aria-expanded')).toBe('true')
      expect(within(hiddenRegion).getByRole('button', { name: '显示分组 调研' })).toBeTruthy()
      fireEvent.click(within(panel).getByRole('button', { name: '隐藏分组 内容' }))
      expect(document.activeElement).toBe(within(hiddenRegion).getByRole('button', { name: '显示分组 内容' }))
      expect(within(hiddenRegion).getByRole('button', { name: '显示全部' })).toBeTruthy()

      // 切换项目不会串用隐藏状态与展开状态。
      view.rerender(<ProjectWorkspaceView {...props} selectedProject={projectB} bots={bots} members={members} panelState={{ active: 'members', collapsed: {} }} />)
      expect(within(panel).getByRole('region', { name: '标签 调研' })).toBeTruthy()
      expect(within(panel).queryByRole('region', { name: '已隐藏的分组' })).toBeNull()

      // 切回项目 A 保留已隐藏状态且默认折叠；全部隐藏时给出提示；展开后点击“显示全部”恢复。
      view.rerender(<ProjectWorkspaceView {...props} selectedProject={projectA} bots={bots} members={members} panelState={{ active: 'members', collapsed: {} }} />)
      expect(within(panel).queryByRole('region', { name: '标签 调研' })).toBeNull()
      fireEvent.click(within(panel).getByRole('button', { name: '隐藏分组 设计' }))
      expect(within(panel).getByText('所有分组已隐藏，可展开下方“已隐藏”重新显示。')).toBeTruthy()
      fireEvent.click(within(within(panel).getByRole('region', { name: '已隐藏的分组' })).getByRole('button', { name: /已隐藏 3 个分组/ }))
      fireEvent.click(within(panel).getByRole('button', { name: '显示全部' }))
      expect(within(panel).getByRole('region', { name: '标签 调研' })).toBeTruthy()
      expect(within(panel).getByRole('region', { name: '标签 内容' })).toBeTruthy()
      expect(within(panel).getByRole('region', { name: '标签 设计' })).toBeTruthy()
      expect(within(panel).queryByRole('region', { name: '已隐藏的分组' })).toBeNull()
      expect(window.localStorage.getItem('daydayos.project-member-hidden-groups.v1')).toBeNull()
    } finally {
      window.localStorage.removeItem('daydayos.project-member-hidden-groups.v1')
    }
  })
})


it('detects conflicting external writes against the opened baseline instead of overwriting disk', async () => {
  const io = liveIo('外部修改')
  render(<FileEditor file={file()} live={{ io }} />)
  await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
  await editDraft('我的草稿')
  expect(await screen.findByRole('button', { name: '全部保留我的' }, {}, { timeout: 3000 })).toBeTruthy()
  expect(io.write).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '全部保留我的' }))
  await waitFor(() => expect(io.write).toHaveBeenCalledWith('我的草稿'), { timeout: 3000 })
})

const projectTab = (name: string) => fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getAllByRole('button').find(tab => tab.textContent === name)!)
const editMembers = () => fireEvent.click(screen.getByRole('button', { name: '编辑成员' }))

describe('project conversations and immersive directory entry', () => {
  it('presents the project without chat or file editing and sends work to the project workspace', async () => {
    const props = projectProps(); const onContinue = vi.fn()
    render(<ProjectWorkspaceView {...props} fileContent={file()} selectedFilePath="/work/a.md" latestSession={{ botName: '负责人', title: '项目计划' }} onContinueLatest={onContinue} />)
    expect(screen.getByRole('heading', { name: '产品项目' })).toBeTruthy()
    expect(screen.getByText('暂无项目简介', { selector: '.prj-hero-desc' })).toBeTruthy()
    expect(within(screen.getByLabelText('项目概况')).getByRole('button', { name: /2\s*位成员/ })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '项目聊天' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: /发送消息/ })).toBeNull()
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    expect(viewer.textContent).toContain('原文')
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: '项目栏目' })).getAllByRole('button').map(tab => tab.textContent)).toEqual(['详情', '对话', '看板', '成员', '文件'])
    fireEvent.click(screen.getByRole('button', { name: /继续上次对话/ }))
    expect(onContinue).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '沉浸工作' }))
    expect(props.onEnterImmersive).toHaveBeenCalledOnce()
  })

  it('offers an immersive work shortcut directly on project list cards without opening details', () => {
    const props = projectProps()
    const target = props.selectedProject!
    const onEnterImmersiveProject = vi.fn()
    render(<ProjectWorkspaceView {...props} projects={[target]} selectedProject={undefined} onEnterImmersiveProject={onEnterImmersiveProject} />)
    fireEvent.click(screen.getByRole('button', { name: '沉浸式工作：产品项目' }))
    expect(onEnterImmersiveProject).toHaveBeenCalledExactlyOnceWith(target)
    expect(props.onSelectProject).not.toHaveBeenCalled()
  })

  it('keeps directory loading and failure local while relationship entrances remain available', () => {
    const props = projectProps(); const retry = vi.fn(); const openBot = vi.fn(); const openBoard = vi.fn()
    const board = { id: 'owner:board', name: '工作看板', description: '', color: '', projectCount: 1 }
    const common = { ...props, onRetryFiles: retry, onOpenBot: openBot, onOpenBoard: openBoard, linkedBoard: board }
    const view = render(<ProjectWorkspaceView {...common} loading />)
    expect(screen.getByText('正在读取文件列表…')).toBeTruthy()
    expect(screen.getByRole('button', { name: '项目详情', exact: true }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name: '文件', exact: true }))
    view.rerender(<ProjectWorkspaceView {...common} error="目录暂不可用" />)
    expect(screen.getByRole('alert').textContent).toContain('目录暂不可用')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    expect(screen.getByText('2 位成员')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '负责人 · 负责人' }))
    fireEvent.click(screen.getByRole('button', { name: '项目看板', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '在看板页打开' }))
    expect(openBot).toHaveBeenCalledExactlyOnceWith(props.bots[0])
    expect(openBoard).toHaveBeenCalledExactlyOnceWith(board)
  })

  it('exposes the files immersive action without resetting an open editor on view updates', async () => {
    const immersive = vi.fn()
    const common = { files: [], fileContent: file(), onOpenFile: vi.fn(), onClose: vi.fn(), liveFile: liveIo(), onEnterImmersive: immersive }
    const view = render(<FilesView {...common} />)
    const { dom: editor, view: cm } = await editDraft('文件草稿')
    fireEvent.click(screen.getByRole('button', { name: '沉浸式工作' }))
    expect(immersive).toHaveBeenCalledOnce()
    view.rerender(<FilesView {...common} loading />)
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(cm.state.doc.toString()).toBe('文件草稿')
  })

  it('connects immersive tree expansion without discarding an edited file', async () => {
    const directory = { name: 'src', path: '/work/src', kind: 'folder' as const, meta: '', color: '' }
    const child = { name: 'nested.md', path: '/work/src/nested.md', kind: 'file' as const, meta: '', color: '' }
    const loadFolder = vi.fn().mockResolvedValue([child]); const openFile = vi.fn(); const openFolder = vi.fn()
    const shared = { files: [directory], loadFolder, onOpenFile: openFile, onOpenFolder: openFolder, liveFile: liveIo() }
    render(<ImmersiveWorkspaceView {...immersiveProps()} {...shared} path="/work" fileContextKey="owner" />)
    const { view: cm } = await editDraft('不能被目录展开清除的文字')
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    fireEvent.click(await screen.findByRole('button', { name: 'nested.md' }))
    expect(loadFolder).toHaveBeenCalledExactlyOnceWith('/work/src')
    expect(openFile).toHaveBeenCalledExactlyOnceWith(child)
    expect(openFolder).not.toHaveBeenCalled()
    expect(cm.state.doc.toString()).toBe('不能被目录展开清除的文字')
  })

  it('shows immersive connection recovery without unmounting the edited document', async () => {
    const props = { ...immersiveProps(), liveFile: liveIo() }; const retry = vi.fn()
    const view = render(<ImmersiveWorkspaceView {...props} />)
    const { dom: editor, view: cm } = await editDraft('断线时保留的草稿')
    view.rerender(<ImmersiveWorkspaceView {...props} connectionNotice={<><span role="alert">登录状态失效，请先保留文件修改</span><button onClick={retry}>重新连接</button></>} />)
    expect(screen.getByRole('alert').textContent).toContain('登录状态失效')
    fireEvent.click(screen.getByRole('button', { name: '重新连接' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(cm.state.doc.toString()).toBe('断线时保留的草稿')
  })
})


function mockCompact(initial = true) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>()
  const media = { matches: initial, media: '(max-width: 1100px)', addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener), removeEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener) }
  vi.stubGlobal('matchMedia', vi.fn((query: string) => query === 'print'
    ? { matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    : media))
  return (compact: boolean) => act(() => { media.matches = compact; listeners.forEach(listener => listener({ matches: compact, media: media.media, type: 'change' } as MediaQueryListEvent)) })
}

describe('full-height workspace pane lifecycle', () => {
  it('keeps an expanded native tree and dirty editor when the directory pane is collapsed', async () => {
    const directory = { name: 'src', path: '/work/src', kind: 'folder' as const, meta: '', color: '' }
    const child = { name: 'nested.md', path: '/work/src/nested.md', kind: 'file' as const, meta: '', color: '' }
    const loadFolder = vi.fn().mockResolvedValue([child]); const dirty = vi.fn()
    const io = liveIo('原文', vi.fn().mockRejectedValue(Object.assign(new Error('暂时不可写'), { status: 400 })))
    render(<FilesView files={[directory]} loadFolder={loadFolder} path="/work" contextKey="owner" fileContent={file()} onOpenFile={vi.fn()} onClose={vi.fn()} liveFile={io} onDirtyChange={dirty} />)
    const { dom: editor, view: cm } = await editDraft('收起目录也要保留')
    await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(true), { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    await screen.findByRole('button', { name: 'nested.md' })
    fireEvent.click(screen.getByRole('button', { name: '收起文件目录', exact: true }))
    expect(screen.queryByRole('button', { name: 'nested.md' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '展开文件目录面板', exact: true }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '收起文件目录', exact: true }))
    expect(screen.getByRole('button', { name: 'nested.md' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(cm.state.doc.toString()).toBe('收起目录也要保留')
    expect(dirty).toHaveBeenLastCalledWith(true)
    expect(loadFolder).toHaveBeenCalledExactlyOnceWith('/work/src')
  })

  it('keeps the previewed document through project details and native membership actions', async () => {
    const props = projectProps()
    render(<ProjectWorkspaceView {...props} bots={[...props.bots, bot('developer', '开发')]} fileContent={file()} selectedFilePath="/work/a.md" />)
    const reader = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    editMembers()
    selectOption('添加项目成员', '开发', 'developer')
    expect(props.onAddMember).toHaveBeenCalledExactlyOnceWith('developer')
    fireEvent.click(screen.getByRole('button', { name: '移除成员 设计师' }))
    expect(props.onRemoveMember).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '移除', exact: true }))
    expect(props.onRemoveMember).toHaveBeenCalledExactlyOnceWith('member')
    fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name: '文件', exact: true }))
    expect(screen.getByRole('textbox', { name: '查看文件 /work/a.md' })).toBe(reader)
  })

  it.each(['files', 'immersive'] as const)('switches compact %s panels and viewport size without unmounting an edited file', async mode => {
    const resize = mockCompact(); const dirty = vi.fn()
    const io = liveIo('原文', vi.fn().mockRejectedValue(Object.assign(new Error('暂时不可写'), { status: 400 })))
    const shared = { fileContent: file(), liveFile: io, onDirtyChange: dirty }
    render(mode === 'files' ? <FilesView {...shared} files={[]} onOpenFile={vi.fn()} onClose={vi.fn()} /> : <ImmersiveWorkspaceView {...immersiveProps()} {...shared} />)
    const { dom: editor, view: cm } = await editDraft('窄屏切换保留草稿')
    await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(true), { timeout: 3000 })
    const fileTabs = within(screen.getByRole('navigation', { name: mode === 'files' ? '工作区面板' : '沉浸文件面板' }))
    expect(fileTabs.getAllByRole('button').map(tab => tab.textContent)).toEqual(['目录', '文件'])
    fireEvent.click(fileTabs.getByRole('button', { name: '目录', exact: true }))
    expect(screen.queryByRole('textbox', { name: '编辑文件 /work/a.md' })).toBeNull()
    expect(editor.isConnected).toBe(true)
    fireEvent.click(fileTabs.getByRole('button', { name: '文件', exact: true }))
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    resize(false)
    expect(screen.queryByRole('navigation', { name: '工作区面板' })).toBeNull()
    expect(screen.getByRole('button', { name: '收起文件目录', exact: true })).toBeTruthy()
    resize(true)
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(cm.state.doc.toString()).toBe('窄屏切换保留草稿')
    expect(dirty).toHaveBeenLastCalledWith(true)
  })

  it('keeps the immersive conversation draft when changing compact panels and switches native sessions from its local controls', () => {
    mockCompact()
    const props = immersiveProps(); const onSessionChange = vi.fn(); const onNewSession = vi.fn()
    const sessions = [{ id: 'one', title: '计划', preview: '' }, { id: 'two', title: '实现', preview: '' }]
    render(<ImmersiveWorkspaceView {...props} bot={bot('owner', '负责人')} session={sessions[0]} sessions={sessions} onSessionChange={onSessionChange} onNewSession={onNewSession} />)
    const outerTabs = within(screen.getByRole('navigation', { name: '工作区面板' }))
    expect(outerTabs.getAllByRole('button').map(tab => tab.textContent)).toEqual(['文件', '聊天'])
    fireEvent.click(outerTabs.getByRole('button', { name: '聊天', exact: true }))
    const composer = screen.getByRole('textbox', { name: '发送消息给 负责人' }) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: '待发送的内容' } })
    fireEvent.click(outerTabs.getByRole('button', { name: '文件', exact: true }))
    expect(screen.queryByRole('textbox', { name: '发送消息给 负责人' })).toBeNull()
    fireEvent.click(outerTabs.getByRole('button', { name: '聊天', exact: true }))
    expect(screen.getByRole('textbox', { name: '发送消息给 负责人' })).toBe(composer)
    expect(composer.value).toBe('待发送的内容')
    selectOption('切换工作区会话', '实现', 'two')
    expect(onSessionChange).toHaveBeenCalledExactlyOnceWith('two')
    selectOption('切换工作区会话', '新会话', '')
    expect(onNewSession).toHaveBeenCalledOnce()
  })
})


it('opens the initially routed file in the compact files workspace after its asynchronous read finishes', async () => {
  mockCompact()
  const props = { files: [], onOpenFile: vi.fn(), onClose: vi.fn() }
  const view = render(<FilesView {...props} fileLoading fileContent={null} />)
  expect(screen.getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
  view.rerender(<FilesView {...props} fileContent={file()} />)
  expect(screen.getByRole('button', { name: '文件', exact: true }).getAttribute('aria-pressed')).toBe('true')
  const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
  expect(viewer.textContent).toContain('原文')
  fireEvent.click(screen.getByRole('button', { name: '目录', exact: true }))
  view.rerender(<FilesView {...props} fileContent={file()} />)
  expect(screen.getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

it('shows a routed project file while it is loading and keeps its read-only preview across resize', async () => {
  const resize = mockCompact()
  const props = { ...projectProps(), selectedFilePath: '/work/a.md' }
  const view = render(<ProjectWorkspaceView {...props} fileLoading />)
  expect(screen.getByRole('region', { name: '文件预览' })).toBeTruthy()
  expect(screen.getByText('正在读取文件…')).toBeTruthy()
  view.rerender(<ProjectWorkspaceView {...props} fileContent={file()} />)
  const reader = await screen.findByRole('textbox', { name: '查看文件 /work/a.md' }, { timeout: 3000 })
  expect(reader.textContent).toContain('原文')
  resize(false)
  expect(screen.getByRole('textbox', { name: '查看文件 /work/a.md' })).toBe(reader)
  expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
})

it('browses actual directory items and restores the focused file and search on returning from its preview', () => {
  const folder = { name: 'docs', path: '/work/docs', kind: 'folder' as const, meta: '', color: '' }
  const entry = { name: 'a.md', path: '/work/a.md', kind: 'file' as const, meta: '', color: '' }
  const props = { ...projectProps(), files: [folder, entry], path: '/work' }
  const view = render(<ProjectWorkspaceView {...props} />)
  expect(screen.queryByRole('region', { name: '项目清单' })).toBeNull()
  fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name: '文件', exact: true }))
  // 宽屏时目录树与只读预览并排；未选文件时预览区只给出提示。
  expect(screen.getByText('从文件列表选择一个文件。')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'docs 文件夹' }))
  expect(props.onOpenFolder).toHaveBeenCalledWith(folder)
  fireEvent.change(screen.getByRole('textbox', { name: '搜索项目目录文件' }), { target: { value: '.md' } })
  expect(screen.queryByRole('button', { name: 'docs 文件夹' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'a.md', exact: true }))
  expect(props.onOpenFile).toHaveBeenCalledWith(entry)
  view.rerender(<ProjectWorkspaceView {...props} selectedFilePath={entry.path} fileContent={file()} />)
  expect(document.activeElement).toBe(screen.getByRole('region', { name: '文件预览' }))
  fireEvent.click(screen.getByRole('button', { name: '关闭预览' }))
  expect(props.onCloseFile).toHaveBeenCalledOnce()
  view.rerender(<ProjectWorkspaceView {...props} />)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'a.md', exact: true }))
  expect((screen.getByRole('textbox', { name: '搜索项目目录文件' }) as HTMLInputElement).value).toBe('.md')
})

it('moves focus out of a directory hidden by a compact resize, even when the editor was already visible', () => {
  const resize = mockCompact(false)
  render(<FilesView files={[{ name: 'a.md', path: '/work/a.md', kind: 'file', meta: '', color: '' }]} fileContent={file()} onOpenFile={vi.fn()} onClose={vi.fn()} onSaveFile={vi.fn()} />)
  const treeFile = screen.getByRole('button', { name: 'a.md', exact: true })
  act(() => treeFile.focus())
  expect(document.activeElement).toBe(treeFile)
  resize(true)
  expect(screen.queryByRole('button', { name: 'a.md', exact: true })).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('region', { name: '文件预览' }))
})

it('shows the actual file owner separately from the conversation BOT and only one immersive session action set', () => {
  render(<ImmersiveWorkspaceView {...immersiveProps()} bot={bot('chat-owner', '聊天 BOT')} fileOwnerName="文件 BOT" />)
  expect(screen.getByText('文件所属 BOT · 文件 BOT')).toBeTruthy()
  expect(screen.getAllByRole('button', { name: '新建会话', exact: true })).toHaveLength(1)
  expect(screen.queryByRole('combobox', { name: '选择会话' })).toBeNull()
  expect(screen.getByRole('combobox', { name: '切换工作区会话' })).toBeTruthy()
})

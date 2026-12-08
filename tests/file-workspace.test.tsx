// @vitest-environment jsdom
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

const file = (path = '/work/a.md'): FileContent => ({ path, text: '原文', binary: false, truncated: false })
const bot = (id: string, name: string): Bot => ({ id, name, group: '', subtitle: '', description: '', emoji: '✦', accent: '#6858e2', online: true, lastSeen: '' })
const projectProps = (): ProjectWorkspaceViewProps => ({
  projects: [], selectedProject: { id: 'project', name: '产品项目', ownerProfile: 'owner', color: '#6858e2', description: '', folders: 2, sessions: 0, folderPaths: ['/work', '/docs'], boardSlug: 'product-board' },
  members: [{ id: 'member', profileId: 'designer', addedAt: '' }], bots: [bot('owner', '负责人'), bot('designer', '设计师')], files: [],
  onSelectProject: vi.fn(), onOpenFile: vi.fn(), onOpenFolder: vi.fn(), onCloseFile: vi.fn(), onEnterImmersive: vi.fn(), onAddMember: vi.fn(), onRemoveMember: vi.fn()
})
const immersiveProps = (): ImmersiveWorkspaceViewProps => ({ title: '产品项目', files: [], fileContent: file(), messages: [], isStreaming: false, sessions: [], onOpenFile: vi.fn(), onOpenFolder: vi.fn(), onSaveFile: vi.fn(), onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn(), onExit: vi.fn() })
beforeEach(() => { Element.prototype.scrollTo = vi.fn() })
afterEach(() => { cleanup(); clearConversationDrafts(); vi.unstubAllGlobals() })

it('restores reader scroll and the selection, direction and scroll of the same file across immersive transitions', () => {
  const document = { ...file(), text: '项目文件\n'.repeat(120) }
  const editor = createFileEditorState(document.text)
  const renderMode = (immersive: boolean) => <ProjectFileEditorState.Provider value={editor}>
    {immersive ? <ImmersiveWorkspaceView {...immersiveProps()} fileContent={document} /> : <ProjectWorkspaceView {...projectProps()} fileContent={document} />}
  </ProjectFileEditorState.Provider>
  const view = render(renderMode(false))
  const reader = screen.getByRole('region', { name: 'Markdown 阅读内容' })
  reader.scrollTop = 140
  fireEvent.scroll(reader)
  view.rerender(renderMode(true))
  expect(screen.getByRole('region', { name: 'Markdown 阅读内容' }).scrollTop).toBe(140)
  fireEvent.click(screen.getByRole('button', { name: '编辑文件' }))
  const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '编辑文件 /work/a.md' })
  input.setSelectionRange(14, 27, 'backward')
  input.scrollTop = 76
  fireEvent.scroll(input)
  view.rerender(renderMode(false))
  const restored = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '编辑文件 /work/a.md' })
  expect(restored).not.toBe(input)
  expect([restored.selectionStart, restored.selectionEnd, restored.selectionDirection, restored.scrollTop]).toEqual([14, 27, 'backward', 76])
})

function selectOption(label: string, name: string, value: string) {
  const select = screen.getByRole('combobox', { name: label })
  if (select.tagName === 'SELECT') fireEvent.change(select, { target: { value } })
  else { fireEvent.click(select); fireEvent.click(screen.getByRole('option', { name, exact: true })) }
}

function changeDraft(text: string) {
  fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
}

describe('safe real-file editing', () => {
  it.each(['truncated', 'binary'] as const)('does not expose edit or save for a %s preview', kind => {
    const save = vi.fn()
    render(<FileEditor file={{ ...file(), [kind]: true }} onSave={save} />)
    expect(screen.queryByRole('button', { name: '编辑文件' })).toBeNull()
    expect(screen.queryByRole('button', { name: '保存文件' })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByText(kind === 'truncated' ? /预览已截断，不能直接编辑/ : /这是二进制文件/)).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('saves a captured file snapshot once and reports clean after success', async () => {
    let finish!: () => void
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const dirty = vi.fn(); const original = file()
    render(<FileEditor file={original} onSave={save} onDirtyChange={dirty} />)
    changeDraft('保存的新内容')
    expect(dirty).toHaveBeenLastCalledWith(true)
    const saveButton = screen.getByRole('button', { name: '保存文件', exact: true })
    fireEvent.click(saveButton); fireEvent.click(saveButton)
    expect(save).toHaveBeenCalledExactlyOnceWith('保存的新内容', original)
    expect(save.mock.calls[0]?.[1]).not.toBe(original)
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true)
    await act(async () => finish())
    expect(dirty).toHaveBeenLastCalledWith(false)
    expect(screen.getByText('已保存')).toBeTruthy()
    expect(screen.getByText('保存的新内容')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('保存的新内容')
  })

  it('preserves the draft after a failed write and retries the same file', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('磁盘写入失败')).mockResolvedValueOnce(undefined)
    const dirty = vi.fn(); render(<FileEditor file={file()} onSave={save} onDirtyChange={dirty} />)
    changeDraft('不能丢失的草稿')
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    await screen.findByRole('alert')
    expect(screen.getByText('磁盘写入失败')).toBeTruthy()
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('不能丢失的草稿')
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(save).toHaveBeenNthCalledWith(2, '不能丢失的草稿', file())
    expect(dirty).toHaveBeenLastCalledWith(false)
  })

  it('never applies a late save result to a subsequently selected file', async () => {
    let finish!: () => void
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const view = render(<FileEditor file={file('/work/a.md')} onSave={save} />)
    changeDraft('A 的草稿')
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    view.rerender(<FileEditor file={{ ...file('/work/b.md'), text: 'B 的原文' }} onSave={save} />)
    await act(async () => finish())
    expect(save).toHaveBeenCalledExactlyOnceWith('A 的草稿', file('/work/a.md'))
    expect(screen.getByText('B 的原文')).toBeTruthy()
    expect(screen.queryByText('A 的草稿')).toBeNull()
    changeDraft('B 的草稿')
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('B 的草稿')
  })

  it('keeps unsaved edits through a same-file refresh or read failure', () => {
    const save = vi.fn(); const view = render(<FileEditor file={file()} onSave={save} />)
    changeDraft('正在编辑')
    view.rerender(<FileEditor file={file()} onSave={save} loading />)
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('正在编辑')
    view.rerender(<FileEditor file={{ ...file(), text: '后台新内容' }} onSave={save} error="读取失败" />)
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('正在编辑')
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
    expect(screen.getByText('原文')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '编辑文件', exact: true })).toBeNull()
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
})


it('compares saves against the original editing baseline even after a background read', async () => {
  const save = vi.fn().mockResolvedValue(undefined)
  const view = render(<FileEditor file={file()} onSave={save} />)
  changeDraft('我的草稿')
  view.rerender(<FileEditor file={{ ...file(), text: '外部修改' }} onSave={save} />)
  fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
  await waitFor(() => expect(save).toHaveBeenCalled())
  expect(save.mock.calls[0][1].text).toBe('原文')
})

const projectTab = (name: string) => fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getAllByRole('button').find(tab => tab.textContent === name)!)
const editMembers = () => fireEvent.click(screen.getByRole('button', { name: '编辑成员' }))

describe('project conversations and immersive directory entry', () => {
  it('presents the project without chat or file editing and sends work to the project workspace', () => {
    const props = projectProps(); const onContinue = vi.fn()
    render(<ProjectWorkspaceView {...props} fileContent={file()} selectedFilePath="/work/a.md" latestSession={{ botName: '负责人', title: '项目计划' }} onContinueLatest={onContinue} />)
    expect(screen.getByRole('heading', { name: '产品项目' })).toBeTruthy()
    expect(screen.getByText('暂无项目简介', { selector: '.prj-hero-desc' })).toBeTruthy()
    expect(within(screen.getByLabelText('项目概况')).getByRole('button', { name: /2\s*位成员/ })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '项目聊天' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: /发送消息/ })).toBeNull()
    expect(screen.getByText('原文')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '编辑文件', exact: true })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: '项目栏目' })).getAllByRole('button').map(tab => tab.textContent)).toEqual(['详情', '对话', '看板', '成员', '文件'])
    fireEvent.click(screen.getByRole('button', { name: /继续上次对话/ }))
    expect(onContinue).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '沉浸工作' }))
    expect(props.onEnterImmersive).toHaveBeenCalledOnce()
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

  it('exposes the files immersive action without resetting an open editor on view updates', () => {
    const immersive = vi.fn()
    const common = { files: [], fileContent: file(), onOpenFile: vi.fn(), onClose: vi.fn(), onSaveFile: vi.fn(), onEnterImmersive: immersive }
    const view = render(<FilesView {...common} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    const editor = screen.getByRole('textbox', { name: '编辑文件 /work/a.md' }) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '文件草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '沉浸式工作' }))
    expect(immersive).toHaveBeenCalledOnce()
    view.rerender(<FilesView {...common} loading />)
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(editor.value).toBe('文件草稿')
  })

  it('connects immersive tree expansion without discarding an edited file', async () => {
    const directory = { name: 'src', path: '/work/src', kind: 'folder' as const, meta: '', color: '' }
    const child = { name: 'nested.md', path: '/work/src/nested.md', kind: 'file' as const, meta: '', color: '' }
    const loadFolder = vi.fn().mockResolvedValue([child]); const openFile = vi.fn(); const openFolder = vi.fn()
    const shared = { files: [directory], loadFolder, onOpenFile: openFile, onOpenFolder: openFolder }
    render(<ImmersiveWorkspaceView {...immersiveProps()} {...shared} path="/work" fileContextKey="owner" />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    const editor = screen.getByRole('textbox', { name: '编辑文件 /work/a.md' }) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '不能被目录展开清除的文字' } })
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    fireEvent.click(await screen.findByRole('button', { name: 'nested.md' }))
    expect(loadFolder).toHaveBeenCalledExactlyOnceWith('/work/src')
    expect(openFile).toHaveBeenCalledExactlyOnceWith(child)
    expect(openFolder).not.toHaveBeenCalled()
    expect(editor.value).toBe('不能被目录展开清除的文字')
  })

  it('shows immersive connection recovery without unmounting the edited document', () => {
    const props = immersiveProps(); const retry = vi.fn()
    const view = render(<ImmersiveWorkspaceView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    fireEvent.change(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' }), { target: { value: '断线时保留的草稿' } })
    const editor = screen.getByRole('textbox', { name: '编辑文件 /work/a.md' }) as HTMLTextAreaElement
    view.rerender(<ImmersiveWorkspaceView {...props} connectionNotice={<><span role="alert">登录状态失效，请先保留文件修改</span><button onClick={retry}>重新连接</button></>} />)
    expect(screen.getByRole('alert').textContent).toContain('登录状态失效')
    fireEvent.click(screen.getByRole('button', { name: '重新连接' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(editor.value).toBe('断线时保留的草稿')
  })
})


function mockCompact(initial = true) {
  const listeners = new Set<() => void>()
  const media = { matches: initial, media: '(max-width: 1100px)', addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener) }
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  return (compact: boolean) => act(() => { media.matches = compact; listeners.forEach(listener => listener()) })
}

describe('full-height workspace pane lifecycle', () => {
  it('keeps an expanded native tree and dirty editor when the directory pane is collapsed', async () => {
    const directory = { name: 'src', path: '/work/src', kind: 'folder' as const, meta: '', color: '' }
    const child = { name: 'nested.md', path: '/work/src/nested.md', kind: 'file' as const, meta: '', color: '' }
    const loadFolder = vi.fn().mockResolvedValue([child]); const dirty = vi.fn()
    render(<FilesView files={[directory]} loadFolder={loadFolder} path="/work" contextKey="owner" fileContent={file()} onOpenFile={vi.fn()} onClose={vi.fn()} onSaveFile={vi.fn()} onDirtyChange={dirty} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    const editor = screen.getByRole('textbox', { name: '编辑文件 /work/a.md' }) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '收起目录也要保留' } })
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    await screen.findByRole('button', { name: 'nested.md' })
    fireEvent.click(screen.getByRole('button', { name: '收起文件目录', exact: true }))
    expect(screen.queryByRole('button', { name: 'nested.md' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '展开文件目录面板', exact: true }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '收起文件目录', exact: true }))
    expect(screen.getByRole('button', { name: 'nested.md' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '编辑文件 /work/a.md' })).toBe(editor)
    expect(editor.value).toBe('收起目录也要保留')
    expect(dirty).toHaveBeenLastCalledWith(true)
    expect(loadFolder).toHaveBeenCalledExactlyOnceWith('/work/src')
  })

  it('keeps the previewed document through project details and native membership actions', () => {
    const props = projectProps()
    render(<ProjectWorkspaceView {...props} bots={[...props.bots, bot('developer', '开发')]} fileContent={file()} selectedFilePath="/work/a.md" />)
    const reader = screen.getByText('原文')
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    editMembers()
    selectOption('添加项目成员', '开发', 'developer')
    expect(props.onAddMember).toHaveBeenCalledExactlyOnceWith('developer')
    fireEvent.click(screen.getByRole('button', { name: '移除成员 设计师' }))
    expect(props.onRemoveMember).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '移除', exact: true }))
    expect(props.onRemoveMember).toHaveBeenCalledExactlyOnceWith('member')
    fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name: '文件', exact: true }))
    expect(screen.getByText('原文')).toBe(reader)
  })

  it.each(['files', 'immersive'] as const)('switches compact %s panels and viewport size without unmounting an edited file', mode => {
    const resize = mockCompact(); const dirty = vi.fn()
    const shared = { fileContent: file(), onDirtyChange: dirty }
    render(mode === 'files' ? <FilesView {...shared} files={[]} onOpenFile={vi.fn()} onClose={vi.fn()} onSaveFile={vi.fn()} /> : <ImmersiveWorkspaceView {...immersiveProps()} {...shared} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    const editor = screen.getByRole('textbox', { name: '编辑文件 /work/a.md' }) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '窄屏切换保留草稿' } })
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
    expect(editor.value).toBe('窄屏切换保留草稿')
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


it('opens the initially routed file in the compact files workspace after its asynchronous read finishes', () => {
  mockCompact()
  const props = { files: [], onOpenFile: vi.fn(), onClose: vi.fn(), onSaveFile: vi.fn() }
  const view = render(<FilesView {...props} fileLoading fileContent={null} />)
  expect(screen.getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
  view.rerender(<FilesView {...props} fileContent={file()} />)
  expect(screen.getByRole('button', { name: '文件', exact: true }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByText('原文')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '目录', exact: true }))
  view.rerender(<FilesView {...props} fileContent={file()} />)
  expect(screen.getByRole('button', { name: '目录', exact: true }).getAttribute('aria-pressed')).toBe('true')
})

it('shows a routed project file while it is loading and keeps its read-only preview across resize', () => {
  const resize = mockCompact()
  const props = { ...projectProps(), selectedFilePath: '/work/a.md' }
  const view = render(<ProjectWorkspaceView {...props} fileLoading />)
  expect(screen.getByRole('region', { name: '文件预览' })).toBeTruthy()
  expect(screen.getByText('正在读取文件…')).toBeTruthy()
  view.rerender(<ProjectWorkspaceView {...props} fileContent={file()} />)
  const reader = screen.getByText('原文')
  resize(false)
  expect(screen.getByText('原文')).toBe(reader)
  expect(screen.queryByRole('button', { name: '编辑文件', exact: true })).toBeNull()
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

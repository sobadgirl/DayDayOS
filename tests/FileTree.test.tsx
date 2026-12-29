// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { FileItem } from '../src/domain/types'
import { FileTree } from '../src/components/FileTree'

afterEach(cleanup)
const folder = (path = '/work/src', name = 'src'): FileItem => ({ name, path, kind: 'folder', meta: '文件夹', color: '#6655cc' })
const file = (path = '/work/src/a.md', name = 'a.md'): FileItem => ({ name, path, kind: 'file', meta: '1 KB', color: '#6655cc' })
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(complete => { resolve = complete })
  return { promise, resolve }
}

describe('native lazy directory tree', () => {
  it('expands native directories in place without changing the edited file', async () => {
    const loadFolder = vi.fn(async () => [file()])
    const onOpenFolder = vi.fn(), onOpenFile = vi.fn()
    render(<><textarea aria-label="当前文件草稿" defaultValue="不能丢失的草稿" /><FileTree files={[folder()]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={onOpenFile} onOpenFolder={onOpenFolder} /></>)
    expect(loadFolder).not.toHaveBeenCalled()
    const directory = screen.getByRole('button', { name: 'src 文件夹' })
    expect(directory.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(directory)
    const document = await screen.findByRole('button', { name: 'a.md' })
    expect(directory.getAttribute('aria-expanded')).toBe('true')
    expect(loadFolder).toHaveBeenCalledExactlyOnceWith('/work/src')
    expect(onOpenFolder).not.toHaveBeenCalled()
    expect(onOpenFile).not.toHaveBeenCalled()
    expect((screen.getByRole('textbox', { name: '当前文件草稿' }) as HTMLTextAreaElement).value).toBe('不能丢失的草稿')
    fireEvent.click(document)
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith(file())
  })

  it('renders nested lists and retains the loaded cache through collapse and reopen', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/work/src' ? [folder('/work/src/nested', 'nested')] : [file('/work/src/nested/deep.md', 'deep.md')])
    render(<FileTree files={[folder()]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    fireEvent.click(await screen.findByRole('button', { name: 'nested 文件夹' }))
    const nestedFile = await screen.findByRole('button', { name: 'deep.md' })
    expect(nestedFile.closest('ul')?.parentElement?.className).toBe('hl-file-tree-children')
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    expect(screen.queryByRole('button', { name: 'deep.md' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    expect(screen.getByRole('button', { name: 'deep.md' })).toBeTruthy()
    expect(loadFolder.mock.calls.map(([path]) => path)).toEqual(['/work/src', '/work/src/nested'])
    expect(screen.queryByRole('tree')).toBeNull()
  })

  it('deduplicates an in-flight read when a directory is collapsed and reopened', async () => {
    const pending = deferred<FileItem[]>()
    const loadFolder = vi.fn(() => pending.promise)
    render(<FileTree files={[folder()]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    const directory = screen.getByRole('button', { name: 'src 文件夹' })
    fireEvent.click(directory); fireEvent.click(directory); fireEvent.click(directory)
    expect(loadFolder).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toContain('正在读取 src')
    await act(async () => pending.resolve([file()]))
    expect(screen.getByRole('button', { name: 'a.md' })).toBeTruthy()
  })

  it('shows a failed native read and retries only the affected folder', async () => {
    const loadFolder = vi.fn().mockRejectedValueOnce(new Error('目录读取失败')).mockResolvedValueOnce([file()])
    render(<FileTree files={[folder()]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    expect((await screen.findByRole('alert')).textContent).toContain('目录读取失败')
    fireEvent.click(screen.getByRole('button', { name: '重试读取 src' }))
    await screen.findByRole('button', { name: 'a.md' })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(loadFolder).toHaveBeenCalledTimes(2)
    expect(loadFolder).toHaveBeenLastCalledWith('/work/src')
  })

  it('resets expansion/cache on owner change and ignores the previous owner late response', async () => {
    const oldRead = deferred<FileItem[]>()
    const loadFolder = vi.fn().mockReturnValueOnce(oldRead.promise).mockResolvedValueOnce([file('/work/src/new.md', 'new.md')])
    const view = render(<FileTree files={[folder()]} contextKey="owner-a:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    view.rerender(<FileTree files={[folder()]} contextKey="owner-b:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'src 文件夹' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    await screen.findByRole('button', { name: 'new.md' })
    await act(async () => oldRead.resolve([file('/work/src/old.md', 'old.md')]))
    expect(screen.getByRole('button', { name: 'new.md' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'old.md' })).toBeNull()
    expect(loadFolder).toHaveBeenCalledTimes(2)
  })

  it('discards a completed directory cache when the root context changes', async () => {
    const loadFolder = vi.fn(async () => [file()])
    const view = render(<FileTree files={[folder()]} contextKey="owner:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    await screen.findByRole('button', { name: 'a.md' })
    view.rerender(<FileTree files={[folder()]} contextKey="owner:/other-root" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'a.md' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    await screen.findByRole('button', { name: 'a.md' })
    expect(loadFolder).toHaveBeenCalledTimes(2)
  })

  it('retains folder navigation for callers without a lazy loader', () => {
    const onOpenFolder = vi.fn(), onOpenFile = vi.fn()
    render(<FileTree files={[folder(), file()]} contextKey="default:/work" onOpenFile={onOpenFile} onOpenFolder={onOpenFolder} />)
    const directory = screen.getByRole('button', { name: 'src 文件夹' })
    expect(directory.hasAttribute('aria-expanded')).toBe(false)
    fireEvent.click(directory); fireEvent.click(screen.getByRole('button', { name: 'a.md' }))
    expect(onOpenFolder).toHaveBeenCalledExactlyOnceWith(folder())
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith(file())
  })

  it('shows an empty native folder and prevents recursive parent links from recursing forever', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/work/src' ? [folder('/work/src', 'parent-link'), folder('/work/src/empty', 'empty')] : [])
    render(<FileTree files={[folder()]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    const recursive = await screen.findByRole('button', { name: 'parent-link 文件夹' })
    expect((recursive as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'empty 文件夹' }))
    await waitFor(() => expect(screen.getByText('空文件夹')).toBeTruthy())
    expect(loadFolder).toHaveBeenCalledTimes(2)
  })

  it('silently refreshes expanded folders and invalidates collapsed caches when refreshSignal changes', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/work/src'
      ? [file('/work/src/a.md', 'a.md')]
      : [file('/work/docs/old.md', 'old.md')])
    const view = render(<FileTree files={[folder(), folder('/work/docs', 'docs')]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} refreshSignal={0} />)
    fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
    fireEvent.click(screen.getByRole('button', { name: 'docs 文件夹' }))
    await screen.findByRole('button', { name: 'a.md' })
    await screen.findByRole('button', { name: 'old.md' })
    // 收起 docs，只保留 src 展开。
    fireEvent.click(screen.getByRole('button', { name: 'docs 文件夹' }))
    expect(screen.queryByRole('button', { name: 'old.md' })).toBeNull()

    loadFolder.mockImplementation(async (path: string) => path === '/work/src'
      ? [file('/work/src/a.md', 'a.md'), file('/work/src/b.md', 'b.md')]
      : [file('/work/docs/new.md', 'new.md')])
    view.rerender(<FileTree files={[folder(), folder('/work/docs', 'docs')]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} refreshSignal={1} />)

    await screen.findByRole('button', { name: 'b.md' })
    // 收起的 docs 不会在后台被重读，直到再次展开才读取最新内容。
    expect(loadFolder.mock.calls.filter(([path]) => path === '/work/docs')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'docs 文件夹' }))
    await screen.findByRole('button', { name: 'new.md' })
    expect(screen.queryByRole('button', { name: 'old.md' })).toBeNull()
  })

  it('renders folder entries immediately without waiting for doc metadata', async () => {
    const { EditorAssetContext } = await import('../src/features/editor-assets/service')
    const fetchSpy = vi.fn(() => new Promise<Response>(() => { /* intentionally stalled docs/children */ }))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const loadFolder = vi.fn(async () => [file()])
      render(
        <EditorAssetContext.Provider value={{ owner: 'default', projectId: 'p1' }}>
          <FileTree files={[folder()]} contextKey="default:/work" loadFolder={loadFolder} onOpenFile={vi.fn()} />
        </EditorAssetContext.Provider>,
      )
      fireEvent.click(screen.getByRole('button', { name: 'src 文件夹' }))
      expect(await screen.findByRole('button', { name: 'a.md' })).toBeTruthy()
      expect(screen.queryByText(/正在读取 src/)).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('auto-expands ancestor folders to reveal the active document without fighting manual collapse', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/work/a'
      ? [folder('/work/a/b', 'b')]
      : path === '/work/a/b'
        ? [file('/work/a/b/target.md', 'target.md')]
        : [])
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView

    const view = render(<FileTree files={[folder('/work/a', 'a')]} contextKey="default:/work" selectedPath="/work/a/b/target.md" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    const targetButton = await screen.findByRole('button', { name: 'target.md' })
    expect(targetButton.getAttribute('aria-current')).toBe('page')
    expect(loadFolder.mock.calls.map(([path]) => path)).toEqual(['/work/a', '/work/a/b'])
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled())

    // 手动收起后，只要 selectedPath 没变就不强制重新展开。
    fireEvent.click(screen.getByRole('button', { name: 'a 文件夹' }))
    expect(screen.queryByRole('button', { name: 'target.md' })).toBeNull()
    view.rerender(<FileTree files={[folder('/work/a', 'a')]} contextKey="default:/work" selectedPath="/work/a/b/target.md" loadFolder={loadFolder} onOpenFile={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'target.md' })).toBeNull()
  })

  it('shows only open child tabs under a .dbase with a 45deg partial chevron until manually expanded', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/work/作品管理'
      ? [file('/work/作品管理/A.md', 'A.md'), file('/work/作品管理/B.md', 'B.md'), file('/work/作品管理/C.md', 'C.md')]
      : [])
    const dbase = { ...file('/work/作品管理.dbase', '作品管理.dbase'), subFolder: '/work/作品管理' }

    const view = render(
      <FileTree
        files={[dbase]}
        contextKey="default:/work"
        selectedPath="/work/作品管理/A.md"
        openPaths={['/work/作品管理/A.md']}
        loadFolder={loadFolder}
        onOpenFile={vi.fn()}
      />,
    )
    expect(loadFolder).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'A.md' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'B.md' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'C.md' })).toBeNull()
    expect(view.container.querySelector('.hl-file-tree-partial-chevron')).toBeTruthy()

    // 同时打开 A 和 B → 展示 A 和 B
    view.rerender(
      <FileTree
        files={[dbase]}
        contextKey="default:/work"
        selectedPath="/work/作品管理/B.md"
        openPaths={['/work/作品管理/A.md', '/work/作品管理/B.md']}
        loadFolder={loadFolder}
        onOpenFile={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'A.md' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'B.md' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'C.md' })).toBeNull()
    expect(loadFolder).not.toHaveBeenCalled()

    // 关闭 A 标签页 → 只剩 B
    view.rerender(
      <FileTree
        files={[dbase]}
        contextKey="default:/work"
        selectedPath="/work/作品管理/B.md"
        openPaths={['/work/作品管理/B.md']}
        loadFolder={loadFolder}
        onOpenFile={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: 'A.md' })).toBeNull()
    expect(screen.getByRole('button', { name: 'B.md' })).toBeTruthy()

    // 点击 45° 箭头 → 手动全量展开整个 .dbase 子目录
    fireEvent.click(screen.getByRole('button', { name: '展开 作品管理.dbase 的子文档' }))
    expect(await screen.findByRole('button', { name: 'C.md' })).toBeTruthy()
    expect(loadFolder).toHaveBeenCalledWith('/work/作品管理')
    expect(view.container.querySelector('.hl-file-tree-partial-chevron')).toBeNull()

    // 再次点击向下箭头 → 完全关闭（连当前打开的 B.md 也收起）
    fireEvent.click(screen.getByRole('button', { name: '收起 作品管理.dbase 的子文档' }))
    expect(screen.queryByRole('button', { name: 'B.md' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'C.md' })).toBeNull()
    expect(view.container.querySelector('.hl-file-tree-partial-chevron')).toBeNull()

    // 再次点击向右箭头 → 回到“当前浏览的展开”（仅显示已打开的 B.md，45° 箭头）
    fireEvent.click(screen.getByRole('button', { name: '展开 作品管理.dbase 的子文档' }))
    expect(screen.getByRole('button', { name: 'B.md' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'C.md' })).toBeNull()
    expect(view.container.querySelector('.hl-file-tree-partial-chevron')).toBeTruthy()
  })

  it('renders nested .dbase child as merged .md doc-folder and fully expands only that child folder', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/work/作品管理/AI 时代'
      ? [
        file('/work/作品管理/AI 时代/图解.excalidraw', '图解.excalidraw'),
        file('/work/作品管理/AI 时代/备注.md', '备注.md'),
      ]
      : [])
    const dbase = { ...file('/work/作品管理.dbase', '作品管理.dbase'), subFolder: '/work/作品管理' }

    const view = render(
      <FileTree
        files={[dbase]}
        contextKey="default:/work"
        selectedPath="/work/作品管理/AI 时代/图解.excalidraw"
        openPaths={['/work/作品管理/AI 时代.md', '/work/作品管理/AI 时代/图解.excalidraw']}
        loadFolder={loadFolder}
        onOpenFile={vi.fn()}
      />,
    )

    // .dbase 本身仍半展开（不调用 loadFolder('/work/作品管理')），其下的 .md 子目录全量展开
    expect(await screen.findByRole('button', { name: '备注.md' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '图解.excalidraw' }).getAttribute('aria-current')).toBe('page')
    expect(loadFolder).toHaveBeenCalledWith('/work/作品管理/AI 时代')
    expect(loadFolder).not.toHaveBeenCalledWith('/work/作品管理')

    // 渲染为聚合的 .md 文件夹行（带 md 角标），不退化成普通文件夹且不重复
    const docRows = screen.getAllByRole('button', { name: 'AI 时代.md' })
    expect(docRows).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'AI 时代 文件夹' })).toBeNull()
    expect(docRows[0].querySelector('.hl-file-tree-icon.is-doc-folder .hl-file-tree-badge')?.textContent).toBe('md')

    // 只有 .dbase 保留 45° 半展开箭头；子文档目录已全量展开（没有第二个 45° 箭头）
    expect(view.container.querySelectorAll('.hl-file-tree-partial-chevron')).toHaveLength(1)
    expect(screen.getByRole('button', { name: '收起 AI 时代.md 的子文档' }).getAttribute('aria-expanded')).toBe('true')
  })
})

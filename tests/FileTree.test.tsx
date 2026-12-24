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
})

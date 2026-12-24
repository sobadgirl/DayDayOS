// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileTree } from '../src/components/FileTree'
import { FileMoveContext } from '../src/features/file-move/context'
import { MoveDialog } from '../src/features/file-move/MoveDialog'
import { movedPath, movedPathAfter } from '../src/features/file-move/service'

const plan = { source: '/p/docs/a.md', target: '/p/归档/a.md', isFolder: false, token: 't1', truncated: false, skipped: [],
  files: [{ path: '/p/README.md', newPath: '/p/README.md', changes: [{ before: 'docs/a.md', after: '归档/a.md' }] }] }
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

function open(blocked?: string) {
  const onMoved = vi.fn(), onClose = vi.fn()
  render(<MoveDialog projectId="p 1" owner="writer" roots={['/p']} source="/p/docs/a.md" blocked={blocked} onMoved={onMoved} onClose={onClose} />)
  fireEvent.change(screen.getByLabelText('新位置'), { target: { value: '归档/a.md' } })
  return { onMoved, onClose }
}

describe('移动对话框', () => {
  it('先预览列出链接改动，确认后带 token 执行', async () => {
    const result = { source: plan.source, target: plan.target, updated: ['/p/README.md'], failed: [] }
    fetchMock.mockResolvedValueOnce(reply(plan)).mockResolvedValueOnce(reply(result))
    const { onMoved, onClose } = open()
    fireEvent.click(screen.getByText('预览'))
    expect(await screen.findByText('docs/a.md → 归档/a.md')).toBeTruthy()
    expect(onMoved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('确认移动'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onMoved).toHaveBeenCalledWith(result)
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      '/api/plugins/daydayos/projects/p%201/move/preview', '/api/plugins/daydayos/projects/p%201/move'])
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string)).toEqual({ owner: 'writer', source: '/p/docs/a.md', target: '/p/归档/a.md', token: 't1' })
  })

  it('部分链接更新失败时留在对话框里列出', async () => {
    fetchMock.mockResolvedValueOnce(reply(plan)).mockResolvedValueOnce(reply({ source: plan.source, target: plan.target, updated: [], failed: [{ path: '/p/README.md', reason: '内容刚被修改' }] }))
    const { onClose } = open()
    fireEvent.click(screen.getByText('预览'))
    fireEvent.click(await screen.findByText('确认移动'))
    expect(await screen.findByText(/内容刚被修改/)).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('插件没启用、有未处理修改和越界输入都不执行', async () => {
    fetchMock.mockResolvedValueOnce(reply({ detail: 'Not Found' }, 404))
    open()
    fireEvent.click(screen.getByText('预览'))
    expect(await screen.findByText(/没有启用 daydayos 插件/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('新位置'), { target: { value: '../a.md' } })
    expect((screen.getByText('预览') as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    open('打开的文件还有未处理的修改')
    expect((screen.getByText('预览') as HTMLButtonElement).disabled).toBe(true)
  })

  it('拖放带着目标打开时直接预览但不执行；重命名只改名字', async () => {
    fetchMock.mockResolvedValue(reply(plan))
    render(<MoveDialog projectId="p" owner="writer" roots={['/p']} source="/p/docs/a.md" into="/p/归档" onMoved={vi.fn()} onClose={vi.fn()} />)
    await screen.findByText('确认移动', { selector: 'button' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string).target).toBe('/p/归档/a.md')
    cleanup()
    render(<MoveDialog projectId="p" owner="writer" roots={['/p']} source="/p/docs/a.md" rename onMoved={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('新名称'), { target: { value: 'x/b.md' } })
    expect((screen.getByText('预览') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('新名称'), { target: { value: 'b.md' } })
    fireEvent.click(screen.getByText('预览'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string).target).toBe('/p/docs/b.md')
  })

  it('执行时断网提示先核对，不自动重试', async () => {
    fetchMock.mockResolvedValueOnce(reply(plan)).mockRejectedValueOnce(new Error('offline'))
    open()
    fireEvent.click(screen.getByText('预览'))
    fireEvent.click(await screen.findByText('确认移动'))
    expect(await screen.findByText(/先刷新目录核对/)).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole('button', { name }).parentElement!.querySelector('.hl-file-tree-menu')!, { key: 'Enter' })

describe('文件树入口', () => {
  const files = [{ name: 'a.md', path: '/p/a.md', kind: 'file' as const, meta: '', color: '' }]
  it('只有项目提供移动时菜单里才有移动项，操作菜单不打开文件', () => {
    const request = vi.fn(), onOpenFile = vi.fn()
    render(<FileTree files={files} contextKey="x" onOpenFile={onOpenFile} />)
    openMenu('a.md')
    expect(screen.getByRole('menuitem', { name: '复制路径' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: '重命名' })).toBeNull()
    cleanup()
    render(<FileMoveContext.Provider value={{ request, version: 0 }}><FileTree files={files} contextKey="x" onOpenFile={onOpenFile} /></FileMoveContext.Provider>)
    openMenu('a.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '重命名' }))
    expect(request).toHaveBeenCalledWith(files[0], { rename: true })
    expect(onOpenFile).not.toHaveBeenCalled()
  })

  it('右键弹出同一组操作，可复制路径', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<FileMoveContext.Provider value={{ request: vi.fn(), version: 0 }}><FileTree files={files} contextKey="x" onOpenFile={vi.fn()} /></FileMoveContext.Provider>)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'a.md' }))
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['打开', '重命名', '移动到…', '复制路径', '复制名称'])
    fireEvent.click(screen.getByRole('menuitem', { name: '复制路径' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('/p/a.md'))
  })

  it('不显示文件和文件夹的类型文字', () => {
    render(<FileTree files={[{ ...files[0], meta: '1 KB' }, { name: 'd', path: '/p/d', kind: 'folder', meta: '文件夹', color: '' }]} contextKey="x" onOpenFile={vi.fn()} />)
    expect(screen.queryByText('1 KB')).toBeNull()
    expect(screen.queryByText('文件夹')).toBeNull()
  })

  it('拖到文件夹请求移动，原位置和自身不接收', async () => {
    const request = vi.fn()
    const folder = { name: 'docs', path: '/p/docs', kind: 'folder' as const, meta: '', color: '' }
    const loadFolder = vi.fn(async () => [{ ...files[0], name: 'b.md', path: '/p/docs/b.md' }])
    render(<FileMoveContext.Provider value={{ request, version: 0 }}><FileTree files={[folder, ...files]} contextKey="x" onOpenFile={vi.fn()} loadFolder={loadFolder} /></FileMoveContext.Provider>)
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    const row = (name: string) => screen.getByRole('button', { name }).parentElement!
    const drag = (from: string, to: Element) => {
      fireEvent.dragStart(row(from), { dataTransfer })
      fireEvent.dragOver(to, { dataTransfer })
      fireEvent.drop(to, { dataTransfer })
    }
    drag('a.md', row('a.md'))
    drag('docs 文件夹', row('docs 文件夹'))
    expect(request).not.toHaveBeenCalled()
    drag('a.md', row('docs 文件夹'))
    expect(request).toHaveBeenLastCalledWith(files[0], { into: '/p/docs' })
    fireEvent.click(screen.getByRole('button', { name: 'docs 文件夹' }))
    await screen.findByRole('button', { name: 'b.md' })
    drag('b.md', document.querySelector('.hl-file-tree')!)
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/p/docs/b.md' }), { into: '/p' })
  })

  it('同名文件夹一起移动时，两边的路径都跟着换算', () => {
    const result = { source: '/p/做官网.md', target: '/p/归档/做官网.md', updated: [], failed: [], companion: { source: '/p/做官网', target: '/p/归档/做官网' } }
    expect(movedPathAfter('/p/做官网.md', result)).toBe('/p/归档/做官网.md')
    expect(movedPathAfter('/p/做官网/会议.md', result)).toBe('/p/归档/做官网/会议.md')
    expect(movedPathAfter('/p/做官网2/会议.md', result)).toBe('/p/做官网2/会议.md')
    expect(movedPathAfter('/p/做官网/会议.md', { ...result, companion: null })).toBe('/p/做官网/会议.md')
  })

  it('预览里说明同名文件夹会一起移动', async () => {
    fetchMock.mockResolvedValueOnce(reply({ ...plan, source: '/p/docs/a.md', target: '/p/归档/a.md', companion: { source: '/p/docs/a', target: '/p/归档/a' } }))
    open()
    fireEvent.click(screen.getByText('预览'))
    expect(await screen.findByText(/同名文件夹 docs\/a 会一起移到 归档\/a/)).toBeTruthy()
  })

  it('移动后的路径换算', () => {
    expect(movedPath('/p/docs/a.md', '/p/docs', '/p/资料')).toBe('/p/资料/a.md')
    expect(movedPath('/p/docs2/a.md', '/p/docs', '/p/资料')).toBe('/p/docs2/a.md')
  })
})

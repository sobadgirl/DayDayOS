// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FileActionsMenu } from '../src/components/FileActionsMenu'
import { FileMoveContext } from '../src/features/file-move/context'

const projectRoot = '/Users/bin.chen/workspace/独立教师工作台(演示版)'
const projectFile = `${projectRoot}/04 课程管理/课程设计.md`
const outsideFile = '/tmp/notes.md'

const openMenu = () => {
  const trigger = screen.getByRole('button', { name: '更多文件操作' })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
}

const openSubmenu = () => {
  const sub = screen.getByRole('menuitem', { name: '打开方式' })
  fireEvent.keyDown(sub, { key: 'ArrowRight' })
}

beforeEach(() => {
  vi.unstubAllGlobals()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('FileActionsMenu', () => {
  it('浏览器端：提供复制路径/相对路径/文件名、下载文件与仅 Desktop 提示，并按项目归属显示重命名和移动', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const moveRequest = vi.fn()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const { rerender } = render(
      <FileMoveContext.Provider value={{ version: 1, request: moveRequest }}>
        <FileActionsMenu path={projectFile} profile="teacher" displayRoots={[{ path: projectRoot }]} />
      </FileMoveContext.Provider>,
    )

    openMenu()
    expect(screen.getAllByRole('menuitem').map(node => node.textContent)).toEqual([
      '复制路径',
      '复制相对路径',
      '复制文件名',
      '打开方式',
      '打开所在文件夹（仅 Desktop）',
      '重命名',
      '移动到…',
    ])
    expect(screen.getByRole('menuitem', { name: '打开所在文件夹（仅 Desktop）' }).getAttribute('aria-disabled')).toBe('true')

    fireEvent.click(screen.getByRole('menuitem', { name: '复制相对路径' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('独立教师工作台(演示版)/04 课程管理/课程设计.md'))
    expect(await screen.findByRole('status')).toBeTruthy()

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '复制文件名' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('课程设计.md'))

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '复制路径' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(projectFile))

    openMenu()
    openSubmenu()
    expect(await screen.findByRole('menuitem', { name: '系统默认应用（仅 Desktop）' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: '系统默认应用（仅 Desktop）' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('menuitem', { name: '选择应用…（仅 Desktop）' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: '下载文件' }))
    expect(clickSpy).toHaveBeenCalledTimes(1)

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '重命名' }))
    expect(moveRequest).toHaveBeenCalledWith(expect.objectContaining({ path: projectFile, name: '课程设计.md' }), { rename: true })

    // 外部文件：不显示相对路径、重命名、移动到…
    rerender(
      <FileMoveContext.Provider value={{ version: 1, request: moveRequest }}>
        <FileActionsMenu path={outsideFile} profile="teacher" displayRoots={[{ path: projectRoot }]} />
      </FileMoveContext.Provider>,
    )
    openMenu()
    expect(screen.getAllByRole('menuitem').map(node => node.textContent)).toEqual([
      '复制路径',
      '复制文件名',
      '打开方式',
      '打开所在文件夹（仅 Desktop）',
    ])
  })

  it('复制失败时显示错误提示', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(async () => { throw new Error('denied') }) } })
    render(<FileActionsMenu path={outsideFile} profile="teacher" />)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '复制路径' }))
    expect((await screen.findByRole('alert')).textContent).toContain('复制失败')
  })

  it('Desktop 端：启用打开所在文件夹、系统默认应用、选择应用，并透传远程/失败提示', async () => {
    const revealInFolder = vi.fn().mockResolvedValueOnce({ ok: true, native: true }).mockResolvedValueOnce({ ok: false, native: false, error: '当前连接的是远程 Hermes，无法在本机打开所在文件夹。' })
    const openPath = vi.fn().mockResolvedValue({ ok: true, native: true })
    const openWithApp = vi.fn().mockResolvedValue({ ok: true, native: true, canceled: true })
    vi.stubGlobal('hermesLiteDesktop', { pickFolder: vi.fn(), revealInFolder, openPath, openWithApp })

    render(<FileActionsMenu path={projectFile} profile="teacher" displayRoots={[{ path: projectRoot }]} />)

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '打开所在文件夹' }))
    await waitFor(() => expect(revealInFolder).toHaveBeenCalledWith(projectFile))

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '打开所在文件夹' }))
    expect((await screen.findByRole('alert')).textContent).toContain('远程 Hermes')

    openMenu()
    openSubmenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: '系统默认应用' }))
    await waitFor(() => expect(openPath).toHaveBeenCalledWith(projectFile))

    openMenu()
    openSubmenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: '选择应用…' }))
    await waitFor(() => expect(openWithApp).toHaveBeenCalledWith(projectFile))
  })
})

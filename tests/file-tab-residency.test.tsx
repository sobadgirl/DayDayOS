// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { ResidentTabEditors, type FileTabsIo } from '../src/components/ResidentTabEditors'
import type { FileContent } from '../src/domain/types'
import { useTabHold } from '../src/features/file-tabs/tab-retention'
import { commentCommands } from '../src/features/doc-comments/editor'

const paths = Array.from({ length: 30 }, (_, n) => '/files/' + n + '.txt')
const doc = (path: string, text = 'Original ' + path): FileContent => ({ path, text, truncated: false, binary: false })
const pane = (path: string) => document.querySelector<HTMLElement>(`[data-tab-path="${path}"]`)
const panes = () => Array.from(document.querySelectorAll<HTMLElement>('[data-tab-path]'), el => el.dataset.tabPath!)
const editor = async (path: string) => {
  const el = await screen.findByRole('textbox', { name: '编辑文件 ' + path }, { timeout: 3000 })
  return EditorView.findFromDOM(el)!
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function setup(io: Partial<FileTabsIo> = {}, initial: Partial<ComponentProps<typeof ResidentTabEditors>> = {}) {
  const readFile = vi.fn(io.readFile ?? (async (path: string) => doc(path)))
  const writeFile = vi.fn(io.writeFile ?? (async () => {}))
  const dirty = vi.fn()
  const props = {
    paths, activePath: paths[0], emptyMessage: '空白', agentSignal: '', onOpenLink: vi.fn(),
    onDirtyPathsChange: dirty, tabIo: { identity: 1, readFile, writeFile }, ...initial,
  }
  const root = render(<ResidentTabEditors {...props} />)
  const select = async (path: string | null, changes: Partial<typeof props> = {}) => {
    await act(async () => { root.rerender(<ResidentTabEditors {...props} activePath={path} {...changes} />) })
  }
  const visitOthers = async () => { for (const path of paths.slice(1, 5)) await select(path) }
  return { select, visitOthers, readFile, writeFile, dirty }
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

it('恢复 30 个标签只读当前文件，按访问顺序保留近期编辑器，不受拖动、空白页影响', async () => {
  const { select, readFile, writeFile } = setup()
  const first = await editor(paths[0])
  expect(readFile).toHaveBeenCalledTimes(1)
  for (const path of paths.slice(1, 4)) await select(path)
  await select(paths[0])
  expect(await editor(paths[0])).toBe(first)
  await select(null, { paths: [...paths].reverse() })
  expect(screen.getByText('空白')).toBeTruthy()
  await select(paths[4])
  expect(panes()).toEqual([paths[0], ...paths.slice(2, 5)])
  for (const path of paths.slice(5)) {
    await select(path)
    expect(panes()).toHaveLength(4)
  }
  expect(panes()).toEqual(paths.slice(-4))
  expect(document.querySelectorAll('.cm-editor')).toHaveLength(4)
  expect(first.dom.isConnected).toBe(false)
  expect(writeFile).not.toHaveBeenCalled()
})

it('回收后按新路径读最新内容，保留视图、反向选区与滚动，关闭再开则清除位置', async () => {
  const path = '/files/doc.md'
  const moved = '/files/moved.md'
  const files = [path, ...paths.slice(1, 5)]
  const { select, visitOthers, writeFile } = setup({
    readFile: async p => doc(p, p === moved ? 'new text' : '# Old document\n\nParagraph'),
  }, { paths: files, activePath: path })
  await editor(path)
  fireEvent.click(within(pane(path)!).getByRole('button', { name: '源码' }))
  const first = await editor(path)
  act(() => first.dispatch({ selection: { anchor: 16, head: 3 } }))
  const slot = pane(path)!.querySelector<HTMLElement>('.live-file-editor-slot')!
  slot.scrollTop = 157
  fireEvent.scroll(slot)
  await visitOthers()
  expect(pane(path)).toBeNull()
  const mapPath = (p: string) => p === path ? moved : p
  const renamed = { paths: files.map(mapPath), movedFileEvent: { version: 1, mapPath } }
  await select(paths[4], renamed)
  expect(pane(moved)).toBeNull()
  await select(moved, renamed)
  const restored = await editor(moved)
  expect(restored).not.toBe(first)
  expect(restored.state.doc.toString()).toBe('new text')
  expect(restored.state.selection.main).toMatchObject({ anchor: 8, head: 3 })
  expect(pane(moved)!.querySelector('.live-file-editor-slot')!.scrollTop).toBe(157)
  expect(within(pane(moved)!).getByRole('button', { name: '源码' }).getAttribute('aria-pressed')).toBe('true')
  await select(paths[4], { paths: files.slice(1) })
  await select(moved, renamed)
  expect((await editor(moved)).state.selection.main.anchor).toBe(0)
  expect(writeFile).not.toHaveBeenCalled()
})

it('回收后重开同一路径，不等待旧请求，旧回执也不能覆盖新读或重试', async () => {
  const late = deferred<FileContent>()
  let attempts = 0
  const { select, visitOthers } = setup({ readFile: async path => {
    if (path !== paths[0]) return doc(path)
    if (++attempts === 1) return late.promise
    if (attempts === 2) throw new Error('读取失败')
    return doc(path, 'new version')
  } })
  await visitOthers()
  await select(paths[0])
  expect(screen.getByText('读取失败')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  const current = await editor(paths[0])
  await act(async () => late.resolve(doc(paths[0], 'stale version')))
  expect(current.state.doc.toString()).toBe('new version')
  expect(attempts).toBe(3)
})

it('有未落盘输入和正在写入的后台标签可以超额，保存确认后自动回收，切回可见新内容', async () => {
  const saved = deferred<void>()
  const disk = new Map<string, string>()
  const { visitOthers, select, writeFile, dirty } = setup({
    readFile: async p => doc(p, disk.get(p)),
    writeFile: async (p, text) => { await saved.promise; disk.set(p, text) },
  })
  const first = await editor(paths[0])
  act(() => first.dispatch({ changes: { from: 0, to: first.state.doc.length, insert: 'mine' } }))
  await visitOthers()
  expect(panes()).toHaveLength(5)
  expect(first.dom.isConnected).toBe(true)
  await waitFor(() => expect(writeFile).toHaveBeenCalledWith(paths[0], 'mine'), { timeout: 3000 })
  expect(pane(paths[0])!.hidden).toBe(true)
  expect(dirty).not.toHaveBeenCalledWith([paths[0]])
  await act(async () => saved.resolve())
  await waitFor(() => expect(pane(paths[0])).toBeNull())
  expect(panes()).toHaveLength(4)
  await select(paths[0])
  expect((await editor(paths[0])).state.doc.toString()).toBe('mine')
  expect(writeFile).toHaveBeenCalledTimes(1)
})

it('写入失败仍保留原文和原编辑器，其他标签继续按上限回收', async () => {
  const { visitOthers, select, dirty } = setup({
    writeFile: async () => { throw Object.assign(new Error('无权限'), { status: 403 }) },
  })
  const first = await editor(paths[0])
  act(() => first.dispatch({ changes: { from: 0, insert: 'draft ' } }))
  await visitOthers()
  await waitFor(() => expect(dirty).toHaveBeenCalledWith([paths[0]]), { timeout: 3000 })
  await select(paths[5])
  expect(panes()).toEqual([paths[0], ...paths.slice(2, 6)])
  await select(paths[0])
  expect(await editor(paths[0])).toBe(first)
  expect(first.state.doc.toString()).toContain('draft ')
})

it('保存前发现同一行被外部改动，切到第六个文件后仍可回到冲突处处理', async () => {
  let text = 'before'
  const { select, visitOthers, writeFile } = setup({ readFile: async path => doc(path, text) })
  const first = await editor(paths[0])
  act(() => first.dispatch({ changes: { from: 0, to: 6, insert: 'local' } }))
  text = 'remote'
  await act(async () => { window.dispatchEvent(new Event('pagehide')) })
  await visitOthers()
  await select(paths[5])
  expect(pane(paths[0])!.hidden).toBe(true)
  await select(paths[0])
  expect(await screen.findByText(/外部修改和你的修改有/)).toBeTruthy()
  expect((await editor(paths[0])).state.doc.toString()).toContain('local')
  expect(writeFile).not.toHaveBeenCalled()
})

it('保存时撤销回原文，若回执和重读都失败仍不能当成已保存文件回收', async () => {
  const write = deferred<void>()
  let uncertain = false
  const { select, visitOthers, writeFile } = setup({
    readFile: async path => {
      if (uncertain && path === paths[0]) throw new Error('重读失败')
      return doc(path)
    },
    writeFile: async () => { await write.promise; throw new Error('回执未知') },
  })
  const first = await editor(paths[0])
  await act(async () => {
    first.dispatch({ changes: { from: 0, insert: 'temp' } })
    window.dispatchEvent(new Event('pagehide'))
  })
  expect(writeFile).toHaveBeenCalledTimes(1)
  act(() => first.dispatch({ changes: { from: 0, to: 4 } }))
  uncertain = true
  await act(async () => write.resolve())
  await visitOthers()
  expect(first.dom.isConnected).toBe(true)
  await select(paths[0])
  expect(await screen.findByRole('button', { name: '立即重试' })).toBeTruthy()
  expect(writeFile).toHaveBeenCalledTimes(1)
})

it('同一文件的嵌入编辑和上传可以分别结束，最后一个完成才回收', async () => {
  const releases: Array<() => void> = []
  function Operation() {
    const hold = useTabHold()
    return <button onClick={() => releases.push(hold())}>开始</button>
  }
  const { visitOthers } = setup({}, { renderFileActions: () => <Operation /> })
  const start = await screen.findByRole('button', { name: '开始' })
  fireEvent.click(start)
  fireEvent.click(start)
  await visitOthers()
  act(() => { releases[0](); releases[0]() })
  expect(pane(paths[0])).toBeTruthy()
  act(() => releases[1]())
  expect(pane(paths[0])).toBeNull()
})

it('身份切换清空所有旧正文与快照，迟到的旧身份结果不进入新窗口', async () => {
  const late = deferred<FileContent>()
  const { select } = setup({ readFile: async () => late.promise })
  const readFile = vi.fn(async (p: string) => doc(p, 'second account'))
  await select(paths[0], { tabIo: { identity: 2, readFile, writeFile: vi.fn() } })
  const current = await editor(paths[0])
  await act(async () => late.resolve(doc(paths[0], 'first account')))
  expect(current.state.doc.toString()).toBe('second account')
  expect(readFile).toHaveBeenCalledTimes(1)
})

it('正文没有变化时也保护未提交的批注，取消后恢复回收', async () => {
  const path = '/files/comment.md'
  const { visitOthers, writeFile } = setup({}, { activePath: path, paths: [path, ...paths.slice(1, 5)] })
  const view = await editor(path)
  act(() => {
    view.dispatch({ selection: { anchor: 1, head: 5 } })
    commentCommands['add-comment'](view)
  })
  const input = await waitFor(() => {
    const field = view.dom.querySelector<HTMLTextAreaElement>('.is-draft textarea')
    expect(field).toBeTruthy()
    return field!
  })
  fireEvent.input(input, { target: { value: '未发送的批注' } })
  await visitOthers()
  expect(input.isConnected).toBe(true)
  expect(input.value).toBe('未发送的批注')
  fireEvent.keyDown(input, { key: 'Escape' })
  await waitFor(() => expect(pane(path)).toBeNull())
  expect(writeFile).not.toHaveBeenCalled()
})

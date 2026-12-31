// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FileEditor } from '../src/components/FileEditor'
import { createFileEditorState, ProjectFileEditorState } from '../src/components/file-editor-state'
import { useTabViewState, type TabViewSnapshot } from '../src/features/file-tabs/tab-view-state'

Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const path = '/work/chapter.md'
const article = '---\ntitle: Example\n---\n# Chapter\n\nA longer paragraph for testing.\n'
const io = { read: async () => ({ text: article }), write: vi.fn(async () => {}) }

function Pane({ snapshot, hidden = false, text = article, filePath = path, preview }: {
  snapshot: TabViewSnapshot
  hidden?: boolean
  text?: string | null
  filePath?: string
  preview?: boolean
}) {
  const { paneRef, editorState, handleScrollCapture } = useTabViewState({
    path: filePath, hidden, snapshot, inheritOuterView: true, loaded: text !== null,
  })
  return <div ref={paneRef} className="ftb-pane" hidden={hidden} onScrollCapture={handleScrollCapture}>
    <ProjectFileEditorState.Provider value={editorState}>
      {preview ? <section className="file-editor-panel"><div className="pdf-pages" /></section>
        : <FileEditor file={text === null ? null : { path: filePath, text, binary: false, truncated: false }}
            loading={text === null} live={{ io, active: !hidden }} active={!hidden} defaultView="live" />}
    </ProjectFileEditorState.Provider>
  </div>
}

const editor = async (label = '编辑文件 ' + path) =>
  EditorView.findFromDOM(await screen.findByRole('textbox', { name: label }, { timeout: 3000 }))!

it('restores source mode and a reversed selection after lazy loading, clamped to the new file, without taking focus', async () => {
  const snapshot: TabViewSnapshot = {}
  const outer = createFileEditorState()
  const view = (key: string, text: string | null) => <ProjectFileEditorState.Provider value={outer}>
    <input aria-label="聊天草稿" />
    <Pane key={key} snapshot={snapshot} text={text} />
  </ProjectFileEditorState.Provider>
  const result = render(view('original', article))
  await editor()
  fireEvent.click(screen.getByRole('button', { name: '源码' }))
  const first = await editor()
  act(() => first.dispatch({ selection: { anchor: 24, head: 2 } }))
  first.scrollDOM.scrollTop = 125
  first.scrollDOM.scrollLeft = 30
  fireEvent.scroll(first.scrollDOM)
  const chat = screen.getByLabelText('聊天草稿')
  chat.focus()
  act(() => outer.update({ markdownView: 'reading' }))
  result.rerender(view('return', null))
  result.rerender(view('return', 'short'))
  const next = await editor()
  expect(next).not.toBe(first)
  expect(screen.getByRole('button', { name: '源码' }).getAttribute('aria-pressed')).toBe('true')
  expect(next.state.selection.main).toMatchObject({ anchor: 5, head: 2 })
  await waitFor(() => expect(next.scrollDOM.scrollTop).toBe(125))
  expect(next.scrollDOM.scrollLeft).toBe(30)
  expect(document.activeElement).toBe(chat)
  expect(io.write).not.toHaveBeenCalled()
  expect(JSON.stringify(snapshot)).not.toContain('Chapter')
})

it('preserves the reading viewport across hidden scroll resets and cold remounts', async () => {
  const snapshot: TabViewSnapshot = {}
  const view = (key: string, hidden: boolean) => <Pane key={key} snapshot={snapshot} hidden={hidden} />
  const result = render(view('hot', false))
  await editor()
  fireEvent.click(screen.getByRole('button', { name: '阅读' }))
  const first = await editor('查看文件 ' + path)
  const slot = first.dom.closest<HTMLElement>('.live-file-editor-slot')!
  slot.scrollTop = 233
  fireEvent.scroll(slot)
  result.rerender(view('hot', true))
  slot.scrollTop = 0
  fireEvent.scroll(slot)
  result.rerender(view('hot', false))
  expect(await editor('查看文件 ' + path)).toBe(first)
  expect(slot.scrollTop).toBe(233)
  result.rerender(view('cold', true))
  const restored = result.container.querySelector<HTMLElement>('.live-file-editor-slot')!
  expect(restored.scrollTop).toBe(0)
  result.rerender(view('cold', false))
  await editor('查看文件 ' + path)
  await waitFor(() => expect(restored.scrollTop).toBe(233))
  restored.scrollTop = 340
  fireEvent.scroll(restored)
  await new Promise(requestAnimationFrame)
  expect(restored.scrollTop).toBe(340)
})

it('keeps a plain text cursor in editor coordinates and ignores nested scrollers', async () => {
  const snapshot: TabViewSnapshot = {}
  const renderText = (key: string) => <Pane key={key} snapshot={snapshot} filePath="/work/notes.txt" text="hello\r\nworld" />
  const result = render(renderText('open'))
  const first = await editor('编辑文件 /work/notes.txt')
  act(() => first.dispatch({ selection: { anchor: 10 } }))
  first.scrollDOM.scrollTop = 44
  fireEvent.scroll(first.scrollDOM)
  const nested = document.createElement('div')
  nested.className = 'cm-scroller'
  first.dom.parentElement!.append(nested)
  nested.scrollTop = 88
  fireEvent.scroll(nested)
  result.rerender(renderText('remount'))
  const next = await editor('编辑文件 /work/notes.txt')
  expect(next.state.selection.main).toMatchObject({ anchor: 10, head: 10 })
  await waitFor(() => expect(next.scrollDOM.scrollTop).toBe(44))
})

it('waits for a delayed preview and cancels outstanding restoration on quick switches', async () => {
  const snapshot: TabViewSnapshot = {}
  const result = render(<Pane snapshot={snapshot} preview />)
  const pages = result.container.querySelector<HTMLElement>('.pdf-pages')!
  pages.scrollTop = 505
  fireEvent.scroll(pages)
  result.rerender(<Pane key="again" snapshot={snapshot} text={null} />)
  result.rerender(<Pane key="again" snapshot={snapshot} preview hidden />)
  const returned = result.container.querySelector<HTMLElement>('.pdf-pages')!
  await new Promise(requestAnimationFrame)
  expect(returned.scrollTop).toBe(0)
  result.rerender(<Pane key="again" snapshot={snapshot} preview />)
  expect(returned.scrollTop).toBe(505)
  result.rerender(<Pane key="lazy" snapshot={snapshot} text={null} />)
  result.rerender(<Pane key="lazy" snapshot={snapshot} preview />)
  await waitFor(() => expect(result.container.querySelector('.pdf-pages')?.scrollTop).toBe(505))
})

// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileEditor } from '../src/components/FileEditor'
import { createFileEditorState, ProjectFileEditorState } from '../src/components/file-editor-state'
import type { FileContent } from '../src/domain/types'
import type { LiveFileSource } from '../src/features/live-file/useLiveFile'

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const file = (text: string, path = '/work/计划.md'): FileContent => ({ path, text, binary: false, truncated: false })
const original = '# 发布计划\n\n先看 **目标**，再行动。\n\n- [ ] 检查结果\n- 下一步\n\n| 阶段 | 结果 |\n| --- | --- |\n| 阅读 | 理解 |\n\n```ts\nconst ready = true\n```\n'
const liveSource = (text: string, write = vi.fn(async () => {})): { live: LiveFileSource; write: ReturnType<typeof vi.fn> } => ({
  live: { io: { read: vi.fn(async () => ({ text })), write } },
  write,
})

describe('file reading and verification', () => {
  it.each(['计划.md', 'README.MD', '方案.markdown'])('opens %s as readable Markdown with live editing and source views', async name => {
    const path = `/work/${name}`
    const { live, write } = liveSource(original)
    render(<FileEditor file={file(original, path)} live={live} />)
    const viewer = await screen.findByRole('textbox', { name: `查看文件 ${path}` }, { timeout: 3000 })
    expect(viewer.getAttribute('aria-readonly')).toBe('true')
    expect((screen.getByRole('textbox', { name: '文档标题' }) as HTMLTextAreaElement).value).toBe(name.replace(/\.[^.]+$/, ''))
    expect(viewer.textContent).toContain('发布计划')
    expect(document.querySelector('.cm-md-table')).toBeTruthy()
    const checkbox = document.querySelector('.cm-md-task[role="checkbox"]') as HTMLElement | null
    expect(checkbox?.getAttribute('aria-checked')).toBe('false')
    fireEvent.mouseDown(checkbox!)
    expect(checkbox?.getAttribute('aria-checked')).toBe('false')
    expect(viewer.textContent).toContain('const ready = true')
    fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
    const editor = await screen.findByRole('textbox', { name: `编辑文件 ${path}` })
    expect(editor.getAttribute('contenteditable')).toBe('true')
    expect(editor.getAttribute('aria-readonly')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(EditorView.findFromDOM(editor)!.state.doc.toString()).toBe(original)
    expect(write).not.toHaveBeenCalled()
  })

  it('switches source and reading without writing or changing dirty state', async () => {
    const dirty = vi.fn()
    const { live, write } = liveSource(original)
    render(<FileEditor file={file(original)} live={live} onDirtyChange={dirty} />)
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/计划.md' }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(EditorView.findFromDOM(viewer)!.state.doc.toString()).toBe(original)
    fireEvent.click(screen.getByRole('button', { name: '阅读', exact: true }))
    expect((screen.getByRole('textbox', { name: '文档标题' }) as HTMLTextAreaElement).value).toBe('计划')
    expect(viewer.textContent).toContain('发布计划')
    expect(dirty).not.toHaveBeenCalledWith(true)
    expect(write).not.toHaveBeenCalled()
  })

  it('keeps a failed live save editable, shows the rejection alert, and retries cleanly', async () => {
    const write = vi.fn().mockRejectedValueOnce(Object.assign(new Error('文件已被外部修改'), { status: 400 })).mockResolvedValueOnce(undefined)
    const { live } = liveSource(original, write)
    render(<FileEditor file={file(original)} live={live} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/计划.md' }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
    const editorDom = await screen.findByRole('textbox', { name: '编辑文件 /work/计划.md' })
    const view = EditorView.findFromDOM(editorDom)!
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '# 修订结果\n\n核对后保存。' } }) })
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain('文件已被外部修改')
    expect(view.state.doc.toString()).toBe('# 修订结果\n\n核对后保存。')
    expect(screen.queryByText(/已自动保存/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    await screen.findByText(/已自动保存/, {}, { timeout: 3000 })
    expect(write).toHaveBeenLastCalledWith('# 修订结果\n\n核对后保存。')
  })

  it('never fetches images or opens unsafe or unknown relative links automatically', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const openLink = vi.fn()
    const contents = '[外部文档](https://example.com/guide)\n\n[下一章](./next.md) [脚本](javascript:alert(1))\n\n![示意图](https://example.com/image.png)\n\n![本地图片](./image.png)\n\n<script>alert(1)</script>'
    const rendered = render(<FileEditor file={file(contents)} onOpenLink={openLink} />)
    await screen.findByRole('textbox', { name: '查看文件 /work/计划.md' }, { timeout: 3000 })
    expect(rendered.container.querySelector('img:not(.cm-widgetBuffer)')).toBeNull()
    expect(rendered.container.querySelector('script')).toBeNull()
    expect(rendered.container.querySelectorAll('.cm-md-image').length).toBeGreaterThanOrEqual(1)
    fireEvent.mouseDown(rendered.container.querySelector('[data-md-href="https://example.com/guide"]')!)
    expect(open).toHaveBeenCalledWith('https://example.com/guide', '_blank', 'noopener,noreferrer')
    open.mockClear()
    fireEvent.mouseDown(rendered.container.querySelector('[data-md-href="./next.md"]')!)
    expect(openLink).toHaveBeenCalledWith('/work/next.md')
    fireEvent.mouseDown(rendered.container.querySelector('[data-md-href="javascript:alert(1)"]')!)
    expect(open).not.toHaveBeenCalled()
  })

  it('keeps plain text and code in exact source view and warns before editing code', async () => {
    const text = '# This is literal\n\n  const value = "<tag>"\n'
    const { live } = liveSource(text)
    render(<FileEditor file={file(text, '/work/example.ts')} live={live} />)
    const viewer = await screen.findByRole('textbox', { name: '查看文件 /work/example.ts' }, { timeout: 3000 })
    expect(EditorView.findFromDOM(viewer)!.state.doc.toString()).toBe(text)
    expect(screen.queryByRole('heading')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
    expect(await screen.findByRole('dialog', { name: '编辑前确认' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '返回安全模式' }))
    expect(viewer.getAttribute('aria-readonly')).toBe('true')
  })

  it('preserves shared markdownView mode when the same project file moves between layouts', async () => {
    const state = createFileEditorState()
    const renderMode = (key: string) => <ProjectFileEditorState.Provider value={state}><FileEditor key={key} file={file(original)} /></ProjectFileEditorState.Provider>
    const view = render(renderMode('normal'))
    await screen.findByRole('textbox', { name: '查看文件 /work/计划.md' }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    view.rerender(renderMode('immersive'))
    await screen.findByRole('textbox', { name: '查看文件 /work/计划.md' }, { timeout: 3000 })
    expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '阅读', exact: true }))
    expect(screen.getByRole('button', { name: '阅读', exact: true }).getAttribute('aria-pressed')).toBe('true')
    act(() => state.update({ markdownView: 'source' }))
    expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
  })
})

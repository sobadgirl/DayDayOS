// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileEditor } from '../src/components/FileEditor'
import { createFileEditorState, ProjectFileEditorState } from '../src/components/file-editor-state'
import type { FileContent } from '../src/domain/types'

afterEach(cleanup)
const file = (text: string, path = '/work/计划.md'): FileContent => ({ path, text, binary: false, truncated: false })
const original = '# 发布计划\n\n先看 **目标**，再行动。\n\n- [ ] 检查结果\n- 下一步\n\n| 阶段 | 结果 |\n| --- | --- |\n| 阅读 | 理解 |\n\n```ts\nconst ready = true\n```\n'

describe('file reading and verification', () => {
  it.each(['计划.md', 'README.MD', '方案.markdown'])('opens %s as readable Markdown with an exact source editing path', name => {
    const save = vi.fn()
    render(<FileEditor file={file(original, `/work/${name}`)} onSave={save} />)
    const reading = screen.getByRole('region', { name: 'Markdown 阅读内容' })
    expect(within(reading).getByRole('heading', { name: '发布计划', level: 1 })).toBeTruthy()
    expect(within(reading).getByRole('table')).toBeTruthy()
    expect((within(reading).getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
    expect(reading.querySelector('pre code')?.textContent?.trim()).toBe('const ready = true')
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe(original)
    expect(screen.queryByRole('group', { name: '文件显示方式' })).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })

  it('switches source and reading without writing and returns to source after cancelling an edit', () => {
    const save = vi.fn(), dirty = vi.fn()
    render(<FileEditor file={file(original)} onSave={save} onDirtyChange={dirty} />)
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    expect(screen.getByRole('region', { name: '文件源码内容' }).textContent).toBe(original)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '# 尚未保存' } })
    fireEvent.click(screen.getByRole('button', { name: '取消编辑', exact: true }))
    expect(screen.getByRole('region', { name: '文件源码内容' }).textContent).toBe(original)
    expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '阅读', exact: true }))
    expect(screen.getByRole('heading', { name: '发布计划' })).toBeTruthy()
    expect(dirty).toHaveBeenLastCalledWith(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('renders the saved Markdown only after success and keeps conflicted source available to revise', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('文件已被外部修改')).mockResolvedValueOnce(undefined)
    render(<FileEditor file={file(original)} onSave={save} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑文件', exact: true }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '# 修订结果\n\n核对后保存。' } })
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    expect((await screen.findByRole('alert')).textContent).toContain('文件已被外部修改')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('# 修订结果\n\n核对后保存。')
    expect(screen.queryByText('已保存')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    expect(await screen.findByRole('heading', { name: '修订结果' })).toBeTruthy()
    expect(save).toHaveBeenLastCalledWith('# 修订结果\n\n核对后保存。', file(original))
    expect(screen.getByText('已保存')).toBeTruthy()
  })

  it('never fetches images or makes local, hash, and unsafe links navigable', () => {
    const contents = '[外部文档](https://example.com/guide)\n\n[下一章](./next.md) [标题](#section) [站内](/settings) [脚本](javascript:alert(1))\n\n![示意图](https://example.com/image.png)\n\n![本地图片](./image.png)\n\n<script>alert(1)</script>'
    const view = render(<FileEditor file={file(contents)} />)
    expect(view.container.querySelector('img')).toBeNull()
    expect(view.container.querySelector('script')).toBeNull()
    const links = screen.getAllByRole('link')
    expect(links.map(link => link.getAttribute('href'))).toEqual(['https://example.com/guide', 'https://example.com/image.png'])
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    }
    expect(screen.getByText('（./next.md）')).toBeTruthy()
    expect(screen.getByRole('button', { name: '标题' })).toBeTruthy() // in-page anchor, never a navigation
    expect(screen.getByText(/图片暂不预览/)).toBeTruthy() // local images are named, never loaded
    expect(screen.getByRole('link', { name: '打开图片' })).toBeTruthy()
  })

  it('keeps plain text and code in exact source view without Markdown controls', () => {
    const text = '# This is literal\n\n  const value = "<tag>"\n'
    render(<FileEditor file={file(text, '/work/example.ts')} />)
    expect(screen.getByRole('region', { name: '文件源码内容' }).textContent).toBe(text)
    expect(screen.queryByRole('group', { name: '文件显示方式' })).toBeNull()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('preserves separate reading positions and mode when the same project file moves between layouts', () => {
    const state = createFileEditorState(original)
    const renderMode = (key: string) => <ProjectFileEditorState.Provider value={state}><FileEditor key={key} file={file(original)} onSave={vi.fn()} /></ProjectFileEditorState.Provider>
    const view = render(renderMode('normal'))
    const reading = screen.getByRole('region', { name: 'Markdown 阅读内容' })
    reading.scrollTop = 210; fireEvent.scroll(reading)
    fireEvent.click(screen.getByRole('button', { name: '源码', exact: true }))
    const source = screen.getByRole('region', { name: '文件源码内容' })
    source.scrollTop = 64; source.scrollLeft = 12; fireEvent.scroll(source)
    view.rerender(renderMode('immersive'))
    expect(screen.getByRole('button', { name: '源码', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('region', { name: '文件源码内容' }).scrollTop).toBe(64)
    expect(screen.getByRole('region', { name: '文件源码内容' }).scrollLeft).toBe(12)
    fireEvent.click(screen.getByRole('button', { name: '阅读', exact: true }))
    expect(screen.getByRole('region', { name: 'Markdown 阅读内容' }).scrollTop).toBe(210)
    act(() => state.update({ readingMode: 'source' }))
    expect(screen.getByRole('region', { name: '文件源码内容' }).scrollTop).toBe(64)
  })
})

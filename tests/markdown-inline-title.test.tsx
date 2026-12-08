// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownInlineTitle, splitFileTitle } from '../src/components/MarkdownInlineTitle'

afterEach(cleanup)

describe('MarkdownInlineTitle', () => {
  it('按文件名去掉扩展名展示，支持回车重命名并跳入正文', async () => {
    expect(splitFileTitle('docs/01-笔记.md')).toEqual({ stem: '01-笔记', ext: '.md' })
    const onRename = vi.fn().mockResolvedValue(undefined)
    const onFocusBody = vi.fn()
    render(<MarkdownInlineTitle path="docs/01-笔记.md" text={'# 标题\n\n你好 world'} editable onRename={onRename} onFocusBody={onFocusBody} />)

    const input = screen.getByRole('textbox', { name: '文档标题' }) as HTMLTextAreaElement
    expect(input.value).toBe('01-笔记')
    expect(screen.getByLabelText('文档信息').textContent).toContain('6 字')
    expect(screen.getByLabelText('文档信息').textContent).toContain('3 行')

    fireEvent.change(input, { target: { value: '新标题' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(onRename).toHaveBeenCalledWith('新标题.md'))
    expect(onFocusBody).toHaveBeenCalled()
  })

  it('包含路径分隔符时拦截重命名并提示错误，Escape 恢复原标题', () => {
    const onRename = vi.fn().mockResolvedValue(undefined)
    render(<MarkdownInlineTitle path="README.md" text="hello" editable onRename={onRename} onFocusBody={vi.fn()} />)

    const input = screen.getByRole('textbox', { name: '文档标题' }) as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'a/b' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onRename).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('路径分隔符')

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(input.value).toBe('README')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('只读或无重命名能力时不可编辑', () => {
    render(<MarkdownInlineTitle path="note.md" text="hello" editable={false} onFocusBody={vi.fn()} />)
    const input = screen.getByRole('textbox', { name: '文档标题' }) as HTMLTextAreaElement
    expect(input.readOnly).toBe(true)
  })
})

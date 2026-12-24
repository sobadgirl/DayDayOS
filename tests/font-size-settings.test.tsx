// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileWorkspacePanel } from '../src/components/FileWorkspacePanel'
import { EditorAssetContext } from '../src/features/editor-assets/service'
import {
  applyFontSizes,
  DEFAULT_FONT_SIZES,
  FONT_SIZE_STORAGE_KEY,
  normalizeFontSizes,
  readFontSizes,
} from '../src/features/appearance/font-size'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ children: [], order: [] }) }) as Response))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.removeItem(FONT_SIZE_STORAGE_KEY)
  applyFontSizes(DEFAULT_FONT_SIZES)
})

describe('沉浸式工作设置：文字大小滑块', () => {
  it('规范化越界或无效值并读写本地存储', () => {
    expect(normalizeFontSizes({ system: 99, chat: 3, editor: Number.NaN })).toEqual({
      system: 18,
      chat: 12,
      editor: 15.5,
    })
    expect(readFontSizes()).toEqual(DEFAULT_FONT_SIZES)
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, '{bad')
    expect(readFontSizes()).toEqual(DEFAULT_FONT_SIZES)
  })

  it('在目录设置弹窗里通过三个滑块实时写入 :root CSS 变量，并支持恢复默认', async () => {
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileWorkspacePanel
          contextKey="font-settings"
          files={[{ name: '笔记.md', path: '/p/笔记.md', kind: 'file', meta: '', color: '' }]}
          onOpenFile={vi.fn()}
        />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: '设置' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '设置' }))

    const dialog = screen.getByRole('dialog', { name: '目录设置' })
    const systemSlider = within(dialog).getByRole('slider', { name: '系统文字' }) as HTMLInputElement
    const chatSlider = within(dialog).getByRole('slider', { name: '对话文字' }) as HTMLInputElement
    const editorSlider = within(dialog).getByRole('slider', { name: '编辑器文字' }) as HTMLInputElement

    expect(systemSlider.value).toBe('14')
    expect(chatSlider.value).toBe('14')
    expect(editorSlider.value).toBe('15.5')

    fireEvent.change(systemSlider, { target: { value: '16' } })
    fireEvent.change(chatSlider, { target: { value: '17.5' } })
    fireEvent.change(editorSlider, { target: { value: '19' } })

    const style = document.documentElement.style
    expect(style.getPropertyValue('--ui-font-size')).toBe('16px')
    expect(style.getPropertyValue('--ui-font-delta')).toBe('2px')
    expect(style.getPropertyValue('--chat-font-size')).toBe('17.5px')
    expect(style.getPropertyValue('--editor-font-size')).toBe('19px')
    expect(JSON.parse(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY)!)).toEqual({
      system: 16,
      chat: 17.5,
      editor: 19,
    })

    const resetBtn = within(dialog).getByRole('button', { name: '恢复默认' }) as HTMLButtonElement
    expect(resetBtn.disabled).toBe(false)
    fireEvent.click(resetBtn)
    expect(style.getPropertyValue('--ui-font-size')).toBe('14px')
    expect(style.getPropertyValue('--ui-font-delta')).toBe('0px')
    expect(style.getPropertyValue('--chat-font-size')).toBe('14px')
    expect(style.getPropertyValue('--editor-font-size')).toBe('15.5px')
    expect(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY)).toBeNull()
    expect(resetBtn.disabled).toBe(true)

    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }))
    expect(screen.queryByRole('dialog', { name: '目录设置' })).toBeNull()
  })
})

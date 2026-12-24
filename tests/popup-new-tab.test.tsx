// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FilePeek from '../src/features/peek/FilePeek'
import { PopupLayer } from '../src/features/peek/popup-layer'

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => Response.json({ text: '正文' }))) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function open(closeOuter: (() => void) | null = null) {
  const onExpand = vi.fn(), onClose = vi.fn()
  render(<PopupLayer.Provider value={closeOuter}><FilePeek path="/w/a.md" profile="p" onExpand={onExpand} onClose={onClose} /></PopupLayer.Provider>)
  return { onExpand, onClose, button: screen.getByRole('button', { name: '打开完整页面' }) }
}

describe('弹窗放大', () => {
  it('一级弹窗直接点在当前标签打开', () => {
    const { button, onExpand, onClose } = open()
    fireEvent.click(button)
    expect(onExpand).toHaveBeenCalledWith('/w/a.md')
    expect(onClose).toHaveBeenCalled()
  })

  it.each(['shiftKey', 'altKey', 'metaKey', 'ctrlKey'])('一级弹窗按住 %s 在新标签打开', key => {
    const { button, onExpand } = open()
    fireEvent.click(button, { [key]: true })
    expect(onExpand).toHaveBeenCalledWith('/w/a.md', { newTab: true })
  })

  it('二级弹窗直接点也开新标签，并关掉外层弹窗', () => {
    const closeOuter = vi.fn()
    const { button, onExpand, onClose } = open(closeOuter)
    fireEvent.click(button)
    expect(onExpand).toHaveBeenCalledWith('/w/a.md', { newTab: true })
    expect(onClose).toHaveBeenCalled()
    expect(closeOuter).toHaveBeenCalled()
  })
})

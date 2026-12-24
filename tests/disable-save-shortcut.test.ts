// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disableNativeSaveShortcut } from '../src/app/disableNativeSaveShortcut'

function press(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

describe('disableNativeSaveShortcut', () => {
  let cleanup: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
    cleanup = disableNativeSaveShortcut()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('全局拦截 Ctrl+S / Command+S 且不阻止事件继续传播，非编辑器页面不弹提示', () => {
    const plain = document.createElement('button')
    document.body.appendChild(plain)
    plain.focus()

    let bubbled = 0
    plain.addEventListener('keydown', () => { bubbled++ })

    const ctrl = press(plain, { key: 's', ctrlKey: true })
    expect(ctrl.defaultPrevented).toBe(true)
    expect(bubbled).toBe(1)
    expect(document.querySelector('.app-save-tip')).toBeNull()

    const meta = press(plain, { key: 'S', metaKey: true })
    expect(meta.defaultPrevented).toBe(true)
    expect(bubbled).toBe(2)
    expect(document.querySelector('.app-save-tip')).toBeNull()

    // 不误伤组合键或普通字母
    expect(press(plain, { key: 's', metaKey: true, shiftKey: true }).defaultPrevented).toBe(false)
    expect(press(plain, { key: 's', ctrlKey: true, altKey: true }).defaultPrevented).toBe(false)
    expect(press(plain, { key: 's' }).defaultPrevented).toBe(false)
  })

  it('编辑器或数据库界面内按 Ctrl+S / Command+S 会弹出自动保存提示并在 2.2 秒后收起', () => {
    const panel = document.createElement('div')
    panel.className = 'base-view'
    const cell = document.createElement('div')
    cell.className = 'base-inline-editor'
    panel.appendChild(cell)
    document.body.appendChild(panel)

    const event = press(cell, { key: 's', metaKey: true })
    expect(event.defaultPrevented).toBe(true)

    const tip = document.querySelector<HTMLElement>('.app-save-tip')
    expect(tip).toBeTruthy()
    expect(tip?.getAttribute('role')).toBe('status')
    expect(tip?.getAttribute('data-open')).toBe('true')
    expect(tip?.textContent).toBe('内容会自动保存，无需手动保存')

    // 重复按下复用同一提示节点并重置计时器，不堆叠多个提示
    vi.advanceTimersByTime(1500)
    press(cell, { key: 's', ctrlKey: true })
    expect(document.querySelectorAll('.app-save-tip')).toHaveLength(1)
    vi.advanceTimersByTime(1500)
    expect(tip?.getAttribute('data-open')).toBe('true')
    vi.advanceTimersByTime(800)
    expect(tip?.getAttribute('data-open')).toBeNull()
  })

  it('焦点在 body 但当前开着数据库/编辑器时也会提示；焦点在其他输入框（如聊天框）时不提示', () => {
    const panel = document.createElement('div')
    panel.className = 'file-editor-panel'
    document.body.appendChild(panel)
    const composer = document.createElement('textarea')
    composer.className = 'chat-composer-input'
    document.body.appendChild(composer)

    // 焦点在聊天框：仍禁用原生保存，但不弹编辑器自动保存提示
    composer.focus()
    expect(press(composer, { key: 's', metaKey: true }).defaultPrevented).toBe(true)
    expect(document.querySelector('.app-save-tip')).toBeNull()

    // 焦点回到 body（如刚滚过表格/点过空白处）：禁用原生保存并弹提示
    composer.blur()
    expect(press(document.body, { key: 's', metaKey: true }).defaultPrevented).toBe(true)
    expect(document.querySelector('.app-save-tip')?.getAttribute('data-open')).toBe('true')
  })

  it('按住按键产生的 repeat 事件仍阻止默认弹窗，但不会反复触发提示', () => {
    const editor = document.createElement('div')
    editor.className = 'cm-editor'
    document.body.appendChild(editor)

    const repeatEvent = press(editor, { key: 's', metaKey: true, repeat: true })
    expect(repeatEvent.defaultPrevented).toBe(true)
    expect(document.querySelector('.app-save-tip')).toBeNull()
  })
})

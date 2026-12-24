// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { selectionMenu } from '../src/components/markdown-selection-menu'

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }

const views: EditorView[] = []
const editor = (doc: string, comment?: () => void, readOnly = false) => {
  const view = new EditorView({ parent: document.body.appendChild(document.createElement('div')), state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), EditorState.readOnly.of(readOnly), selectionMenu({ comment })] }) })
  ensureSyntaxTree(view.state, doc.length, 1000)
  views.push(view)
  return view
}
const rightClick = (view: EditorView) => {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })
  view.contentDOM.dispatchEvent(event)
  return event.defaultPrevented
}
const item = (label: string) => document.querySelector<HTMLButtonElement>(`.md-menu [aria-label="${label}"]`)
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren() })

describe('选区右键菜单', () => {
  it('没有选区时不接管，有选区时在鼠标处打开', () => {
    const view = editor('hello world')
    expect(rightClick(view)).toBe(false)
    view.dispatch({ selection: { anchor: 0, head: 5 } })
    expect(rightClick(view)).toBe(true)
    expect(document.querySelector('.md-menu')).toBeTruthy()
    expect(item('评论')).toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.querySelector('.md-menu')).toBeNull()
  })

  it('评论、清除格式和转换块类型作用在选区上', () => {
    const comment = vi.fn()
    const view = editor('**bold** and `code`\nsecond', comment)
    view.dispatch({ selection: { anchor: 0, head: 19 } })
    rightClick(view); item('评论')!.click()
    expect(comment).toHaveBeenCalledOnce()
    rightClick(view); item('清除格式')!.click()
    expect(view.state.doc.toString()).toBe('bold and code\nsecond')
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
    rightClick(view); item('无序列表')!.click()
    expect(view.state.doc.toString()).toBe('- bold and code\n- second')
  })

  it('实时预览里拖选松开鼠标后弹同一个菜单', async () => {
    const view = editor('hello world')
    const drag = async () => {
      view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 30, clientY: 30 }))
      await new Promise(resolve => setTimeout(resolve))
    }
    view.dispatch({ selection: { anchor: 0, head: 5 } })
    await drag()
    expect(document.querySelector('.md-menu')).toBeNull()
    view.dom.classList.add('cm-md-live')
    await drag()
    expect(item('加粗')).toBeTruthy()
    view.dispatch({ selection: { anchor: 2 } })
    expect(document.querySelector('.md-menu')).toBeNull()
  })

  it('只读时只提供复制', () => {
    const view = editor('hello', vi.fn(), true)
    view.dispatch({ selection: { anchor: 0, head: 5 } })
    rightClick(view)
    expect([...document.querySelectorAll('.md-menu button')].map(button => button.getAttribute('aria-label'))).toEqual(['复制'])
  })
})

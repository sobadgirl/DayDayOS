// @vitest-environment jsdom
/* 适配层回归：升级上游批注插件后，语法、命令入口和阅读模式仍按约定工作。 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { anchorAroundFormats, commentCommands, docComments } from '../src/features/doc-comments/editor'
import { withoutComments } from '../src/features/doc-comments/reading'
import { setHost } from '../src/features/doc-comments/obsidian/host'
import { addComment, appendReply, setResolved } from 'document-comments/src/editor/commands'
import { setDraft, draftField } from 'document-comments/src/editor/draft'
import { parseComments } from 'document-comments/src/format/parse'

const sample = `We should <!--c:k3f9-->ship on Friday<!--/c:k3f9--> regardless.
<!--co:k3f9 by:kyle at:2026-06-17T10:00:00.000Z status:open quote:"ship on Friday"
kyle (2026-06-17T10:00:00.000Z): I thought we agreed Thursday?
-->
`
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
  Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }
})
const views: EditorView[] = []
const editor = (doc: string) => {
  const view = new EditorView({ parent: document.body.appendChild(document.createElement('div')), state: EditorState.create({ doc, extensions: [docComments(false)] }) })
  views.push(view)
  return view
}
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); setHost({}) })

describe('文内批注适配层', () => {
  it('读取插件格式，剔除标记后只剩正文', () => {
    const [comment] = parseComments(sample)
    expect(comment).toMatchObject({ id: 'k3f9', status: 'open' })
    expect(withoutComments(sample).trim()).toBe('We should ship on Friday regardless.')
    expect(withoutComments('没有批注\n')).toBe('没有批注\n')
  })

  it('add-comment 命令只发草稿，空选区给提示', () => {
    const notices: string[] = []
    setHost({ notify: message => notices.push(message) })
    const view = editor('hello world\n')
    expect(commentCommands['add-comment'](view)).toBe(false)
    expect(notices).toHaveLength(1)
    view.dispatch({ selection: { anchor: 0, head: 5 } })
    expect(commentCommands['add-comment'](view)).toBe(true)
    expect(view.state.field(draftField)).toMatchObject({ from: 0, to: 5 })
    expect(view.state.doc.toString()).toBe('hello world\n')
    view.dispatch({ effects: setDraft.of({ from: 0, to: 5 }) })
  })

  it('批注整段加粗文字时，标记放在星号外面', () => {
    const state = EditorState.create({ doc: '前**加粗内容**后，**部分**', extensions: [markdown({ base: markdownLanguage })] })
    expect(anchorAroundFormats(state, 3, 7)).toEqual({ from: 1, to: 9 })
    expect(anchorAroundFormats(state, 4, 6)).toEqual({ from: 4, to: 6 })
    expect(anchorAroundFormats(state, 0, 4)).toEqual({ from: 0, to: 9 })
  })

  it('新增、回复、解决写出的内容能被插件解析', () => {
    const view = editor('hello world\n')
    const id = addComment(view, 0, 5, '看这里', 'me').unwrap()
    appendReply(view, id, '好的', 'me').unwrap()
    setResolved(view, id, true).unwrap()
    const text = view.state.doc.toString()
    expect(text).toContain(`<!--c:${id}-->hello<!--/c:${id}-->`)
    const [comment] = parseComments(text)
    expect(comment.status).toBe('resolved')
    expect(comment.thread.map(entry => entry.text)).toEqual(['看这里', '好的'])
  })

  it('空间不够时只显示行尾数量，点开才有卡片', async () => {
    const view = editor(sample)
    view.coordsAtPos = () => ({ top: 10, bottom: 30, left: 0, right: 10 })
    view.dispatch({ selection: { anchor: 0 } })
    const badge = await waitFor(() => {
      const found = view.dom.querySelector<HTMLButtonElement>('.dc-badge')
      expect(found).toBeTruthy()
      return found!
    })
    expect(badge.getAttribute('aria-label')).toBe('1 条批注')
    expect(view.dom.querySelector('.doc-comment-margin .doc-comment-card')).toBeNull()
    expect(document.querySelector('.dc-popover')).toBeNull()
    badge.click()
    const popover = document.querySelector('.dc-popover')!
    expect(popover.querySelector('blockquote')?.textContent).toBe('ship on Friday')
    expect(popover.textContent).toContain('I thought we agreed Thursday?')
    appendReply(view, 'k3f9', '周五可以', 'me').unwrap()
    await waitFor(() => expect(popover.textContent).toContain('周五可以'))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.querySelector('.dc-popover')).toBeNull()
  })

  it('阅读模式给被批注的文字加高亮', async () => {
    const readonly = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: sample,
        extensions: [markdown({ base: markdownLanguage }), EditorState.readOnly.of(true), docComments(false)],
      }),
    })
    expect(readonly.contentDOM.querySelector('.doc-comment-span')?.textContent).toBe('ship on Friday')
    expect(readonly.state.readOnly).toBe(true)
    await waitFor(() => expect(readonly.dom.querySelectorAll('.doc-comment-card')).toHaveLength(0))
    readonly.destroy()
  })
})

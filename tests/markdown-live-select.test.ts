// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markdownLivePreview } from '../src/components/markdown-live-preview'

let view: EditorView
afterEach(() => { view?.destroy(); document.body.innerHTML = '' })

const DOC = [
  '开场白', '',
  '## 一', '', '第一段', '', '- [ ] 任务甲', '- 乙', '', '> 引用话', '', '```js', 'a()', 'b()', '```', '',
  '| 名 | 值 |', '| --- | --- |', '| 甲 | 乙丙 |', '',
  '### 小节', '', '内层', '',
  '## 二', '', '尾段',
].join('\n')
const sectionOne = DOC.slice(DOC.indexOf('## 一'), DOC.indexOf('## 二')).trimEnd()

function open(doc = DOC) {
  view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: [
    markdown({ base: markdownLanguage }),
    markdownLivePreview({ openLink: vi.fn(), wiki: { scope: () => undefined } }),
  ] }) })
}
const mod: KeyboardEventInit = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
const press = (init: KeyboardEventInit = mod) => runScopeHandlers(view, new KeyboardEvent('keydown', { key: 'a', keyCode: 65, ...init }), 'editor')
const selected = () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)
/** 从某处开始连按，依次返回每次选中的内容，到全文为止。 */
function steps(at: string, doc = DOC) {
  view?.destroy()
  open(doc)
  view.dispatch({ selection: { anchor: doc.indexOf(at) + 1 } })
  const seen: string[] = []
  while (seen.at(-1) !== doc && seen.length < 5) { press(); seen.push(selected()) }
  return seen
}

describe('渐进式全选', () => {
  it('段落和标题先选内容，再选章节，最后全文', () => {
    expect(steps('第一段')).toEqual(['第一段', sectionOne, DOC])
    expect(steps('尾段')).toEqual(['尾段', '## 二\n\n尾段', DOC])
    expect(steps('小节')).toEqual(['小节', '### 小节\n\n内层', DOC])
    expect(steps('开场白')).toEqual(['开场白', DOC])
  })

  it('列表、引用、代码块先选当前内容，再选整组', () => {
    expect(steps('任务甲')).toEqual(['任务甲', '- [ ] 任务甲\n- 乙', DOC])
    expect(steps('引用话')).toEqual(['引用话', '> 引用话', DOC])
    expect(steps('b()')).toEqual(['a()\nb()', '```js\na()\nb()\n```', DOC])
  })

  it('空行直接选章节；没有标题时不会多按一次', () => {
    open()
    view.dispatch({ selection: { anchor: DOC.indexOf('第一段') - 1 } })
    press()
    expect(selected()).toBe(sectionOne)
    expect(steps('只有', '只有一段')).toEqual(['只有一段'])
    expect(steps('甲段', '甲段\n\n乙段')).toEqual(['甲段', '甲段\n\n乙段'])
  })

  it('表格依次选格子文字、整张表、全文，整表有选中标记', async () => {
    open()
    const cell = view.dom.querySelector<HTMLElement>('[data-row="1"][data-column="1"]')!
    const inCell = () => cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true, ...mod }))
    cell.focus()
    document.getSelection()!.removeAllRanges()
    inCell()
    expect(document.getSelection()!.toString()).toBe('乙丙')
    inCell()
    const table = '| 名 | 值 |\n| --- | --- |\n| 甲 | 乙丙 |'
    expect(selected()).toBe(table)
    await waitFor(() => expect(view.dom.querySelector('.cm-md-table')!.classList.contains('is-selected')).toBe(true))
    press()
    expect(selected()).toBe(DOC)
  })
})

// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, runScopeHandlers } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markdownLists } from '../src/components/markdown-lists'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { markdownSyntax } from '../src/components/markdown-syntax'
import { deleteColumn, deleteRow, insertColumn, insertRow, parseTable, setCell, type TextChange } from '../src/components/markdown-table'

let view: EditorView
afterEach(() => { view?.destroy(); document.body.innerHTML = '' })

function open(doc: string, readOnly = false) {
  const hooks = { save: vi.fn(), composing: vi.fn(), openLink: vi.fn() }
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, extensions: [
      history(), markdownSyntax(), markdownLists, EditorState.readOnly.of(readOnly),
      keymap.of([{ key: 'Enter', run: insertNewlineContinueMarkup }]),
      markdownLivePreview({ openLink: hooks.openLink, wiki: { scope: () => undefined }, table: hooks }),
    ] }),
  })
  return hooks
}
const text = () => view.state.doc.toString()
const visible = () => view.contentDOM.textContent
const cursor = (anchor: number, head = anchor) => view.dispatch({ selection: { anchor, head } })
const press = (key: string, init: KeyboardEventInit = {}) => runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...init }), 'editor')
const modB = () => press('b', /Mac/.test(navigator.platform) ? { metaKey: true, keyCode: 66 } : { ctrlKey: true, keyCode: 66 })

describe('隐藏标记', () => {
  it('光标停在行内也不露出标记', () => {
    open('## 标题\n\n**粗** [链接](a.md) `码`')
    view.focus()
    cursor(4)
    expect(visible()).toBe('标题粗 链接 码')
    cursor(text().indexOf('粗'))
    expect(visible()).toBe('标题粗 链接 码')
  })

  it('退格删看得见的字，删空的格式连标记一起删', () => {
    open('前 **ab** 后')
    cursor(text().indexOf(' 后'))
    press('Backspace')
    expect(text()).toBe('前 **a** 后')
    cursor(text().indexOf(' 后'))
    press('Backspace')
    expect(text()).toBe('前  后')
  })

  it('选区只盖住半个格式时保留成对标记', () => {
    open('**bold** tail')
    cursor(4, text().length)
    press('Backspace')
    expect(text()).toBe('**bo**')
  })

  it('行首退格依次取消标题、任务和引用', () => {
    for (const [doc, at, expected] of [['# 标题', 2, '标题'], ['- [ ] 事', 6, '事'], ['> 引用', 2, '引用'], ['> - 项', 4, '> 项']] as const) {
      open(doc)
      cursor(at)
      press('Backspace')
      expect(text()).toBe(expected)
      view.destroy()
    }
  })

  it('代码块边界的退格不破坏围栏', () => {
    const doc = '```js\ncode\n```\n后'
    open(doc)
    cursor(doc.indexOf('后'))
    press('Backspace')
    cursor(doc.indexOf('code'))
    press('Backspace')
    expect(text()).toBe(doc)
  })

  it('快捷键加上和取消加粗，只读时不改', () => {
    open('hello world')
    cursor(0, 5)
    modB()
    expect(text()).toBe('**hello** world')
    modB()
    expect(text()).toBe('hello world')
    view.destroy()
    open('hello', true)
    cursor(0, 5)
    modB()
    expect(text()).toBe('hello')
  })

  it('中文句子中间或空行无选区按 ⌘B 不把整句加粗，仅包裹随后输入的字并可再按跳出', () => {
    open('这是一段中文句子')
    cursor(4)
    modB()
    expect(text()).toBe('这是一段中文句子')
    const handled = view.state.facet(EditorView.inputHandler).some(handler => handler(view, 4, 4, '重点', () => view.state.update({ changes: { from: 4, insert: '重点' } })))
    expect(handled).toBe(true)
    expect(text()).toBe('这是一段**重点**中文句子')
    expect(view.state.selection.main.head).toBe(8)
    modB()
    expect(view.state.selection.main.head).toBe(10)
  })

  it('空引用行按回车退出引用，标题和列表首字前按回车在上方插行且不破坏原格式', () => {
    open('> 引用内容\n> ')
    cursor(text().length)
    press('Enter')
    expect(text()).toBe('> 引用内容\n')
    view.destroy()

    open('## 项目目标')
    cursor(3)
    press('Enter')
    expect(text()).toBe('\n## 项目目标')
    expect(view.state.selection.main.head).toBe(4)
    view.destroy()

    open('1. 第一项\n2. 第二项')
    cursor(3)
    press('Enter')
    expect(text()).toBe('1. \n2. 第一项\n3. 第二项')
  })

  it('编辑态单击网页链接不拦截落光标，⌘/Ctrl+单击或只读态单击才打开；原子文件引用单击直接打开', () => {
    const editable = open('点击[这里查看](https://example.com)或[文档](docs/a.md)')
    const links = [...view.dom.querySelectorAll('.cm-md-link')]
    const webClick = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    links[0].dispatchEvent(webClick)
    expect(webClick.defaultPrevented).toBe(false)
    expect(editable.openLink).not.toHaveBeenCalled()

    links[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, metaKey: true }))
    expect(editable.openLink).toHaveBeenCalledWith('https://example.com')

    links[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(editable.openLink).toHaveBeenCalledWith('docs/a.md')
    view.destroy()

    const reading = open('[这里查看](https://example.com)', true)
    view.dom.querySelector('.cm-md-link')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(reading.openLink).toHaveBeenCalledWith('https://example.com')
  })

  it('文首分隔线可退格删除，闭合代码块首行退格不拆坏围栏，Callout 默认标题点击即可改名', () => {
    open('---\n正文')
    cursor(0)
    press('Backspace')
    expect(text()).toBe('\n正文')
    view.destroy()

    open('前文\n```js\ncode\n```')
    cursor(6) // 紧贴开围栏 ``` 之后
    press('Backspace')
    expect(text()).toBe('前文\n```js\ncode\n```')
    view.destroy()

    open('```\n\n```')
    cursor(3)
    press('Backspace')
    expect(text()).toBe('')
    view.destroy()

    open('> [!tip]\n> 内容')
    view.dom.querySelector('.cm-md-callout-default')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(text()).toBe('> [!tip] 提示\n> 内容')
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('提示')
  })

  it('输入 ->、<-、=>、<->、<=> 自动转为 Notion 箭头，代码块/行内代码/公式/frontmatter 内不替换', () => {
    const input = (ch: string) => {
      const pos = view.state.selection.main.head
      view.dispatch({ changes: { from: pos, insert: ch }, selection: { anchor: pos + ch.length }, userEvent: 'input.type' })
    }

    open('')
    for (const ch of 'A->B <-C =>D <->E <=>F !=G >=H <=I') input(ch)
    expect(text()).toBe('A→B ←C ⇒D ↔E ⇔F ≠G ≥H ≤I')
    view.destroy()

    open('`a-`\n\n```ts\nb-\n```\n\n$c-$')
    cursor(text().indexOf('a-') + 2)
    input('>')
    cursor(text().indexOf('b-') + 2)
    input('>')
    cursor(text().indexOf('c-') + 2)
    input('>')
    expect(text()).toBe('`a->`\n\n```ts\nb->\n```\n\n$c->$')
    view.destroy()

    open('---\ntitle: a-\n---\n正文')
    cursor(text().indexOf('a-') + 2)
    input('>')
    expect(text()).toBe('---\ntitle: a->\n---\n正文')
  })
})

const apply = (source: string, changes: TextChange | TextChange[] | null) => [changes ?? []].flat()
  .sort((a, b) => b.from - a.from)
  .reduce((result, change) => result.slice(0, change.from) + change.insert + result.slice(change.to), source)
const table = '| 名称 | 数量 | 备注 |\n|:---|---:|---|\n|  苹果  |  | a\\|b |\n| 梨 | 2 | **熟** |'

describe('表格源码读写', () => {
  it('空单元格不让后面的列错位，只改目标单元格', () => {
    const parsed = parseTable(table)!
    expect(parsed.rows[1].cells.map(cell => cell.source)).toEqual(['苹果', '', 'a\\|b'])
    expect(apply(table, setCell(parsed, 1, 0, '香蕉'))).toBe(table.replace('苹果', '香蕉'))
    expect(apply(table, setCell(parsed, 1, 1, 'x|y'))).toBe(table.replace('|  |', '| x\\|y |'))
    expect(setCell(parsed, 1, 2, 'a|b')).toBeNull()
  })

  it('增删行列并保留 CRLF 与引用前缀', () => {
    const source = '| a | b |\r\n|---|:-:|\r\n| 1 | 2 |'
    const parsed = parseTable(source)!
    expect(apply(source, insertRow(source, parsed, 0))).toBe('| a | b |\r\n|---|:-:|\r\n|  |  |\r\n| 1 | 2 |')
    expect(apply(source, deleteRow(parsed, 1))).toBe('| a | b |\r\n|---|:-:|')
    expect(apply(source, deleteColumn(parsed, 0))).toBe('| b |\r\n| :-: |\r\n| 2 |')
    const quoted = '> | a |\n> |---|'
    expect(apply(quoted, insertColumn(parseTable(quoted)!, 0))).toBe('> | a |  |\n> | --- | --- |')
  })
})

describe('实时预览里编辑表格', () => {
  const doc = `前文\n\n${table}\n\n后文`
  const cell = (row: number, column: number) => view.dom.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`)!
  const type = (element: HTMLElement, value: string) => { element.textContent = value; element.dispatchEvent(new Event('input')) }
  const key = (element: HTMLElement, name: string) => element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

  it('格子里输入直接写进文档，中文组合结束后才写入', () => {
    const hooks = open(doc)
    const target = cell(2, 2)
    target.focus()
    expect(target.textContent).toBe('**熟**')
    type(target, '**很熟**')
    expect(text()).toBe(doc.replace('**熟**', '**很熟**'))
    expect(document.activeElement).toBe(target)
    target.dispatchEvent(new Event('compositionstart'))
    type(target, 'san')
    expect(text()).toContain('**很熟**')
    target.textContent = '三'
    target.dispatchEvent(new Event('compositionend'))
    expect(text()).toContain('| 三 |')
    expect(hooks.composing.mock.calls).toEqual([[true], [false]])
    target.blur()
    expect(hooks.save).toHaveBeenCalled()
  })

  it('末格 Tab 加行并可撤销，行手柄菜单删行', () => {
    open(doc)
    cell(2, 2).focus()
    key(cell(2, 2), 'Tab')
    expect(text()).toContain('| 梨 | 2 | **熟** |\n|  |  |  |')
    expect(document.activeElement).toBe(cell(3, 0))
    undo(view)
    expect(text()).toBe(doc)
    cell(1, 0).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    view.dom.querySelector('.cm-md-handle.is-row')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    ;[...document.querySelectorAll<HTMLButtonElement>('.cm-md-table-menu-item')].find(button => button.textContent === '删除')!.click()
    expect(text()).not.toContain('苹果')
  })

  it('只读时不可编辑', () => {
    open(doc, true)
    expect(cell(1, 0).hasAttribute('contenteditable')).toBe(false)
    expect(view.dom.querySelector('.cm-md-handle, .cm-md-add')).toBeNull()
  })
})

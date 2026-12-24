// @vitest-environment jsdom
import { completionStatus, currentCompletions } from '@codemirror/autocomplete'
import { history, undo } from '@codemirror/commands'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, runScopeHandlers } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultLinkLabel, isEditingLink, openLinkEditor } from '../src/components/markdown-live-editing'
import { markdownLists } from '../src/components/markdown-lists'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { markdownSyntax } from '../src/components/markdown-syntax'
import { deleteColumn, deleteRow, insertColumn, insertRow, parseTable, setCell, type TextChange } from '../src/components/markdown-table'
import type { WikiScopeValue } from '../src/features/wiki-links/wiki-links'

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
    expect(editable.openLink).not.toHaveBeenCalled()
    expect(view.hasFocus).toBe(true)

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

  it('链接编辑浮层可同时编辑显示文字与地址，保留文档编号/尖括号/非编号标题，并支持取消链接与 IME 保护', () => {
    const doc = '见 [目标.md](<docs/目标 文件.md> "id:01ABC123")'
    open(doc)
    openLinkEditor(view, { from: 2, to: doc.length })
    expect(isEditingLink(view.state)).toBe(true)
    const form = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    const labelInput = form.querySelector<HTMLInputElement>('input[aria-label="显示文字"]')!
    const urlInput = form.querySelector<HTMLInputElement>('input[aria-label="链接地址"]')!
    expect(labelInput.value).toBe('目标.md')
    expect(urlInput.value).toBe('docs/目标 文件.md')
    expect(form.querySelector('.cm-md-link-meta code')?.textContent).toBe('01ABC123')
    expect(document.activeElement).toBe(labelInput)

    // 中文 IME 按 Enter 确认候选时不提前提交。
    const imeEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    Object.defineProperty(imeEnter, 'isComposing', { value: true })
    labelInput.dispatchEvent(imeEnter)
    expect(imeEnter.defaultPrevented).toBe(true)
    expect(text()).toBe(doc)

    // 修改显示文字后保留尖括号地址与 "id:01ABC123"。
    labelInput.value = '最新 [v2].md'
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(text()).toBe('见 [最新 \\[v2\\].md](<docs/目标 文件.md> "id:01ABC123")')
    expect(visible()).toBe('见 最新 [v2].md')
    expect(isEditingLink(view.state)).toBe(false)

    // 取消链接时移除链接语法与编号，还原未转义的显示文字。
    openLinkEditor(view, { from: 2, to: text().length })
    const unlinkForm = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    unlinkForm.querySelector<HTMLButtonElement>('.cm-md-link-unlink')!.click()
    expect(text()).toBe('见 最新 [v2].md')
    view.destroy()

    // 把带编号的本地文档链接改成网页地址时去掉旧的 id: 编号，避免残留。
    const docToWeb = '[文档.md](a.md "id:01ABC123")'
    open(docToWeb)
    openLinkEditor(view, { from: 0, to: docToWeb.length })
    let editForm = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    editForm.querySelector<HTMLInputElement>('input[aria-label="链接地址"]')!.value = 'https://example.com'
    editForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(text()).toBe('[文档.md](https://example.com)')
    view.destroy()

    // 非 id: 标题（如自定义提示文字）在修改显示文字和地址后仍然保留。
    const customTitle = '[旧文字](https://a.example "提示文字")'
    open(customTitle)
    cursor(2)
    press('k', /Mac/.test(navigator.platform) ? { metaKey: true, keyCode: 75 } : { ctrlKey: true, keyCode: 75 })
    editForm = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    expect(editForm.querySelector('.cm-md-link-meta')).toBeNull()
    editForm.querySelector<HTMLInputElement>('input[aria-label="显示文字"]')!.value = '新文字'
    editForm.querySelector<HTMLInputElement>('input[aria-label="链接地址"]')!.value = 'https://b.example'
    editForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(text()).toBe('[新文字](https://b.example "提示文字")')

    // Esc 关闭浮层且不改动正文。
    openLinkEditor(view, { from: 0, to: text().length })
    const escForm = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    escForm.querySelector<HTMLInputElement>('input[aria-label="显示文字"]')!.value = '不保存'
    escForm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(isEditingLink(view.state)).toBe(false)
    expect(text()).toBe('[新文字](https://b.example "提示文字")')
  })

  it('只读模式下不打开链接编辑浮层', () => {
    const doc = '[目标.md](docs/目标.md "id:01ABC123")'
    open(doc, true)
    openLinkEditor(view, { from: 0, to: doc.length })
    expect(isEditingLink(view.state)).toBe(false)
    expect(document.querySelector('.cm-md-link-editor')).toBeNull()
  })

  it('显示文字留空时回退为解码后的完整文件名（含后缀，渲染为中文）', () => {
    expect(defaultLinkLabel('../%E5%BD%92%E6%A1%A3/%E4%BC%9A%E8%AE%AE%20%E7%BA%AA%E8%A6%81.md')).toBe('会议 纪要.md')
    expect(defaultLinkLabel('<docs/中文 方案.md>')).toBe('中文 方案.md')
    expect(defaultLinkLabel('docs/计划.md#小节')).toBe('计划.md')
    expect(defaultLinkLabel('docs/50%%E6%96%B9%E6%A1%88.md')).toBe('50%方案.md')
    expect(defaultLinkLabel('docs/%E8%B5%84%E6%96%99/')).toBe('资料')
    expect(defaultLinkLabel('https://example.com/%E4%B8%AD%E6%96%87')).toBe('https://example.com/中文')

    const encoded = '[自定义](../%E5%BD%92%E6%A1%A3/%E4%BC%9A%E8%AE%AE%20%E7%BA%AA%E8%A6%81.md "id:01ABC123")'
    open(encoded)
    openLinkEditor(view, { from: 0, to: encoded.length })
    const form = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    const labelInput = form.querySelector<HTMLInputElement>('input[aria-label="显示文字"]')!
    const urlInput = form.querySelector<HTMLInputElement>('input[aria-label="链接地址"]')!
    expect(labelInput.placeholder).toBe('留空则显示 会议 纪要.md')

    // 地址改成另一个编码路径时，占位提示同步更新。
    urlInput.value = 'docs/%E8%AE%A1%E5%88%92.md'
    urlInput.dispatchEvent(new Event('input', { bubbles: true }))
    expect(labelInput.placeholder).toBe('留空则显示 计划.md')

    // 恢复原编码路径并将显示文字留空后提交：路径规范化为原始中文（含空格用尖括号），显示文字写入完整文件名（含后缀），编号保留。
    urlInput.value = '../%E5%BD%92%E6%A1%A3/%E4%BC%9A%E8%AE%AE%20%E7%BA%AA%E8%A6%81.md'
    labelInput.value = '   '
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(text()).toBe('[会议 纪要.md](<../归档/会议 纪要.md> "id:01ABC123")')
    expect(visible()).toBe('会议 纪要.md')

    // 留空显示文字并直接取消链接时，也回退为解码后的完整文件名。
    openLinkEditor(view, { from: 0, to: text().length })
    const unlinkForm = document.querySelector<HTMLFormElement>('.cm-md-link-editor')!
    unlinkForm.querySelector<HTMLInputElement>('input[aria-label="显示文字"]')!.value = ''
    unlinkForm.querySelector<HTMLButtonElement>('.cm-md-link-unlink')!.click()
    expect(text()).toBe('会议 纪要.md')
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
  const cellEditor = (element: HTMLElement) => EditorView.findFromDOM(element.querySelector<HTMLElement>('.cm-editor')!)!
  const type = (element: HTMLElement, value: string) => {
    const nested = cellEditor(element)
    nested.dispatch({ changes: { from: 0, to: nested.state.doc.length, insert: value }, selection: { anchor: value.length } })
  }
  const key = (element: HTMLElement, name: string) => (element.querySelector<HTMLElement>('.cm-content') ?? element).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

  it('格子里输入直接写进文档，中文组合结束后才写入', () => {
    const hooks = open(doc)
    const target = cell(2, 2)
    target.focus()
    expect(target.querySelector('.cm-editor.cm-md-live')).toBeTruthy()
    expect(cellEditor(target).state.doc.toString()).toBe('**熟**')
    type(target, '**很熟**')
    expect(text()).toBe(doc.replace('**熟**', '**很熟**'))
    expect(target.contains(document.activeElement)).toBe(true)
    const content = target.querySelector<HTMLElement>('.cm-content')!
    content.dispatchEvent(new Event('compositionstart'))
    type(target, 'san')
    expect(text()).toContain('**很熟**')
    type(target, '三')
    content.dispatchEvent(new Event('compositionend'))
    expect(text()).toContain('| 三 |')
    expect(hooks.composing.mock.calls).toEqual([[true], [false]])
    content.dispatchEvent(new Event('blur'))
    expect(hooks.save).toHaveBeenCalled()
  })

  it('末格 Tab 加行并可撤销，行手柄菜单删行', () => {
    open(doc)
    cell(2, 2).focus()
    key(cell(2, 2), 'Tab')
    expect(text()).toContain('| 梨 | 2 | **熟** |\n|  |  |  |')
    expect(cell(3, 0).contains(document.activeElement)).toBe(true)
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
    expect(view.dom.querySelector('.cm-md-table-fullscreen')).toBeTruthy()
  })

  it('悬浮按钮与右键菜单可切换表格全屏，增删行列后仍保持全屏', async () => {
    open(doc)
    const tableWrap = () => view.dom.querySelector('.cm-md-table')!
    const fullscreenButton = view.dom.querySelector<HTMLButtonElement>('.cm-md-table-fullscreen')!
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(false)
    fullscreenButton.click()
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(true)
    const modalBackdrop = document.querySelector('.cm-md-table-modal-backdrop') as HTMLElement | null
    expect(modalBackdrop?.parentElement).toBe(document.body)
    expect(modalBackdrop?.querySelector('.cm-md-table-fullscreen-bar')).toBeTruthy()
    const stickyColBtn = modalBackdrop!.querySelector<HTMLButtonElement>('.cm-md-table-fullscreen-action')!
    const modalBody = modalBackdrop!.querySelector<HTMLElement>('.cm-md-table-modal-body')!
    expect(stickyColBtn.getAttribute('aria-pressed')).toBe('false')
    expect(modalBody.classList.contains('is-sticky-col')).toBe(false)
    stickyColBtn.click()
    expect(stickyColBtn.getAttribute('aria-pressed')).toBe('true')
    expect(modalBody.classList.contains('is-sticky-col')).toBe(true)

    // 全屏下新增一行会重建 TableWidget，仍应保持全屏状态。
    document.querySelector<HTMLButtonElement>('.cm-md-add.is-row')!.click()
    await Promise.resolve()
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(true)
    expect(document.querySelector('.cm-md-table-modal-backdrop')).toBeTruthy()

    // 按 Escape 退出全屏。
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(false)
    expect(document.querySelector('.cm-md-table-modal-backdrop')).toBeNull()

    // 右键菜单提供全屏选项。
    cell(1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }))
    const enterItem = [...document.querySelectorAll<HTMLButtonElement>('.cm-md-table-menu-item')].find(button => button.textContent === '全屏')
    expect(enterItem).toBeTruthy()
    enterItem!.click()
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(true)

    // 右键菜单在全屏时显示“退出全屏”。
    document.querySelector<HTMLElement>('.cm-md-table-modal-body [data-row="1"][data-column="0"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }))
    const exitItem = [...document.querySelectorAll<HTMLButtonElement>('.cm-md-table-menu-item')].find(button => button.textContent === '退出全屏')
    expect(exitItem).toBeTruthy()
    exitItem!.click()
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(false)

    // 点击半透明遮罩也可以退出全屏。
    view.dom.querySelector<HTMLButtonElement>('.cm-md-table-fullscreen')!.click()
    expect(document.querySelector('.cm-md-table-modal-backdrop')).toBeTruthy()
    document.querySelector('.cm-md-table-modal-backdrop')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(tableWrap().classList.contains('is-fullscreen')).toBe(false)
  })

  it('单元格支持 <br> 多行 Markdown 渲染、点击切换任务框、Shift+Enter 换行与列表续行', () => {
    const richDoc = [
      '| 内容 | 附件 |',
      '| --- | --- |',
      '| 1. 第一项<br>- 无序项<br>- [ ] 待办任务<br>**加粗**<br>## 小标题 | [春季方案](春季方案.md) [[原文]]<br>![图](https://example.com/a.png) |',
    ].join('\n')
    open(richDoc)

    const target = cell(1, 0)
    expect(target.querySelector('.cm-md-cell-li.is-ol .cm-md-cell-marker')?.textContent).toBe('1.')
    expect(target.querySelector('.cm-md-cell-li.is-ul .cm-md-cell-marker')?.textContent).toBe('•')
    expect(target.querySelector('.cm-md-cell-heading.is-h2')?.textContent).toBe('小标题')
    expect(target.querySelector('strong')?.textContent).toBe('加粗')

    const attachment = cell(1, 1)
    const fileLink = attachment.querySelector<HTMLAnchorElement>('.cm-md-cell-link')
    expect(fileLink?.textContent).toBe('春季方案')
    expect(fileLink?.classList.contains('ref')).toBe(true)
    expect(fileLink?.getAttribute('data-ref')).toBe('file')
    expect(fileLink?.getAttribute('data-md-href')).toBe('春季方案.md')
    expect(fileLink?.querySelector('.cm-md-ref-icon')).toBeTruthy()
    expect(attachment.querySelector('.cm-md-cell-wiki')).toBeNull()
    expect(attachment.textContent).toContain('[[原文]]')
    expect(attachment.querySelector<HTMLImageElement>('.cm-md-cell-image')?.src).toBe('https://example.com/a.png')

    // 点击任务框直接改写文档里的 [ ] -> [x]。
    const checkbox = target.querySelector<HTMLButtonElement>('.cm-md-task')!
    expect(checkbox.getAttribute('aria-checked')).toBe('false')
    checkbox.click()
    expect(text()).toContain('- [x] 待办任务')
    expect(cell(1, 0).querySelector('.cm-md-task')?.getAttribute('aria-checked')).toBe('true')

    // 聚焦单元格挂起嵌套实时预览编辑器，直接按 Enter 换行并自动续行，失焦后保存为 <br>。
    cell(1, 0).focus()
    expect(cell(1, 0).querySelector('.cm-editor.cm-md-live')).toBeTruthy()
    expect(cellEditor(cell(1, 0)).state.doc.toString()).toContain('\n- 无序项\n- [x] 待办任务')
    type(cell(1, 0), '- 第一条')
    key(cell(1, 0), 'Enter')
    expect(cell(1, 0).contains(document.activeElement)).toBe(true)
    expect(cellEditor(cell(1, 0)).state.doc.toString()).toBe('- 第一条\n- ')
    type(cell(1, 0), '- 第一条\n- 第二条')
    cell(1, 0).querySelector<HTMLElement>('.cm-content')!.dispatchEvent(new Event('blur'))
    expect(text()).toContain('| - 第一条<br>- 第二条 |')
  })

  it('单元格未聚焦时按文档引用渲染带尖括号与 id 的链接并支持直接点击打开', () => {
    const richDoc = [
      '## 详情',
      '',
      '| 场景 | 参考 |',
      '| --- | --- |',
      '| 备课 | 一堂课要两三个小时（[语文备课太让我内耗了！](<2 独立教师/流量类/2026-10-25 芝士就是力量/拆解.md> "id:01MAGRQ082YHR92Q")） |',
      '| 网页 | [外链](https://example.com/a_(1)) [邮件](mailto:a@b.com) [目录](docs/) |',
      '| 其他 | [普通] **[加粗引用](notes.md \'id:01MAGRQ2SG9WNSDG\')** [跳标题](#详情) |',
    ].join('\n')
    const hooks = open(richDoc)

    const docLink = cell(1, 1).querySelector<HTMLAnchorElement>('.cm-md-cell-link')!
    expect(docLink.textContent).toBe('语文备课太让我内耗了！')
    expect(docLink.classList.contains('ref')).toBe(true)
    expect(docLink.getAttribute('data-ref')).toBe('file')
    expect(docLink.getAttribute('data-md-href')).toBe('2 独立教师/流量类/2026-10-25 芝士就是力量/拆解.md')
    expect(docLink.getAttribute('data-md-id')).toBe('01MAGRQ082YHR92Q')
    expect(docLink.querySelector('.cm-md-ref-icon')).toBeTruthy()

    // 可编辑态单击文件引用直接打开，不进入单元格编辑。
    const openEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    docLink.dispatchEvent(openEvent)
    expect(openEvent.defaultPrevented).toBe(true)
    expect(hooks.openLink).toHaveBeenCalledWith('2 独立教师/流量类/2026-10-25 芝士就是力量/拆解.md', '01MAGRQ082YHR92Q')
    expect(cell(1, 1).querySelector('.cm-editor')).toBeNull()

    // Alt+单击传 newTab: true。
    docLink.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, altKey: true }))
    expect(hooks.openLink).toHaveBeenLastCalledWith('2 独立教师/流量类/2026-10-25 芝士就是力量/拆解.md', '01MAGRQ082YHR92Q', { newTab: true })

    // 网页链接保留完整括号 URL 与 url 图标；编辑态普通点击不拦截，Cmd/Ctrl+点击调用 openLink 并阻止重复跳转。
    const row2Links = [...cell(2, 1).querySelectorAll<HTMLAnchorElement>('.cm-md-cell-link')]
    expect(row2Links.map(item => item.getAttribute('data-ref'))).toEqual(['url', null, 'folder'])
    expect(row2Links[0].getAttribute('data-md-href')).toBe('https://example.com/a_(1)')
    expect(row2Links[0].href).toBe('https://example.com/a_(1)')
    expect(row2Links[1].href).toBe('mailto:a@b.com')
    hooks.openLink.mockClear()
    const plainWeb = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    row2Links[0].dispatchEvent(plainWeb)
    expect(plainWeb.defaultPrevented).toBe(false)
    expect(hooks.openLink).not.toHaveBeenCalled()
    const modWeb = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, metaKey: true, ctrlKey: true })
    row2Links[0].dispatchEvent(modWeb)
    expect(modWeb.defaultPrevented).toBe(true)
    expect(hooks.openLink).toHaveBeenCalledWith('https://example.com/a_(1)')
    const webClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true, ctrlKey: true })
    row2Links[0].dispatchEvent(webClick)
    expect(webClick.defaultPrevented).toBe(true)

    // 粗体内的引用与单引号 id 同样解析，普通方括号保持原样。
    expect(cell(3, 1).textContent).toContain('[普通]')
    const strongLink = cell(3, 1).querySelector<HTMLAnchorElement>('strong .cm-md-cell-link')!
    expect(strongLink.getAttribute('data-md-id')).toBe('01MAGRQ2SG9WNSDG')
    expect(strongLink.querySelector('.cm-md-ref-icon')).toBeTruthy()

    // 只读态下网页链接单击打开，文内锚点走 scrollIntoView 不调 openLink。
    view.destroy()
    const roHooks = open(richDoc, true)
    const roWeb = cell(2, 1).querySelector<HTMLAnchorElement>('.cm-md-cell-link[data-ref="url"]')!
    roWeb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(roHooks.openLink).toHaveBeenCalledWith('https://example.com/a_(1)')
    roHooks.openLink.mockClear()
    const anchor = cell(3, 1).querySelector<HTMLAnchorElement>('.cm-md-cell-link[data-md-href="#详情"]')!
    const anchorDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    anchor.dispatchEvent(anchorDown)
    expect(anchorDown.defaultPrevented).toBe(true)
    expect(roHooks.openLink).not.toHaveBeenCalled()
  })

  it('表格单元格内支持 @ 引用文件（含补编号）、/ 块命令（过滤多行块）与菜单键盘导航', async () => {
    const search = vi.fn(async () => [{ text: '@file:资料/目标.md' }] as never)
    const scope: WikiScopeValue = { profile: 'writer', root: '/work', search }
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ markdown: '[目标.md](资料/目标.md "id:01ABCDEFGH23")' }),
    }) as Response)
    vi.stubGlobal('fetch', fetchMock)
    try {
      const hooks = { save: vi.fn(), composing: vi.fn(), openLink: vi.fn() }
      view = new EditorView({
        parent: document.body,
        state: EditorState.create({
          doc: '| 标题 | 内容 |\n| --- | --- |\n| 一 | 见第五节 |',
          extensions: [
            history(), markdownSyntax(), markdownLists,
            markdownLivePreview({
              path: '/work/当前.md',
              openLink: hooks.openLink,
              wiki: { scope: () => scope },
              docs: () => ({ projectId: 'p1', owner: 'writer' }),
              table: hooks,
            }),
          ],
        }),
      })

      const target = cell(1, 1)
      target.focus()
      const editor = cellEditor(target)

      // 1. 输入 `/` 弹出适合单元格的命令，过滤掉代码块/表格/分隔线/提示框。
      editor.dispatch({ changes: { from: editor.state.doc.length, insert: ' /' }, selection: { anchor: editor.state.doc.length + 2 }, userEvent: 'input.type' })
      await vi.waitFor(() => expect(completionStatus(editor.state)).toBe('active'))
      const slashLabels = currentCompletions(editor.state).map(item => item.label)
      expect(slashLabels).toContain('引用文件')
      expect(slashLabels).toContain('无序列表')
      expect(slashLabels).toContain('今天日期')
      expect(slashLabels).not.toContain('代码块')
      expect(slashLabels).not.toContain('表格')
      expect(slashLabels).not.toContain('分隔线')
      expect(slashLabels).not.toContain('提示框')

      // 补全菜单挂在 body 上避免被表格横向滚动容器裁切。
      const tooltip = document.querySelector('.cm-tooltip.cm-mention-menu')
      expect(tooltip).toBeTruthy()
      expect(target.closest('.cm-md-table')!.contains(tooltip)).toBe(false)

      // 等待 CodeMirror 补全弹出后的 75ms 防误触保护期过去，避免方向键/Tab 落回光标移动。
      await new Promise(resolve => setTimeout(resolve, 90))

      // 方向键与 Escape 由补全菜单消费，不跳出单元格。
      expect(runScopeHandlers(editor, new KeyboardEvent('keydown', { key: 'ArrowDown' }), 'editor')).toBe(true)
      expect(target.contains(document.activeElement)).toBe(true)
      expect(runScopeHandlers(editor, new KeyboardEvent('keydown', { key: 'Escape' }), 'editor')).toBe(true)
      expect(completionStatus(editor.state)).toBeNull()
      expect(target.contains(document.activeElement)).toBe(true)

      // 2. 删除 `/` 后输入 `@` 引用文件，先写普通链接再原位补齐 id。
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: '见第五节 @' }, selection: { anchor: 6 }, userEvent: 'input.type' })
      await vi.waitFor(() => expect(currentCompletions(editor.state).map(item => item.label)).toEqual(['目标.md']))
      await new Promise(resolve => setTimeout(resolve, 90))
      // 菜单激活时 Tab 用于确认补全，不跳转到下一格。
      expect(runScopeHandlers(editor, new KeyboardEvent('keydown', { key: 'Tab' }), 'editor')).toBe(true)
      expect(target.contains(document.activeElement)).toBe(true)
      await vi.waitFor(() => expect(text()).toContain('[目标.md](资料/目标.md "id:01ABCDEFGH23")'))

      // 失焦后清理挂在 body 上的 tooltip，且单元格正确渲染出文档引用图标。
      editor.contentDOM.dispatchEvent(new Event('blur'))
      expect(document.querySelector('.cm-tooltip.cm-mention-menu')).toBeNull()
      expect(cell(1, 1).querySelector('.cm-md-cell-link.ref .cm-md-ref-icon')).toBeTruthy()
      expect(cell(1, 1).querySelector('.cm-md-cell-link')?.getAttribute('data-md-id')).toBe('01ABCDEFGH23')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('悬浮列边界可拖动调整列宽并双击恢复', () => {
    open(doc)
    cell(0, 0).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const resizer = view.dom.querySelector<HTMLElement>('.cm-md-col-resize')!
    expect(resizer.hidden).toBe(false)
    resizer.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 100 }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 180 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    const cols = view.dom.querySelectorAll('.cm-md-table colgroup col')
    expect(cols.length).toBe(3)
    expect((cols[0] as HTMLElement).style.width).toBe('128px')
    resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(view.dom.querySelector('.cm-md-table colgroup')).toBeNull()
  })
})

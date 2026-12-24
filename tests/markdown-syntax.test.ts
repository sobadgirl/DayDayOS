// @vitest-environment jsdom
import { acceptCompletion, autocompletion, startCompletion } from '@codemirror/autocomplete'
import { defaultKeymap, indentWithTab } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, runScopeHandlers, type Extension } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markdownLists } from '../src/components/markdown-lists'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { slashSource } from '../src/components/markdown-slash'
import { markdownSyntax } from '../src/components/markdown-syntax'

/*
 * 主编辑器的解析取舍：只把明确想表达结构的写法当结构。
 * 普通人随手打的 `-`、缩进、`===` 不能被渲染成标题或代码块，原文也不许被改写。
 */

let view: EditorView
afterEach(() => { view?.destroy(); document.body.innerHTML = '' })

function open(doc: string, extra: Extension = []) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, extensions: [
      markdownSyntax(), EditorView.lineWrapping,
      markdownLivePreview({ openLink: () => undefined, wiki: { scope: () => undefined }, table: { save: vi.fn(), composing: vi.fn() } }),
      extra,
    ] }),
  })
  return view
}

const text = () => view.state.doc.toString()
const count = (selector: string) => view.dom.querySelectorAll(selector).length

describe('不会误触发结构', () => {
  it('段落下单独一行 `-` 不把上一段变成标题', () => {
    const doc = '共维护 4 个账号：1 个个人 IP 主账号 + 3 个个人作品账号。\n-\n- 个人 IP 账号'
    open(doc)
    expect(count('.cm-md-h1, .cm-md-h2')).toBe(0)
    // 打出来的 `-` 仍看得见，没有被当成标题下划线收起来。
    const lines = [...view.contentDOM.querySelectorAll('.cm-line')]
    expect(lines[1].textContent).toBe('-')
    expect(text()).toBe(doc)
  })

  it('`---` 紧跟段落时是分隔线，段落保持正文', () => {
    open('一段话\n---\n下一段')
    expect(count('.cm-md-h1, .cm-md-h2')).toBe(0)
    expect(count('.cm-md-hr')).toBe(1)
    expect(view.contentDOM.textContent).toBe('一段话下一段')
  })

  it('`===` 下划线写法按原文显示', () => {
    open('标题\n===\n正文')
    expect(count('.cm-md-h1')).toBe(0)
    expect(view.contentDOM.textContent).toContain('===')
  })

  it('四个空格缩进的正文不变成代码块', () => {
    open('普通段落\n\n    这行缩进四个空格')
    expect(count('.cm-md-codeblock')).toBe(0)
    expect(view.contentDOM.textContent).toContain('这行缩进四个空格')
  })

  it('四个空格缩进的无序列表仍是列表', () => {
    open('项目\n\n    - 嵌套项')
    expect(count('.cm-md-codeblock')).toBe(0)
    expect(view.contentDOM.querySelector('.cm-md-bullet')?.textContent).toBe('•')
  })

  it('段落后按两次 Tab 只缩进，不变成代码块', () => {
    open('普通段落', [markdownLists, keymap.of([...defaultKeymap, indentWithTab])])
    view.focus()
    view.dispatch({ selection: { anchor: 0 } })
    for (let i = 0; i < 2; i++) runScopeHandlers(view, new KeyboardEvent('keydown', { key: 'Tab' }), 'editor')
    expect(text().trim()).toBe('普通段落')
    expect(text().startsWith('  ')).toBe(true)
    expect(count('.cm-md-codeblock')).toBe(0)
  })

  it('文首的 `---` 是分隔线，后文不会整段变成 front matter', () => {
    open('---\n\n# 标题\n\n---\n\n正文')
    expect(count('.cm-md-frontmatter')).toBe(0)
    expect(count('.cm-md-hr')).toBe(2)
    expect(count('.cm-md-h1')).toBe(1)
  })

  it('真正的 YAML front matter 默认渲染为属性卡片，进入编辑时露出源码，不渲染里面的分隔线', () => {
    open('---\ntitle: 项目\ntags: [a]\n---\n\n# 标题')
    expect(count('.cm-md-frontmatter-card')).toBe(1)
    expect(count('.cm-md-frontmatter-row')).toBe(2)
    expect(count('.cm-md-hr')).toBe(0)
    expect(count('.cm-md-h1')).toBe(1)

    const editBtn = view.contentDOM.querySelector('.cm-md-frontmatter-edit') as HTMLButtonElement | null
    expect(editBtn).not.toBeNull()
    editBtn!.click()
    expect(count('.cm-md-frontmatter-card')).toBe(0)
    expect(count('.cm-md-frontmatter')).toBe(4)
  })

  it('以下划线开头的程序属性（如 `_id`）不显示，只有它时整块隐藏、不渲染成分隔线', () => {
    open('---\n_id: 01ABCDEFGH23\n---\n\n# 标题')
    expect(count('.cm-md-frontmatter-card')).toBe(0)
    expect(count('.cm-md-frontmatter-wrap.is-hidden')).toBe(1)
    expect(count('.cm-md-hr')).toBe(0)
    expect(count('.cm-md-h1')).toBe(1)
    expect(view.contentDOM.textContent).not.toContain('01ABCDEFGH23')

    open('---\n_id: 01ABCDEFGH23\n状态: 进行中\n---\n\n# 标题')
    expect(count('.cm-md-frontmatter-row')).toBe(1)
    expect(view.contentDOM.textContent).not.toContain('01ABCDEFGH23')
    expect(view.state.doc.toString()).toContain('_id: 01ABCDEFGH23')
  })

  it('标准文件引用图标带明确尺寸属性，Obsidian `[[...]]` 不按链接渲染', () => {
    open('先读本页，再读 [总览.md](总览.md) 与 [[总览]]')
    const icons = view.contentDOM.querySelectorAll('.cm-md-ref-icon')
    expect(icons).toHaveLength(1)
    expect(icons[0]?.getAttribute('width')).toBe('16')
    expect(icons[0]?.getAttribute('height')).toBe('16')
    expect(view.contentDOM.textContent).toContain('[[总览]]')
  })
})

describe('明确的结构照常渲染', () => {
  it('`#` 标题', () => {
    open('## 标题')
    expect(count('.cm-md-h2')).toBe(1)
  })

  it('围栏代码块', () => {
    open('```js\ncode\n```')
    expect(count('.cm-md-codeblock-start')).toBe(1)
    expect(count('.cm-md-codeblock-end')).toBe(1)
  })

  it('无序列表、任务和删除线', () => {
    open('- 项\n- [x] 完成\n\n~~旧~~')
    expect(view.contentDOM.querySelectorAll('.cm-md-bullet')).toHaveLength(1)
    expect(view.contentDOM.querySelector('.cm-md-task')?.getAttribute('aria-checked')).toBe('true')
    expect(view.contentDOM.querySelector('.cm-md-task-done')?.textContent).toContain('完成')
  })

  it('段落正下方输入 `- ` 空列表项或任意序号有序列表时立即渲染为列表', () => {
    open('共维护 4 个账号。\n- ')
    expect(count('.cm-md-h1, .cm-md-h2')).toBe(0)
    expect(view.contentDOM.querySelector('.cm-md-bullet')?.textContent).toBe('•')
    view.destroy()

    open('共维护 4 个账号。\n2. 第二项')
    expect(view.contentDOM.querySelector('.cm-md-ordinal')?.textContent).toBe('2.')
  })

  it('段落下使用斜杠命令转成无序列表时原地转换，不强插多余空行', async () => {
    open('上一段说明\n/ul', [autocompletion({ override: [slashSource] })])
    view.focus()
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    startCompletion(view)
    await vi.waitFor(() => expect(acceptCompletion(view)).toBe(true))
    expect(text()).toBe('上一段说明\n- ')
    expect(view.contentDOM.querySelector('.cm-md-bullet')?.textContent).toBe('•')
  })

  it('列表、引用与 Callout 下一行去掉前缀后不再被懒续行吸回块内', () => {
    open('- 列表项\n普通正文\n\n> [!tip] 提示\n> 框内文字\n框外正文')
    const lines = [...view.contentDOM.querySelectorAll('.cm-line')]
    expect(lines[0].classList.contains('cm-md-li')).toBe(true)
    expect(lines[1].classList.contains('cm-md-li-more')).toBe(false)
    expect(lines[3].classList.contains('cm-md-callout')).toBe(true)
    expect(lines[4].classList.contains('cm-md-callout')).toBe(true)
    expect(lines[5].classList.contains('cm-md-callout')).toBe(false)
  })

  it('中文加粗与斜体遇到标点、括号或百分号照常生效，算式乘号保留原样', () => {
    open('这是**「核心目标」**说明，**（第一阶段）**内容，请看**注意：**后面的话，增长了**50%**以上，以及*「斜体」*说明。\n分辨率 1920*1080，比例 16*9')
    const lines = [...view.contentDOM.querySelectorAll('.cm-line')]
    expect(lines[0].textContent).toBe('这是「核心目标」说明，（第一阶段）内容，请看注意：后面的话，增长了50%以上，以及「斜体」说明。')
    expect(lines[1].textContent).toBe('分辨率 1920*1080，比例 16*9')
  })

  it('普通笔记里的 `[注1]: 说明` 与 `<div>` 不吞掉内容或加粗格式', () => {
    open('[注1]: 待确认内容\n<div>这是 **重点** 说明</div>\n下一行 **同样加粗**')
    const lines = [...view.contentDOM.querySelectorAll('.cm-line')]
    expect(lines[0].textContent).toBe('[注1]: 待确认内容')
    expect(lines[1].textContent).toBe('<div>这是 重点 说明</div>')
    expect(lines[2].textContent).toBe('下一行 同样加粗')
  })

  it('任务复选框在编辑态与可写阅读态下均可循环切换（未完成→已完成→已放弃→未完成），锁定只读时不可切换', () => {
    const toggle = () => view.contentDOM.querySelector('.cm-md-task')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))

    open('- [ ] 待办')
    toggle()
    expect(text()).toBe('- [x] 待办')
    expect(view.contentDOM.querySelector('.cm-md-task')?.getAttribute('data-state')).toBe('done')
    toggle()
    expect(text()).toBe('- [-] 待办')
    expect(view.contentDOM.querySelector('.cm-md-task')?.getAttribute('data-state')).toBe('canceled')
    expect(view.contentDOM.querySelector('.cm-md-task-canceled')?.textContent).toContain('待办')
    toggle()
    expect(text()).toBe('- [ ] 待办')
    expect(view.contentDOM.querySelector('.cm-md-task')?.getAttribute('data-state')).toBe('todo')
    view.destroy()

    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: '- [ ] 阅读态待办',
        extensions: [
          markdownSyntax(), EditorState.readOnly.of(true),
          markdownLivePreview({ openLink: () => undefined, wiki: { scope: () => undefined }, canToggleTask: () => true }),
        ],
      }),
    })
    toggle()
    expect(text()).toBe('- [x] 阅读态待办')
    toggle()
    expect(text()).toBe('- [-] 阅读态待办')
    toggle()
    expect(text()).toBe('- [ ] 阅读态待办')
    view.destroy()

    open('- [ ] 锁定待办', EditorState.readOnly.of(true))
    toggle()
    expect(text()).toBe('- [ ] 锁定待办')
  })
})

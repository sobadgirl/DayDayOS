// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { forceParsing } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { wikiParts, wikiSyntax } from '../src/components/markdown-live-wiki'
import type { WikiScopeValue } from '../src/features/wiki-links/wiki-links'

const DOC = [
  '# 开头', '',
  '[[业务梳理助手 Skill]] 和 [[笔记#小节|别名]]', '',
  '![[图.png|300]]', '',
  '`[[代码]]` 与 \\[[转义]]', '',
  '| 表 |', '| --- |', '| [[笔记\\|表内]] |', '',
  '```', '[[围栏]]', '```', '', '## 小节', '[[#小节]]',
].join('\n')

const views: EditorView[] = []
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.innerHTML = ''; vi.unstubAllGlobals() })

function open(scope?: WikiScopeValue) {
  const openFile = vi.fn()
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc: DOC, extensions: [
      markdown({ base: markdownLanguage, extensions: [wikiSyntax] }),
      markdownLivePreview({ openLink: vi.fn(), wiki: { scope: () => scope, openFile } }),
    ] }),
  })
  views.push(view)
  forceParsing(view, view.state.doc.length, 10_000) // the incremental parser may not finish in time on a busy machine
  return { view, openFile }
}
const scopeWith = (...files: string[]): WikiScopeValue => ({ profile: 'writer', root: '/vault', search: vi.fn(async () => files.map(file => ({ text: `@file:${file}` }))) })
const click = (view: EditorView, label: string) => [...view.dom.querySelectorAll('.cm-md-link[data-md-wiki]')]
  .find(link => link.textContent === label)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, metaKey: true }))

describe('实时预览双链', () => {
  it('拆出目标、标题、别名和图片宽度', () => {
    expect(wikiParts('[[a/笔记#节|别名]]')).toMatchObject({ target: 'a/笔记', heading: '节', label: '别名', image: false })
    expect(wikiParts('[[笔记#节]]')).toMatchObject({ target: '笔记', label: '笔记#节' })
    expect(wikiParts('![[图.PNG|300x200]]')).toMatchObject({ target: '图.PNG', image: true, width: 300 })
    expect(wikiParts('[[图.png]]').image).toBe(false)
  })

  it('隐藏括号只显示名称，代码和转义保持原样，文本不变', () => {
    const { view } = open()
    expect([...view.dom.querySelectorAll('.cm-md-link[data-md-wiki]')].map(link => link.textContent)).toEqual(['业务梳理助手 Skill', '别名', '#小节'])
    const shown = view.contentDOM.textContent
    expect(shown).toContain('业务梳理助手 Skill 和 别名')
    expect(shown).toContain('[[代码]]')
    expect(shown).toContain('[[转义]]')
    expect(shown).toContain('[[围栏]]')
    expect(view.dom.querySelector('td')?.textContent).toBe('表内')
    expect(view.dom.querySelector('.cm-md-embed')?.textContent).toBe('图片暂不预览图.png')
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('⌘ 点击按名称查找后打开；找不到时提示', async () => {
    const found = open(scopeWith('深/层/业务梳理助手 Skill.md', '业务梳理助手 Skill.md'))
    click(found.view, '业务梳理助手 Skill')
    await vi.waitFor(() => expect(found.openFile).toHaveBeenCalledWith('/vault/业务梳理助手 Skill.md'))
    const missing = open(scopeWith())
    click(missing.view, '别名')
    await vi.waitFor(() => expect(missing.view.dom.querySelector('[role="status"]')?.textContent).toBe('（没找到）'))
    expect(missing.openFile).not.toHaveBeenCalled()
  })

  it('查找期间文档改了就不再跳转', async () => {
    let finish!: (value: { text: string }[]) => void
    const { view, openFile } = open({ profile: 'writer', root: '/vault', search: () => new Promise(resolve => { finish = resolve }) })
    click(view, '别名')
    view.dispatch({ changes: { from: 0, insert: 'x' } })
    finish([{ text: '@file:笔记.md' }])
    await new Promise(resolve => setTimeout(resolve))
    expect(openFile).not.toHaveBeenCalled()
  })

  it('图片嵌入经文件预览接口读取并按宽度显示', async () => {
    const fetched = vi.fn(async () => new Response(JSON.stringify({ dataUrl: 'data:image/png;base64,AA==' })))
    vi.stubGlobal('fetch', fetched)
    const { view } = open(scopeWith('附件/图.png'))
    await vi.waitFor(() => expect(view.dom.querySelector('img.file-wiki-image')).not.toBeNull())
    expect(view.dom.querySelector('img.file-wiki-image')).toMatchObject({ alt: '图.png', width: 300 })
    expect(fetched).toHaveBeenCalledWith('/api/fs/read-data-url?path=%2Fvault%2F%E9%99%84%E4%BB%B6%2F%E5%9B%BE.png&profile=writer', expect.anything())
  })
})

// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BaseScopeValue } from '../src/features/bases/context'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { markdownSyntax } from '../src/components/markdown-syntax'
import type { WikiScopeValue } from '../src/features/wiki-links/wiki-links'

const DOC = [
  '# 开头', '',
  '[[业务梳理助手 Skill]] 和 [[笔记#小节|别名]] 与 [[#小节]]', '',
  '![[图.png|300]] 和 ![[任务.dbase]]', '',
  '[业务梳理助手 Skill.md](<业务梳理助手 Skill.md>) 与 [小节](#小节)', '',
  '![图.png](附件/图.png)', '',
  '![任务](<数据/我的 任务.dbase#看板>)', '',
  '![越界](../外部/任务.dbase)', '',
  '![远端](https://example.com/a.dbase)', '',
  '## 小节',
].join('\n')

const views: EditorView[] = []
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.innerHTML = ''; vi.unstubAllGlobals() })

function open(scope?: WikiScopeValue, base?: BaseScopeValue) {
  const openLink = vi.fn()
  const openFile = vi.fn()
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc: DOC, extensions: [
      markdownSyntax(),
      markdownLivePreview({ path: '/vault/当前.md', openLink, wiki: { scope: () => scope, base: () => base, openFile } }),
    ] }),
  })
  views.push(view)
  forceParsing(view, view.state.doc.length, 10_000)
  return { view, openLink, openFile }
}

const vaultScope: WikiScopeValue = { profile: 'writer', root: '/vault', search: vi.fn(async () => []) }
const baseScope: BaseScopeValue = { owner: 'writer', projectId: 'p1' }

describe('标准 Markdown 链接、图片与 .dbase 嵌入', () => {
  it('Obsidian `[[...]]` 与 `![[...]]` 保持纯文本原样，不渲染为链接或嵌入', () => {
    const { view } = open(vaultScope, baseScope)
    expect(view.dom.querySelectorAll('[data-md-wiki]')).toHaveLength(0)
    expect(view.dom.querySelectorAll('img.file-wiki-image')).toHaveLength(0)
    const shown = view.contentDOM.textContent ?? ''
    expect(shown).toContain('[[业务梳理助手 Skill]]')
    expect(shown).toContain('[[笔记#小节|别名]]')
    expect(shown).toContain('[[#小节]]')
    expect(shown).toContain('![[图.png|300]]')
    expect(shown).toContain('![[任务.dbase]]')
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('标准 Markdown 超链接与锚点可正常渲染并点击打开', () => {
    const { view, openLink } = open(vaultScope, baseScope)
    const links = [...view.dom.querySelectorAll('.cm-md-link[data-md-href]')]
    expect(links.map(link => link.textContent)).toEqual(['业务梳理助手 Skill.md', '小节'])
    links[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(openLink).toHaveBeenCalledWith('业务梳理助手 Skill.md')
  })

  it('标准 Markdown 图片按相对路径读取并显示，不再走双链名查找', async () => {
    const fetched = vi.fn(async (input: string) => {
      if (input.startsWith('/api/fs/read-data-url?')) {
        return new Response(JSON.stringify({ dataUrl: 'data:image/png;base64,AA==' }))
      }
      return new Response(JSON.stringify({ text: 'views: []\n' }))
    })
    vi.stubGlobal('fetch', fetched)
    const { view } = open(vaultScope, baseScope)
    await vi.waitFor(() => expect(view.dom.querySelector('img[alt="图.png"]')).not.toBeNull())
    expect(fetched).toHaveBeenCalledWith('/api/fs/read-data-url?path=%2Fvault%2F%E9%99%84%E4%BB%B6%2F%E5%9B%BE.png&profile=writer', expect.anything())
    expect(vaultScope.search).not.toHaveBeenCalled()
  })

  it('标准 `![名称](路径.dbase#视图名)` 嵌入本地数据库，拒绝越界与远端 URL', async () => {
    const fetched = vi.fn(async (input: string) => {
      if (input.startsWith('/api/fs/read-text?')) {
        return new Response(JSON.stringify({ text: 'views:\n  - type: table\n    name: 看板\n' }))
      }
      if (input.startsWith('/api/fs/read-data-url?')) {
        return new Response(JSON.stringify({ dataUrl: 'data:image/png;base64,AA==' }))
      }
      return new Response(JSON.stringify({ root: '/vault', files: [], truncated: false, unread: 0 }))
    })
    vi.stubGlobal('fetch', fetched)
    const { view } = open(vaultScope, baseScope)
    await vi.waitFor(() => expect(fetched).toHaveBeenCalledWith(
      '/api/fs/read-text?path=%2Fvault%2F%E6%95%B0%E6%8D%AE%2F%E6%88%91%E7%9A%84+%E4%BB%BB%E5%8A%A1.dbase&profile=writer',
      expect.anything(),
    ))
    const slots = [...view.dom.querySelectorAll('.base-embed-slot')]
    expect(slots).toHaveLength(2)
    expect(slots[1].textContent).toContain('仅支持嵌入当前工作目录内的 .dbase 文件')
    expect(view.dom.querySelector('.cm-md-image[title="https://example.com/a.dbase"]')).not.toBeNull()
  })

  it('嵌入数据库高度变化时通过 ResizeObserver 触发 CodeMirror 重新测量并在销毁时断开监听', async () => {
    const observed: Array<{ target: Element; cb: ResizeObserverCallback; observer: ResizeObserver }> = []
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(private cb: ResizeObserverCallback) {}
      observe(target: Element) { observed.push({ target, cb: this.cb, observer: this as unknown as ResizeObserver }) }
      unobserve() {}
      disconnect() { disconnect() }
    })
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.startsWith('/api/fs/read-text?')) {
        return new Response(JSON.stringify({ text: 'views:\n  - type: table\n    name: 看板\n' }))
      }
      if (input.startsWith('/api/fs/read-data-url?')) {
        return new Response(JSON.stringify({ dataUrl: 'data:image/png;base64,AA==' }))
      }
      return new Response(JSON.stringify({ root: '/vault', files: [], truncated: false, unread: 0 }))
    }))

    const { view } = open(vaultScope, baseScope)
    const measureSpy = vi.spyOn(view, 'requestMeasure')
    const record = observed.find(entry => entry.target.classList.contains('base-embed-slot'))
    expect(record).toBeDefined()

    record!.cb([{ target: record!.target, contentRect: { height: 320 } } as unknown as ResizeObserverEntry], record!.observer)
    expect(measureSpy).toHaveBeenCalled()

    const beforeDestroy = disconnect.mock.calls.length
    view.destroy()
    expect(disconnect.mock.calls.length).toBeGreaterThan(beforeDestroy)
  })
})

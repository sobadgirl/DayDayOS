// @vitest-environment jsdom
import { acceptCompletion, CompletionContext, currentCompletions } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { directoryDistance, fileMention, fileMentionSource, relinkChanges } from '../src/components/markdown-file-links'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { useLinkRepair, type Relink } from '../src/features/file-links/BrokenLink'
import { markdownFileLink, normalizeLocalDestination } from '../src/features/file-links/file-links'
import { LinkPreview } from '../src/features/file-links/LinkPreview'
import { WikiScope, type WikiScopeValue } from '../src/features/wiki-links/wiki-links'

const search = vi.fn(async () => [{ text: '@file:归档/会议 纪要.md' }, { text: '@folder:归档/' }] as never)
const scope: WikiScopeValue = { profile: 'writer', root: '/work', search }
let status = 200
const fetchMock = vi.fn(async (url: string) => url.startsWith('/api/fs/download')
  ? { ok: status === 200, status } as Response
  : { ok: true, status: 200, json: async () => ({ dataUrl: 'data:image/png;base64,AAAA' }) } as Response)

beforeEach(() => { status = 200; vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

const state = (doc: string) => EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
const complete = (doc: string) => fileMentionSource('/work/docs/当前.md', () => scope)(new CompletionContext(state(doc), doc.length, false))

describe('@ 引用文件', () => {
  it('写成相对路径链接并保留文件名后缀，中文与空格保持原样（含空格用尖括号）；图片同样按文件链接', () => {
    expect(markdownFileLink('/work/docs/当前.md', '/work/归档/会议 纪要.md')).toBe('[会议 纪要.md](<../归档/会议 纪要.md>)')
    expect(markdownFileLink('/work/a.md', '/work/img/截图.png')).toBe('[截图.png](img/截图.png)')
    expect(normalizeLocalDestination('04%20%E8%AF%BE%E7%A8%8B%E8%AE%BE%E8%AE%A1/00%20%E8%AF%BE%E7%A8%8B%E8%AE%BE%E8%AE%A1%E6%80%BB%E8%A7%88.md'))
      .toBe('<04 课程设计/00 课程设计总览.md>')
  })

  it('列出文件而不是文件夹，显示完整文件名（含后缀）', async () => {
    const result = await complete('见 @会议')
    expect(search).toHaveBeenCalledWith('@file:会议')
    expect(result!.options.map(item => [item.label, item.detail])).toEqual([['会议 纪要.md', '归档']])
  })

  it('在编辑器里打 @ 弹出列表，子目录可逐级进入后插入链接，并在项目内异步补上编号时保留后缀', async () => {
    // 与 Hermes 一致：不足两个字时只看这一层，文件和文件夹分开返回。
    const nested = vi.fn(async (word: string) => ({
      '@folder:': [{ text: '@folder:docs/' }],
      '@file:docs/': [{ text: '@file:docs/计划.md' }],
    } as Record<string, { text: string }[]>)[word] ?? [])
    const linkFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/docs/link')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ source: '/work/当前.md', target: '/work/docs/计划.md', label: '计划.md' })
        return { ok: true, status: 200, json: async () => ({ markdown: '[计划.md](docs/计划.md "id:DOCID123")' }) } as Response
      }
      return fetchMock(url)
    })
    vi.stubGlobal('fetch', linkFetch)
    const current: WikiScopeValue = { profile: 'writer', root: '/work', search: nested as never }
    const view = new EditorView({ parent: document.body, state: EditorState.create({ extensions: [
      markdown({ base: markdownLanguage }), fileMention('/work/当前.md', () => current, undefined, () => ({ projectId: 'p1', owner: 'writer' })),
      markdownLivePreview({ path: '/work/当前.md', openLink: vi.fn(), wiki: { scope: () => current } }),
    ] }) })
    view.focus()
    view.dispatch({ changes: { from: 0, insert: '@' }, selection: { anchor: 1 }, userEvent: 'input.type' })
    const labels = () => currentCompletions(view.state).map(item => item.label)
    await waitFor(() => expect(labels()).toEqual(['docs']))
    expect(document.querySelector('.cm-tooltip-autocomplete')).not.toBeNull()
    expect(document.querySelector('.cm-tooltip-autocomplete li')!.getAttribute('title')).toBe('/work/docs')
    // 官方补全在弹出后有短暂保护期，避免误选。
    await waitFor(() => expect(acceptCompletion(view)).toBe(true))
    await waitFor(() => expect(labels()).toEqual(['计划.md']))
    await waitFor(() => expect(acceptCompletion(view)).toBe(true))
    await waitFor(() => expect(view.state.doc.toString()).toBe('[计划.md](docs/计划.md "id:DOCID123") '))
    view.destroy()
  })

  it('悬停预览仅在传入编辑回调时显示“编辑”按钮', () => {
    const onEdit = vi.fn()
    const { rerender } = render(<LinkPreview scope={scope} target={{ path: '/work/docs/计划.md' }} />)
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    rerender(<LinkPreview scope={scope} target={{ path: '/work/docs/计划.md' }} onEdit={onEdit} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    rerender(<LinkPreview scope={scope} target={{ url: 'https://example.com' }} onEdit={onEdit} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    expect(onEdit).toHaveBeenCalledTimes(2)
  })

  it('项目内 @关键词 优先走 index.sqlite 快速搜索并在文档变动时取消过期请求', async () => {
    const slowSearch = vi.fn(async () => [{ text: '@file:兜底/画板.excalidraw' }] as never)
    const indexedScope: WikiScopeValue = { profile: 'writer', root: '/work', search: slowSearch }
    const docsFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/docs/search')) {
        const body = JSON.parse(String(init?.body))
        expect(body).toMatchObject({ query: '画板', content: false, fromPath: '/work/课件.md' })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            indexReady: true,
            contentSearched: false,
            items: [{ path: '课件/画板.excalidraw', name: '画板.excalidraw', kind: 'file' }],
          }),
        } as Response
      }
      return fetchMock(url)
    })
    vi.stubGlobal('fetch', docsFetch)

    const ctx = new CompletionContext(state('见 @画板'), 5, false)
    const addSpy = vi.spyOn(ctx, 'addEventListener')
    const result = await fileMentionSource(
      '/work/课件.md',
      () => indexedScope,
      () => ({ projectId: 'p1', owner: 'writer' }),
    )(ctx)

    expect(addSpy).toHaveBeenCalledWith('abort', expect.any(Function), { onDocChange: true })
    expect(docsFetch).toHaveBeenCalledWith(expect.stringContaining('/docs/search'), expect.anything())
    expect(slowSearch).not.toHaveBeenCalledWith('@file:画板')
    expect(result!.options.map(item => [item.label, item.detail])).toEqual([['画板.excalidraw', '课件']])
    expect(directoryDistance('A/B/C/D/课件.md', 'A/B/C/D/课件/画板.excalidraw')).toBe(0)
    expect(directoryDistance('A/B/C/D/课件.md', 'A/B/C/笔记.md')).toBe(1)
    expect(directoryDistance('A/B/C/D/课件.md', 'A/B/C/D/E/笔记.md')).toBe(1)
    expect(directoryDistance('A/B/C/D/课件.md', 'A/B/笔记.md')).toBe(2)
  })

  it('邮箱和代码里的 @ 不触发', async () => {
    expect(await complete('a@b')).toBeNull()
    expect(await complete('```\n@会')).toBeNull()
    const inline = '`x @会`'
    expect(await fileMentionSource('/work/docs/当前.md', () => scope)(new CompletionContext(state(inline), inline.length - 1, false))).toBeNull()
  })
})

describe('断链修复', () => {
  function Host({ onOpen, relink }: { onOpen: (path: string) => void; relink: Relink }) {
    const ref = useRef<Relink | null>(relink)
    const links = useLinkRepair('/work/docs/当前.md', onOpen, ref)
    return <><button type="button" onClick={() => void links.open!('/work/docs/会议 纪要.md')}>点链接</button>{links.panel}</>
  }
  const mount = () => {
    const onOpen = vi.fn(), relink = vi.fn(() => true)
    render(<WikiScope.Provider value={scope}><Host onOpen={onOpen} relink={relink} /></WikiScope.Provider>)
    fireEvent.click(screen.getByText('点链接'))
    return { onOpen, relink }
  }

  it('目标还在就直接打开', async () => {
    const { onOpen } = mount()
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('/work/docs/会议 纪要.md'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('目标不在时列出同名文件，确认后才改链接', async () => {
    status = 404
    const { onOpen, relink } = mount()
    fireEvent.click(await screen.findByText('打开并更新链接'))
    expect(relink).toHaveBeenCalledWith('/work/docs/会议 纪要.md', '/work/归档/会议 纪要.md')
    expect(onOpen).toHaveBeenCalledWith('/work/归档/会议 纪要.md')
  })

  it('只改指向失效目标的链接，保留锚点；显示文字与旧文件名一致时同步，自定义文字保留', () => {
    const doc = '[a](%E4%BC%9A.md#节) [b](<会.md>) [会.md](%E4%BC%9A.md#节) [会](会.md) [c](别的.md)'
    const changes = relinkChanges(state(doc), '/work/docs/当前.md', '/work/docs/会.md', '/work/归档/新 纪要.md')
    expect(state(doc).update({ changes }).state.doc.toString()).toBe(
      '[a](<../归档/新 纪要.md#节>) [b](<../归档/新 纪要.md>) [新 纪要.md](<../归档/新 纪要.md#节>) [新 纪要](<../归档/新 纪要.md>) [c](别的.md)',
    )
  })
})

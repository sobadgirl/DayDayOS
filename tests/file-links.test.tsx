// @vitest-environment jsdom
import { acceptCompletion, CompletionContext, currentCompletions } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileMention, fileMentionSource, relinkChanges } from '../src/components/markdown-file-links'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { useLinkRepair, type Relink } from '../src/features/file-links/BrokenLink'
import { markdownFileLink } from '../src/features/file-links/file-links'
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
  it('写成相对路径链接，转义空格；图片同样按文件链接', () => {
    expect(markdownFileLink('/work/docs/当前.md', '/work/归档/会议 纪要.md')).toBe('[会议 纪要](../归档/会议%20纪要.md)')
    expect(markdownFileLink('/work/a.md', '/work/img/截图.png')).toBe('[截图.png](img/截图.png)')
  })

  it('列出文件而不是文件夹', async () => {
    const result = await complete('见 @会议')
    expect(search).toHaveBeenCalledWith('@file:会议')
    expect(result!.options.map(item => [item.label, item.detail])).toEqual([['会议 纪要', '归档']])
  })

  it('在编辑器里打 @ 弹出列表，子目录可逐级进入后插入链接', async () => {
    // 与 Hermes 一致：不足两个字时只看这一层，文件和文件夹分开返回。
    const nested = vi.fn(async (word: string) => ({
      '@folder:': [{ text: '@folder:docs/' }],
      '@file:docs/': [{ text: '@file:docs/计划.md' }],
    } as Record<string, { text: string }[]>)[word] ?? [])
    const current: WikiScopeValue = { profile: 'writer', root: '/work', search: nested as never }
    const view = new EditorView({ parent: document.body, state: EditorState.create({ extensions: [
      markdown({ base: markdownLanguage }), fileMention('/work/当前.md', () => current),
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
    await waitFor(() => expect(labels()).toEqual(['计划']))
    await waitFor(() => expect(acceptCompletion(view)).toBe(true))
    expect(view.state.doc.toString()).toBe('[计划](docs/计划.md) ')
    view.destroy()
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

  it('只改指向失效目标的链接，保留锚点', () => {
    const doc = '[a](%E4%BC%9A.md#节) [b](<会.md>) [c](别的.md)'
    const changes = relinkChanges(state(doc), '/work/docs/当前.md', '/work/docs/会.md', '/work/归档/会.md')
    expect(state(doc).update({ changes }).state.doc.toString()).toBe('[a](../归档/会.md#节) [b](<../归档/会.md>) [c](别的.md)')
  })
})

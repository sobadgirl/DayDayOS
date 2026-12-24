// @vitest-environment jsdom
import { acceptCompletion, currentCompletions } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileMention } from '../src/components/markdown-file-links'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { DocSync } from '../src/features/doc-store/DocSync'
import { docsStatus, linkId, makeDocLink, resolveDuplicate, watchDocs } from '../src/features/doc-store/service'
import { EditorAssetContext } from '../src/features/editor-assets/service'
import { useLinkRepair, type Relink } from '../src/features/file-links/BrokenLink'
import { WikiScope, type WikiScopeValue } from '../src/features/wiki-links/wiki-links'

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const target = { projectId: 'p 1', owner: 'writer' }
const route = (name: string) => `/api/plugins/daydayos/projects/p%201/docs/${name}`

beforeEach(() => { vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks() })

describe('文档整理客户端', () => {
  it('归属 BOT 放在请求体里，路径只含项目编号', async () => {
    fetchMock.mockResolvedValueOnce(reply({ watching: true, last: { 待处理: 2 } }))
    expect((await watchDocs(target)).last?.待处理).toBe(2)
    expect(fetchMock.mock.calls[0][0]).toBe(route('watch'))
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({ owner: 'writer' })
  })

  it('插件太旧时给出能看懂的提示，服务端的中文原因原样显示', async () => {
    fetchMock.mockResolvedValueOnce(reply({ detail: 'Not Found' }, 404))
    await expect(docsStatus(target)).rejects.toThrow('版本较旧')
    fetchMock.mockResolvedValueOnce(reply({ detail: '分不清哪篇是原件，请指定要保留的一篇。' }, 409))
    await expect(resolveDuplicate(target, 'X1')).rejects.toThrow('分不清哪篇是原件')
    fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    await expect(docsStatus(target)).rejects.toThrow('无法连接 Hermes')
  })

  it('读出链接标题里的编号', () => {
    expect(linkId('id:01ABCDEFGH23')).toBe('01ABCDEFGH23')
    expect(linkId(' id:A-b_1234 ')).toBe('A-b_1234')
    expect(linkId('普通标题')).toBeUndefined()
    expect(linkId('id:短')).toBeUndefined()
    expect(linkId(undefined)).toBeUndefined()
  })
})

describe('@ 引用时补编号', () => {
  const search = vi.fn(async () => [{ text: '@file:资料/目标.md' }] as never)
  const scope: WikiScopeValue = { profile: 'writer', root: '/work', search }

  async function insert(docs: (() => typeof target | undefined) | undefined, makeLink: () => Promise<Response>) {
    fetchMock.mockImplementation(async () => makeLink())
    const view = new EditorView({ parent: document.body, state: EditorState.create({ extensions: [
      markdown({ base: markdownLanguage }), fileMention('/work/当前.md', () => scope, undefined, docs),
      markdownLivePreview({ path: '/work/当前.md', openLink: vi.fn(), wiki: { scope: () => scope } }),
    ] }) })
    view.focus()
    view.dispatch({ changes: { from: 0, insert: '@' }, selection: { anchor: 1 }, userEvent: 'input.type' })
    await waitFor(() => expect(currentCompletions(view.state).map(item => item.label)).toEqual(['目标.md']))
    await waitFor(() => expect(acceptCompletion(view)).toBe(true))
    return view
  }

  it('先写普通链接，编号回来后原位替换成带编号的写法', async () => {
    const view = await insert(() => target, async () => reply({ markdown: '[目标.md](资料/目标.md "id:01ABCDEFGH23")' }))
    await waitFor(() => expect(view.state.doc.toString()).toBe('[目标.md](资料/目标.md "id:01ABCDEFGH23") '))
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({ owner: 'writer', source: '/work/当前.md', target: '/work/资料/目标.md', label: '目标.md' })
    view.destroy()
  })

  it('编号回来前链接被改动过就放弃，不动用户写的内容', async () => {
    let release!: () => void
    const view = await insert(() => target, () => new Promise<Response>(resolve => { release = () => resolve(reply({ markdown: '[目标.md](资料/目标.md "id:01ABCDEFGH23")' })) }))
    view.dispatch({ changes: { from: 1, insert: '新' } })
    release()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(view.state.doc.toString()).toBe('[新目标.md](资料/目标.md) ')
    view.destroy()
  })

  it('接口失败或没有项目时保持普通链接', async () => {
    const failing = await insert(() => target, async () => reply({ detail: '失败' }, 500))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(failing.state.doc.toString()).toBe('[目标.md](资料/目标.md) ')
    failing.destroy()
    fetchMock.mockClear()
    const without = await insert(undefined, async () => reply({}))
    expect(fetchMock).not.toHaveBeenCalled()
    without.destroy()
  })
})

describe('按编号找回链接', () => {
  const scope: WikiScopeValue = { profile: 'writer', root: '/work', search: vi.fn(async () => []) }
  function Host({ id, onOpen }: { id?: string; onOpen: (path: string) => void }) {
    const ref = useRef<Relink | null>(() => true)
    const links = useLinkRepair('/work/当前.md', onOpen, ref)
    return <><button type="button" onClick={() => void links.open!('/work/旧名.md', id)}>点链接</button>{links.panel}</>
  }
  const mount = (id?: string) => render(<WikiScope.Provider value={scope}><EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p 1' }}><Host id={id} onOpen={vi.fn()} /></EditorAssetContext.Provider></WikiScope.Provider>)

  it('路径失效时先按编号找，说明是改名或移动过', async () => {
    fetchMock.mockImplementation(async url => url.startsWith('/api/fs/download') ? reply({}, 404) : reply({ documents: [{ path: '/work/新名.md', id: '01ABCDEFGH23' }] }))
    mount('01ABCDEFGH23')
    fireEvent.click(screen.getByText('点链接'))
    expect(await screen.findByText(/按链接里的编号找到了这篇文档/)).toBeTruthy()
    expect(screen.getByText('新名.md')).toBeTruthy()
    const lookup = fetchMock.mock.calls.find(call => call[0] === route('find'))!
    expect(JSON.parse(lookup[1]!.body as string)).toEqual({ owner: 'writer', id: '01ABCDEFGH23' })
  })

  it('编号找不到时退回按文件名找；没有编号的链接不请求编号接口', async () => {
    fetchMock.mockImplementation(async url => url.startsWith('/api/fs/download') ? reply({}, 404) : reply({ documents: [] }))
    mount('01ABCDEFGH23')
    fireEvent.click(screen.getByText('点链接'))
    expect(await screen.findByText(/没有找到同名文件/)).toBeTruthy()
    cleanup(); fetchMock.mockClear()
    mount()
    fireEvent.click(screen.getByText('点链接'))
    await screen.findByText(/没有找到同名文件/)
    expect(fetchMock.mock.calls.some(call => call[0] === route('find'))).toBe(false)
  })
})

describe('文档整理提示与对话框', () => {
  const duplicate = { 类型: '重复编号', id: 'DUP00001', 路径: ['/work/a.md', '/work/a 副本.md'], 原件: '/work/a.md' }
  const status = (pending: unknown[], stale = 0) => reply({ report: { 待处理: pending.length }, pending, links: { 过期: stale }, watch: { watching: false } })
  const reconcileReply = (kind: string, pending: number, running = false, revision = 0) =>
    reply({ kind, running, status: running ? 'running' : 'done', runs: 1, pending, revision })

  it('没有事项不占位置；有事项提示数量，打开后处理重复编号', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index')) return reconcileReply('index', 1)
      if (url === route('reconcile/dbase')) return reconcileReply('dbase', 1)
      if (url === route('reconcile/trash')) return reconcileReply('trash', 1)
      if (url === route('status')) return status([duplicate])
      return reply({ 处理: [{}] })
    })
    render(<DocSync target={target} roots={['/work']} />)
    expect(await screen.findByText(/发现 1 处需要你决定/)).toBeTruthy()
    fireEvent.click(screen.getByText('查看'))
    expect(await screen.findByText(/有 2 篇文档用了同一个编号/)).toBeTruthy()
    expect(screen.getByText('a.md')).toBeTruthy()
    fetchMock.mockImplementation(async url => url === route('duplicates/resolve') ? reply({ 处理: [{}] }) : status([]))
    fireEvent.click(screen.getByText('保留原件，其余重建编号并补齐子文档'))
    expect(await screen.findByText('没有需要处理的事项。')).toBeTruthy()
    const call = fetchMock.mock.calls.find(item => item[0] === route('duplicates/resolve'))!
    expect(JSON.parse(call[1]!.body as string)).toEqual({ owner: 'writer', id: 'DUP00001' })
  })

  it('分不出原件时让用户选保留哪一篇', async () => {
    fetchMock.mockImplementation(async url => url.includes('/reconcile/') ? reconcileReply('index', 1) : status([{ ...duplicate, 原件: null }]))
    render(<DocSync target={target} roots={['/work']} />)
    fireEvent.click(await screen.findByText('查看'))
    const keep = await screen.findAllByText('保留这篇，其余重建编号')
    expect(keep).toHaveLength(2)
    fetchMock.mockImplementation(async url => url === route('duplicates/resolve') ? reply({ 处理: [{}] }) : status([]))
    fireEvent.click(keep[1])
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[0] === route('duplicates/resolve') && JSON.parse(call[1]!.body as string).keep === '/work/a 副本.md')).toBe(true))
  })

  it('名称对不上的事项只说明，不替用户猜；过期链接要点按钮才更新', async () => {
    const mismatch = { 类型: '名称不一致', id: 'M1', 文档: '/work/甲.md', 文件夹: '/work/乙', 原因: '两边都变了或没有历史记录，无法判断以谁为准' }
    fetchMock.mockImplementation(async url => url.includes('/reconcile/') ? reconcileReply('index', 1) : status([mismatch], 3))
    render(<DocSync target={target} roots={['/work']} />)
    fireEvent.click(await screen.findByText('查看'))
    expect(await screen.findByText(/不会替你猜/)).toBeTruthy()
    expect(screen.getByText(/3 篇文档里有链接的路径已过期/)).toBeTruthy()
    expect(fetchMock.mock.calls.some(call => call[0] === route('links/fix'))).toBe(false)
    fetchMock.mockImplementation(async url => url === route('links/fix') ? reply({ updated: [{}] }) : status([mismatch], 0))
    fireEvent.click(screen.getByText('更新这些链接'))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[0] === route('links/fix'))).toBe(true))
  })

  it('客户端按三个独立节奏触发（index 60s / trash 5m / dbase 10m），仅运行期间轮询状态，离开项目即停', async () => {
    vi.useFakeTimers()
    const hits = () => fetchMock.mock.calls.map(call => call[0])
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index')) return reconcileReply('index', 0, true, 0)
      if (url === route('reconcile/status')) return reply({ running: false, revision: 0, pending: 0, tasks: {} })
      return reconcileReply('dbase', 0, false, 0)
    })
    const { unmount } = render(<DocSync target={target} roots={['/work']} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    // 首次进入项目时错峰顺序触发：index 运行中时不并发启动 trash/dbase。
    expect(hits().filter(u => u === route('reconcile/index'))).toHaveLength(1)
    expect(hits().filter(u => u === route('reconcile/trash'))).toHaveLength(0)
    expect(hits().filter(u => u === route('reconcile/dbase'))).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500) })
    expect(hits().filter(u => u === route('reconcile/status'))).toHaveLength(1)
    // index 完成后依次触发 trash 与 dbase。
    expect(hits().filter(u => u === route('reconcile/trash'))).toHaveLength(1)
    expect(hits().filter(u => u === route('reconcile/dbase'))).toHaveLength(1)
    // 完成后停止轮询状态。
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(hits().filter(u => u === route('reconcile/status'))).toHaveLength(1)
    // 60s 只再触发 index。
    await act(async () => { await vi.advanceTimersByTimeAsync(50_000) })
    expect(hits().filter(u => u === route('reconcile/index'))).toHaveLength(2)
    expect(hits().filter(u => u === route('reconcile/trash'))).toHaveLength(1)
    expect(hits().filter(u => u === route('reconcile/dbase'))).toHaveLength(1)
    // 5 分钟再触发 trash。
    await act(async () => { await vi.advanceTimersByTimeAsync(240_000) })
    expect(hits().filter(u => u === route('reconcile/trash'))).toHaveLength(2)
    expect(hits().filter(u => u === route('reconcile/dbase'))).toHaveLength(1)
    // 10 分钟再触发 dbase。
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000) })
    expect(hits().filter(u => u === route('reconcile/dbase'))).toHaveLength(2)
    unmount()
    const countAfterUnmount = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(600_000) })
    expect(fetchMock.mock.calls.length).toBe(countAfterUnmount)
  })

  it('对账版本号增加才让文件树重读，同一版本只重读一次', async () => {
    vi.useFakeTimers()
    let revision = 0
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index')) return reconcileReply('index', 0, false, revision)
      return reconcileReply('dbase', 0, false, revision)
    })
    const onChanged = vi.fn()
    render(<DocSync target={target} roots={['/work']} onChanged={onChanged} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(onChanged).not.toHaveBeenCalled()
    revision = 1
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(onChanged).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(onChanged).toHaveBeenCalledTimes(1)
    revision = 2
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(onChanged).toHaveBeenCalledTimes(2)
  })

  it('接口不可用时静默，不弹出提示，并停止启动级联请求', async () => {
    fetchMock.mockResolvedValue(reply({ detail: 'Not Found' }, 404))
    render(<DocSync target={target} roots={['/work']} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls[0][0]).toBe(route('reconcile/index'))
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('makeDocLink', () => {
  it('把标题交给服务端，返回 Markdown 链接文本', async () => {
    fetchMock.mockResolvedValueOnce(reply({ markdown: '[目标](目标.md "id:AAAAAA11")' }))
    expect(await makeDocLink(target, '/w/a.md', '/w/目标.md', '目标')).toBe('[目标](目标.md "id:AAAAAA11")')
  })
})

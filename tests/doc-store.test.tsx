// @vitest-environment jsdom
import { acceptCompletion, currentCompletions } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileMention } from '../src/components/markdown-file-links'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { describeRecord, recordsAbout } from '../src/features/doc-store/DocLinks'
import { DocSearchDialog } from '../src/features/doc-store/DocSearch'
import { groupRecentLabel, readRecentFiles, recordRecentFile } from '../src/features/doc-store/recentFiles'
import { DocIndexStatusBar, DocSync, DocSyncDialog } from '../src/features/doc-store/DocSync'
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

  it('空闲无事项显示单行绿灯状态；有事项提示数量，点击打开处理重复编号', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index')) return reconcileReply('index', 1)
      if (url === route('reconcile/dbase')) return reconcileReply('dbase', 1)
      if (url === route('reconcile/trash')) return reconcileReply('trash', 1)
      if (url === route('status')) return status([duplicate])
      return reply({ 处理: [{}] })
    })
    render(<DocSync target={target} roots={['/work']} />)
    const row = await screen.findByRole('button', { name: /待处理 1 项/ })
    fireEvent.click(row)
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
    fireEvent.click(await screen.findByRole('button', { name: /待处理 1 项/ }))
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
    fireEvent.click(await screen.findByRole('button', { name: /待处理 1 项/ }))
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
    // 60s 只再触发 index（结束后额外刷新一次 stats）。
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

describe('后台索引控制、历史与搜索', () => {
  const status = (pending: unknown[] = [], index?: Record<string, unknown>) =>
    reply({ report: { 待处理: pending.length }, pending, links: { 过期: 0 }, watch: { watching: false }, index })

  it('运行中单行指示器展示进度，悬停浮窗展示容量/文件数/停止与继续按钮并调用对应接口', async () => {
    vi.useFakeTimers()
    let currentState: Record<string, unknown> = { running: true, status: 'running', stage: '核对文件', done: 3, total: 10, current: '资料/a.md' }
    const statsPayload = { exists: true, files: 1200, nodes: 350, searchable: 340, refs: 820, shards: 45, tokenizer: 'cjk-bi', indexBytes: 2 * 1024 * 1024, logsBytes: 512 * 1024, totalBytes: 2.5 * 1024 * 1024 }
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index')) {
        return reply({ kind: 'index', ...currentState, pending: 0, revision: 0 })
      }
      if (url === route('reconcile/stop')) {
        currentState = { running: false, status: 'stopped' }
        return reply({ kind: 'index', ...currentState, pending: 0, revision: 0 })
      }
      if (url === route('reconcile/resume')) {
        currentState = { running: true, status: 'started', stage: '等待' }
        return reply({ kind: 'index', ...currentState, pending: 0, revision: 0 })
      }
      if (url === route('reconcile/status')) {
        return reply({
          running: Boolean(currentState.running),
          revision: 0,
          pending: 0,
          stats: statsPayload,
          tasks: { index: currentState },
        })
      }
      return reply({ kind: 'other', running: false, status: 'done', pending: 0, revision: 0 })
    })

    render(<DocSync target={target} roots={['/work']} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const row = screen.getByRole('button', { name: /索引核对文件 3\/10/ })
    expect(row).toBeTruthy()
    // 未悬停时不弹浮窗、不渲染前台遮挡条。
    expect(screen.queryByText('索引容量')).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(1_500) })
    await act(async () => {
      fireEvent.pointerEnter(row, { pointerType: 'mouse' })
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(screen.getByText('索引容量')).toBeTruthy()
    expect(screen.getByText('2.5 MB')).toBeTruthy()
    expect(screen.getByText(/1,200 个（350 篇文档）/)).toBeTruthy()
    expect(screen.getByText('340 个')).toBeTruthy()
    expect(screen.queryByText(/cjk-bi/)).toBeNull()
    expect(screen.getByText('820 条')).toBeTruthy()
    expect(screen.getByText('45 个')).toBeTruthy()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '停止核对' })) })
    expect(fetchMock.mock.calls.some(call => call[0] === route('reconcile/stop'))).toBe(true)
    expect(screen.getByRole('button', { name: /索引已停止/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: '继续' })).toBeTruthy()

    // stopped 状态下 60s 定时周期不重复触发 reconcile/index。
    const indexCallsBefore = fetchMock.mock.calls.filter(call => call[0] === route('reconcile/index')).length
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(fetchMock.mock.calls.filter(call => call[0] === route('reconcile/index'))).toHaveLength(indexCallsBefore)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '继续' })) })
    expect(fetchMock.mock.calls.some(call => call[0] === route('reconcile/resume'))).toBe(true)
    expect(screen.getByRole('button', { name: /索引等待/ })).toBeTruthy()
  })

  it('文档整理对话框展示 reconcile/history 运行记录和自动改动，并在重新检查时触发 reconcile/index', async () => {
    const historyPayload = {
      runs: [
        { id: 12, task: 'files', source: 'manual', outcome: 'done', started_at: 1_700_000_000_000, finished_at: 1_700_000_001_500, took_ms: 1500, added: 2, modified: 1, removed: 0, automatic: 1, error: null, times: 3 },
      ],
      changes: [
        { id: 1, run_id: 12, at: 1_700_000_001_000, action: '补编号', path: '资料/方案.md', note: '01ABCDEFGH23' },
        { id: 2, run_id: 12, at: 1_700_000_001_200, action: '同名跟随', path: '资料/新名.md', note: '资料/旧名.md' },
      ],
      events: [],
    }
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index')) return reply({ kind: 'index', running: false, status: 'idle', pending: 0, revision: 0 })
      if (url === route('reconcile/trash') || url === route('reconcile/dbase')) return reply({ kind: 'other', running: false, status: 'done', pending: 0, revision: 0 })
      if (url === route('status')) return status([], { running: false, status: 'idle', checkedAt: 1_700_000_001_500 })
      if (url === route('reconcile/history')) return reply(historyPayload)
      return reply({})
    })

    const onOpenFile = vi.fn()
    render(<DocSync target={target} roots={['/work']} openRequest={1} onOpenFile={onOpenFile} />)
    expect(await screen.findByText('后台文件索引')).toBeTruthy()
    expect(await screen.findByText(/手动 · 1.5s · 新增 2、变更 1、自动 1 ×3 · 完成/)).toBeTruthy()
    expect(screen.getByText('资料/方案.md')).toBeTruthy()
    expect(screen.getByText(/同名跟随/)).toBeTruthy()

    const indexCallsBefore = fetchMock.mock.calls.filter(call => call[0] === route('reconcile/index')).length
    fireEvent.click(screen.getByRole('button', { name: '重新检查' }))
    await waitFor(() => expect(fetchMock.mock.calls.filter(call => call[0] === route('reconcile/index')).length).toBeGreaterThan(indexCallsBefore))

    fireEvent.click(screen.getByRole('button', { name: '资料/方案.md' }))
    expect(onOpenFile).toHaveBeenCalledWith('/work/资料/方案.md')
  })

  it('旧插件无 reconcile/history 时回退到 journal', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('reconcile/index') || url === route('reconcile/trash') || url === route('reconcile/dbase')) {
        return reply({ kind: 'index', running: false, status: 'idle', pending: 0, revision: 0 })
      }
      if (url === route('status')) return status([])
      if (url === route('reconcile/history')) return reply({ detail: 'Not Found' }, 404)
      if (url === route('journal')) return reply({ records: [{ 时间: 1_700_000_000_000, 操作: '改名', 从: '/work/a.md', 到: '/work/b.md' }] })
      return reply({})
    })

    render(<DocSync target={target} roots={['/work']} openRequest={1} />)
    expect(await screen.findByText(/最近的自动改动（1）/)).toBeTruthy()
    expect(screen.getByText(/改名：a\.md → b\.md/)).toBeTruthy()
  })

  it('DocSearchDialog 分组显示文件与正文匹配，提示单字和未建立索引，点击打开完整路径', async () => {
    vi.useFakeTimers()
    const onOpenFile = vi.fn()
    const onClose = vi.fn()
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string }
      if (body.query === '方') {
        return reply({ items: [{ path: '方案.md', name: '方案.md', kind: 'doc' }], contentSearched: false, indexReady: false })
      }
      return reply({
        items: [
          { path: '正文命中.md', name: '正文命中.md', kind: 'content', snippet: '这里提到了方案细节', line: 12 },
          { path: '资料/方案.md', name: '方案.md', kind: 'doc' },
        ],
        contentSearched: true,
        indexReady: true,
      })
    })

    render(<DocSearchDialog target={target} root="/work/" onOpenFile={onOpenFile} onClose={onClose} />)
    const input = screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' })
    expect(input.getAttribute('type')).toBe('text')

    fireEvent.change(input, { target: { value: '方' } })
    // 正在搜索期间清空下方旧列表，只展示「正在搜索…」。
    expect(screen.getByText('正在搜索…')).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(220) })
    expect(screen.getByText('再输入 1 个字可同时搜正文。')).toBeTruthy()
    expect(screen.getByText('索引还未建立，可在「索引」面板开始核对。')).toBeTruthy()

    fireEvent.change(input, { target: { value: '方案' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(220) })
    // 综合模式下合并为单一「综合结果」分组，严格保持后端 rank 顺序，不拆成「文件 / 正文匹配」。
    const textGroup = screen.getByRole('region', { name: '综合结果' })
    expect(screen.queryByRole('region', { name: '文件' })).toBeNull()
    expect(screen.queryByRole('region', { name: '正文匹配' })).toBeNull()
    const hitButtons = within(textGroup).getAllByRole('button')
    expect(hitButtons[0].textContent).toContain('正文命中.md')
    expect(hitButtons[1].textContent).toContain('资料/方案.md')
    const snippetEl = textGroup.querySelector('.doc-search-snippet')
    expect(snippetEl?.textContent).toBe('这里提到了方案细节')
    expect(snippetEl?.querySelector('mark.doc-search-mark')?.textContent).toBe('方案')
    expect(textGroup.querySelectorAll('.doc-search-source-badge.is-text').length).toBe(2)

    fireEvent.click(screen.getByRole('button', { name: /方案\.md.*资料\/方案\.md/ }))
    expect(onOpenFile).toHaveBeenCalledWith('/work/资料/方案.md', { newTab: true })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('DocSearchDialog 使用扁平类型胶囊（无下拉），点击胶囊向搜索接口传 category 并显示计数', async () => {
    const onOpenFile = vi.fn()
    const onClose = vi.fn()
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string; category?: string }
      if (body.category === 'image') {
        return reply({
          items: [{ path: '图/封面.png', name: '封面.png', kind: 'file', category: 'image', size: 2048 }],
          contentSearched: false,
          indexReady: true,
          typeCounts: { all: 5, md: 3, image: 2 },
        })
      }
      if (body.category === 'md') {
        return reply({
          items: [{ path: '笔记.md', name: '笔记.md', kind: 'doc', category: 'md' }],
          contentSearched: false,
          indexReady: true,
          typeCounts: { all: 5, md: 3, image: 2 },
        })
      }
      return reply({
        items: [{ path: '笔记.md', name: '笔记.md', kind: 'doc', category: 'md' }],
        contentSearched: false,
        indexReady: true,
        typeCounts: { all: 5, md: 3, image: 2 },
      })
    })

    render(
      <DocSearchDialog target={target} root="/work" stats={{ exists: true, typeCounts: { all: 5, md: 3, image: 2 } }} onOpenFile={onOpenFile} onClose={onClose} />,
    )
    const pillsGroup = screen.getByRole('group', { name: '文件类型筛选' })
    expect(screen.queryByRole('button', { name: /^所有类型/ })).toBeNull()
    expect(within(pillsGroup).getByRole('combobox', { name: '检索类型' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^其他/ })).toBeNull()

    const imagePill = screen.getByRole('button', { name: /图片\s*2/ })
    fireEvent.click(imagePill)
    await waitFor(() => expect(imagePill.getAttribute('aria-pressed')).toBe('true'))
    await waitFor(() => expect(screen.getByRole('button', { name: /封面\.png/ })).toBeTruthy())
    expect(fetchMock.mock.calls.some(call => JSON.parse(String(call[1]?.body ?? '{}')).category === 'image')).toBe(true)

    // 高亮胶囊右上角出现取消选中的叉叉，点叉恢复显示全部类型。
    const clearImageBtn = screen.getByRole('button', { name: '取消筛选图片' })
    fireEvent.click(clearImageBtn)
    await waitFor(() => expect(imagePill.getAttribute('aria-pressed')).toBe('false'))
    expect(screen.queryByRole('button', { name: '取消筛选图片' })).toBeNull()
    await waitFor(() => expect(fetchMock.mock.calls.at(-1) && JSON.parse(String(fetchMock.mock.calls.at(-1)![1]?.body ?? '{}')).category).toBeUndefined())

    const mdPill = screen.getByRole('button', { name: /MD 文档\s*3/ })
    fireEvent.click(mdPill)
    await waitFor(() => expect(fetchMock.mock.calls.some(call => JSON.parse(String(call[1]?.body ?? '{}')).category === 'md')).toBe(true))
  })

  it('DocSearchDialog 空搜索时按时间分组展示最近打开文件，悬停触发预览并缓存', async () => {
    const projectKey = 'proj-recent-1'
    localStorage.removeItem(`daydayos.recentFiles.${projectKey}`)
    const now = new Date('2026-12-25T12:00:00Z').getTime()
    const yesterday = new Date('2026-12-24T12:00:00Z').getTime()
    const lastWeek = new Date('2026-12-20T12:00:00Z').getTime()
    const lastMonth = new Date('2026-12-05T12:00:00Z').getTime()
    const older = new Date('2026-10-01T12:00:00Z').getTime()
    expect(groupRecentLabel(now, now)).toBe('今天')
    expect(groupRecentLabel(yesterday, now)).toBe('昨天')
    expect(groupRecentLabel(lastWeek, now)).toBe('上周')
    expect(groupRecentLabel(lastMonth, now)).toBe('过去 30 天')
    expect(groupRecentLabel(older, now)).toBe('更早')

    recordRecentFile(projectKey, '旧笔记.md', '/work')
    localStorage.setItem(`daydayos.recentFiles.${projectKey}`, JSON.stringify([
      { path: '/work/今天.md', name: '今天.md', openedAt: Date.now() },
      { path: '/work/昨天.md', name: '昨天.md', openedAt: Date.now() - 24 * 60 * 60 * 1000 },
    ]))
    expect(readRecentFiles(projectKey)).toHaveLength(2)

    fetchMock.mockResolvedValue(reply({ items: [], contentSearched: false, indexReady: true, typeCounts: { all: 2, md: 2 } }))
    const readPreview = vi.fn(async (filePath: string) => ({
      text: filePath.endsWith('今天.md')
        ? '---\n_id: 01ABC123\n---\n\n今天的正文内容'
        : '昨天的正文内容',
    }))

    render(
      <DocSearchDialog
        target={target}
        root="/work"
        projectKey={projectKey}
        onOpenFile={vi.fn()}
        onClose={vi.fn()}
        readPreview={readPreview}
      />,
    )

    expect(screen.getByRole('region', { name: '今天' })).toBeTruthy()
    expect(screen.getByRole('region', { name: '昨天' })).toBeTruthy()
    expect(await screen.findByText('今天的正文内容')).toBeTruthy()
    expect(screen.queryByText(/_id: 01ABC123/)).toBeNull()

    const yesterdayBtn = screen.getByRole('button', { name: /昨天\.md/ })
    fireEvent.mouseEnter(yesterdayBtn)
    expect(await screen.findByText('昨天的正文内容')).toBeTruthy()

    // 悬停回今天.md 应命中内存缓存，不重复调用 readPreview。
    const callsAfterYesterday = readPreview.mock.calls.length
    fireEvent.mouseEnter(screen.getByRole('button', { name: /今天\.md/ }))
    expect(await screen.findByText('今天的正文内容')).toBeTruthy()
    expect(readPreview).toHaveBeenCalledTimes(callsAfterYesterday)
    localStorage.removeItem(`daydayos.recentFiles.${projectKey}`)
  })

  it('DocSearchDialog 普通点击、Shift+点击、Alt+点击均以新标签打开并关闭弹窗', async () => {
    fetchMock.mockResolvedValue(reply({
      items: [{ path: '资料/手册.md', name: '手册.md', kind: 'doc', category: 'md' }],
      contentSearched: false,
      indexReady: true,
    }))
    const scenarios: { name: string; init?: MouseEventInit }[] = [
      { name: 'plain' },
      { name: 'shift', init: { shiftKey: true } },
      { name: 'alt', init: { altKey: true } },
    ]
    for (const scenario of scenarios) {
      const onOpenFile = vi.fn()
      const onClose = vi.fn()
      render(<DocSearchDialog target={target} root="/work" onOpenFile={onOpenFile} onClose={onClose} />)
      const btn = await screen.findByRole('button', { name: /手册\.md/ })
      fireEvent.click(btn, scenario.init)
      expect(onOpenFile).toHaveBeenCalledWith('/work/资料/手册.md', { newTab: true })
      expect(onClose).toHaveBeenCalledTimes(1)
      cleanup()
    }
  })

  it('DocLinks 的 describeRecord 与 recordsAbout 同时兼容绝对路径和 logs.sqlite 相对路径', () => {
    const legacy = { 时间: 1, 操作: '改名', 从: '/work/a.md', 到: '/work/b.md' }
    const stamped = { 时间: 2, 操作: '补编号', 路径: '资料/a.md', 备注: '01ABCDEFGH23' }
    const renamed = { 时间: 3, 操作: '同名跟随', 路径: '资料/新.md', 备注: '资料/旧.md' }
    const removed = { 时间: 4, 操作: '消失', 路径: '旧目录/', 备注: '文件夹，原有 3 个文件' }
    const other = { 时间: 5, 操作: '补编号', 路径: 'a.md', 备注: '01OTHER' }

    expect(describeRecord(legacy, '/work')).toBe('改名：a.md → b.md')
    expect(describeRecord(stamped, '/work')).toBe('补编号：资料/a.md')
    expect(describeRecord(renamed, '/work')).toBe('同名跟随：资料/新.md → 资料/旧.md')
    expect(describeRecord(removed, '/work')).toBe('消失：旧目录/')

    const all = [legacy, stamped, renamed, removed, other]
    expect(recordsAbout(all, '/work/a.md', '/work')).toEqual([legacy, other])
    expect(recordsAbout(all, '/work/资料/a.md', '/work')).toEqual([stamped])
    expect(recordsAbout(all, '资料/a.md', '/work')).toEqual([stamped])
    expect(recordsAbout(all, '资料/a.md')).toEqual([stamped])
    expect(recordsAbout(all, '/work/旧目录', '/work')).toEqual([removed])
  })

  it('DocSearchDialog 综合模式通过 RRF 融合文本与语义结果并去重叠加双源徽标，视频预览带 #t=', async () => {
    vi.useFakeTimers()
    const onOpenFile = vi.fn()
    const onClose = vi.fn()
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string; semantic?: boolean }
      if (!body.semantic) {
        return reply({
          items: [
            { path: '精确命中.md', name: '精确命中.md', kind: 'doc', category: 'md', score: 120 },
            { path: '文档/报告.pdf', name: '报告.pdf', kind: 'content', category: 'pdf', score: 100 },
          ],
          contentSearched: true,
          indexReady: true,
        })
      }
      return reply({
        items: [],
        contentSearched: false,
        indexReady: true,
        semantic: {
          status: 'ready',
          model: 'test-model',
          items: [
            { path: '视频/发布会.mp4', name: '发布会.mp4', kind: 'video', score: 0.784, loc: '30-60s', startSec: 30, endSec: 60, snippet: '展示产品演示片段' },
            { path: '文档/报告.pdf', name: '报告.pdf', kind: 'pdf', score: 0.642, loc: 'p3', page: 3, snippet: '关键数据图表' },
          ],
        },
      })
    })

    render(<DocSearchDialog target={target} root="/work" onOpenFile={onOpenFile} onClose={onClose} />)
    const input = screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' })
    fireEvent.change(input, { target: { value: '产品演示' } })

    // 180ms 后先返回精确匹配，语义请求尚未触发。
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    expect(screen.getByRole('region', { name: '综合结果' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: /语义匹配/ })).toBeNull()

    // 320ms 后返回语义匹配并融入同一个「综合结果」列表，无分栏；同时命中文本与语义的「报告.pdf」去重并靠 RRF 排第一。
    await act(async () => { await vi.advanceTimersByTimeAsync(160) })
    const mergedGroup = screen.getByRole('region', { name: '综合结果' })
    expect(screen.queryByRole('region', { name: /语义匹配/ })).toBeNull()
    const buttons = within(mergedGroup).getAllByRole('button')
    expect(buttons).toHaveLength(3)
    expect(buttons[0].textContent).toContain('报告.pdf')
    expect(buttons[0].querySelector('.doc-search-source-badge.is-text')).toBeTruthy()
    expect(buttons[0].querySelector('.doc-search-source-badge.is-semantic')).toBeTruthy()
    expect(within(buttons[0]).getByText('0.64')).toBeTruthy()
    expect(within(buttons[0]).getByText('第 3 页')).toBeTruthy()

    const videoHit = within(mergedGroup).getByRole('button', { name: /发布会\.mp4/ })
    expect(within(videoHit).getByText('0.78')).toBeTruthy()
    expect(within(videoHit).getByText('00:30–01:00')).toBeTruthy()
    fireEvent.mouseEnter(videoHit)
    const videoEl = document.querySelector('video')
    expect(videoEl?.getAttribute('src')).toContain('#t=30')

    fireEvent.click(videoHit)
    expect(onOpenFile).toHaveBeenCalledWith('/work/视频/发布会.mp4', { newTab: true })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('DocSearchDialog 处理语义索引 empty/warming/unavailable 状态与视频空结果提示', async () => {
    vi.useFakeTimers()
    let mode: 'empty' | 'warming' | 'unavailable' = 'empty'
    let semanticCalls = 0
    fetchMock.mockImplementation(async (url, init) => {
      if (url === route('vector/start')) {
        return reply({ kind: 'index', running: true, status: 'started' })
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as { semantic?: boolean }
      if (!body.semantic) {
        return reply({ items: [], contentSearched: false, indexReady: true, typeCounts: { video: 2 } })
      }
      semanticCalls += 1
      if (mode === 'empty') {
        return reply({ items: [], contentSearched: false, indexReady: true, semantic: { status: 'empty', items: [] } })
      }
      if (mode === 'warming') {
        if (semanticCalls === 1) {
          return reply({ items: [], contentSearched: false, indexReady: true, semantic: { status: 'warming', items: [] } })
        }
        return reply({
          items: [],
          contentSearched: false,
          indexReady: true,
          semantic: { status: 'ready', items: [{ path: '视频/a.mp4', name: 'a.mp4', kind: 'video', score: 0.71, loc: '0-10s', startSec: 0, endSec: 10 }] },
        })
      }
      return reply({ items: [], contentSearched: false, indexReady: true, semantic: { status: 'unavailable', reason: '未安装向量依赖', items: [] } })
    })

    const { unmount } = render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /视频/ }))
    fireEvent.change(screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' }), { target: { value: '开场镜头' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(360) })
    expect(screen.getByText('文件名未匹配；建立语义索引后可搜索画面与声音内容。')).toBeTruthy()
    expect(screen.getByText('尚未建立语义索引')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始建立语义索引' })) })
    expect(fetchMock.mock.calls.some(call => call[0] === route('vector/start'))).toBe(true)
    unmount()

    mode = 'warming'
    semanticCalls = 0
    const warmed = render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' }), { target: { value: '开场镜头' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(360) })
    expect(screen.getByText('语义模型预热中，稍后自动补充结果…')).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(2_600) })
    expect(within(screen.getByRole('region', { name: '综合结果' })).getByRole('button', { name: /a\.mp4/ })).toBeTruthy()
    warmed.unmount()

    mode = 'unavailable'
    render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' }), { target: { value: '开场镜头' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(360) })
    expect(screen.getByText('未安装向量依赖')).toBeTruthy()
  })

  it('DocIndexStatusBar HoverCard 与 DocSyncDialog 展示语义索引统计并调用 start/stop/retry-failed 接口', async () => {
    vi.useFakeTimers()
    const onVectorState = vi.fn()
    fetchMock.mockImplementation(async url => {
      if (url === route('vector/start')) return reply({ kind: 'index', running: true, status: 'started', stats: { available: true, exists: true, chunks: 120, vectorsBytes: 2048, failedChunks: 2 } })
      if (url === route('vector/stop')) return reply({ kind: 'index', running: false, status: 'stopped' })
      if (url === route('vector/retry-failed')) return reply({ kind: 'index', running: true, status: 'running' })
      if (url === route('status')) return status([])
      if (url === route('reconcile/history')) return reply({ runs: [], changes: [], events: [] })
      if (url === route('vector/status')) return reply({ task: { running: true, status: 'running', done: 4, total: 10 }, stats: { available: true, exists: true, chunks: 120, vectorsBytes: 4096, failedChunks: 0 } })
      return reply({})
    })

    const bar = render(
      <DocIndexStatusBar
        target={target}
        pending={0}
        indexState={{ running: false, status: 'done' }}
        stats={{ exists: true, files: 10, totalBytes: 1024 }}
        vectorState={{ running: false, status: 'idle' }}
        vectorStats={{ available: true, exists: true, chunks: 120, doneFiles: 8, totalFiles: 10, vectorsBytes: 2048, failedChunks: 2 }}
        onIndexState={vi.fn()}
        onVectorState={onVectorState}
        onOpenDetails={vi.fn()}
      />,
    )
    const row = screen.getByRole('button', { name: /索引就绪/ })
    await act(async () => {
      fireEvent.pointerEnter(row, { pointerType: 'mouse' })
      await vi.advanceTimersByTimeAsync(200)
    })
    const cardSection = screen.getByRole('region', { name: '语义索引' })
    expect(within(cardSection).getByText('120 片')).toBeTruthy()
    expect(within(cardSection).getByText('2.0 KB')).toBeTruthy()
    expect(within(cardSection).getByText('2 个')).toBeTruthy()
    await act(async () => { fireEvent.click(within(cardSection).getByRole('button', { name: '开始' })) })
    expect(fetchMock.mock.calls.some(call => call[0] === route('vector/start'))).toBe(true)
    await act(async () => { fireEvent.click(within(cardSection).getByRole('button', { name: '重试失败' })) })
    expect(fetchMock.mock.calls.some(call => call[0] === route('vector/retry-failed'))).toBe(true)
    bar.unmount()

    render(
      <DocSyncDialog
        target={target}
        root="/work"
        indexState={{ running: false, status: 'done' }}
        vectorState={{ running: true, status: 'running', done: 4, total: 10, stage: '嵌入' }}
        vectorStats={{ available: true, exists: true, chunks: 120, vectorsBytes: 4096, failedChunks: 0 }}
        onIndexState={vi.fn()}
        onVectorState={onVectorState}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    )
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const dialogSection = screen.getByRole('region', { name: '语义索引' })
    expect(within(dialogSection).getByText('4.0 KB')).toBeTruthy()
    await act(async () => { fireEvent.click(within(dialogSection).getByRole('button', { name: '停止' })) })
    expect(fetchMock.mock.calls.some(call => call[0] === route('vector/stop'))).toBe(true)
  })

  it('双任务黄灯规则：仅文件索引与语义索引均就绪且无待处理时显示绿灯，向量容量片段不拆分换行', async () => {
    vi.useFakeTimers()
    const stats = {
      exists: true,
      files: 10,
      indexBytes: 4 * 1024 * 1024,
      logsBytes: 512 * 1024,
      vectorsBytes: 8.6 * 1024 * 1024,
      totalBytes: 13.1 * 1024 * 1024,
    }
    const { rerender } = render(
      <DocIndexStatusBar
        target={target}
        pending={0}
        indexState={{ running: false, status: 'done' }}
        stats={stats}
        vectorState={{ running: true, status: 'running', done: 20, total: 6889 }}
        vectorStats={{ available: true, exists: true, chunks: 20, vectorsBytes: 8.6 * 1024 * 1024 }}
        onIndexState={vi.fn()}
        onOpenDetails={vi.fn()}
      />,
    )
    const activeBtn = screen.getByRole('button', { name: /语义检索建立中 20\/6889/ })
    const activeDot = activeBtn.querySelector('.doc-index-dot')!
    expect(activeDot.classList.contains('is-ok')).toBe(false)
    expect(activeDot.classList.contains('is-warn')).toBe(true)
    expect(activeDot.classList.contains('is-active')).toBe(true)

    await act(async () => {
      fireEvent.pointerEnter(activeBtn, { pointerType: 'mouse' })
      await vi.advanceTimersByTimeAsync(200)
    })
    const vectorPart = screen.getByText('向量库 8.6 MB')
    expect(vectorPart.classList.contains('doc-index-nowrap')).toBe(true)

    rerender(
      <DocIndexStatusBar
        target={target}
        pending={0}
        indexState={{ running: false, status: 'done' }}
        stats={stats}
        vectorState={{ running: false, status: 'stopped', done: 20, total: 6889 }}
        onIndexState={vi.fn()}
        onOpenDetails={vi.fn()}
      />,
    )
    const stoppedBtn = screen.getByRole('button', { name: /语义索引已停止/ })
    const stoppedDot = stoppedBtn.querySelector('.doc-index-dot')!
    expect(stoppedDot.classList.contains('is-ok')).toBe(false)
    expect(stoppedDot.classList.contains('is-warn')).toBe(true)

    rerender(
      <DocIndexStatusBar
        target={target}
        pending={0}
        indexState={{ running: false, status: 'idle' }}
        stats={stats}
        vectorState={{ running: false, status: 'done' }}
        onIndexState={vi.fn()}
        onOpenDetails={vi.fn()}
      />,
    )
    const okBtn = screen.getByRole('button', { name: /索引就绪/ })
    const okDot = okBtn.querySelector('.doc-index-dot')!
    expect(okDot.classList.contains('is-ok')).toBe(true)
  })

  it('两个齿轮入口打开 DocSettingsDialog，支持读取、保存本机/项目默认及恢复项目默认', async () => {
    const baseSettings = (hasLocalIndex = false, hasLocalVector = false) => ({
      effective: {
        index: {
          autoRun: true,
          autoStamp: true,
          ftsTypes: ['md', 'txt'],
          maxDocMB: 20,
          excludeDirs: ['node_modules'],
          extraStampExcludes: ['README.md'],
        },
        vector: {
          autoRun: false,
          types: ['md', 'pdf', 'video'],
          typeOrder: ['text', 'image', 'pdf', 'audio', 'video'],
          sortWithin: 'mtime_desc',
          maxVideoMinutes: 10,
          videoOverLimit: 'skip',
          maxVideoMB: 500,
          videoWindowSec: 30,
          maxAudioMinutes: 30,
          audioOverLimit: 'truncate',
          maxAudioMB: null,
          maxPdfPages: null,
          minImagePx: 128,
          excludeDirs: ['tmp'],
        },
      },
      projectDefaults: { index: {}, vector: {} },
      localOverrides: { index: hasLocalIndex ? { excludeDirs: ['归档'] } : {}, vector: hasLocalVector ? { autoRun: true } : {} },
      hasLocalOverride: { index: hasLocalIndex, vector: hasLocalVector },
      builtinExcludes: {
        dirs: ['node_modules', 'venv', '__pycache__'],
        files: ['package-lock.json', 'thumbs.db'],
        suffixes: ['.pyc', '.tmp'],
        stampStems: ['readme', 'agents'],
        sensitiveParts: ['.ssh'],
        sensitiveNames: ['credentials.json'],
        sensitiveSuffixes: ['.pem'],
      },
    })

    const saveCalls: { section: string; target: string; patch: Record<string, unknown> }[] = []
    let current = baseSettings(false, false)
    fetchMock.mockImplementation(async (url, init) => {
      if (url === route('settings/get')) return reply(current)
      if (url === route('settings/save')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { section: string; target: string; patch: Record<string, unknown> }
        saveCalls.push({ section: body.section, target: body.target, patch: body.patch })
        current = baseSettings(body.section === 'index' && body.target === 'local', body.section === 'vector' && body.target === 'local')
        return reply(current)
      }
      if (url === route('settings/reset')) {
        current = baseSettings(false, false)
        return reply(current)
      }
      if (url === route('status')) return status([])
      if (url === route('reconcile/history')) return reply({ runs: [], changes: [], events: [] })
      if (url === route('vector/status')) return reply({ task: { running: false, status: 'idle' }, stats: { available: true, exists: true, chunks: 1 } })
      return reply({})
    })

    const { unmount } = render(
      <DocIndexStatusBar
        target={target}
        pending={0}
        indexState={{ running: false, status: 'done' }}
        stats={{ exists: true, files: 10, totalBytes: 1024 }}
        vectorState={{ running: false, status: 'done' }}
        vectorStats={{ available: true, exists: true, chunks: 10, vectorsBytes: 2048 }}
        onIndexState={vi.fn()}
        onOpenDetails={vi.fn()}
      />,
    )

    const barBtn = screen.getByRole('button', { name: /索引就绪/ })
    fireEvent.pointerEnter(barBtn, { pointerType: 'mouse' })
    const idxGear = await screen.findByRole('button', { name: '文件索引设置' })
    fireEvent.click(idxGear)

    const idxDialog = await screen.findByRole('dialog', { name: '文件索引设置' })
    expect(await within(idxDialog).findByText('当前生效：项目默认（.daydayos/config.yaml）')).toBeTruthy()
    expect(within(idxDialog).queryByRole('button', { name: '恢复项目默认' })).toBeNull()

    expect(within(idxDialog).queryByLabelText('单文档大小上限（MB）')).toBeNull()
    expect(within(idxDialog).getByText('查看 DayDayOS 内置默认排除清单（自动生效）')).toBeTruthy()
    fireEvent.change(within(idxDialog).getByLabelText('额外排除目录'), { target: { value: '归档' } })
    fireEvent.click(within(idxDialog).getByRole('button', { name: '保存（仅本机）' }))
    await waitFor(() => expect(saveCalls).toHaveLength(1))
    expect(saveCalls[0]).toMatchObject({ section: 'index', target: 'local', patch: { excludeDirs: ['归档'] } })

    fireEvent.pointerEnter(barBtn, { pointerType: 'mouse' })
    const vecGear = await screen.findByRole('button', { name: '语义索引设置' })
    fireEvent.click(vecGear)

    const vecDialog = await screen.findByRole('dialog', { name: '语义索引设置' })
    expect(await within(vecDialog).findByText('当前生效：项目默认（.daydayos/config.yaml）')).toBeTruthy()
    fireEvent.click(within(vecDialog).getByRole('button', { name: '视频优先' }))
    fireEvent.click(within(vecDialog).getByLabelText('小文件优先'))
    fireEvent.change(within(vecDialog).getByLabelText('时长上限（分钟）', { selector: '#doc-vec-video-min' }), { target: { value: '' } })
    fireEvent.click(within(vecDialog).getByRole('button', { name: '设为项目默认' }))
    await waitFor(() => expect(saveCalls).toHaveLength(2))
    expect(saveCalls[1]).toMatchObject({
      section: 'vector',
      target: 'project',
      patch: {
        typeOrder: ['video', 'audio', 'image', 'text', 'pdf'],
        sortWithin: 'size_asc',
        maxVideoMinutes: null,
      },
    })
    unmount()

    // DocSyncDialog 内也提供两个齿轮入口，且有本机覆盖时可恢复项目默认。
    current = baseSettings(true, false)
    render(
      <DocSyncDialog
        target={target}
        root="/work"
        indexState={{ running: false, status: 'done' }}
        vectorState={{ running: false, status: 'done' }}
        vectorStats={{ available: true, exists: true, chunks: 10, vectorsBytes: 2048 }}
        onIndexState={vi.fn()}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: '文件索引设置' }))
    const dialogFromSync = await screen.findByRole('dialog', { name: '文件索引设置' })
    expect(await within(dialogFromSync).findByText('当前生效：本机个性化（~/.daydayos）')).toBeTruthy()
    fireEvent.click(within(dialogFromSync).getByRole('button', { name: '恢复项目默认' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[0] === route('settings/reset'))).toBe(true))
    expect(await within(dialogFromSync).findByText('当前生效：项目默认（.daydayos/config.yaml）')).toBeTruthy()
  })

  it('DocSearchDialog 高亮文本/语义命中、长文居中定位、安全处理正则字符并展示检索来源徽标', async () => {
    vi.useFakeTimers()
    const scrollCalls: ScrollIntoViewOptions[] = []
    const origScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (options?: ScrollIntoViewOptions | boolean) {
      if (options && typeof options === 'object') scrollCalls.push(options)
    }
    try {
      const longPrefix = `${'普通背景说明。'.repeat(700)}\n`
      const textBody = `${longPrefix}这里详细讨论了 C++ (v2) 架构方案与内存安全。`
      const semanticBody = `${longPrefix}本段介绍端侧模型量化推理与本地向量存储设计，提升离线召回质量。`

      fetchMock.mockImplementation(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string; semantic?: boolean }
        if (!body.semantic) {
          return reply({
            items: [
              { path: '笔记/C++ (v2) 指南.md', name: 'C++ (v2) 指南.md', kind: 'content', category: 'md', snippet: '讨论了 C++ (v2) 架构方案' },
            ],
            contentSearched: true,
            indexReady: true,
            typeCountsScope: 'match',
            typeCounts: { md: 1 },
          })
        }
        return reply({
          items: [],
          contentSearched: false,
          indexReady: true,
          semantic: {
            status: 'ready',
            items: [
              {
                path: '笔记/向量设计.md',
                name: '向量设计.md',
                kind: 'text',
                score: 0.82,
                snippet: '端侧模型量化推理与本地向量存储设计',
              },
            ],
          },
        })
      })

      const readPreview = vi.fn(async (filePath: string) => ({
        text: filePath.endsWith('向量设计.md') ? semanticBody : textBody,
      }))

      render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} readPreview={readPreview} />)
      const input = screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' })
      fireEvent.change(input, { target: { value: 'C++ (v2)' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(360) })

      // 左侧标题、摘要与右侧预览均安全高亮正则特殊字符，且标明「文本检索」。
      const contentGroup = screen.getByRole('region', { name: '综合结果' })
      expect(contentGroup.querySelector('.doc-search-source-badge.is-text')?.textContent).toBe('文本检索')
      const cppHit = within(contentGroup).getByRole('button', { name: /C\+\+/ })
      const hitTitle = cppHit.querySelector('.doc-search-hit-title')
      expect(hitTitle?.querySelector('mark.doc-search-mark')?.textContent).toBe('C++ (v2)')
      const hitSnippet = cppHit.querySelector('.doc-search-snippet')
      expect(hitSnippet?.querySelector('mark.doc-search-mark')?.textContent).toBe('C++ (v2)')

      fireEvent.mouseEnter(cppHit)
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      const previewPre = document.querySelector('.doc-search-preview-text')
      expect(previewPre?.querySelector('mark.doc-search-mark')?.textContent).toBe('C++ (v2)')
      expect(screen.getByText('已定位到匹配位置附近，打开文件查看全部内容。')).toBeTruthy()
      expect(scrollCalls.length).toBeGreaterThan(0)

      // 悬停语义命中：标明「语义检索」，即便查询词未字面出现也高亮匹配片段并自动滚动。
      expect(contentGroup.querySelector('.doc-search-source-badge.is-semantic')?.textContent).toBe('语义检索')
      scrollCalls.length = 0
      fireEvent.mouseEnter(within(contentGroup).getByRole('button', { name: /向量设计\.md/ }))
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      const semanticMark = document.querySelector('.doc-search-preview-text mark.doc-search-semantic-hit')
      expect(semanticMark?.textContent).toContain('端侧模型量化推理与本地向量存储设计')
      expect(scrollCalls.length).toBeGreaterThan(0)
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('DocSearchDialog 检索类型下拉框在综合/文本搜索/语义搜索间切换并隔离请求', async () => {
    vi.useFakeTimers()
    const calls: { query?: string; semantic?: boolean }[] = []
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string; semantic?: boolean }
      calls.push(body)
      if (!body.semantic) {
        return reply({
          items: body.query ? [{ path: '文档/文本命中.md', name: '文本命中.md', kind: 'doc', category: 'md' }] : [],
          contentSearched: Boolean(body.query),
          indexReady: true,
          typeCountsScope: body.query ? 'match' : 'all',
          typeCounts: body.query ? { md: 1 } : { md: 1 },
        })
      }
      return reply({
        items: [],
        contentSearched: false,
        indexReady: true,
        semantic: {
          status: 'ready',
          items: [
            { path: '视频/语义片段.mp4', name: '语义片段.mp4', kind: 'video', score: 0.79, startSec: 12, endSec: 30, snippet: '讲解增长飞轮' },
          ],
        },
      })
    })

    render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} />)
    const modeSelect = screen.getByRole('combobox', { name: '检索类型' }) as HTMLSelectElement
    expect(modeSelect.value).toBe('all')

    // 切换为「文本搜索」后输入关键词，不触发语义请求。
    fireEvent.change(modeSelect, { target: { value: 'text' } })
    const input = screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' })
    calls.length = 0
    fireEvent.change(input, { target: { value: '增长飞轮' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(calls.some(call => call.semantic === true)).toBe(false)
    expect(screen.getByRole('region', { name: '文本检索' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: /语义匹配/ })).toBeNull()

    // 切换为「语义搜索」后仅发语义请求，不展示文本匹配分组。
    calls.length = 0
    fireEvent.change(modeSelect, { target: { value: 'semantic' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(calls.some(call => call.semantic === false && call.query === '增长飞轮')).toBe(false)
    expect(calls.some(call => call.semantic === true && call.query === '增长飞轮')).toBe(true)
    expect(screen.queryByRole('region', { name: '文本检索' })).toBeNull()
    const videoGroup = screen.getByRole('region', { name: '语义检索' })
    expect(videoGroup.querySelector('.doc-search-source-badge.is-semantic')?.textContent).toBe('语义检索')
    expect(screen.getByRole('button', { name: /视频\s*1/ })).toBeTruthy()
    // 悬停视频语义命中时右侧预览同时显示来源徽标与时间段。
    fireEvent.mouseEnter(within(videoGroup).getByRole('button', { name: /语义片段\.mp4/ }))
    const previewAside = screen.getByLabelText('文件预览')
    expect(within(previewAside).getByText('语义检索')).toBeTruthy()
    expect(within(previewAside).getByText('00:12–00:30')).toBeTruthy()
  })

  it('DocSearchDialog 触底滚动或点加载更多自动分页追加并去重', async () => {
    const requestedOffsets: number[] = []
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { offset?: number }
      const off = body.offset ?? 0
      requestedOffsets.push(off)
      if (off === 0) {
        return reply({
          items: [
            { path: '笔记/第1篇.md', name: '第1篇.md', kind: 'doc', category: 'md' },
            { path: '笔记/第2篇.md', name: '第2篇.md', kind: 'doc', category: 'md' },
          ],
          contentSearched: false,
          indexReady: true,
          hasMore: true,
          offset: 0,
        })
      }
      return reply({
        items: [
          { path: '笔记/第2篇.md', name: '第2篇.md', kind: 'doc', category: 'md' },
          { path: '笔记/第3篇.md', name: '第3篇.md', kind: 'doc', category: 'md' },
        ],
        contentSearched: false,
        indexReady: true,
        hasMore: false,
        offset: 2,
      })
    })

    const { container } = render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} />)
    await screen.findByRole('button', { name: /第1篇\.md/ })
    expect(screen.getByRole('button', { name: '加载更多' })).toBeTruthy()

    const resultsCol = container.querySelector('.doc-search-results-col') as HTMLDivElement
    Object.defineProperty(resultsCol, 'scrollHeight', { value: 600, configurable: true })
    Object.defineProperty(resultsCol, 'clientHeight', { value: 400, configurable: true })
    Object.defineProperty(resultsCol, 'scrollTop', { value: 180, configurable: true })
    fireEvent.scroll(resultsCol)

    await screen.findByRole('button', { name: /第3篇\.md/ })
    expect(requestedOffsets).toEqual([0, 2])
    expect(screen.getAllByRole('button', { name: /第2篇\.md/ })).toHaveLength(1)
    expect(screen.getByText('已显示全部结果')).toBeTruthy()
  })

  it('DocSearchDialog 语义模式按 40 条分页请求并在触底时续拉下一页去重', async () => {
    vi.useFakeTimers()
    const semCalls: { offset?: number; limit?: number }[] = []
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { offset?: number; limit?: number; semantic?: boolean }
      if (body.semantic) semCalls.push({ offset: body.offset, limit: body.limit })
      const off = body.offset ?? 0
      if (off === 0) {
        return reply({
          items: [],
          contentSearched: false,
          indexReady: true,
          semantic: {
            status: 'ready',
            hasMore: true,
            offset: 0,
            items: [
              { path: '笔记/语义1.md', name: '语义1.md', kind: 'text', score: 0.85, snippet: '第一页' },
            ],
          },
        })
      }
      return reply({
        items: [],
        contentSearched: false,
        indexReady: true,
        semantic: {
          status: 'ready',
          hasMore: false,
          offset: 1,
          items: [
            { path: '笔记/语义1.md', name: '语义1.md', kind: 'text', score: 0.85, snippet: '重复项' },
            { path: '笔记/语义2.md', name: '语义2.md', kind: 'text', score: 0.72, snippet: '第二页' },
          ],
        },
      })
    })

    render(<DocSearchDialog target={target} root="/work" onOpenFile={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('combobox', { name: '检索类型' }), { target: { value: 'semantic' } })
    fireEvent.change(screen.getByRole('textbox', { name: '搜文件名，满两个字同时搜正文' }), { target: { value: '向量分页' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(360) })
    expect(screen.getByRole('button', { name: /语义1\.md/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /MD 文档\s*1\+/ })).toBeTruthy()
    expect(semCalls[0]).toEqual({ offset: undefined, limit: 40 })

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '加载更多' })) })
    expect(screen.getByRole('button', { name: /语义2\.md/ })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /语义1\.md/ })).toHaveLength(1)
    expect(semCalls[1]).toEqual({ offset: 1, limit: 40 })
    expect(screen.getByText('已显示全部结果')).toBeTruthy()
  })
})

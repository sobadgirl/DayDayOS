// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResidentTabEditors } from '../src/components/ResidentTabEditors'
import BaseView from '../src/features/bases/BaseView'
import { BaseScope } from '../src/features/bases/context'
import { resetDbaseQueryCache } from '../src/features/bases/data/query'
import { resetVaultCache, useVault } from '../src/features/bases/data/useVault'
import { scanVault, type Scan } from '../src/features/bases/data/vault'

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const DB_TEXT = `_id: 01TESTCACHE00001
schema:
  version: 1
  properties: []
views:
  - type: table
    name: 全部
    id: vt1
    order: [file.name]
`

const REF_DB_TEXT = `_id: 01TESTREFDB00001
schema:
  version: 1
  properties: []
  sources:
    - '[子库](子库.dbase "id:01SUBDB000000001")'
    - 任务
views:
  - type: table
    name: 全部
    id: vt1
    order: [file.name]
`

afterEach(() => {
  cleanup()
  resetVaultCache()
  resetDbaseQueryCache()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('scanVault knownSignature 协议', () => {
  it('传入 knownSignature 时写入请求体并接受 unchanged 响应', async () => {
    const fetchMock = vi.fn(async () => reply({ unchanged: true, signature: 'sig-1', root: '/proj' }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await scanVault('p1', 'default', '/proj/a.dbase', undefined, 'sig-1')
    expect(result).toEqual({ unchanged: true, signature: 'sig-1', root: '/proj' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      owner: 'default',
      path: '/proj/a.dbase',
      knownSignature: 'sig-1',
    })
  })
})

describe('useVault 缓存、单飞与 active 门控', () => {
  const scope = { projectId: 'p1', owner: 'default' }
  const makeScan = (sig: string, name = '甲.md'): Scan => ({
    root: '/proj',
    files: [{ path: name, size: 1, ctime: 1, mtime: 1, frontmatter: null }],
    truncated: false,
    unread: 0,
    signature: sig,
  })

  it('StrictMode 双挂载与多订阅共享同一在途请求且卸载一方不会中止', async () => {
    let resolveScan!: (value: Response) => void
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      expect(init?.signal?.aborted).toBe(false)
      return new Promise<Response>(resolve => { resolveScan = resolve })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result, unmount } = renderHook(() => useVault(scope, '/proj/a.dbase', true), { wrapper: StrictMode })
    const second = renderHook(() => useVault(scope, '/proj/a.dbase', true))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    unmount()
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false)

    await act(async () => { resolveScan(reply(makeScan('sig-a'))) })
    await waitFor(() => expect(second.result.current.vault?.paths).toEqual(['甲.md']))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    second.unmount()
  })

  it('active=false 不发起初始请求与 focus 刷新，但保留已有缓存；lastLoadedAt=0 时 focus 不重复请求', async () => {
    vi.useFakeTimers()
    let resolveFirst!: (value: Response) => void
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(resolve => { resolveFirst = resolve }))
    vi.stubGlobal('fetch', fetchMock)

    // active=false 时不发请求。
    const inactive = renderHook(({ active }) => useVault(scope, '/proj/b.dbase', active), { initialProps: { active: false } })
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(fetchMock).toHaveBeenCalledTimes(0)
    expect(inactive.result.current.loading).toBe(false)

    // 切到 active=true 发起首轮请求；在 lastLoadedAt=0 且仍在途时 focus 不重复触发。
    inactive.rerender({ active: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 完成首轮请求。
    await act(async () => { resolveFirst(reply(makeScan('sig-1'))) })
    const firstVault = inactive.result.current.vault
    expect(firstVault?.paths).toEqual(['甲.md'])

    // 切回 active=false：仍返回缓存 vault，且 focus 不刷新。
    inactive.rerender({ active: false })
    expect(inactive.result.current.vault).toBe(firstVault)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(35_000)
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 切回 active=true（已超过 30s）：带 knownSignature 校验，unchanged 保持原 vault 引用。
    fetchMock.mockImplementationOnce(async () => reply({ unchanged: true, signature: 'sig-1', root: '/proj' }))
    inactive.rerender({ active: true })
    await act(async () => { await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).knownSignature).toBe('sig-1')
    expect(inactive.result.current.vault).toBe(firstVault)

    // 显式 refresh() 不携带 knownSignature。
    fetchMock.mockImplementationOnce(async () => reply(makeScan('sig-2', '乙.md')))
    await act(async () => {
      inactive.result.current.refresh()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).knownSignature).toBeUndefined()
    expect(inactive.result.current.vault?.paths).toEqual(['乙.md'])
    inactive.unmount()
  })
})

describe('ResidentTabEditors 懒挂载与 BaseView active 门控', () => {
  it('恢复多标签时仅挂载和读取当前激活标签；切换后旧标签保持常驻且关闭后释放', async () => {
    const readFile = vi.fn(async (path: string) => ({
      path,
      text: path.endsWith('.dbase') ? DB_TEXT : `# ${path}`,
      binary: false,
      truncated: false,
    }))
    const writeFile = vi.fn(async () => undefined)
    const tabIo = { identity: 1, readFile, writeFile }

    const { container, rerender } = render(
      <ResidentTabEditors
        paths={['/proj/a.md', '/proj/b.dbase', '/proj/c.dbase']}
        activePath="/proj/a.md"
        emptyMessage="空"
        agentSignal=""
        onOpenLink={vi.fn()}
        onDirtyPathsChange={vi.fn()}
        tabIo={tabIo}
      />,
    )

    await waitFor(() => expect(readFile).toHaveBeenCalledTimes(1))
    expect(readFile).toHaveBeenCalledWith('/proj/a.md')
    expect(container.querySelector('[data-tab-path="/proj/a.md"]')).not.toBeNull()
    expect(container.querySelector('[data-tab-path="/proj/b.dbase"]')).toBeNull()
    expect(container.querySelector('[data-tab-path="/proj/c.dbase"]')).toBeNull()

    // 切换到 b.dbase：仅加载 b.dbase，a.md 保持常驻隐藏，c.dbase 仍未挂载。
    rerender(
      <ResidentTabEditors
        paths={['/proj/a.md', '/proj/b.dbase', '/proj/c.dbase']}
        activePath="/proj/b.dbase"
        emptyMessage="空"
        agentSignal=""
        onOpenLink={vi.fn()}
        onDirtyPathsChange={vi.fn()}
        tabIo={tabIo}
      />,
    )
    await waitFor(() => expect(readFile).toHaveBeenCalledTimes(2))
    expect(readFile).toHaveBeenLastCalledWith('/proj/b.dbase')
    expect(container.querySelector<HTMLElement>('[data-tab-path="/proj/a.md"]')?.hidden).toBe(true)
    expect(container.querySelector<HTMLElement>('[data-tab-path="/proj/b.dbase"]')?.hidden).toBe(false)
    expect(container.querySelector('[data-tab-path="/proj/c.dbase"]')).toBeNull()

    // 关闭 b.dbase：立即释放 DOM。
    rerender(
      <ResidentTabEditors
        paths={['/proj/a.md', '/proj/c.dbase']}
        activePath="/proj/a.md"
        emptyMessage="空"
        agentSignal=""
        onOpenLink={vi.fn()}
        onDirtyPathsChange={vi.fn()}
        tabIo={tabIo}
      />,
    )
    expect(container.querySelector('[data-tab-path="/proj/b.dbase"]')).toBeNull()
    expect(container.querySelector<HTMLElement>('[data-tab-path="/proj/a.md"]')?.hidden).toBe(false)
    expect(readFile).toHaveBeenCalledTimes(2)
  })

  it('BaseView 在 active=false 时零请求，切换 active false->true 不重复执行 ensure 和模板列表', async () => {
    const counts = { scan: 0, ensure: 0, templates: 0, order: 0, children: 0, readText: 0 }
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = String(input)
      if (url.endsWith('/scan')) {
        counts.scan++
        return reply({
          root: '/proj',
          folders: ['任务'],
          files: [
            { path: '任务/甲.md', size: 1, ctime: 1, mtime: 1, frontmatter: null },
            { path: '子库.dbase', size: 1, ctime: 1, mtime: 1, id: '01SUBDB000000001' },
          ],
          truncated: false,
          unread: 0,
          signature: 'sig-ref',
        })
      }
      if (url.endsWith('/dbase/query')) {
        return reply({ rows: [{ id: null, path: '任务/甲.md', folder: '任务', name: '甲.md', ext: 'md', mtime: 1, size: 1, tags: [], properties: {}, computed: {}, relations: {} }], total: 1, offset: 0, limit: 100, hasMore: false, nextOffset: null, groups: [], aggregates: { count: 1, fields: {} }, fieldErrors: [], signature: 'sig-ref', mode: 'sqlite-derived' })
      }
      if (url.endsWith('/docs/dbase/ensure')) {
        counts.ensure++
        return reply({ configDir: '/proj/.ref_dbase_config', configRel: '.ref_dbase_config', id: '01TESTREFDB00001', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      }
      if (url.endsWith('/docs/dbase/templates')) {
        counts.templates++
        return reply({ configDir: '/proj/.ref_dbase_config', templates: [] })
      }
      if (url.endsWith('/docs/view-order')) {
        counts.order++
        return reply({ groups: [], ids: {} })
      }
      if (url.endsWith('/docs/children')) {
        counts.children++
        return reply({ children: [], order: [] })
      }
      if (url.startsWith('/api/fs/read-text')) {
        counts.readText++
        return reply({ text: DB_TEXT })
      }
      return reply({})
    }))

    const { rerender } = render(
      <BaseScope.Provider value={{ projectId: 'p1', owner: 'default' }}>
        <BaseView text={REF_DB_TEXT} path="/proj/ref.dbase" onChange={vi.fn()} active={false} />
      </BaseScope.Provider>,
    )
    await act(async () => { await Promise.resolve() })
    expect(counts).toEqual({ scan: 0, ensure: 0, templates: 0, order: 0, children: 0, readText: 0 })

    rerender(
      <BaseScope.Provider value={{ projectId: 'p1', owner: 'default' }}>
        <BaseView text={REF_DB_TEXT} path="/proj/ref.dbase" onChange={vi.fn()} active />
      </BaseScope.Provider>,
    )
    await screen.findByRole('button', { name: '甲' })
    await waitFor(() => expect(counts.templates).toBe(1))
    expect(counts.scan).toBe(1)
    expect(counts.ensure).toBe(1)
    expect(counts.order).toBe(1)
    expect(counts.children).toBe(1)
    expect(counts.readText).toBe(1)

    // 来回切换 active：ensure 和 templates 不重复调用。
    rerender(
      <BaseScope.Provider value={{ projectId: 'p1', owner: 'default' }}>
        <BaseView text={REF_DB_TEXT} path="/proj/ref.dbase" onChange={vi.fn()} active={false} />
      </BaseScope.Provider>,
    )
    rerender(
      <BaseScope.Provider value={{ projectId: 'p1', owner: 'default' }}>
        <BaseView text={REF_DB_TEXT} path="/proj/ref.dbase" onChange={vi.fn()} active />
      </BaseScope.Provider>,
    )
    await act(async () => { await Promise.resolve() })
    expect(counts.ensure).toBe(1)
    expect(counts.templates).toBe(1)
  })
})

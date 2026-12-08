import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'

function setup(handler: (params: Record<string, unknown>) => unknown = () => ({ scope: 'live', sessions: [] })) {
  const request = vi.fn(async (_method: string, params: Record<string, unknown>) => handler(params))
  return { api: new HermesDomainApi({ request } as unknown as HermesLiteGateway), request }
}
afterEach(() => vi.unstubAllGlobals())

describe('bounded native session pages', () => {
  it('reads one 100-row page of a large native archive, deduplicates pins and advances by native limit', async () => {
    const { api } = setup()
    const fetcher = vi.fn(async (url: string) => {
      const query = new URL(url, 'http://localhost').searchParams
      expect(Object.fromEntries(query)).toMatchObject({ profile: 'large-bot', limit: '100', offset: '0', archived: 'exclude', exclude_sources: 'cron' })
      return Response.json({ sessions: [...Array.from({ length: 100 }, (_, i) => ({ id: `s-${i}` })), { id: 'pin', pinned: 1 }, { id: 'pin', pinned: 1 }], total: 11884 })
    })
    vi.stubGlobal('fetch', fetcher)
    const page = await api.listSessionPage('large-bot')
    expect(fetcher).toHaveBeenCalledOnce()
    expect(page).toMatchObject({ total: 11884, nextOffset: 100 })
    expect(page.sessions).toHaveLength(101)
    expect(page.sessions.filter(session => session.id === 'pin')).toHaveLength(1)
  })

  it('uses the requested offset and ends at a known total even with backfilled pins', async () => {
    const { api } = setup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(new URL(url, 'http://localhost').searchParams.get('offset')).toBe('100')
      return Response.json({ sessions: [{ id: 'last' }, { id: 'pin', pinned: 1 }], total: 101 })
    }))
    expect(await api.listSessionPage('dev', 100)).toMatchObject({ total: 101, nextOffset: undefined })
  })

  it('excludes cron on the server before paging and counting so a burst of runs cannot starve ordinary chats', async () => {
    const { api } = setup(() => ({ scope: 'live', sessions: [{ id: 'cron-0', source: 'cron', running: true }] }))
    const stored = [
      ...Array.from({ length: 350 }, (_, i) => ({ id: `cron-${i}`, source: 'cron' })),
      ...Array.from({ length: 101 }, (_, i) => ({ id: `chat-${i}`, source: 'desktop' }))
    ]
    const offsets: number[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const query = new URL(url, 'http://localhost').searchParams
      expect(query.get('exclude_sources')).toBe('cron')
      const rows = stored.filter(row => row.source !== query.get('exclude_sources'))
      const offset = Number(query.get('offset')); offsets.push(offset)
      return Response.json({ sessions: rows.slice(offset, offset + Number(query.get('limit'))), total: rows.length })
    }))
    const first = await api.listSessionPage('dev')
    expect(first.sessions).toHaveLength(100)
    expect(first).toMatchObject({ total: 101, nextOffset: 100 })
    const last = await api.listSessionPage('dev', first.nextOffset)
    expect(last.sessions.map(row => row.id)).toEqual(['chat-100'])
    expect(last).toMatchObject({ total: 101, nextOffset: undefined })
    expect(offsets).toEqual([0, 100])
    expect(first.sessions.some(row => row.source === 'cron')).toBe(false)
  })

  it('keeps the original RPC capacity boundary when all 200 returned rows are cron runs', async () => {
    const { api, request } = setup(params => params.scope === 'stored'
      ? { sessions: Array.from({ length: 200 }, (_, i) => ({ id: `run-${i}`, source: 'cron' })) }
      : { scope: 'live', sessions: [] })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    const page = await api.listSessionPage('dev')
    expect(page.sessions).toEqual([])
    expect(page.total).toBeUndefined()
    expect(page.nextOffset).toBeUndefined()
    expect(page.notice).toContain('最多提供 200 条')
    expect(request.mock.calls[0][1]).toEqual({ profile: 'dev', limit: 200, include_hidden: false, scope: 'stored' })
  })

  it('filters fallback RPC by the exact cron source, without treating titles, IDs or automation as aliases', async () => {
    const { api } = setup(params => params.scope === 'stored' ? { sessions: [
      { id: 'scheduled-run', source: 'cron' },
      { id: 'cron-looking-id', title: 'cron scheduled task', source: 'desktop' },
      { id: 'custom-source', source: 'automation' },
      { id: 'messaging', source: 'telegram' },
      { id: 'no-source' }
    ] } : { scope: 'live', sessions: [] })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 405 })))
    const page = await api.listSessionPage('dev')
    expect(page.sessions.map(row => row.id)).toEqual(['cron-looking-id', 'custom-source', 'messaging', 'no-source'])
    expect(page.total).toBe(4)
    expect(page.notice).toBeUndefined()
  })

  it('shows the legacy capacity boundary without discarding its useful first page or claiming a total', async () => {
    const { api, request } = setup(params => params.scope === 'stored'
      ? { sessions: Array.from({ length: 200 }, (_, i) => ({ session_id: String(i), running: true })) }
      : { scope: 'live', sessions: [] })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    const page = await api.listSessionPage('dev')
    expect(page.sessions).toHaveLength(200)
    expect(page.sessions[0].running).toBeUndefined()
    expect(page.total).toBeUndefined()
    expect(page.nextOffset).toBeUndefined()
    expect(page.notice).toContain('最多提供 200 条')
    expect(request.mock.calls[0][1]).toMatchObject({ scope: 'stored', limit: 200 })
  })

  it.each([401, 403, 500])('keeps HTTP %i failures visible instead of returning an empty compatibility page', async status => {
    const { api, request } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ detail: '真实读取失败' }, { status })))
    await expect(api.listSessionPage('dev')).rejects.toThrow('真实读取失败')
    expect(request).not.toHaveBeenCalled()
  })

  it('does not replay the legacy first page at a later offset', async () => {
    const { api, request } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 405 })))
    await expect(api.listSessionPage('dev', 100)).rejects.toThrow('不支持继续分页')
    expect(request).not.toHaveBeenCalled()
  })

  it('passes cancellation to native HTTP and ignores a late live-state enrichment after abort', async () => {
    let complete!: (value: unknown) => void
    const request = vi.fn(() => new Promise(resolve => { complete = resolve }))
    const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    const controller = new AbortController()
    const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
      expect(options.signal).toBe(controller.signal)
      return Response.json({ sessions: [{ id: 'one' }], total: 1 })
    })
    vi.stubGlobal('fetch', fetcher)
    const task = api.listSessionPage('dev', 0, controller.signal)
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    controller.abort()
    complete({ scope: 'live', sessions: [] })
    await expect(task).rejects.toMatchObject({ name: 'AbortError' })
  })
})

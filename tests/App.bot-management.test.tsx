// @vitest-environment jsdom
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

// Only the transport/boot inventory is replaced. App, URL guard, BOT tabs,
// management components, and their profile-scoped HTTP adapters are real.
const backend = vi.hoisted(() => {
  const events = new Set<(event: unknown) => void>()
  const states = new Set<(state: string) => void>()
  return {
    currentUser: vi.fn(),
    http: vi.fn(),
    api: {
      listBots: vi.fn(), listSessionPage: vi.fn(), listProjects: vi.fn(), listGroups: vi.fn(),
      getSessionSummary: vi.fn(), getProjectForCwd: vi.fn(), getWorkspacePath: vi.fn(), listBoards: vi.fn(), loadProjectMembers: vi.fn(),
      resumeSession: vi.fn(), createSession: vi.fn(), submit: vi.fn(),
    },
    gateway: {
      connect: vi.fn(async () => { for (const listener of states) listener('open') }),
      onEvent: vi.fn((listener: (event: unknown) => void) => { events.add(listener); return () => events.delete(listener) }),
      onState: vi.fn((listener: (state: string) => void) => { states.add(listener); return () => states.delete(listener) }),
      close: vi.fn(), request: vi.fn(),
    },
  }
})
vi.mock('../src/services/gateway/client', () => ({
  gatewayConfigFromEnv: () => ({}), HermesLiteGateway: class { constructor() { return backend.gateway } },
}))
vi.mock('../src/services/gateway/domain-api', () => ({
  HermesDomainApi: class { constructor() { return backend.api } },
}))
vi.mock('../src/services/auth', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/services/auth')>()),
  currentHermesUser: backend.currentUser,
  listAuthProviders: vi.fn(async () => []),
  logoutHermes: vi.fn(async () => undefined), passwordLogin: vi.fn(async () => undefined),
}))
vi.mock('../src/services/plugin-health', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/services/plugin-health')>()),
  checkPluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })),
}))
import { App } from '../src/app/App'

const bots = [
  { id: 'default', name: '开发 BOT', group: '产品部', subtitle: '', description: '', emoji: 'D', accent: '#345678', online: true, lastSeen: '' },
  { id: 'designer', name: '设计 BOT', group: '产品部', subtitle: '', description: '', emoji: 'A', accent: '#987654', online: true, lastSeen: '' },
]
beforeEach(() => {
  vi.clearAllMocks()
  backend.currentUser.mockResolvedValue(true)
  backend.api.listBots.mockResolvedValue(bots)
  backend.api.listSessionPage.mockResolvedValue({ sessions: [], total: 0 })
  backend.api.getProjectForCwd.mockResolvedValue(null)
  backend.api.getSessionSummary.mockRejectedValue(new Error('This management fixture has no session metadata'))
  backend.api.listProjects.mockResolvedValue([])
  backend.api.listGroups.mockResolvedValue([])
  backend.api.listBoards.mockResolvedValue([])
  backend.api.loadProjectMembers.mockResolvedValue({})
  backend.api.getWorkspacePath.mockResolvedValue({ cwd: '/workspace/default' })
  backend.gateway.request.mockImplementation(async (method: string) => {
    if (method === 'connectors.list') return { available: false, connectors: [] }
    throw new Error(`Unexpected test RPC: ${method}`)
  })
  backend.http.mockImplementation(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://test.local')
    if (url.pathname === '/api/health' && (init?.method ?? 'GET') === 'GET') {
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
    }
    if (url.pathname === '/api/plugins/daydayos/app-config' && (init?.method ?? 'GET') === 'GET') {
      return new Response(JSON.stringify({ chatMode: 'session' }), { headers: { 'Content-Type': 'application/json' } })
    }
    if (url.pathname === '/api/plugins/daydayos/hub/managed-status' && (init?.method ?? 'GET') === 'GET') {
      return new Response(JSON.stringify({ loggedIn: false, offline: true, checkedRemote: false, profiles: {} }), { headers: { 'Content-Type': 'application/json' } })
    }
    const profile = url.searchParams.get('profile')
    if (!profile || (init?.method ?? 'GET') !== 'GET') throw new Error(`Unexpected test HTTP: ${input}`)
    const data = url.pathname === '/api/fs/default-cwd' ? { cwd: `/workspace/${profile}` }
      : url.pathname === '/api/cron/jobs' ? []
      : url.pathname === '/api/cron/delivery-targets' ? { targets: [{ id: 'local', name: 'Local', home_target_set: true }] }
      : url.pathname === '/api/mcp/servers' ? { servers: [] }
      : url.pathname === '/api/mcp/catalog' ? { entries: [], diagnostics: [] } : undefined
    if (data === undefined) throw new Error(`Unexpected test HTTP: ${input}`)
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', backend.http)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const editors = [
  { tab: 'workspace', groupTab: '工作区与项目', subButton: '工作空间', label: '工作空间', field: '工作目录路径', open: undefined, cancel: '取消修改', path: '/api/fs/default-cwd' },
  { tab: 'automation', groupTab: '定时任务', label: '定时任务', field: '任务名称', open: '创建定时任务', cancel: '取消编辑', path: '/api/cron/jobs' },
  { tab: 'mcp', groupTab: '技能与连接', subButton: '连接管理', label: '连接管理', field: 'MCP 名称', open: '添加自定义 MCP', cancel: '取消编辑', path: '/api/mcp/servers' },
]

describe('App BOT management route and dirty integration', () => {
  it('creates a tag from the directory on the native profile and reads it back after a reload', async () => {
    const rows = bots.map(bot => ({ name: bot.id, ui_meta: {} as Record<string, { tags?: string[] }>, ui_meta_revisions: { 'daydayos': 0 } }))
    const writes: string[] = []
    const fallback = backend.gateway.request.getMockImplementation()!
    backend.gateway.request.mockImplementation(async (method: string, params: Record<string, any>) => {
      if (method === 'profiles.list') return { profiles: structuredClone(rows) }
      if (method !== 'profiles.configure') return fallback(method, params)
      const row = rows.find(item => item.name === params.profile)!
      Object.assign(row.ui_meta, params.ui_meta); row.ui_meta_revisions['daydayos'] += 1; writes.push(row.name)
      return { applied: { ui_meta: true } }
    })
    backend.api.listBots.mockImplementation(async () => bots.map(bot => ({ ...bot, tags: rows.find(row => row.name === bot.id)!.ui_meta['daydayos']?.tags })))
    window.history.replaceState(null, '', '#/bots')
    const view = render(<StrictMode><App /></StrictMode>)
    const tagBar = await screen.findByRole('navigation', { name: '按标签筛选 BOT' })
    fireEvent.click(within(tagBar).getByRole('button', { name: '编辑' }))
    fireEvent.click(await within(tagBar).findByRole('button', { name: '新建标签' }))
    fireEvent.change(screen.getByRole('textbox', { name: '标签名' }), { target: { value: '研究' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '选择 开发 BOT' }))
    expect(writes).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(writes).toEqual(['default']))
    view.unmount()
    render(<App />)
    const filter = await screen.findByRole('navigation', { name: '按标签筛选 BOT' })
    fireEvent.click(await within(filter).findByRole('button', { name: /^研究/ }))
    expect(screen.getByRole('button', { name: '查看 开发 BOT 的资料' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '查看 设计 BOT 的资料' })).toBeNull()
  })

  it('keeps an unsaved tag draft when leaving is declined, and leaves an untouched one without asking', async () => {
    backend.api.listBots.mockResolvedValue(bots.map(bot => ({ ...bot, tags: bot.id === 'default' ? ['研究'] : undefined })))
    window.history.replaceState(null, '', '#/bots')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<App />)
    const home = () => fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '首页', exact: true }))
    const filter = await screen.findByRole('navigation', { name: '按标签筛选 BOT' })
    fireEvent.click(within(filter).getByRole('button', { name: '编辑' }))
    fireEvent.click(await within(filter).findByRole('button', { name: '编辑标签 研究' }))
    home()
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: 'BOT', exact: true }))
    const tagBar = await screen.findByRole('navigation', { name: '按标签筛选 BOT' })
    fireEvent.click(within(tagBar).getByRole('button', { name: '编辑' }))
    fireEvent.click(await within(tagBar).findByRole('button', { name: '新建标签' }))
    fireEvent.change(screen.getByRole('textbox', { name: '标签名' }), { target: { value: '写作' } })
    home()
    expect(confirm).toHaveBeenCalledOnce()
    expect(window.location.hash).toBe('#/bots')
    expect(screen.getByRole('textbox', { name: '标签名' })).toHaveProperty('value', '写作')
    fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }))
    home()
    expect(confirm).toHaveBeenCalledOnce()
    expect(window.location.hash).toBe('#/home')
    expect(backend.gateway.request.mock.calls.filter(([method]) => method === 'profiles.configure')).toEqual([])
  })

  it('restores the BOT connector-market subtab through section navigation and reload', async () => {
    window.history.replaceState(null, '', '#/bots/designer?tab=mcp')
    const view = render(<App />)
    fireEvent.click(await screen.findByRole('tab', { name: '发现', exact: true }))
    const marketHash = '#/bots/designer?tab=mcp&connections=catalog'
    expect(window.location.hash).toBe(marketHash)
    const nav = within(screen.getByRole('navigation', { name: '主导航' }))
    fireEvent.click(nav.getByRole('button', { name: '首页', exact: true }))
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    expect(window.location.hash).toBe(marketHash)
    expect(screen.getByRole('button', { name: '连接管理', exact: true }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('tab', { name: '发现', exact: true }).getAttribute('aria-selected')).toBe('true')
    view.unmount(); render(<App />)
    await screen.findByRole('heading', { name: '设计 BOT', exact: true })
    expect(window.location.hash).toBe(marketHash)
    expect(screen.getByRole('tab', { name: '发现', exact: true }).getAttribute('aria-selected')).toBe('true')
    expect(backend.http.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true)
  })

  it('opens a scheduler run as owner-scoped read-only history within the BOT automation route', async () => {
    const originalRoute = '#/bots/designer?tab=automation'
    const jobId = 'daily-task'
    const runId = 'cron_daily-task_20261116_120000'
    const jobRecord = { id: jobId, profile: 'designer', name: '定时巡检', enabled: false, state: 'paused', prompt: '检查项目', schedule: { expr: '0 9 * * *' } }
    window.history.replaceState(null, '', originalRoute)
    const defaultHttp = backend.http.getMockImplementation()!
    backend.http.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://test.local')
      const data = url.pathname === '/api/cron/jobs' ? [jobRecord]
        : url.pathname === `/api/cron/jobs/${jobId}` ? jobRecord
        : url.pathname === `/api/cron/jobs/${jobId}/runs` ? { runs: [{ id: runId, profile: 'designer', source: 'cron', title: '巡检执行记录', preview: '已完成检查' }] }
        : url.pathname === `/api/sessions/${runId}/messages` ? {
          profile: 'designer', session_id: runId,
          messages: [{ id: 1, role: 'user', content: '检查项目' }, { id: 2, role: 'assistant', content: '这是调度器保存的完整巡检结果。' }],
          pagination: { limit: 100, offset: 0, order: 'oldest', returned: 2 },
        } : undefined
      if (data === undefined) return defaultHttp(input, init)
      return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
    })
    const view = render(<StrictMode><App /></StrictMode>)
    fireEvent.click(await screen.findByText('定时巡检'))
    await screen.findByText('巡检执行记录')
    fireEvent.click(screen.getByRole('button', { name: '查看运行详情', exact: true }))
    const details = await screen.findByRole('region', { name: '运行记录详情' })
    await within(details).findByText('这是调度器保存的完整巡检结果。')
    expect(within(details).getByRole('heading', { name: '运行对话 · 只读' })).toBeTruthy()
    expect(window.location.hash).toBe(originalRoute)
    expect(screen.getByRole('tab', { name: '定时任务' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('textbox', { name: /发送消息给/ })).toBeNull()
    expect(view.container.querySelector('.chat-composer-wrap')).toBeNull()
    expect(backend.api.resumeSession).not.toHaveBeenCalled()
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
    expect(backend.gateway.request).not.toHaveBeenCalled()

    const reads = backend.http.mock.calls.map(([input, init]) => ({ url: new URL(String(input), 'http://test.local'), init }))
    const history = reads.filter(({ url }) => url.pathname === `/api/cron/jobs/${jobId}/runs`)
    const transcript = reads.filter(({ url }) => url.pathname === `/api/sessions/${runId}/messages`)
    expect(history.length).toBeGreaterThan(0)
    expect(transcript.length).toBeGreaterThan(0)
    expect([...history, ...transcript].every(({ url }) => url.searchParams.get('profile') === 'designer')).toBe(true)
    for (const { url } of transcript) expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '100', offset: '0', order: 'oldest', include_compacted: 'true', profile: 'designer' })
    expect(reads.filter(({ url }) => url.pathname.startsWith('/api/')).every(({ init }) => (init?.method ?? 'GET') === 'GET' && init?.credentials === 'include')).toBe(true)

    fireEvent.click(within(details).getByRole('button', { name: '关闭运行详情' }))
    expect(screen.queryByRole('region', { name: '运行记录详情' })).toBeNull()
    expect(window.location.hash).toBe(originalRoute)
    expect(screen.getByText('巡检执行记录')).toBeTruthy()
  })

  it.each(editors)('retains the $label draft when tab/BOT navigation is declined, then leaves after explicit cancellation', async editor => {
    const originalRoute = `#/bots/designer?tab=${editor.tab}`
    window.history.replaceState(null, '', originalRoute)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<StrictMode><App /></StrictMode>)
    await screen.findByRole('heading', { name: '设计 BOT', exact: true })
    if (editor.open) fireEvent.click(await screen.findByRole('button', { name: editor.open, exact: true }))
    const input = await screen.findByLabelText(editor.field) as HTMLInputElement
    const draft = editor.tab === 'workspace' ? '/workspace/unsaved-design' : '保留设计 BOT 的草稿'
    fireEvent.change(input, { target: { value: draft } })

    // The composed MCP dirty state travels through two effects before App owns it.
    // beforeunload verifies the final App guard, not a child callback spy.
    await waitFor(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    })
    fireEvent.click(screen.getByRole('tab', { name: '人设与记忆', exact: true }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe(originalRoute)
    expect(screen.getByRole('tab', { name: editor.groupTab }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText(editor.field)).toBe(input)
    expect(input.value).toBe(draft)

    // BOT switching now starts from the profile's explicit directory entry.
    // Canceling that navigation must preserve the current tab and unsaved value.
    fireEvent.click(screen.getByRole('button', { name: '全部 BOT', exact: true }))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(window.location.hash).toBe(originalRoute)
    expect(screen.getByRole('heading', { name: '设计 BOT', exact: true })).toBeTruthy()
    expect(screen.getByLabelText(editor.field)).toBe(input)
    expect(input.value).toBe(draft)
    const relevantReads = () => backend.http.mock.calls.map(([value]) => new URL(String(value), 'http://test.local')).filter(url => url.pathname === editor.path)
    expect(relevantReads().length).toBeGreaterThan(0)
    expect(relevantReads().every(url => url.searchParams.get('profile') === 'designer')).toBe(true)

    const confirmsBeforeCancel = confirm.mock.calls.length
    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: editor.cancel, exact: true }))
    const confirmsAfterCancel = confirm.mock.calls.length
    expect(confirmsAfterCancel).toBeGreaterThanOrEqual(confirmsBeforeCancel)
    await waitFor(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    })
    fireEvent.click(screen.getByRole('button', { name: '全部 BOT', exact: true }))
    expect(window.location.hash).toBe('#/bots')
    fireEvent.click(await screen.findByRole('button', { name: '查看 开发 BOT 的资料', exact: true }))
    expect(confirm).toHaveBeenCalledTimes(confirmsAfterCancel)
    expect(window.location.hash).toBe('#/bots')
    fireEvent.click(within(screen.getByRole('dialog', { name: '开发 BOT' })).getByRole('button', { name: '查看详情' }))
    expect(window.location.hash).toBe('#/bots/default?tab=soul')
    fireEvent.click(screen.getByRole('tab', { name: editor.groupTab }))
    if ('subButton' in editor && editor.subButton) fireEvent.click(screen.getByRole('button', { name: editor.subButton, exact: true }))
    expect(window.location.hash).toBe(`#/bots/default?tab=${editor.tab}`)
    await waitFor(() => expect(relevantReads().some(url => url.searchParams.get('profile') === 'default')).toBe(true))
    if (editor.open) fireEvent.click(await screen.findByRole('button', { name: editor.open, exact: true }))
    const nextInput = await screen.findByLabelText(editor.field) as HTMLInputElement
    expect(nextInput).not.toBe(input)
    expect(nextInput.value).toBe(editor.tab === 'workspace' ? '/workspace/default' : '')
    expect(backend.http.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true)
    if (editor.tab === 'mcp') {
      expect(backend.gateway.request).toHaveBeenCalledWith('connectors.list', { owner: { type: 'account' }, profile: 'designer' })
      expect(backend.gateway.request).toHaveBeenCalledWith('connectors.list', { owner: { type: 'account' }, profile: 'default' })
    }
  })
})

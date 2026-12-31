// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { McpCatalogPanel } from '../src/features/connections/McpCatalogPanel'
import { McpPanel } from '../src/features/connections/McpPanel'
import { mcpService } from '../src/features/connections/mcp-service'
import { McpCatalogInstallError, mcpCatalogService } from '../src/features/connections/catalog-service'
import type { McpCatalogEntry, NativeRpcRequest } from '../src/features/connections/types'

vi.mock('../src/features/connections/catalog-service', async importOriginal => ({ ...await importOriginal<typeof import('../src/features/connections/catalog-service')>(), mcpCatalogService: { list: vi.fn(), install: vi.fn() } }))
vi.mock('../src/features/connections/mcp-service', async importOriginal => ({
  ...await importOriginal<typeof import('../src/features/connections/mcp-service')>(),
  mcpService: { list: vi.fn().mockResolvedValue([]), startOAuth: vi.fn(), pollOAuth: vi.fn(), cancelOAuth: vi.fn() },
}))

const available: McpCatalogEntry = {
  name: 'calendar', description: '团队日程服务', connector_slug: 'team-calendar', source: 'official',
  transport: 'stdio', auth_type: 'api_key', required_env: [{ name: 'CALENDAR_TOKEN', prompt: '日程访问密钥', required: true }],
  command: 'npx', args: ['calendar-mcp'], url: null, install_url: null, install_ref: null,
  bootstrap: [], default_enabled: null, post_install: '', needs_install: false, installed: false, enabled: false,
}
const installed: McpCatalogEntry = { ...available, name: 'notes', description: '已添加的文档服务', connector_slug: 'notes', installed: true, enabled: false, required_env: [] }
const list = vi.mocked(mcpCatalogService.list), install = vi.mocked(mcpCatalogService.install)
const directory = (entries = [available, installed]) => ({ entries, diagnostics: [] })
const configure = async () => {
  fireEvent.click(await screen.findByRole('button', { name: '查看 calendar' }))
  return screen.getByRole('form', { name: '添加目录 MCP calendar' })
}

beforeEach(() => {
  list.mockReset(); install.mockReset()
  vi.mocked(mcpService.list).mockReset(); vi.mocked(mcpService.list).mockResolvedValue([])
  vi.mocked(mcpService.startOAuth).mockReset(); vi.mocked(mcpService.startOAuth).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }))
  vi.mocked(mcpService.pollOAuth).mockReset()
  vi.mocked(mcpService.cancelOAuth).mockReset()
  list.mockResolvedValue(directory())
  install.mockResolvedValue(undefined)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('MCP directory user journeys', () => {
  it('offers custom MCP setup in 发现 without calling removed /api/mcp/catalog even when hosted connectors are unavailable', async () => {
    const request = vi.fn().mockImplementation((method: string) => Promise.resolve(method === 'connectors.list' ? { available: false, connectors: [] } : method === 'connectors.catalog' ? { connectors: [] } : { accounts: [] }))
    render(<McpPanel profile="designer" profileName="设计师" request={request as NativeRpcRequest} />)
    fireEvent.click(screen.getByRole('tab', { name: /发现/ }))
    expect(await screen.findByRole('heading', { name: '自定义 MCP 服务' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '添加自定义 MCP' })).toBeTruthy()
    expect(await screen.findByText(/当前 Hermes 未启用账号托管的应用连接/)).toBeTruthy()
    expect(list).not.toHaveBeenCalled()
    expect(install).not.toHaveBeenCalled()
  })

  it('searches native descriptions and slugs while keeping installed entries non-installable', async () => {
    render(<McpCatalogPanel profile="owner" />)
    const search = await screen.findByRole('searchbox', { name: '搜索 MCP 目录' })
    fireEvent.change(search, { target: { value: 'team-calendar' } })
    expect(screen.getByRole('button', { name: '查看 calendar' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '查看 notes' })).toBeNull()
    fireEvent.change(search, { target: { value: '文档服务' } })
    expect(screen.getByRole('button', { name: '查看 notes' }).textContent).toMatch(/已安装|已停用/)
    expect(screen.queryByRole('button', { name: '查看 calendar' })).toBeNull()
    expect(install).not.toHaveBeenCalled()
  })

  it('opens the setup form without writing and masks native credential fields', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const dirty = vi.fn()
    render(<McpCatalogPanel profile="designer" onDirtyChange={dirty} />)
    const form = await configure()
    const secret = within(form).getByLabelText(/日程访问密钥/) as HTMLInputElement
    expect(secret.type).toBe('password'); expect(secret.required).toBe(true)
    fireEvent.change(secret, { target: { value: 'private-ui-secret' } })
    expect(document.body.textContent).not.toContain('private-ui-secret')
    expect(install).not.toHaveBeenCalled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '发现' }))
    expect(screen.queryByDisplayValue('private-ui-secret')).toBeNull()
    expect(dirty).toHaveBeenLastCalledWith(false)
  })

  it('writes only on submit, refreshes native state after completion, and clears secrets', async () => {
    const onInstalled = vi.fn()
    install.mockImplementation(async () => { list.mockResolvedValue(directory([{ ...available, installed: true, enabled: true }])) })
    render(<McpCatalogPanel profile="designer" onInstalled={onInstalled} />)
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'private-ui-secret' } })
    fireEvent.submit(form)
    await waitFor(() => expect(onInstalled).toHaveBeenCalledExactlyOnceWith(available))
    expect(install).toHaveBeenCalledExactlyOnceWith('designer', available, { CALENDAR_TOKEN: 'private-ui-secret' }, expect.any(AbortSignal), expect.any(Function))
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(1))
    expect(screen.queryByDisplayValue('private-ui-secret')).toBeNull()
    expect(screen.queryByRole('form', { name: '添加目录 MCP calendar' })).toBeNull()
    expect(document.body.textContent).not.toContain('private-ui-secret')
  })

  it('keeps a failed background installation visibly failed and never publishes completion', async () => {
    const onInstalled = vi.fn()
    install.mockRejectedValue(new Error('后台安装未完成，请检查 Hermes 状态后重试。'))
    render(<McpCatalogPanel profile="owner" onInstalled={onInstalled} />)
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'private-ui-secret' } })
    fireEvent.submit(form)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(onInstalled).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('calendar 已安装。')
    expect(install).toHaveBeenCalledTimes(1)
  })

  it('distinguishes an empty successful native directory from an unreadable directory', async () => {
    list.mockResolvedValue(directory([]))
    const view = render(<McpCatalogPanel profile="owner" />)
    await waitFor(() => expect(screen.queryByText(/正在读取/)).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    const emptyText = document.body.textContent
    expect(emptyText).toMatch(/暂无|没有|未提供/)
    view.unmount()
    list.mockRejectedValue(new Error('目录读取失败，请重试。'))
    render(<McpCatalogPanel profile="owner" />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(document.body.textContent).not.toEqual(emptyText)
    expect(screen.getAllByRole('button', { name: /刷新|重试/ }).length).toBeGreaterThan(0)
  })

  it('does not publish a late directory from a previously selected BOT', async () => {
    let complete!: (value: ReturnType<typeof directory>) => void
    list.mockImplementation(profile => profile === 'first' ? new Promise(resolve => { complete = resolve }) : Promise.resolve(directory([{ ...available, name: 'second-only' }])))
    const view = render(<McpCatalogPanel profile="first" />)
    view.rerender(<McpCatalogPanel profile="second" />)
    await screen.findByRole('button', { name: '查看 second-only' })
    await act(async () => complete(directory([{ ...available, name: 'first-only' }])))
    expect(screen.queryByRole('button', { name: '查看 first-only' })).toBeNull()
  })

  it('clears a profile-owned secret and ignores old completion after switching BOT', async () => {
    let complete!: () => void
    const onInstalled = vi.fn()
    install.mockImplementation(() => new Promise(resolve => { complete = resolve }))
    const view = render(<McpCatalogPanel profile="first" onInstalled={onInstalled} />)
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'first-private-secret' } })
    fireEvent.submit(form)
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1))
    const signal = install.mock.calls[0][3]!
    view.rerender(<McpCatalogPanel profile="second" onInstalled={onInstalled} />)
    await screen.findByRole('button', { name: '查看 calendar' })
    expect(signal.aborted).toBe(true)
    expect(screen.queryByDisplayValue('first-private-secret')).toBeNull()
    await act(async () => complete())
    expect(onInstalled).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('calendar 已安装。')
  })

  it('aborts observation on unmount and never calls a late installation callback', async () => {
    let complete!: () => void
    const onInstalled = vi.fn()
    install.mockImplementation(() => new Promise(resolve => { complete = resolve }))
    const view = render(<McpCatalogPanel profile="owner" onInstalled={onInstalled} />)
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'private-ui-secret' } })
    fireEvent.submit(form)
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1))
    const signal = install.mock.calls[0][3]!
    view.unmount()
    expect(signal.aborted).toBe(true)
    await act(async () => complete())
    expect(onInstalled).not.toHaveBeenCalled()
  })

  it('takes an OAuth directory entry to native management only after configuration, without claiming authorization', async () => {
    const oauth = { ...available, auth_type: 'oauth', required_env: [], transport: 'http', command: null, args: [], url: 'https://calendar.example/mcp' }
    list.mockResolvedValue(directory([oauth]))
    install.mockImplementation(async () => { list.mockResolvedValue(directory([{ ...oauth, installed: true, enabled: true }])) })
    const onManage = vi.fn()
    render(<McpCatalogPanel profile="owner" onManage={onManage} />)
    const form = await configure()
    expect(install).not.toHaveBeenCalled()
    fireEvent.submit(form)
    const authorize = await screen.findByRole('button', { name: '前往授权' })
    expect(document.body.textContent).toContain('还需完成 OAuth 授权')
    expect(screen.queryByText('授权已完成。')).toBeNull()
    expect(onManage).not.toHaveBeenCalled()
    fireEvent.click(authorize)
    expect(onManage).toHaveBeenCalledExactlyOnceWith('calendar')
  })

  it('keeps a partially available directory usable while reporting diagnostics without raw details', async () => {
    list.mockResolvedValue({ entries: [available], diagnostics: [{ name: 'broken', kind: 'parse-error', message: 'private-diagnostic-secret' }] })
    render(<McpCatalogPanel profile="owner" />)
    await screen.findByRole('button', { name: '查看 calendar' })
    expect(screen.getByText(/1 个目录条目未能读取/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试目录条目' })).toBeTruthy()
    expect(document.body.textContent).not.toContain('private-diagnostic-secret')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('blocks repeat submission of an unknown install even after a refresh still reports unconfigured', async () => {
    install.mockRejectedValue(new McpCatalogInstallError('安装结果尚未确认，请先核对 Hermes。', true))
    const onInstalled = vi.fn()
    render(<McpCatalogPanel profile="owner" onInstalled={onInstalled} />)
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'private-ui-secret' } })
    fireEvent.submit(form)
    await screen.findByRole('alert')
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(1))
    await waitFor(() => expect((screen.getByRole('button', { name: '刷新目录' }) as HTMLButtonElement).disabled).toBe(false))
    expect((within(form).getByRole('button', { name: '等待确认安装结果' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }))
    await waitFor(() => expect((screen.getByRole('button', { name: '刷新目录' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.submit(form)
    expect(install).toHaveBeenCalledTimes(1)
    expect(onInstalled).not.toHaveBeenCalled()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '发现' }))
    expect(screen.queryByDisplayValue('private-ui-secret')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: '查看 calendar' }))
    expect((screen.getByRole('button', { name: '等待确认安装结果' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('connected and connector-market tabs', () => {
  const hostedRpc = (catalogSize = 18) => vi.fn().mockImplementation((method: string) => Promise.resolve(
    method === 'connectors.list' ? { available: true, connectors: [] }
      : method === 'connectors.catalog' ? {
          connectors: Array.from({ length: catalogSize }, (_, index) => ({
            slug: `app-${index}`, name: `应用 ${index}`, description: `托管应用说明 ${index}`,
          })),
        }
        : method === 'connectors.accounts' ? { accounts: [] }
          : { ok: true, status: 'pending' },
  ))

  it('defaults to 已安装 and exposes 发现 with custom MCP and hosted connectors through keyboard-accessible tabs', async () => {
    const request = hostedRpc(18)
    vi.mocked(mcpService.list).mockResolvedValue([{ name: 'my-current-tool', transport: 'http', url: 'https://tools.example/mcp', enabled: true }])
    render(<McpPanel profile="owner" request={request as NativeRpcRequest} />)
    const current = screen.getByRole('tab', { name: /^已安装/ }), market = screen.getByRole('tab', { name: /^发现/ })
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(market.getAttribute('aria-selected')).toBe('false')
    await screen.findByRole('article', { name: 'MCP my-current-tool' })
    expect(screen.queryByRole('heading', { name: '自定义 MCP 服务' })).toBeNull()
    current.focus(); fireEvent.keyDown(current, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(market)
    expect(current.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(market, { key: 'Enter' }); fireEvent.click(market)
    expect(market.getAttribute('aria-selected')).toBe('true')
    const panel = screen.getByRole('tabpanel', { name: /^发现/ })
    expect(panel.id).toBe(market.getAttribute('aria-controls'))
    expect(panel.getAttribute('aria-labelledby')).toBe(market.id)
    expect(within(panel).getByRole('heading', { name: '自定义 MCP 服务' })).toBeTruthy()
    await within(panel).findByText('应用 0')
    expect(screen.queryByRole('article', { name: 'MCP my-current-tool' })).toBeNull()
    expect(within(panel).getAllByRole('button', { name: '连接账号' })).toHaveLength(12)
    fireEvent.click(within(panel).getByRole('button', { name: /显示更多连接/ }))
    expect(within(panel).getAllByRole('button', { name: '连接账号' })).toHaveLength(18)
    expect(mcpCatalogService.list).not.toHaveBeenCalled()
    fireEvent.keyDown(market, { key: 'Home' })
    expect(document.activeElement).toBe(current)
    fireEvent.keyDown(current, { key: ' ' }); fireEvent.click(current)
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel', { name: /^已安装/ })).toBeTruthy()
  })

  it('opens custom MCP creation from 发现, preserves draft across tabs, and clears when changing BOT', async () => {
    const dirty = vi.fn()
    const request = hostedRpc(2)
    const view = render(<McpPanel profile="first" request={request as NativeRpcRequest} onDirtyChange={dirty} />)
    fireEvent.click(screen.getByRole('tab', { name: /^发现/ }))
    fireEvent.click(screen.getByRole('button', { name: '添加自定义 MCP' }))
    expect(screen.getByRole('tab', { name: /^已安装/ }).getAttribute('aria-selected')).toBe('true')
    const form = await screen.findByRole('form', { name: '添加 MCP' })
    fireEvent.change(within(form).getByLabelText('MCP 名称'), { target: { value: 'custom-notes' } })
    fireEvent.click(screen.getByRole('tab', { name: /^发现/ }))
    expect(screen.queryByRole('form', { name: '添加 MCP' })).toBeNull()
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('tab', { name: /^已安装/ }))
    expect((screen.getByLabelText('MCP 名称') as HTMLInputElement).value).toBe('custom-notes')
    view.rerender(<McpPanel profile="second" request={request as NativeRpcRequest} onDirtyChange={dirty} />)
    expect(screen.getByRole('tab', { name: /^已安装/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('form', { name: '添加 MCP' })).toBeNull()
    expect(screen.queryByDisplayValue('custom-notes')).toBeNull()
  })

  it('keeps the same native OAuth flow alive while switching tabs', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ name: 'calendar', transport: 'http', url: 'https://calendar.example/mcp', auth: 'oauth', enabled: true }])
    const request = vi.fn().mockImplementation((method: string) => Promise.resolve(
      method === 'connectors.list' ? { available: false, connectors: [] }
        : method === 'connectors.catalog' ? { connectors: [] }
          : method === 'connectors.accounts' ? { accounts: [] }
            : method === 'mcp.servers.oauth.start' ? { ok: true, session_id: 'same-native-flow', auth_url: 'https://auth.example/authorize' }
              : { ok: true, status: 'pending' }
    ))
    render(<McpPanel profile="designer" request={request as NativeRpcRequest} />)
    fireEvent.click(await screen.findByRole('button', { name: '查看 calendar' }))
    fireEvent.click(screen.getByRole('button', { name: /^OAuth 授权/ }))
    const link = await screen.findByRole('link', { name: '打开授权页面' })
    fireEvent.click(screen.getByRole('tab', { name: /^发现/ }))
    expect(screen.queryByRole('link', { name: '打开授权页面' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: /^已安装/ }))
    expect(screen.getByRole('link', { name: '打开授权页面' })).toBe(link)
    expect(request.mock.calls.filter(([method]) => method === 'mcp.servers.oauth.start')).toHaveLength(1)
    expect(request.mock.calls.some(([method]) => method === 'mcp.servers.oauth.cancel')).toBe(false)
    expect(request).toHaveBeenCalledWith('mcp.servers.oauth.poll', { profile: 'designer', name: 'calendar', session_id: 'same-native-flow' })
  })
})

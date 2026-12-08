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
  mcpService: { list: vi.fn().mockResolvedValue([]) },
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
  fireEvent.click(await screen.findByRole('button', { name: '配置并添加 calendar' }))
  return screen.getByRole('form', { name: '添加目录 MCP calendar' })
}

beforeEach(() => {
  list.mockReset(); install.mockReset()
  vi.mocked(mcpService.list).mockReset(); vi.mocked(mcpService.list).mockResolvedValue([])
  list.mockResolvedValue(directory())
  install.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('MCP directory user journeys', () => {
  it('offers unconfigured native services even when hosted application connections are unavailable', async () => {
    const request = vi.fn().mockImplementation((method: string) => Promise.resolve(method === 'connectors.list' ? { available: false, connectors: [] } : method === 'connectors.catalog' ? { connectors: [] } : { accounts: [] }))
    render(<McpPanel profile="designer" profileName="设计师" request={request as NativeRpcRequest} />)
    fireEvent.click(screen.getByRole('tab', { name: '连接器市场' }))
    expect(await screen.findByRole('button', { name: '配置并添加 calendar' })).toBeTruthy()
    expect(list).toHaveBeenCalledWith('designer', expect.any(AbortSignal))
    expect(install).not.toHaveBeenCalled()
  })

  it('searches native descriptions and slugs while keeping installed entries non-installable', async () => {
    render(<McpCatalogPanel profile="owner" />)
    const search = await screen.findByRole('searchbox', { name: '搜索 MCP 目录' })
    fireEvent.change(search, { target: { value: 'team-calendar' } })
    expect(screen.getByRole('button', { name: '配置并添加 calendar' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '管理 notes' })).toBeNull()
    fireEvent.change(search, { target: { value: '文档服务' } })
    expect((screen.getByRole('button', { name: '已配置' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: '配置并添加 notes' })).toBeNull()
    expect(install).not.toHaveBeenCalled()
  })

  it('opens the setup form without writing and masks native credential fields', async () => {
    const dirty = vi.fn()
    render(<McpCatalogPanel profile="designer" onDirtyChange={dirty} />)
    const form = await configure()
    const secret = within(form).getByLabelText(/日程访问密钥/) as HTMLInputElement
    expect(secret.type).toBe('password'); expect(secret.required).toBe(true)
    fireEvent.change(secret, { target: { value: 'private-ui-secret' } })
    expect(document.body.textContent).not.toContain('private-ui-secret')
    expect(install).not.toHaveBeenCalled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(within(form).getByRole('button', { name: '取消添加' }))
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
    expect(screen.queryByRole('button', { name: '配置并添加 calendar' })).toBeNull()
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
    expect(document.body.textContent).not.toContain('calendar 已配置。')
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
    await screen.findByRole('button', { name: '配置并添加 second-only' })
    await act(async () => complete(directory([{ ...available, name: 'first-only' }])))
    expect(screen.queryByRole('button', { name: '配置并添加 first-only' })).toBeNull()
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
    await screen.findByRole('button', { name: '配置并添加 calendar' })
    expect(signal.aborted).toBe(true)
    expect(screen.queryByDisplayValue('first-private-secret')).toBeNull()
    await act(async () => complete())
    expect(onInstalled).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('calendar 已配置。')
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
    await screen.findByRole('button', { name: '配置并添加 calendar' })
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
    fireEvent.click(within(form).getByRole('button', { name: '取消添加' }))
    expect(screen.queryByDisplayValue('private-ui-secret')).toBeNull()
    expect((screen.getByRole('button', { name: '配置并添加 calendar' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('connected and connector-market tabs', () => {
  it('defaults to current connections and exposes the 66-entry market through keyboard-accessible tabs', async () => {
    list.mockResolvedValue(directory(Array.from({ length: 66 }, (_, index) => ({ ...available, name: `service-${index}`, required_env: [] }))))
    vi.mocked(mcpService.list).mockResolvedValue([{ name: 'my-current-tool', transport: 'http', url: 'https://tools.example/mcp', enabled: true }])
    render(<McpPanel profile="owner" />)
    const current = screen.getByRole('tab', { name: '已连接' }), market = screen.getByRole('tab', { name: '连接器市场' })
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(market.getAttribute('aria-selected')).toBe('false')
    await screen.findByRole('article', { name: 'MCP my-current-tool' })
    expect(screen.queryByRole('searchbox', { name: '搜索 MCP 目录' })).toBeNull()
    current.focus(); fireEvent.keyDown(current, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(market)
    expect(current.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(market, { key: 'Enter' }); fireEvent.click(market) // jsdom does not synthesize a native button click from keyboard events.
    expect(market.getAttribute('aria-selected')).toBe('true')
    const panel = screen.getByRole('tabpanel', { name: '连接器市场' })
    expect(panel.id).toBe(market.getAttribute('aria-controls'))
    expect(panel.getAttribute('aria-labelledby')).toBe(market.id)
    await within(panel).findByText(/目录中有 66 个 MCP/)
    expect(screen.queryByRole('article', { name: 'MCP my-current-tool' })).toBeNull()
    expect(within(panel).getAllByRole('button', { name: /^配置并添加 / })).toHaveLength(6)
    fireEvent.click(within(panel).getByRole('button', { name: /查看更多 MCP/ }))
    expect(within(panel).getAllByRole('button', { name: /^配置并添加 / })).toHaveLength(12)
    fireEvent.keyDown(market, { key: 'Home' })
    expect(document.activeElement).toBe(current)
    fireEvent.keyDown(current, { key: ' ' }); fireEvent.click(current)
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel', { name: '已连接' })).toBeTruthy()
    expect(install).not.toHaveBeenCalled()
  })

  it('preserves a market draft across tabs but clears it when changing BOT', async () => {
    const dirty = vi.fn()
    const view = render(<McpPanel profile="first" onDirtyChange={dirty} />)
    fireEvent.click(screen.getByRole('tab', { name: '连接器市场' }))
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'first-market-private' } })
    fireEvent.click(screen.getByRole('tab', { name: '已连接' }))
    expect(screen.queryByRole('form', { name: '添加目录 MCP calendar' })).toBeNull()
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('tab', { name: '连接器市场' }))
    expect((screen.getByLabelText(/日程访问密钥/) as HTMLInputElement).value).toBe('first-market-private')
    expect(install).not.toHaveBeenCalled()
    view.rerender(<McpPanel profile="second" onDirtyChange={dirty} />)
    expect(screen.getByRole('tab', { name: '已连接' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByDisplayValue('first-market-private')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: '连接器市场' }))
    await screen.findByRole('button', { name: '配置并添加 calendar' })
    expect(screen.queryByRole('form', { name: '添加目录 MCP calendar' })).toBeNull()
  })

  it('returns from a completed market install to the current native configuration without stealing later focus', async () => {
    install.mockImplementation(async () => {
      list.mockResolvedValue(directory([{ ...available, installed: true, enabled: true }]))
      vi.mocked(mcpService.list).mockResolvedValue([{ name: 'calendar', transport: 'stdio', command: 'npx', enabled: true }])
    })
    render(<McpPanel profile="owner" />)
    fireEvent.click(screen.getByRole('tab', { name: '连接器市场' }))
    const form = await configure()
    fireEvent.change(within(form).getByLabelText(/日程访问密钥/), { target: { value: 'private-market-input' } })
    fireEvent.submit(form)
    const success = await screen.findByText('calendar 已配置。')
    fireEvent.click(within(success.closest('[role="status"]') as HTMLElement).getByRole('button', { name: '管理配置' }))
    expect(screen.getByRole('tab', { name: '已连接' }).getAttribute('aria-selected')).toBe('true')
    const card = await screen.findByRole('article', { name: 'MCP calendar' })
    await waitFor(() => expect(document.activeElement).toBe(card))
    const refresh = screen.getByRole('button', { name: '刷新 MCP' })
    refresh.focus(); fireEvent.click(refresh)
    await waitFor(() => expect((refresh as HTMLButtonElement).disabled).toBe(false))
    // The disabled-while-loading button may lose focus; the configured card must not take it back.
    expect(document.activeElement).not.toBe(screen.getByRole('article', { name: 'MCP calendar' }))
    expect(screen.queryByDisplayValue('private-market-input')).toBeNull()
  })

  it('keeps the same native OAuth flow alive while switching market tabs', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ name: 'calendar', transport: 'http', url: 'https://calendar.example/mcp', auth: 'oauth', enabled: true }])
    const request = vi.fn().mockImplementation((method: string) => Promise.resolve(
      method === 'connectors.list' ? { available: false, connectors: [] }
        : method === 'connectors.catalog' ? { connectors: [] }
          : method === 'connectors.accounts' ? { accounts: [] }
            : method === 'mcp.servers.oauth.start' ? { ok: true, session_id: 'same-native-flow', auth_url: 'https://auth.example/authorize' }
              : { ok: true, status: 'pending' }
    ))
    render(<McpPanel profile="designer" request={request as NativeRpcRequest} />)
    fireEvent.click(await screen.findByRole('button', { name: 'OAuth 授权' }))
    const link = await screen.findByRole('link', { name: '打开授权页面' })
    fireEvent.click(screen.getByRole('tab', { name: '连接器市场' }))
    expect(screen.queryByRole('link', { name: '打开授权页面' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: '已连接' }))
    expect(screen.getByRole('link', { name: '打开授权页面' })).toBe(link)
    expect(request.mock.calls.filter(([method]) => method === 'mcp.servers.oauth.start')).toHaveLength(1)
    expect(request.mock.calls.some(([method]) => method === 'mcp.servers.oauth.cancel')).toBe(false)
    expect(request).toHaveBeenCalledWith('mcp.servers.oauth.poll', { profile: 'designer', name: 'calendar', session_id: 'same-native-flow' })
  })
})

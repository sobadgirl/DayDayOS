// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { McpPanel } from '../src/features/connections/McpPanel'
import { mcpService } from '../src/features/connections/mcp-service'
import { mcpCatalogService } from '../src/features/connections/catalog-service'
import type { McpServer, NativeRpcRequest } from '../src/features/connections/types'
vi.mock('../src/features/connections/catalog-service', async importOriginal => ({ ...await importOriginal<typeof import('../src/features/connections/catalog-service')>(), mcpCatalogService: { list: vi.fn().mockResolvedValue({ entries: [], diagnostics: [] }), install: vi.fn() } }))
vi.mock('../src/features/connections/mcp-service', async importOriginal => ({ ...await importOriginal<typeof import('../src/features/connections/mcp-service')>(), mcpService: { list: vi.fn(), create: vi.fn(), readEntry: vi.fn(), updateEntry: vi.fn(), enabled: vi.fn(), test: vi.fn(), remove: vi.fn(), startOAuth: vi.fn(), pollOAuth: vi.fn(), cancelOAuth: vi.fn() } }))
const server: McpServer = { name: 'notes', transport: 'http', url: 'https://notes.example/mcp', auth: 'header', enabled: true, source: 'config' }
beforeEach(() => { vi.resetAllMocks(); vi.mocked(mcpCatalogService.list).mockResolvedValue({ entries: [], diagnostics: [] }); vi.mocked(mcpService.list).mockResolvedValue([server]); vi.mocked(mcpService.create).mockResolvedValue(server); vi.mocked(mcpService.remove).mockResolvedValue({ ok: true }); vi.mocked(mcpService.enabled).mockResolvedValue({ ok: true }); vi.mocked(mcpService.updateEntry).mockResolvedValue({ ok: true }); vi.mocked(mcpService.startOAuth).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 })) })
afterEach(cleanup)
describe('MCP native management UI', () => {
  it('uses a masked credential input and sends the chosen profile once', async () => {
    render(<McpPanel profile="designer" />); await screen.findByText('notes'); expect(mcpCatalogService.list).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: '添加自定义 MCP' })); fireEvent.change(screen.getByLabelText('MCP 名称'), { target: { value: 'research' } }); fireEvent.change(screen.getByLabelText('服务器 URL'), { target: { value: 'https://research.example/mcp' } }); fireEvent.click(screen.getByRole('combobox', { name: '认证方式' })); fireEvent.click(screen.getByRole('option', { name: 'Bearer Token' })); const secret = screen.getByLabelText('Bearer Token') as HTMLInputElement; expect(secret.type).toBe('password'); fireEvent.change(secret, { target: { value: 'do-not-display' } }); fireEvent.click(screen.getByRole('button', { name: '保存 MCP' }))
    await waitFor(() => expect(mcpService.create).toHaveBeenCalledExactlyOnceWith('designer', { name: 'research', url: 'https://research.example/mcp', auth: 'header', bearer_token: 'do-not-display' })); await screen.findByText('MCP 已添加。配置会用于后续会话；可测试连接。'); expect(screen.queryByDisplayValue('do-not-display')).toBeNull(); expect(screen.queryByText('do-not-display')).toBeNull()
  })
  it('preserves hidden credentials when editing only a URL', async () => {
    const baseline = { url: server.url, headers: { Authorization: 'Bearer private-native' }, tools: ['read'], timeout: 40 }; vi.mocked(mcpService.readEntry).mockResolvedValue(baseline)
    render(<McpPanel profile="owner" />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^编辑配置/ })); await screen.findByLabelText('服务器 URL'); expect(screen.queryByDisplayValue('private-native')).toBeNull(); expect(document.body.textContent).not.toContain('private-native'); fireEvent.change(screen.getByLabelText('服务器 URL'), { target: { value: 'https://updated.example/mcp' } }); fireEvent.click(screen.getByRole('button', { name: '保存 MCP' }))
    await waitFor(() => expect(mcpService.updateEntry).toHaveBeenCalledWith('owner', 'notes', baseline, { ...baseline, url: 'https://updated.example/mcp' }))
  })
  it('requires confirmation before native delete and prevents editing plugin-provided servers', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([server, { ...server, name: 'plugin-owned', source: 'plugin', plugin: 'example-plugin' }])
    render(<McpPanel profile="owner" />); await screen.findByText('plugin-owned'); fireEvent.click(screen.getByRole('button', { name: '查看 plugin-owned' })); expect(screen.queryByRole('button', { name: /^编辑配置/ })).toBeNull(); expect(screen.queryByRole('button', { name: /^删除/ })).toBeNull(); expect(screen.getByText(/请在提供此连接的插件中更改设置/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: '已安装' })); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); expect(screen.getAllByRole('button', { name: /^编辑配置/ })).toHaveLength(1); fireEvent.click(screen.getByRole('button', { name: /^删除/ })); expect(mcpService.remove).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: '确认删除 MCP' })); await waitFor(() => expect(mcpService.remove).toHaveBeenCalledWith('owner', 'notes'))
  })
  it('does not show an old profile result after switching BOT', async () => {
    let done!: (rows: McpServer[]) => void; vi.mocked(mcpService.list).mockImplementation(profile => profile === 'first' ? new Promise(resolve => { done = resolve }) : Promise.resolve([{ ...server, name: 'second MCP' }]))
    const view = render(<McpPanel profile="first" />); view.rerender(<McpPanel profile="second" />); await screen.findByText('second MCP'); await act(async () => done([{ ...server, name: 'old profile MCP' }])); expect(screen.queryByText('old profile MCP')).toBeNull()
  })
  it('updates credentials through the exact owner RPC and hides raw errors', async () => {
    const request = vi.fn().mockRejectedValue(new Error('rejected secret-private'))
    render(<McpPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^更新凭据/ })); fireEvent.change(screen.getByLabelText('新 API Key'), { target: { value: 'secret-private' } }); fireEvent.click(screen.getByRole('button', { name: '保存凭据' })); await screen.findByText('凭据未能更新，请检查连接和变量名后重试。'); expect(request).toHaveBeenCalledWith('mcp.servers.set_api_key', { profile: 'owner', name: 'notes', value: 'secret-private' }); expect(document.body.textContent).not.toContain('secret-private')
  })
  it('starts a profile-owned OAuth flow, offers its safe link, and cancels it on profile change', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ ...server, auth: 'oauth' }])
    const request = vi.fn().mockImplementation((method: string) => Promise.resolve(method.endsWith('.start') ? { ok: true, session_id: 'flow-a', auth_url: 'https://auth.example/authorize', flow: 'native' } : { ok: true, status: 'pending' }))
    const view = render(<McpPanel profile="first" request={request as NativeRpcRequest} />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^OAuth 授权/ })); const link = await screen.findByRole('link', { name: '打开授权页面' }); expect(link.getAttribute('href')).toBe('https://auth.example/authorize'); expect(request).toHaveBeenCalledWith('mcp.servers.oauth.start', { profile: 'first', name: 'notes' }); view.rerender(<McpPanel profile="second" request={request as NativeRpcRequest} />); await waitFor(() => expect(request).toHaveBeenCalledWith('mcp.servers.oauth.cancel', { profile: 'first', name: 'notes', session_id: 'flow-a' }))
  })
  it('rejects an unsafe OAuth link without rendering it', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ ...server, auth: 'oauth' }])
    const request = vi.fn().mockResolvedValue({ ok: true, session_id: 'flow', auth_url: 'javascript:alert(1)' }); render(<McpPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^OAuth 授权/ })); await screen.findByText('Hermes 没有返回有效的授权链接。'); expect(screen.queryByRole('link', { name: '打开授权页面' })).toBeNull()
  })
  it('reports a failed test without claiming a connection or exposing backend credential text', async () => {
    vi.mocked(mcpService.test).mockResolvedValue({ ok: false, tools: [], error: 'secret-native-value' }); render(<McpPanel profile="owner" />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^测试连接/ })); await screen.findByText('连接失败，请检查服务器、命令或认证配置。'); expect(document.body.textContent).not.toContain('secret-native-value')
  })
  it('does not expose existing URL credentials or args and preserves them when left untouched', async () => {
    const native = { command: 'node', args: ['--token', 'private-arg-token'], env: { TOKEN: 'private-env-token' } }; vi.mocked(mcpService.list).mockResolvedValue([{ ...server, url: null, transport: 'stdio', command: 'node', args: native.args }]); vi.mocked(mcpService.readEntry).mockResolvedValue(native); const dirty = vi.fn(); render(<McpPanel profile="owner" onDirtyChange={dirty} />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^编辑配置/ })); await screen.findByLabelText('替换参数（每行一个，留空保留）'); expect(document.body.textContent).not.toContain('private-arg-token'); expect(screen.queryByDisplayValue('private-arg-token')).toBeNull(); await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(true)); fireEvent.click(screen.getByRole('button', { name: '保存 MCP' })); await waitFor(() => expect(mcpService.updateEntry).toHaveBeenCalledWith('owner', 'notes', native, native)); await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(false))
  })
  it('hides URL userinfo, path and query tokens and does not offer OAuth for header auth', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ ...server, url: 'https://user:private-password@host.example/private-path-token?api_key=private-query-token' }]); render(<McpPanel profile="owner" request={vi.fn().mockResolvedValue({ servers: [] }) as NativeRpcRequest} />); await screen.findByText('notes'); expect(document.body.textContent).not.toContain('private-'); expect(screen.queryByRole('button', { name: /^OAuth 授权/ })).toBeNull()
  })
  it('keeps an OAuth flow when native cancellation returns ok false', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ ...server, auth: 'oauth' }]); const request = vi.fn().mockImplementation((method: string) => Promise.resolve(method.endsWith('.start') ? { ok: true, session_id: 'flow-a', auth_url: 'https://auth.example/authorize' } : method.endsWith('.cancel') ? { ok: false, error_message: 'not owner' } : { ok: true, status: 'pending' })); render(<McpPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText('notes'); fireEvent.click(screen.getByRole('button', { name: '查看 notes' })); fireEvent.click(screen.getByRole('button', { name: /^OAuth 授权/ })); await screen.findByRole('link', { name: '打开授权页面' }); await waitFor(() => expect((screen.getByRole('button', { name: '取消授权' }) as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(screen.getByRole('button', { name: '取消授权' })); await screen.findByText('无法确认授权已取消，请检查连接后重试。'); expect(screen.getByRole('link', { name: '打开授权页面' })).toBeTruthy(); expect(screen.queryByText('授权已取消。')).toBeNull()
  })
  it('renders native v1.0 server descriptions in the installed MCP inventory', async () => {
    vi.mocked(mcpService.list).mockResolvedValue([{ ...server, description: '笔记工作区连接' }])
    render(<McpPanel profile="owner" />)
    await screen.findByText(/笔记工作区连接/)
  })

})

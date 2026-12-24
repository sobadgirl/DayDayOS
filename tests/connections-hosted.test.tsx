// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HostedConnectorsPanel } from '../src/features/connections/HostedConnectorsPanel'
import { connectorError, hostedService, safeAuthorizationUrl } from '../src/features/connections/hosted-service'
import type { NativeRpcRequest } from '../src/features/connections/types'
afterEach(cleanup)
const account = { connection_id: 'native-account', connector: 'documents', label: '工作账号', alias: 'work', status: 'active', active: true }
const responses: Record<string, unknown> = {
  'connectors.list': { available: true, connectors: [{ connector: 'documents', enabled: true, connected: true, connection_status: 'active' }] },
  'connectors.catalog': { connectors: [{ slug: 'documents', name: '文档服务', description: '原生目录中的应用' }, { slug: 'calendar', name: '日历服务', description: '另一个应用' }] },
  'connectors.accounts': { accounts: [account] }, 'connectors.policy.get': { layers: [{ kind: 'member', revision: 'revision-1', body: { mode: 'unrestricted' } }] },
  'connectors.accounts.remove': { status: 'removed' }, 'connectors.accounts.rename': account,
  'connectors.connect': { op_id: 'op-native', seq: 1, deadline_at: 9999999999, settled: false, targets: [{ name: 'documents', kind: 'connector', state: 'initiated', connect_url: 'https://auth.example/connect' }] },
  'connectors.operation.status': { op_id: 'op-native', seq: 2, deadline_at: 9999999999, settled: false, targets: [{ name: 'documents', kind: 'connector', state: 'initiated' }] },
  'connectors.operation.wake': { status: 'ok' }, 'connection.respond': { status: 'ok', settled: true }, 'connectors.policy.set': { revision: 'revision-2' }
}
const rpc = () => vi.fn().mockImplementation((method: string) => Promise.resolve(responses[method]))
describe('generic Hermes hosted connectors', () => {
  it('uses native account owner and explicit profile for every operation without Notion special cases', async () => {
    const request = rpc(), api = hostedService(request as NativeRpcRequest, 'designer')
    await api.list(); await api.catalog(); await api.accounts(); await api.connect('calendar'); await api.connect('documents', true, account); await api.status('operation'); await api.wake('operation'); await api.stopWaiting('operation'); await api.remove('id'); await api.rename('id', 'renamed'); await api.setEnabled('documents', false, 'revision')
    for (const [, params] of request.mock.calls) expect(params.profile).toBe('designer')
    expect(request).toHaveBeenCalledWith('connectors.connect', { profile: 'designer', owner: { type: 'account' }, connectors: ['documents'], reconnect: true, connection_id: 'native-account' })
    expect(request).toHaveBeenCalledWith('connectors.policy.set', { profile: 'designer', change: { type: 'connector', connector: 'documents', enabled: false }, expected_revision: 'revision' })
  })
  it('reconnects an unnamed account by native connection id', async () => {
    const request = rpc(); await hostedService(request as NativeRpcRequest, 'owner').connect('documents', true, { ...account, alias: undefined })
    expect(request).toHaveBeenCalledWith('connectors.connect', expect.objectContaining({ reconnect: true, connection_id: 'native-account' })); expect(request.mock.calls[0][1]).not.toHaveProperty('alias')
  })
  it('renders real catalog entries and confirms account removal', async () => {
    const request = rpc(); render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText('文档服务'); expect(screen.queryByText('Notion')).toBeNull(); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' }))
    fireEvent.click(screen.getByRole('button', { name: '断开账号' })); expect(request.mock.calls.some(([method]) => method === 'connectors.accounts.remove')).toBe(false); fireEvent.click(screen.getByRole('button', { name: '确认断开账号' })); await waitFor(() => expect(request).toHaveBeenCalledWith('connectors.accounts.remove', { profile: 'owner', connection_id: 'native-account' }))
  })
  it('starts native authorization, carries its safe link across snapshots, and stops waiting explicitly', async () => {
    const request = rpc(); render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText('文档服务'); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' })); await screen.findByText('work'); fireEvent.click(screen.getByRole('button', { name: '重新授权' })); await screen.findByRole('link', { name: '打开 documents 授权页面' }); expect(request).toHaveBeenCalledWith('connectors.connect', expect.objectContaining({ profile: 'owner', owner: { type: 'account' }, connection_id: 'native-account' })); fireEvent.click(screen.getByRole('button', { name: '停止等待' })); await waitFor(() => expect(request).toHaveBeenCalledWith('connection.respond', { profile: 'owner', op_id: 'op-native', owner: { type: 'account' }, result: { settled_by: 'continue' } }))
  })
  it('reports alias edits as dirty, clears on cancel, and retains dirty after failed save', async () => {
    const request = rpc(), dirty = vi.fn(); request.mockImplementation((method: string) => method === 'connectors.accounts.rename' ? Promise.reject(new Error('private failure')) : Promise.resolve(responses[method])); render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} onDirtyChange={dirty} />); await screen.findByText('文档服务'); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' })); await screen.findByText('work'); fireEvent.click(screen.getByRole('button', { name: '修改账号别名' })); fireEvent.change(screen.getByLabelText('账号别名'), { target: { value: 'new-alias' } }); expect(dirty).toHaveBeenLastCalledWith(true); fireEvent.click(screen.getByRole('button', { name: '保存别名' })); await screen.findByRole('alert'); expect((screen.getByLabelText('账号别名') as HTMLInputElement).value).toBe('new-alias'); fireEvent.click(screen.getByRole('button', { name: '取消别名编辑' })); expect(dirty).toHaveBeenLastCalledWith(false)
  })
  it('shows native unavailable or auth failures instead of a fake empty account', async () => {
    const request = rpc(); request.mockImplementation((method: string) => Promise.resolve(method === 'connectors.list' ? { available: false, connectors: [] } : responses[method])); const view = render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText(/当前 Hermes 未启用账号托管的应用连接/); expect(screen.queryByText('日历服务')).toBeNull(); expect(request.mock.calls.some(([method]) => method === 'connectors.policy.get')).toBe(false); view.unmount()
    const denied = vi.fn().mockRejectedValue({ data: { reason: 'NEEDS_NOUS_AUTH' }, message: 'credential secret' }); render(<HostedConnectorsPanel profile="owner" request={denied as NativeRpcRequest} />); await screen.findByText('请先在 Hermes 官方客户端登录支持应用连接的 Nous 账号，再刷新。'); expect(document.body.textContent).not.toContain('credential secret')
  })
  it('uses fresh native member revision and respects organization locks', async () => {
    const request = rpc(); render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} />); await screen.findByText('文档服务'); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' })); await screen.findByText('work'); fireEvent.click(screen.getAllByRole('button', { name: '停用应用' })[0]); await waitFor(() => expect(request).toHaveBeenCalledWith('connectors.policy.set', { profile: 'owner', expected_revision: 'revision-1', change: { type: 'connector', connector: 'documents', enabled: false } }))
  })
  it('rejects unsafe URLs and maps sensitive errors to fixed messages', () => {
    expect(safeAuthorizationUrl('javascript:alert(1)')).toBeNull(); expect(safeAuthorizationUrl('https://auth.example/x')).toBe('https://auth.example/x'); expect(connectorError({ message: 'secret' }).message).not.toContain('secret')
  })

  it('keeps an independently loaded directory browsable when connection inventory fails, without unsafe writes', async () => {
    const request = rpc(); request.mockImplementation((method: string) => method === 'connectors.list' ? Promise.reject(new Error('private-inventory-failure')) : Promise.resolve(responses[method]))
    render(<HostedConnectorsPanel profile="designer" request={request as NativeRpcRequest} mode="catalog" />)
    await screen.findByText('日历服务')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getAllByText('连接状态未能读取')).toHaveLength(2)
    for (const button of screen.getAllByRole('button', { name: '连接账号' })) expect((button as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).not.toContain('private-inventory-failure')
    expect(request.mock.calls.some(([method]) => method === 'connectors.policy.get')).toBe(false)
  })

  it('shows catalog failures as failures rather than an empty available service list', async () => {
    const request = rpc(); request.mockImplementation((method: string) => method === 'connectors.catalog' ? Promise.reject({ data: { reason: 'CATALOG_UNAVAILABLE' }, message: 'private-directory-failure' }) : Promise.resolve(method === 'connectors.list' ? { available: true, connectors: [] } : method === 'connectors.accounts' ? { accounts: [] } : responses[method]))
    render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="catalog" />)
    await screen.findByRole('alert')
    expect(screen.queryByText('Hermes 当前没有返回可授权的官方应用目录。')).toBeNull()
    expect(document.body.textContent).not.toContain('private-directory-failure')
  })

  it('shows the public directory with no connected apps without requesting account-only policy', async () => {
    const request = rpc(); request.mockImplementation((method: string) => Promise.resolve(method === 'connectors.list' ? { available: true, connectors: [] } : method === 'connectors.accounts' ? { accounts: [] } : responses[method]))
    render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="catalog" />)
    await screen.findByText('日历服务')
    expect((screen.getAllByRole('button', { name: '连接账号' })[0] as HTMLButtonElement).disabled).toBe(false)
    expect(request.mock.calls.some(([method]) => method === 'connectors.policy.get')).toBe(false)
  })

  it('does not publish an old hosted authorization after the profile-keyed host switches BOT', async () => {
    let complete!: (value: unknown) => void
    const request = rpc(); request.mockImplementation((method: string) => method === 'connectors.connect' ? new Promise(resolve => { complete = resolve }) : Promise.resolve(responses[method]))
    const view = render(<HostedConnectorsPanel key="first" profile="first" request={request as NativeRpcRequest} />)
    await screen.findByText('文档服务'); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' }))
    await screen.findByText('work'); fireEvent.click(screen.getByRole('button', { name: '重新授权' }))
    await waitFor(() => expect(request).toHaveBeenCalledWith('connectors.connect', expect.objectContaining({ profile: 'first', connection_id: 'native-account' })))
    view.rerender(<HostedConnectorsPanel key="second" profile="second" request={request as NativeRpcRequest} />)
    await screen.findByText('文档服务'); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' }))
    await screen.findByText('work')
    await act(async () => complete(responses['connectors.connect']))
    expect(screen.queryByRole('link', { name: '打开 documents 授权页面' })).toBeNull()
    expect(request.mock.calls.some(([method, params]) => method === 'connectors.operation.status' && params.profile === 'second')).toBe(false)
  })

  it('separates connected account management from the browseable directory without remounting or refetching', async () => {
    const request = rpc()
    const view = render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="connected" />)
    await screen.findByText('文档服务')
    expect(screen.queryByText('日历服务')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' }))
    expect(screen.getByRole('button', { name: '断开账号' })).toBeTruthy()
    const reads = request.mock.calls.length
    view.rerender(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="catalog" />)
    expect(screen.getByText('日历服务')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '断开账号' })).toBeNull()
    expect(screen.queryByText('work')).toBeNull()
    expect(request.mock.calls).toHaveLength(reads)
  })

  it('preserves the hosted native authorization operation across mode changes', async () => {
    const request = rpc()
    const view = render(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="connected" />)
    await screen.findByText('文档服务'); fireEvent.click(screen.getByRole('button', { name: '管理 文档服务' }))
    await screen.findByText('work')
    fireEvent.click(screen.getByRole('button', { name: '重新授权' }))
    const link = await screen.findByRole('link', { name: '打开 documents 授权页面' })
    view.rerender(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="catalog" />)
    expect(screen.getByRole('link', { name: '打开 documents 授权页面' })).toBe(link)
    view.rerender(<HostedConnectorsPanel profile="owner" request={request as NativeRpcRequest} mode="connected" />)
    expect(screen.getByRole('link', { name: '打开 documents 授权页面' })).toBe(link)
    expect(request.mock.calls.filter(([method]) => method === 'connectors.connect')).toHaveLength(1)
    expect(request.mock.calls.some(([method]) => method === 'connection.respond')).toBe(false)
  })
})

import type { NativeRpcRequest } from './types'
export type HostedConnector = { connector: string; enabled: boolean; connected: boolean; connection_status: string | null; status_reason?: string | null }
export type HostedCatalogEntry = { slug: string; name: string; description: string; category?: string }
export type HostedAccount = { connection_id: string; connector: string; status: string; label: string; alias?: string | null; active: boolean; disabled?: boolean; created_at?: string; updated_at?: string }
export type HostedOperation = { op_id: string; seq: number; deadline_at: number; settled: boolean; settled_by?: string | null; targets: Array<{ name: string; kind: string; state: string; connect_url?: string | null; connection_id?: string | null; detail?: string | null }> }
export type HostedPolicy = { layers: Array<{ kind: string; revision: string; body: { mode: string; connectors?: string[]; disabled_connectors?: string[] } }> }
export const accountOwner = { type: 'account' } as const
export function connectorError(error: unknown): Error {
  const reason = (error as { data?: { reason?: string }; reason?: string } | undefined)?.data?.reason ?? (error as { reason?: string } | undefined)?.reason
  const messages: Record<string, string> = { NEEDS_NOUS_AUTH: '请先在 Hermes 官方客户端登录支持应用连接的 Nous 账号，再刷新。', CONNECTORS_UNAVAILABLE: '当前 Hermes 尚未启用账号托管的应用连接。仍可在“已安装”中添加自定义 MCP 或插件连接。', UNSUPPORTED_RUNTIME: '当前 Hermes 运行方式不支持账号托管的应用连接。', CATALOG_UNAVAILABLE: '官方应用连接目录暂时无法读取，请刷新重试。', ACCOUNTS_UNAVAILABLE: '已授权应用账号暂时无法读取，请刷新重试。', POLICY_UNAVAILABLE: '应用连接权限暂时无法读取，请刷新重试。', POLICY_CONFLICT: '连接权限已被其他窗口修改，请刷新后重试。', FORBIDDEN_SCOPE: '当前身份没有修改这个连接的权限。', ORG_ACCESS_DENIED: '组织策略不允许这个操作。', ALIAS_TAKEN: '这个账号别名已被使用，请换一个。', UNKNOWN_OPERATION: '本次授权已过期，请重新开始。' }
  return new Error(messages[reason ?? ''] ?? 'Hermes 应用连接操作未完成，请检查账号状态或连接后重试。')
}
export function hostedService(request: NativeRpcRequest, profile: string) {
  const call = async <T>(method: string, params: Record<string, unknown> = {}) => { try { return await request<T>(method, { ...params, profile }) } catch (e) { throw connectorError(e) } }
  return {
    list: () => call<{ available: boolean; connectors: HostedConnector[] }>('connectors.list', { owner: accountOwner }),
    catalog: () => call<{ connectors: HostedCatalogEntry[] }>('connectors.catalog'),
    accounts: () => call<{ accounts: HostedAccount[] }>('connectors.accounts'),
    policy: () => call<HostedPolicy>('connectors.policy.get'),
    // A repair must name the exact account. Aliases can be stale or reused while another
    // client is renaming; the native Desktop uses connection_id even for named accounts.
    connect: (slug: string, reconnect = false, account?: HostedAccount) => call<HostedOperation>('connectors.connect', { owner: accountOwner, connectors: [slug], reconnect, ...(reconnect && account ? { connection_id: account.connection_id } : account?.alias ? { alias: account.alias } : {}) }),
    status: (id: string) => call<HostedOperation>('connectors.operation.status', { owner: accountOwner, op_id: id }),
    wake: (id: string) => call('connectors.operation.wake', { owner: accountOwner, op_id: id }),
    stopWaiting: (id: string) => call('connection.respond', { owner: accountOwner, op_id: id, result: { settled_by: 'continue' } }),
    remove: (id: string) => call<{ status: string }>('connectors.accounts.remove', { connection_id: id }),
    rename: (id: string, alias: string) => call<HostedAccount>('connectors.accounts.rename', { connection_id: id, alias }),
    setEnabled: (slug: string, enabled: boolean, revision: string) => call('connectors.policy.set', { change: { type: 'connector', connector: slug, enabled }, expected_revision: revision })
  }
}
export function safeAuthorizationUrl(value: string | null | undefined): string | null {
  if (!value) return null
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.toString() : null } catch { return null }
}
export function organizationLocks(policy: HostedPolicy | null, slug: string): boolean {
  return policy?.layers.some(layer => layer.kind !== 'member' && (layer.body.mode === 'deny-all' || layer.body.mode === 'allow' && !layer.body.connectors?.includes(slug) || layer.body.mode === 'deny' && layer.body.disabled_connectors?.includes(slug))) ?? false
}

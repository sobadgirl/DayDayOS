import { nativeHttp } from '../../services/native-http'
import type { McpConfig, McpCreate, McpProbe, McpRestOAuthFlow, McpServer } from './types'
const pathFor = (name: string) => `/api/mcp/servers/${encodeURIComponent(name)}`
const safe = { sensitive: true }
const configMap = (config: { mcp_servers?: Record<string, McpConfig> }) => config.mcp_servers ?? {}
export function sameConfig(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length && ka.every(key => Object.hasOwn(b, key) && sameConfig((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}
export const mcpService = {
  list: async (profile: string) => (await nativeHttp<{ servers: McpServer[] }>('/api/mcp/servers', profile, safe)).servers,
  create: (profile: string, input: McpCreate) => nativeHttp<McpServer>('/api/mcp/servers', profile, { ...safe, method: 'POST', body: input }),
  remove: (profile: string, name: string) => nativeHttp<{ ok: boolean }>(pathFor(name), profile, { ...safe, method: 'DELETE' }),
  enabled: (profile: string, name: string, enabled: boolean) => nativeHttp<{ ok: boolean }>(`${pathFor(name)}/enabled`, profile, { ...safe, method: 'PUT', body: { enabled } }),
  test: (profile: string, name: string) => nativeHttp<McpProbe>(`${pathFor(name)}/test`, profile, { ...safe, method: 'POST' }),
  startOAuth: (profile: string, name: string) => nativeHttp<McpRestOAuthFlow>(`${pathFor(name)}/auth`, profile, { ...safe, method: 'POST' }),
  pollOAuth: (profile: string, flowId: string) => nativeHttp<McpRestOAuthFlow>(`/api/mcp/oauth/flows/${encodeURIComponent(flowId)}`, profile, safe),
  cancelOAuth: (profile: string, flowId: string) => nativeHttp<{ ok?: boolean }>(`/api/mcp/oauth/flows/${encodeURIComponent(flowId)}`, profile, { ...safe, method: 'DELETE' }),
  readEntry: async (profile: string, name: string) => {
    const entry = configMap(await nativeHttp<{ mcp_servers?: Record<string, McpConfig> }>('/api/config?include_defaults=false', profile, safe))[name]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('这个 MCP 配置已不存在，请刷新。')
    return entry
  },
  updateEntry: async (profile: string, name: string, baseline: McpConfig, next: McpConfig) => {
    // Official Desktop uses whole-map PUT. Re-read before merging so unrelated servers survive,
    // and reject a changed target rather than overwriting another client's edit. Not an atomic CAS.
    const current = configMap(await nativeHttp<{ mcp_servers?: Record<string, McpConfig> }>('/api/config?include_defaults=false', profile, safe))
    if (!sameConfig(current[name], baseline)) throw new Error('这个 MCP 已被其他窗口修改，请取消编辑并重新打开。')
    return nativeHttp<{ ok: boolean }>('/api/mcp/servers', profile, { ...safe, method: 'PUT', body: { servers: { ...current, [name]: next } } })
  }
}
export function parseEnvironment(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const index = line.indexOf('='); const key = line.slice(0, index).trim()
    if (index < 1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error('环境变量请每行填写 KEY=VALUE，不要填写引号包裹的整行。')
    env[key] = line.slice(index + 1)
  }
  return env
}

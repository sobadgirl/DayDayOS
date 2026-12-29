export type NativeRpcRequest = <T>(method: string, params: Record<string, unknown>) => Promise<T>
export type McpServer = { name: string; transport: string; url?: string | null; command?: string | null; args?: string[]; env?: Record<string, string>; headers?: Record<string, unknown> | null; auth?: string | null; enabled: boolean; tools?: string[] | null; source?: 'config' | 'plugin'; plugin?: string | null; description?: string | null }
export type McpRuntimeRow = { name: string; status: string; needs_auth?: boolean; error?: string | null }
export type McpServersStatusResult = { servers: McpRuntimeRow[] }
export type McpRestOAuthFlow = {
  flow_id: string
  server_name: string
  status: 'starting' | 'authorization_required' | 'approved' | 'error'
  authorization_url: string | null
  error: string | null
  tools?: Array<{ name: string; description?: string }>
}
export type McpConfig = Record<string, unknown>
/** Native Hermes optional-mcps catalog; configuration state is not connection health. */
export type McpCatalogEntry = {
  name: string
  description: string
  connector_slug?: string | null
  source: string
  transport: string
  auth_type: string
  required_env: Array<{ name: string; prompt: string; required: boolean }>
  command: string | null
  args: string[]
  url: string | null
  install_url: string | null
  install_ref: string | null
  bootstrap: string[]
  default_enabled: string[] | null
  post_install: string
  needs_install: boolean
  installed: boolean
  enabled: boolean
}
export type McpCatalogResponse = {
  entries: McpCatalogEntry[]
  diagnostics: Array<{ name: string; kind: string; message: string }>
}
export type McpCreate = { name: string; url?: string; command?: string; args?: string[]; env?: Record<string, string>; auth?: 'none' | 'header' | 'oauth'; bearer_token?: string }
export type McpProbe = { ok: boolean; error?: string; tools: Array<{ name: string; description?: string }>; prompts?: number; resources?: number }
export type McpOAuthStart = { ok: boolean; session_id: string; auth_url: string; flow: string }
export type McpOAuthPoll = { ok: boolean; status: 'pending' | 'approved' | 'error'; error_message?: string | null; tools?: Array<{ name: string; description?: string }> }

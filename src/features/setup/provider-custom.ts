import { invalid, loopback, ProviderSetupError, text, type NativeSetup } from './provider-native'
import { modelName } from './provider-catalog'

export type CustomSettings = { url: string; apiKey?: string; model?: string }
export type CustomAssignment = { provider: 'custom'; model: string; base_url: string; api_key: string }

function endpoint(input: string) {
  try {
    const url = new URL(input)
    if ((url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url.hostname))) &&
      !url.username && !url.password && !url.search && !url.hash) return url.href.replace(/\/+$/, '')
  } catch { /* Do not echo addresses or credentials. */ }
  throw new ProviderSetupError('请输入 HTTPS 服务地址，或这台电脑上的本地服务地址。')
}

/** Desktop's endpoint wizard uses GET /models discovery via providers/validate. The
 * custom-endpoints/validate route also submits an inference request and is intentionally unused. */
export async function discoverCustom(api: NativeSetup, input: CustomSettings): Promise<CustomAssignment> {
  const url = endpoint(input.url.trim())
  const key = input.apiKey?.trim() ?? ''
  const probe = await api.http('/api/providers/validate', 'POST', { key: 'OPENAI_BASE_URL', value: url, api_key: key })
  if (probe.reachable !== true || probe.ok !== true) throw new ProviderSetupError('无法连接这个服务，请检查地址和密钥。')
  const resolved = endpoint(text(probe.resolved_base_url) || url)
  const alternate = /\/v1$/i.test(url) ? url.slice(0, -3).replace(/\/+$/, '') : url + '/v1'
  if (resolved !== url && resolved !== alternate) throw invalid()
  const models = Array.isArray(probe.models) ? probe.models.map(modelName).filter(Boolean) : []
  const model = input.model?.trim() ? modelName(input.model) : models.length === 1 ? models[0] : ''
  if (!model || model === key) throw new ProviderSetupError('请填写要使用的模型名称。')
  return { provider: 'custom', model, base_url: resolved, api_key: key }
}

import { desktopBridge } from '../../services/desktop'
import type { ModelSelection } from '../chat-composer/model-service'
import { invalid, record, text, type Row, type NativeSetup } from './provider-native'

export type ProviderChoice = {
  id: string
  provider: string
  label: string
  method: 'oauth' | 'apiKey' | 'custom' | 'unsupported'
  connected: boolean
  methodLabel?: string
  shared?: boolean
  reason?: string
}

export type Entry = ProviderChoice & { key?: string; flow?: 'device_code' | 'pkce' }
export type ExistingService = {
  provider: string
  label: string
  current: boolean
  model?: string
  needsLogin: boolean
}

const labels = new Map([
  ['openai-codex', 'ChatGPT / Codex'], ['nous', 'Nous Portal'], ['minimax-oauth', 'MiniMax'],
  ['gemini', 'Gemini'], ['qwen-oauth', 'Qwen Code'], ['claude-code', 'Claude Code'], ['custom', '本地或自定义服务'],
])
export const slug = (value: unknown) => /^[a-z0-9][a-z0-9_.:-]{0,99}$/i.test(text(value)) ? text(value) : ''
// Hermes also generates names such as custom:local-(127.0.0.1:18090).
export const modelProvider = (value: unknown) =>
  /^custom:[\p{L}\p{N}_.:()-]{1,100}$/u.test(text(value)) ? text(value) : slug(value)
export const modelName = (value: unknown) => /^[^\s\p{Cc}?#&=]{1,255}$/u.test(text(value)) ? text(value) : ''
export const nameOf = (provider: string, name?: unknown) =>
  labels.get(provider) ?? (/^[\p{L}\p{N} .:+()（）/_-]{1,90}$/u.test(text(name)) ? text(name) : provider)

function rows(data: Row) {
  if (!Array.isArray(data.providers)) throw invalid()
  return data.providers.map(record).filter((r): r is Row => !!r)
}

export const modelRows = async (api: NativeSetup, refresh = false, explicitOnly = true) => rows(await api.rpc('model.options', {
  explicit_only: explicitOnly, include_unconfigured: !explicitOnly, ...(refresh && { refresh: true }),
}))

export function matchProvider(models: Row[], id: string) {
  const exact = models.find(r => r.slug === id)
  if (exact || !id || id === 'auto') return exact
  const matches = models.filter(r => Array.isArray(r.aliases) && r.aliases.includes(id))
  return matches.length === 1 ? matches[0] : undefined
}

// Only keep the address inside the setup operation. A bare "custom" pin and
// model name alone do not distinguish two servers offering the same model.
export type SavedModel = ModelSelection & { baseUrl?: string; owner?: string }
export const endpointUrl = (value: unknown) => text(value).replace(/\/+$/, '')

export function savedProvider(models: Row[], pin: SavedModel) {
  if (pin.provider !== 'custom') return matchProvider(models, pin.provider)
  // With explicit_only Hermes 1.1 can emit both an unauthenticated
  // configured-current placeholder and the real, named endpoint. Resolve the
  // owner by address before checking model availability or credentials.
  const placeholder = models.find(r => r.slug === 'custom' && r.source === 'configured-current' && r.authenticated === false)
  const owners = models.filter(r => r.is_current === true && (
    (r.is_user_defined === true && pin.baseUrl && endpointUrl(r.api_url) === pin.baseUrl) ||
    (!placeholder && r.source === 'local-runtime' && !r.api_url)
  ))
  const owner = owners.length === 1 ? owners[0] : undefined
  if (!owner || !modelProvider(owner.slug) || (pin.owner && owner.slug !== pin.owner) || !usable(owner, pin.model)) return placeholder
  return owner
}

export function matchesService(models: Row[], expected: Row, provider: string) {
  // Named endpoints report the generic adapter in runtime checks and receipts.
  if (provider === 'custom') return expected.is_current === true &&
    (expected.is_user_defined === true || expected.source === 'local-runtime')
  return matchProvider(models, provider) === expected
}

export const guest = (pin: ModelSelection) => pin.provider === 'nous' && pin.model === 'nous/welcome'

// An OAuth card and an API key can belong to the same provider. The default
// profile's picker reports providers once, independent of their login methods.
export async function existingServices(api: NativeSetup, pin: SavedModel) {
  const models = await modelRows(api)
  const current = pin.provider && pin.provider !== 'auto' && !guest(pin) ? savedProvider(models, pin) : undefined
  const services = new Map<string, ExistingService>()
  for (const row of models) {
    const provider = modelProvider(row.slug)
    if (!provider || provider === 'auto' || row.free_tier_row === true || services.has(provider)) continue
    if (provider === 'nous' && Array.isArray(row.models) && row.models.length &&
        row.models.every(model => model === 'nous/welcome')) continue
    const needsLogin = row.authenticated !== true || row.reauth_required === true
    if (needsLogin && row !== current && !row.reauth_required) continue
    services.set(provider, {
      provider, label: nameOf(provider, row.name), current: row === current, needsLogin,
      ...(row === current && { model: modelName(pin.model) }),
    })
  }
  return [...services.values()].sort((a, b) => Number(b.current) - Number(a.current))
}

export function usable(row: Row | undefined, model: string) {
  return row?.authenticated === true && !row.reauth_required && !row.free_tier_row &&
    Array.isArray(row.models) && row.models.includes(model) &&
    !(Array.isArray(row.unavailable_models) && row.unavailable_models.includes(model))
}

export const accounts = async (api: NativeSetup) => rows(await api.http('/api/providers/oauth'))
export function signedIn(row: Row | undefined) {
  const status = record(row?.status)
  return status?.logged_in === true && status.expired !== true && status.auth_verified !== false && status.free_tier !== true
}

// The bundled backend has no Google Desktop OAuth client of its own. This
// restriction is only for starting a new account flow, never Gemini API keys.
export async function blockedGoogleLogin(provider: string) {
  if (!/^(?:google-ai-ultra|google-account|solstice(?:-oauth)?)$/i.test(provider)) return false
  const managed = desktopBridge()?.setup?.managedRuntime
  if (!managed) return false
  try { return await managed() !== false } catch { return true }
}

export const googleLoginHelp = '这里暂时无法登录 Google 账号。请返回列表，选择可用的 AI 服务。'

// /api/env also contains arbitrary custom variables and masked values. Extract only the
// provider catalog's primary credential binding. A shared key may have several owners.
function primaryKeys(env: Row, models: Row[]) {
  const keys = new Map<string, { key: string; label: string; shared: boolean; set: boolean }>()
  for (const [key, raw] of Object.entries(env)) {
    const info = record(raw)
    if (!info || info.category !== 'provider' || info.custom || info.channel_managed || info.is_password !== true ||
      !/^[A-Z][A-Z0-9_]{1,120}$/.test(key) || /_(?:BASE_URL|URL|PATH|REGION|PROFILE)$/.test(key)) continue
    const owners = Array.isArray(info.provider_profiles) && info.provider_profiles.length
      ? info.provider_profiles.map(record) : [{ ...info, primary: info.provider_primary }]
    for (const owner of owners) {
      const provider = slug(owner?.provider)
      if (!provider || !owner) continue
      const model = matchProvider(models, provider)
      if (provider === 'gemini' && !model) continue
      if (model?.auth_type && model.auth_type !== 'api_key') continue
      if (owner.primary !== true && (owner.primary === false || model?.key_env !== key)) continue
      if (model?.key_env && model.key_env !== key) continue
      keys.set(provider, { key, label: nameOf(provider, owner.provider_label ?? model?.name), shared: owners.length > 1, set: info.is_set === true })
    }
  }
  // Desktop also accepts the picker catalog's registered key_env. Older env metadata
  // can lack the provider grouping, but a user-defined variable is never a target.
  for (const row of models) {
    const provider = slug(row.slug)
    const key = text(row.key_env)
    const info = record(env[key])
    if (!provider || keys.has(provider) || row.auth_type !== 'api_key' || row.is_user_defined ||
      !/^[A-Z][A-Z0-9_]*_(?:KEY|TOKEN|SECRET)$/.test(key) || info?.custom || info?.channel_managed ||
      (info && (info.category !== 'provider' || info.is_password !== true || info.provider && info.provider !== provider))) continue
    keys.set(provider, { key, label: nameOf(provider, row.name), shared: false, set: info?.is_set === true })
  }
  return keys
}

export async function catalog(api: NativeSetup) {
  const [models, auth, env] = await Promise.all([modelRows(api, false, false), accounts(api), api.http('/api/env')])
  const entries = new Map<string, Entry>()
  const add = (entry: Entry) => entries.set(entry.id, entry)
  const keys = primaryKeys(env, models)
  for (const row of auth) {
    const provider = slug(row.id)
    if (!provider) continue
    const connected = signedIn(row)
    const blocked = !connected && await blockedGoogleLogin(provider)
    const flow = !blocked && (row.flow === 'device_code' || row.flow === 'pkce') ? row.flow : undefined
    // These two status cards reflect different existing credentials. Signing
    // in on the Claude website does not populate either of them.
    const existingClaude = row.flow === 'external' && (provider === 'anthropic' || provider === 'claude-code')
    const reason = blocked && keys.has('gemini') ? googleLoginHelp : existingClaude
      ? provider === 'claude-code'
        ? '请先在这台电脑上的 Claude Code 中登录，再回来选择它。'
        : '这里仅能使用已在 Hermes 中授权的 Anthropic 账号。' +
          (keys.has('anthropic') ? '如果你有密钥，请返回列表，选择标有「API 密钥」的 Anthropic。' : '请选择其他 AI 服务。')
      : '暂时无法在这里登录这项服务，请选择其他 AI 服务。'
    add({
      id: 'oauth:' + provider, provider, label: nameOf(provider, row.name), connected, flow,
      method: flow || connected ? 'oauth' : 'unsupported',
      ...(existingClaude && { methodLabel: connected ? '已有授权' : provider === 'claude-code' ? '需先登录 Claude Code' : '仅限已授权账号' }),
      ...(!flow && !connected && { reason }),
    })
  }
  for (const [provider, info] of keys) {
    const row = matchProvider(models, provider)
    add({ id: 'apiKey:' + provider, provider, label: info.label, method: 'apiKey', key: info.key,
      connected: row?.authenticated === true || (info.set && row?.authenticated !== false), shared: info.shared })
  }
  // Keep cloud SDK, local, managed and other catalog-only rows visible with a clear limitation.
  for (const row of models) {
    const provider = modelProvider(row.slug)
    if (!provider || provider === 'custom' || entries.has('oauth:' + provider) || entries.has('apiKey:' + provider)) continue
    const connected = row.authenticated === true
    add({ id: 'model:' + provider, provider, label: nameOf(provider, row.name), connected,
      method: connected ? 'oauth' : 'unsupported',
      ...(!connected && { reason: '这台电脑暂时无法连接这项服务，请选择其他 AI 服务。' }) })
  }
  // A clean client may be talking to an incomplete installation. In particular,
  // /api/env can advertise GEMINI_API_KEY even when the Google plugin is absent.
  const order = ['oauth:openai-codex', 'oauth:minimax-oauth', 'apiKey:gemini']
  for (const id of order) {
    const provider = id.split(':')[1]
    if (entries.has(id) || entries.has('model:' + provider)) continue
    const label = nameOf(provider)
    add({ id, provider, label, method: 'unsupported', connected: false,
      reason: '这台电脑暂时无法使用 ' + label + '，请选择其他 AI 服务。' })
  }
  add({ id: 'custom', provider: 'custom', label: nameOf('custom'), method: 'custom', connected: false })
  const rank = (entry: Entry) => {
    const index = order.findIndex(id => id === entry.id || entry.id === 'model:' + id.split(':')[1])
    return index < 0 ? order.length : index
  }
  return new Map([...entries].sort(([, a], [, b]) => rank(a) - rank(b)))
}

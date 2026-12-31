export type ChatMode = 'bot' | 'session'

export const DEFAULT_CHAT_MODE: ChatMode = 'bot'
export const PRIMARY_BOT_PROFILE = 'default'
export const PRIMARY_BOT_CHAT_TITLE = 'Bot Chat'

export type AppConfig = {
  chatMode: ChatMode
}

const APP_CONFIG_URL = '/api/plugins/daydayos/app-config'

export function normalizeChatMode(value: unknown): ChatMode {
  return value === 'session' || value === 'bot' ? value : DEFAULT_CHAT_MODE
}

export function isPrimaryBotProfile(profile?: string | null): boolean {
  return (profile ?? '').trim() === PRIMARY_BOT_PROFILE
}

export function isHiddenInChatMode(chatMode: ChatMode, profile?: string | null): boolean {
  return chatMode === 'bot' && isPrimaryBotProfile(profile)
}

/** Reads `~/.daydayos/config.yaml` via the DayDayOS Hermes plugin. Defaults to `bot` if unset or unavailable. */
export async function fetchAppConfig(signal?: AbortSignal): Promise<AppConfig> {
  try {
    const response = await fetch(APP_CONFIG_URL, {
      credentials: 'include',
      cache: 'no-store',
      signal,
    })
    if (!response.ok) return { chatMode: DEFAULT_CHAT_MODE }
    const data = await response.json() as { chatMode?: unknown }
    return { chatMode: normalizeChatMode(data?.chatMode) }
  } catch {
    return { chatMode: DEFAULT_CHAT_MODE }
  }
}

/** Persists `chat_mode` into `~/.daydayos/config.yaml` (preserving all other keys). */
export async function saveAppConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const response = await fetch(APP_CONFIG_URL, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    let detail = ''
    try {
      const payload = await response.json() as { detail?: unknown }
      if (typeof payload?.detail === 'string') detail = payload.detail
    } catch { /* ignore parse failure */ }
    throw new Error(detail ? `保存工作模式失败：${detail}` : `保存工作模式失败（HTTP ${response.status}）。请确认已重启加载最新 DayDayOS 插件。`)
  }
  const data = await response.json() as { chatMode?: unknown }
  return { chatMode: normalizeChatMode(data?.chatMode) }
}

export type BotDirectoryViewMode = 'grouped' | 'flat'

const VIEW_MODE_KEY = 'daydayos.bot-directory.view-mode.v1'
const COLLAPSED_KEY = 'daydayos.bot-directory.collapsed-groups.v1'

export const BOT_DRAG_MIME = 'application/x-daydayos-bot-id'

export function readBotDirectoryViewMode(): BotDirectoryViewMode {
  try {
    const value = window.localStorage.getItem(VIEW_MODE_KEY)
    return value === 'flat' ? 'flat' : 'grouped'
  } catch {
    return 'grouped'
  }
}

export function writeBotDirectoryViewMode(mode: BotDirectoryViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_KEY, mode)
  } catch {
    // 展示偏好写入失败不影响功能
  }
}

export function readCollapsedBotGroups(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) out[key] = true
    }
    return out
  } catch {
    return {}
  }
}

export function writeCollapsedBotGroups(next: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next))
  } catch {
    // 展示偏好写入失败不影响功能
  }
}

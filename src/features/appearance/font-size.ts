/** 三类全局字号偏好（系统文字 / 对话文字 / 编辑器文字），仅存本机浏览器并直接写入 :root CSS 变量。 */
export type FontSizeSettings = {
  system: number
  chat: number
  editor: number
}

export const FONT_SIZE_STORAGE_KEY = 'daydayos.appearance.fontSizes'

export const DEFAULT_FONT_SIZES: FontSizeSettings = {
  system: 14,
  chat: 14,
  editor: 15.5,
}

export const FONT_SIZE_RANGES = {
  system: { min: 12, max: 18, step: 0.5 },
  chat: { min: 12, max: 22, step: 0.5 },
  editor: { min: 12, max: 24, step: 0.5 },
} as const

function clamp(value: unknown, key: keyof FontSizeSettings): number {
  const range = FONT_SIZE_RANGES[key]
  const fallback = DEFAULT_FONT_SIZES[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const stepped = Math.round(value / range.step) * range.step
  return Math.min(range.max, Math.max(range.min, Number(stepped.toFixed(1))))
}

export function normalizeFontSizes(input?: Partial<Record<keyof FontSizeSettings, unknown>> | null): FontSizeSettings {
  return {
    system: clamp(input?.system, 'system'),
    chat: clamp(input?.chat, 'chat'),
    editor: clamp(input?.editor, 'editor'),
  }
}

export function readFontSizes(): FontSizeSettings {
  try {
    const raw = globalThis.localStorage?.getItem(FONT_SIZE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_FONT_SIZES }
    const parsed = JSON.parse(raw) as Partial<Record<keyof FontSizeSettings, unknown>>
    return normalizeFontSizes(parsed)
  } catch {
    return { ...DEFAULT_FONT_SIZES }
  }
}

export function isDefaultFontSizes(settings: FontSizeSettings): boolean {
  return settings.system === DEFAULT_FONT_SIZES.system
    && settings.chat === DEFAULT_FONT_SIZES.chat
    && settings.editor === DEFAULT_FONT_SIZES.editor
}

export function applyFontSizes(settings: FontSizeSettings) {
  const root = globalThis.document?.documentElement
  if (!root) return
  root.style.setProperty('--ui-font-size', `${settings.system}px`)
  root.style.setProperty('--ui-font-delta', `${settings.system - DEFAULT_FONT_SIZES.system}px`)
  root.style.setProperty('--chat-font-size', `${settings.chat}px`)
  root.style.setProperty('--editor-font-size', `${settings.editor}px`)
}

export function saveFontSizes(settings: FontSizeSettings): FontSizeSettings {
  const next = normalizeFontSizes(settings)
  applyFontSizes(next)
  try {
    if (isDefaultFontSizes(next)) globalThis.localStorage?.removeItem(FONT_SIZE_STORAGE_KEY)
    else globalThis.localStorage?.setItem(FONT_SIZE_STORAGE_KEY, JSON.stringify(next))
  } catch { /* ignore storage errors */ }
  return next
}

export function formatFontSize(value: number): string {
  return Number.isInteger(value) ? `${value}px` : `${value.toFixed(1)}px`
}

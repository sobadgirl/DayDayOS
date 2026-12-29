/**
 * Controls whether the DayDayOS Hub entry is exposed in the UI.
 * Hidden by default; set `VITE_DAYDAYOS_ENABLE_HUB=true` (or `1`/`yes`/`on`) to enable.
 */
export function isHubEnabled(
  env: Record<string, string | boolean | undefined> = import.meta.env as Record<string, string | boolean | undefined>,
): boolean {
  const raw = env.VITE_DAYDAYOS_ENABLE_HUB
  if (typeof raw === 'boolean') return raw
  if (typeof raw !== 'string') return false
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase())
}

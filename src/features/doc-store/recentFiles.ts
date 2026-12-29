/*
 * 最近打开文件的本地记录：按项目键保存在 localStorage，最多保留 50 条，按打开时间倒序去重。
 * 存储不可用或数据损坏时静默降级，不影响搜索或打开文件。
 */

export type RecentFileEntry = {
  path: string
  name: string
  openedAt: number
}

export type RecentGroupLabel = '今天' | '昨天' | '上周' | '过去 30 天' | '更早'

const STORAGE_PREFIX = 'daydayos.recentFiles.'
const MAX_RECENT_FILES = 50
const GROUP_ORDER: readonly RecentGroupLabel[] = ['今天', '昨天', '上周', '过去 30 天', '更早']

function normalizePath(raw: string, root?: string): string {
  const cleaned = raw.trim().replace(/\\/g, '/')
  if (!cleaned) return ''
  const isAbs = cleaned.startsWith('/')
  const joined = !isAbs && root?.trim()
    ? `${root.trim().replace(/\\/g, '/').replace(/\/+$/, '')}/${cleaned.replace(/^\/+/, '')}`
    : cleaned
  const collapsed = joined.replace(/\/{2,}/g, '/')
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed
}

function baseNameOf(filePath: string): string {
  const trimmed = filePath.replace(/\/+$/, '')
  return trimmed.split('/').filter(Boolean).at(-1) || filePath
}

function storageKey(projectKey: string): string {
  return `${STORAGE_PREFIX}${projectKey}`
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readRecentFiles(projectKey: string): RecentFileEntry[] {
  const key = projectKey.trim()
  if (!key) return []
  const store = safeStorage()
  if (!store) return []
  let raw: string | null
  try {
    raw = store.getItem(storageKey(key))
  } catch {
    return []
  }
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const entries: RecentFileEntry[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const record = item as Partial<RecentFileEntry>
      if (typeof record.path !== 'string') continue
      const path = normalizePath(record.path)
      if (!path || seen.has(path)) continue
      const openedAt = typeof record.openedAt === 'number' && Number.isFinite(record.openedAt)
        ? record.openedAt
        : 0
      const name = typeof record.name === 'string' && record.name.trim()
        ? record.name.trim()
        : baseNameOf(path)
      seen.add(path)
      entries.push({ path, name, openedAt })
    }
    entries.sort((a, b) => b.openedAt - a.openedAt)
    return entries.slice(0, MAX_RECENT_FILES)
  } catch {
    return []
  }
}

export function recordRecentFile(projectKey: string, filePath: string, root?: string): void {
  const key = projectKey.trim()
  if (!key) return
  const normalized = normalizePath(filePath, root)
  if (!normalized) return
  const store = safeStorage()
  if (!store) return
  const existing = readRecentFiles(key).filter(entry => normalizePath(entry.path, root) !== normalized)
  const next: RecentFileEntry[] = [
    { path: normalized, name: baseNameOf(normalized), openedAt: Date.now() },
    ...existing,
  ].slice(0, MAX_RECENT_FILES)
  try {
    store.setItem(storageKey(key), JSON.stringify(next))
  } catch {
    // localStorage 满或受限时静默忽略
  }
}

export function groupRecentLabel(openedAt: number, now = Date.now()): RecentGroupLabel {
  const ref = new Date(now)
  const startOfToday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()).getTime()
  if (openedAt >= startOfToday) return '今天'
  const startOfYesterday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 1).getTime()
  if (openedAt >= startOfYesterday) return '昨天'
  const startOfLastWeek = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 7).getTime()
  if (openedAt >= startOfLastWeek) return '上周'
  const startOfLast30Days = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 30).getTime()
  if (openedAt >= startOfLast30Days) return '过去 30 天'
  return '更早'
}

export { GROUP_ORDER as RECENT_GROUP_ORDER }

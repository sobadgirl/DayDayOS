import type { SessionIndexStatus } from '../../app/hooks/useSessionIndex'
import type { BotDirectoryMetrics, CronMetricValue, McpMetricValue, Metric } from './metrics-types'

type PluginProfileMetricsRow = {
  model?: { model?: unknown; provider?: unknown } | null
  skills?: unknown
  projects?: unknown
  projectsError?: unknown
  cron?: { total?: unknown; running?: unknown } | null
  cronError?: unknown
  mcp?: { installed?: unknown; enabled?: unknown } | null
  mcpError?: unknown
}

export type BotDirectorySummary = Required<Pick<BotDirectoryMetrics, 'skills' | 'projects' | 'cron' | 'mcp' | 'model'>>

function parseCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function parseCron(row: PluginProfileMetricsRow, previous?: CronMetricValue): Metric<CronMetricValue> {
  if (row.cronError || row.cron === null) return { status: 'error', value: previous }
  const total = parseCount(row.cron?.total)
  const running = parseCount(row.cron?.running)
  if (total === undefined || running === undefined) return { status: 'error', value: previous }
  return { status: 'ready', value: { total, running } }
}

function parseMcp(row: PluginProfileMetricsRow, previous?: McpMetricValue): Metric<McpMetricValue> {
  if (row.mcpError || row.mcp === null) return { status: 'error', value: previous }
  const installed = parseCount(row.mcp?.installed)
  const enabled = parseCount(row.mcp?.enabled)
  if (installed === undefined || enabled === undefined) return { status: 'error', value: previous }
  return { status: 'ready', value: { installed, enabled } }
}

function parseProjects(row: PluginProfileMetricsRow, previous?: number): Metric<number> {
  if (row.projectsError || row.projects === null) return { status: 'error', value: previous }
  const count = parseCount(row.projects)
  return count === undefined ? { status: 'error', value: previous } : { status: 'ready', value: count }
}

function parseModel(row: PluginProfileMetricsRow): Metric<{ model: string; provider?: string }> {
  if (!row.model) return { status: 'ready', value: undefined }
  const model = typeof row.model.model === 'string' && row.model.model.trim() ? row.model.model.trim() : undefined
  if (!model) return { status: 'ready', value: undefined }
  const provider = typeof row.model.provider === 'string' && row.model.provider.trim() ? row.model.provider.trim() : undefined
  return { status: 'ready', value: { model, provider } }
}

export async function loadBotDirectoryMetricsBatch(
  profiles: string[],
  signal?: AbortSignal,
  previous: Record<string, BotDirectorySummary> = {},
): Promise<Record<string, BotDirectorySummary>> {
  signal?.throwIfAborted()
  const url = new URL('/api/plugins/daydayos/bot-metrics', window.location.origin)
  if (profiles.length) url.searchParams.set('profiles', profiles.join(','))
  const response = await fetch(`${url.pathname}${url.search}`, { method: 'GET', credentials: 'include', signal })
  signal?.throwIfAborted()
  if (!response.ok) throw new Error(`读取 BOT 统计失败（HTTP ${response.status}）。`)
  const payload = await response.json() as { profiles?: Record<string, PluginProfileMetricsRow> }
  signal?.throwIfAborted()
  const rawProfiles = payload && typeof payload === 'object' && payload.profiles && typeof payload.profiles === 'object' && !Array.isArray(payload.profiles)
    ? payload.profiles
    : null
  if (!rawProfiles) throw new Error('DayDayOS 插件未返回有效的 BOT 统计数据。')

  const result: Record<string, BotDirectorySummary> = {}
  for (const profile of profiles) {
    const row = rawProfiles[profile]
    const prev = previous[profile]
    if (!row || typeof row !== 'object') {
      result[profile] = {
        skills: { status: 'error', value: prev?.skills.value },
        projects: { status: 'error', value: prev?.projects.value },
        cron: { status: 'error', value: prev?.cron.value },
        mcp: { status: 'error', value: prev?.mcp.value },
        model: { status: 'error', value: prev?.model.value },
      }
      continue
    }
    const skillCount = parseCount(row.skills)
    result[profile] = {
      skills: skillCount === undefined ? { status: 'error', value: prev?.skills.value } : { status: 'ready', value: skillCount },
      projects: parseProjects(row, prev?.projects.value),
      cron: parseCron(row, prev?.cron.value),
      mcp: parseMcp(row, prev?.mcp.value),
      model: parseModel(row),
    }
  }
  return result
}

/** The native index total excludes cron and archived sessions; a loaded page length is never a total. */
export function sessionCountMetric(state?: SessionIndexStatus): Metric<number> {
  const value = typeof state?.total === 'number' && Number.isSafeInteger(state.total) && state.total >= 0 ? state.total : undefined
  if (state?.error) return { status: 'error', value }
  if (!state?.loaded || state.loading || state.refreshing) return { status: 'loading', value }
  return { status: 'ready', value }
}

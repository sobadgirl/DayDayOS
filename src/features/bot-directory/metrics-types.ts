export type Metric<T> = { status: 'loading' | 'ready' | 'error'; value?: T }
export type CronMetricValue = { total: number; running: number }
export type McpMetricValue = { installed: number; enabled: number }
export type BotDirectoryMetrics = {
  skills: Metric<number>
  sessions: Metric<number>
  projects?: Metric<number>
  cron?: Metric<CronMetricValue>
  mcp?: Metric<McpMetricValue>
  model: Metric<{ model: string; provider?: string }>
}

import { ArrowUpRight, Loader2, MessageSquare, Mic, RotateCcw } from 'lucide-react'
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { BotAvatar } from './BotAvatar'
import { BotCardHubMark, BotCardHubUpdatePill } from './HubVersionBadge'
import type { HubProfileManagedStatus } from '../features/hub/service'
import type { Bot } from '../domain/types'
import type { BotDirectoryMetrics, CronMetricValue, McpMetricValue, Metric } from '../features/bot-directory/metrics-types'
import { botRoleDescription } from '../features/bot-directory/presentation'
import { defaultBotCoverUrl } from '../features/bot-directory/bot-covers'

export type BotCardProps = {
  bot: Bot
  selected: boolean
  onOpen: () => void
  onChat?: () => void
  onDetails?: () => void
  onTagClick?: (tag: string) => void
  dialogOpen?: boolean
  metrics?: BotDirectoryMetrics
  onRetryMetrics?: () => void
  /** 卡片底部的标签控件（BOT 页传入）。 */
  tagControl?: ReactNode
  hubStatus?: HubProfileManagedStatus
  selection?: { checked: boolean; disabled: boolean; toggle: () => void }
}

function StatSpinner() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 4500)
    return () => window.clearTimeout(timer)
  }, [])
  if (slow) return <b title="统计读取较慢，可点击刷新重试" style={{ color: 'var(--mute)' }}>—</b>
  return <Loader2 size={13} className="bd-stat-spinner" aria-label="读取中" />
}

function StatValue({ metric }: { metric?: Metric<number> }) {
  if (!metric) return <b>未提供</b>
  if (metric.status === 'error') return <b className="is-error">失败</b>
  if (typeof metric.value === 'number' && Number.isSafeInteger(metric.value) && metric.value >= 0) {
    return <b>{metric.value.toLocaleString('zh-CN')}</b>
  }
  return metric.status === 'loading' ? <StatSpinner /> : <b>未提供</b>
}

function PairValue({ metric, kind }: { metric?: Metric<CronMetricValue> | Metric<McpMetricValue>; kind: 'cron' | 'mcp' }) {
  if (!metric) return <b>未提供</b>
  if (metric.status === 'error') return <b className="is-error">失败</b>
  if (!metric.value) return metric.status === 'loading' ? <StatSpinner /> : <b>未提供</b>
  const primary = kind === 'cron' ? (metric.value as CronMetricValue).running : (metric.value as McpMetricValue).enabled
  const secondary = kind === 'cron' ? (metric.value as CronMetricValue).total : (metric.value as McpMetricValue).installed
  return <b className={`bd-stat-pair${primary > 0 ? ' is-active' : ''}`}>{primary.toLocaleString('zh-CN')}<span>/{secondary.toLocaleString('zh-CN')}</span></b>
}

export function BotCard({ bot, selected, onOpen, onChat, onDetails, onTagClick, dialogOpen, metrics, tagControl, hubStatus, selection, onRetryMetrics }: BotCardProps) {
  const id = useId(), description = botRoleDescription(bot.description)
  const tags = bot.tags ?? []
  const failed = Boolean(metrics && Object.entries(metrics).some(([key, metric]) => key !== 'model' && metric?.status === 'error'))
  const activateCard = () => { if (!selection?.disabled) (selection?.toggle ?? onOpen)() }
  return <article className={`bd-bot-card ${selected || selection?.checked ? 'is-selected' : ''}`} style={{ '--bot-accent': bot.accent || 'var(--accent)' } as CSSProperties}>
    <div role="button" tabIndex={selection?.disabled ? -1 : 0} className="bd-card-open" onClick={activateCard} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); activateCard() } }} aria-disabled={selection?.disabled} aria-pressed={selection?.checked} aria-haspopup={selection ? undefined : 'dialog'} aria-expanded={selection ? undefined : dialogOpen} aria-label={selection ? `切换选择 ${bot.name}` : `查看 ${bot.name} 的资料`} aria-describedby={`${id}-metrics${description ? ` ${id}-description` : ''}`}>
      <span className="bd-card-cover" aria-hidden="true" style={{ backgroundImage: defaultBotCoverUrl(bot.id) }} />
      <span className="bd-card-body">
        <span className="bd-card-heading">
          <BotAvatar bot={bot} showOnline={false} />
        </span>
        <span className="bd-card-identity">
          <span className="hb-card-title-row">
            <strong className="bd-card-title" title={bot.name}>{bot.name}</strong>
            <BotCardHubMark info={hubStatus} />
          </span>
          <BotCardHubUpdatePill info={hubStatus} />
          {!tagControl && tags.length > 0 && <span className="bd-card-tags">{tags.map(tag => onTagClick && !selection
            ? <button type="button" className="bd-inline-tag" key={tag} onClick={event => { event.stopPropagation(); onTagClick(tag) }}>#{tag}</button>
            : <span className="bd-inline-tag" key={tag}>#{tag}</span>)}</span>}
        </span>
        <span className="bd-card-description" id={`${id}-description`}>{description || '暂无职责说明'}</span>
        <span className="bd-card-columns" id={`${id}-metrics`}>
          <span className="bd-col-stat"><StatValue metric={metrics?.skills} /><small>技能</small></span>
          <span className="bd-col-stat" title="普通会话，不含定时任务和已归档会话"><StatValue metric={metrics?.sessions} /><small>会话</small></span>
          <span className="bd-col-stat"><StatValue metric={metrics?.projects} /><small>项目</small></span>
          <span className="bd-col-stat" title={metrics?.cron?.value ? `定时任务：${metrics.cron.value.running} 个运行中（已启用且未暂停），共 ${metrics.cron.value.total} 个` : '定时任务：运行中 / 总共'}><PairValue metric={metrics?.cron} kind="cron" /><small>定时</small></span>
          <span className="bd-col-stat" title={metrics?.mcp?.value ? `连接（MCP）：${metrics.mcp.value.enabled} 个已启用，共 ${metrics.mcp.value.installed} 个已安装` : '连接（MCP）：已启用 / 已安装'}><PairValue metric={metrics?.mcp} kind="mcp" /><small>连接</small></span>
        </span>
      </span>
    </div>
    {!selection && (onChat || onDetails) && <div className="bd-card-quick-actions">
      {onChat && <button type="button" className="bd-quick-btn is-primary" onClick={onChat} aria-label={`和 ${bot.name} 对话`}><MessageSquare size={14} /><span>对话</span></button>}
      <button type="button" className="bd-quick-btn is-icon" disabled title="语音聊天（敬请期待）" aria-label={`与 ${bot.name} 语音聊天（敬请期待）`}><Mic size={14} /></button>
      {onDetails && <button type="button" className="bd-quick-btn" onClick={onDetails} aria-label={`查看 ${bot.name} 详情`}><span>查看详情</span><ArrowUpRight size={14} /></button>}
    </div>}
    {(tagControl || selection || failed && onRetryMetrics) && <footer className="bd-card-actions">
      {selection ? <label className="bd-select-bot"><input type="checkbox" aria-label={`选择 ${bot.name}`} checked={selection.checked} disabled={selection.disabled} onChange={selection.toggle} />选择</label> : tagControl}
      {failed && onRetryMetrics && <button type="button" className="ghost-action" aria-label={`重试读取 ${bot.name} 的统计`} onClick={onRetryMetrics}><RotateCcw size={13} />重试</button>}
    </footer>}
  </article>
}

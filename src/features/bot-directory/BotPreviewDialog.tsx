import {
  ArrowUpRight,
  MessageSquare,
  Plus,
  RotateCcw,
  Tag,
  X,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Bot } from '../../domain/types'
import { botRoleDescription } from './presentation'
import { BotAvatar } from '../../components/BotAvatar'
import { normalizeTag } from './bot-tags'
import type { BotDirectoryMetrics, CronMetricValue, McpMetricValue, Metric } from './metrics-types'
import './bot-preview-dialog.css'

export type BotPreviewDialogProps = {
  bot: Bot
  metrics?: BotDirectoryMetrics
  availableTags?: string[]
  onSaveTags?: (botId: string, nextTags: string[]) => Promise<void>
  onClose: () => void
  onChat?: () => void
  onOpenDetails: () => void
  onRetryMetrics?: () => void
}

function countText(metric?: Metric<number>): string {
  if (!metric) return '未提供'
  if (metric.status === 'loading') return '读取中'
  if (metric.status === 'error') return '读取失败'
  return typeof metric.value === 'number' && Number.isSafeInteger(metric.value) && metric.value >= 0
    ? metric.value.toLocaleString('zh-CN')
    : '未提供'
}

function cronSummary(metric?: Metric<CronMetricValue>): { main: string; sub: string } {
  if (!metric) return { main: '未提供', sub: '已启用且未暂停' }
  if (metric.status === 'loading') return { main: '读取中', sub: '正在统计定时任务' }
  if (metric.status === 'error') return { main: '读取失败', sub: '定时任务暂不可用' }
  if (!metric.value) return { main: '未提供', sub: '已启用且未暂停' }
  return {
    main: `${metric.value.running.toLocaleString('zh-CN')} / ${metric.value.total.toLocaleString('zh-CN')}`,
    sub: `${metric.value.running.toLocaleString('zh-CN')} 个运行中 · 共 ${metric.value.total.toLocaleString('zh-CN')} 个`,
  }
}

function mcpSummary(metric?: Metric<McpMetricValue>): { main: string; sub: string } {
  if (!metric) return { main: '未提供', sub: '已启用 / 已安装' }
  if (metric.status === 'loading') return { main: '读取中', sub: '正在统计连接' }
  if (metric.status === 'error') return { main: '读取失败', sub: '连接数暂不可用' }
  if (!metric.value) return { main: '未提供', sub: '已启用 / 已安装' }
  return {
    main: `${metric.value.enabled.toLocaleString('zh-CN')} / ${metric.value.installed.toLocaleString('zh-CN')}`,
    sub: `${metric.value.enabled.toLocaleString('zh-CN')} 个已启用 · ${metric.value.installed.toLocaleString('zh-CN')} 个已安装`,
  }
}

function modelText(bot: Bot, metric?: Metric<{ model: string; provider?: string }>): { name: string; provider?: string } {
  if (metric?.status === 'loading') return { name: '读取中' }
  if (metric?.status === 'error') return { name: '读取失败' }
  const name = metric?.value?.model || bot.model || '未提供'
  return { name, provider: metric?.value?.provider || bot.provider }
}

export function BotPreviewDialog({ bot, metrics, availableTags = [], onSaveTags, onClose, onChat, onOpenDetails, onRetryMetrics }: BotPreviewDialogProps) {
  const uid = useId()
  const dialog = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const tagInputRef = useRef<HTMLInputElement>(null)
  const [addingTag, setAddingTag] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [savingTags, setSavingTags] = useState(false)
  const [tagError, setTagError] = useState('')
  const description = botRoleDescription(bot.description) || bot.subtitle || '这个 BOT 还没有填写职责说明。'
  const model = modelText(bot, metrics?.model)
  const cron = cronSummary(metrics?.cron)
  const mcp = mcpSummary(metrics?.mcp)
  const failed = Boolean(metrics && Object.values(metrics).some(metric => metric.status === 'error'))
  const tags = bot.tags ?? []
  const suggestions = availableTags.filter(tag => !tags.includes(tag) && (!tagInput.trim() || tag.toLowerCase().includes(tagInput.trim().toLowerCase())))

  useEffect(() => {
    if (addingTag) tagInputRef.current?.focus()
  }, [addingTag])

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeButton.current?.focus()
    const hidden = [...document.body.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node !== overlay.current)
      .map(node => ({ node, inert: node.inert, ariaHidden: node.getAttribute('aria-hidden') }))
    for (const { node } of hidden) {
      node.inert = true
      node.setAttribute('aria-hidden', 'true')
    }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      for (const { node, inert, ariaHidden } of hidden) {
        node.inert = inert
        if (ariaHidden === null) node.removeAttribute('aria-hidden')
        else node.setAttribute('aria-hidden', ariaHidden)
      }
      if (previous?.isConnected && !previous.matches(':disabled')) previous.focus()
    }
  }, [])

  const applyTags = async (nextTags: string[], closeOnSuccess = false) => {
    if (!onSaveTags || savingTags) return
    setSavingTags(true)
    setTagError('')
    try {
      await onSaveTags(bot.id, nextTags)
      if (closeOnSuccess) {
        setTagInput('')
        setAddingTag(false)
      }
    } catch (cause) {
      setTagError(cause instanceof Error ? cause.message : '标签未能保存，请重试。')
    } finally {
      setSavingTags(false)
    }
  }

  const handleAddTag = (raw: string) => {
    const clean = normalizeTag(raw)
    if (!clean) {
      setTagError('请输入标签名。')
      return
    }
    if (tags.includes(clean)) {
      setTagInput('')
      setAddingTag(false)
      setTagError('')
      return
    }
    void applyTags([...tags, clean], true)
  }

  const handleRemoveTag = (tag: string) => {
    void applyTags(tags.filter(item => item !== tag))
  }

  return createPortal(<div
    ref={overlay}
    className="bd-preview-backdrop"
    onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
  >
    <div
      ref={dialog}
      className="bd-preview-dialog"
      style={{ '--bot-accent': bot.accent || 'var(--accent)' } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${uid}-title`}
      aria-describedby={`${uid}-description`}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
        if (event.key !== 'Tab') return
        const focusable = [...(dialog.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), [href], [tabindex="0"]',
        ) ?? [])]
        const first = focusable[0]
        const last = focusable.at(-1)
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }}
    >
      <header className="bd-preview-header">
        <div className="bd-preview-identity">
          <BotAvatar bot={bot} size={68} className="bd-preview-avatar" showOnline={false} />
          <div className="bd-preview-title">
            <p>{bot.group || '未分组'}</p>
            <h2 id={`${uid}-title`}>{bot.name}</h2>
            {(tags.length > 0 || onSaveTags) && (
              <div className="bd-preview-tags" aria-label={`${bot.name} 的标签`}>
                {tags.map(tag => (
                  <span key={tag} className="bd-preview-tag">
                    <span>#{tag}</span>
                    {onSaveTags && (
                      <button
                        type="button"
                        className="bd-preview-tag-remove"
                        disabled={savingTags}
                        aria-label={`移除标签 ${tag}`}
                        onClick={() => handleRemoveTag(tag)}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </span>
                ))}
                {onSaveTags && !addingTag && (
                  <button
                    type="button"
                    className="bd-preview-tag-add"
                    disabled={savingTags}
                    aria-label="给此 BOT 添加标签"
                    onClick={() => { setTagError(''); setAddingTag(true) }}
                  >
                    <Plus size={12} />
                    <span>标签</span>
                  </button>
                )}
              </div>
            )}
            {onSaveTags && addingTag && (
              <form
                className="bd-preview-tag-form"
                onSubmit={event => {
                  event.preventDefault()
                  handleAddTag(tagInput)
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                    event.preventDefault()
                    event.stopPropagation()
                    setAddingTag(false)
                    setTagInput('')
                    setTagError('')
                  }
                }}
              >
                <div className="bd-preview-tag-input-row">
                  <Tag size={12} aria-hidden="true" />
                  <input
                    ref={tagInputRef}
                    type="text"
                    aria-label="新标签名"
                    placeholder="输入标签名，回车添加"
                    maxLength={20}
                    value={tagInput}
                    disabled={savingTags}
                    onChange={event => { setTagError(''); setTagInput(event.target.value) }}
                  />
                  <button type="submit" className="bd-preview-tag-submit" disabled={savingTags || !normalizeTag(tagInput)}>
                    {savingTags ? '保存中…' : '添加'}
                  </button>
                  <button
                    type="button"
                    className="bd-preview-tag-cancel"
                    disabled={savingTags}
                    onClick={() => { setAddingTag(false); setTagInput(''); setTagError('') }}
                  >
                    取消
                  </button>
                </div>
                {suggestions.length > 0 && (
                  <div className="bd-preview-tag-suggestions" aria-label="已有标签">
                    {suggestions.map(tag => (
                      <button
                        key={tag}
                        type="button"
                        className="bd-preview-tag-suggestion"
                        disabled={savingTags}
                        onClick={() => handleAddTag(tag)}
                      >
                        <Plus size={10} aria-hidden="true" />
                        <span>{tag}</span>
                      </button>
                    ))}
                  </div>
                )}
              </form>
            )}
            {tagError && <p className="bd-preview-tag-error" role="alert">{tagError}</p>}
            <span className="bd-preview-presence-copy"><span className={`bd-preview-presence ${bot.online ? 'is-online' : ''}`} aria-hidden="true" />{bot.online ? '在线' : '离线'}</span>
          </div>
        </div>
        <button ref={closeButton} type="button" className="bd-preview-close" aria-label={`关闭 ${bot.name} 预览`} onClick={onClose}><X size={19} /></button>
      </header>

      <div className="bd-preview-intro">
        <span>职责与能力</span>
        <p id={`${uid}-description`}>{description}</p>
      </div>

      <dl className="bd-preview-metrics" aria-label={`${bot.name} 状态`}>
        <div><dt>默认模型</dt><dd title={model.provider ? `${model.provider} · ${model.name}` : model.name}>{model.name}</dd>{model.provider && <span>{model.provider}</span>}</div>
        <div><dt>技能</dt><dd>{countText(metrics?.skills)}</dd><span>已安装能力</span></div>
        <div><dt>普通会话</dt><dd>{countText(metrics?.sessions)}</dd><span>不含定时任务</span></div>
        <div><dt>项目</dt><dd>{countText(metrics?.projects)}</dd><span>所属项目</span></div>
        <div><dt>定时任务</dt><dd>{cron.main}</dd><span>{cron.sub}</span></div>
        <div><dt>连接（MCP）</dt><dd>{mcp.main}</dd><span>{mcp.sub}</span></div>
      </dl>

      {failed && <div className="bd-preview-data-warning" role="status">
        <span>部分统计暂不可用。</span>
        {onRetryMetrics && <button type="button" onClick={onRetryMetrics}><RotateCcw size={12} />重试</button>}
      </div>}

      <footer className="bd-preview-footer">
        <div className="bd-preview-id"><span>BOT ID</span><code>{bot.id}</code></div>
        <div className="bd-preview-actions">
          {onChat && <button type="button" className="bd-preview-chat" onClick={onChat}><MessageSquare size={15} />开始聊天</button>}
          <button type="button" className="bd-preview-details" onClick={onOpenDetails}>查看详情<ArrowUpRight size={15} /></button>
        </div>
      </footer>
    </div>
  </div>, document.body)
}

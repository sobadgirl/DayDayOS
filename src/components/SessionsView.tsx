import { Archive, ArrowUpRight, MessageSquare, Plus, Search, Users, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Bot, BotGroup, SessionSummary } from '../domain/types'
import { Select } from './ui/Select'
import type { BotAvatarState } from './BotAvatar'
import { BotAvatar } from './BotAvatar'

function toAvatarState(state?: SessionRuntimeState): BotAvatarState {
  if (state === 'running' || state === 'sending' || state === 'queued') return 'running'
  if (state === 'error') return 'error'
  if (state === 'waiting') return 'blocked'
  return 'idle'
}
import { useWorkspacePanels, WorkspacePane, WorkspacePanelTabs } from './WorkspacePanels'
import './workspace.css'
import './workspace-layout.css'
import './sessions-layout.css'

export type SessionRuntimeState = 'sending' | 'running' | 'background' | 'error' | 'idle' | 'queued' | 'waiting'

export type SessionPagination = {
  loading?: boolean
  refreshing?: boolean
  loadingMore?: boolean
  total?: number
  hasMore?: boolean
  notice?: string
  error?: string
  onLoadMore?: () => void
  onRetry?: () => void
}

export type SessionsViewProps = {
  bots: Bot[]
  sessions: Array<{ bot: Bot; session: SessionSummary }>
  groups: BotGroup[]
  mode: 'single' | 'group'
  archived?: boolean
  onArchiveFilterChange?: (archived: boolean) => void
  profileFilter: string
  query: string
  selectedSession?: { profile: string; id: string }
  selectedGroupId?: string
  selectedGroupProfile?: string
  /** Stored session keys are `${profile}:${id}`; group keys are `group:${ownerProfile ?? 'default'}:${roomId}`. */
  runtimeStates?: Record<string, SessionRuntimeState>
  pagination?: SessionPagination
  onModeChange: (mode: 'single' | 'group') => void
  onProfileFilterChange: (profile: string) => void
  onQueryChange: (query: string) => void
  onOpenSession: (bot: Bot, session: SessionSummary) => void
  onOpenGroup: (group: BotGroup) => void
  onNewSession: () => void
  onNewGroup?: () => void
  creatingGroup?: boolean
  creatingSession?: boolean
  groupLoading?: boolean
  groupError?: string
  onRetryGroups?: () => void
  children: ReactNode
}

function RuntimeBadge({ state = 'idle', endedAt }: { state?: SessionRuntimeState; endedAt?: number | null }) {
  const displayState = state === 'idle' && endedAt ? 'ended' : state
  const label = displayState === 'waiting' ? '待确认' : displayState === 'queued' ? '等待执行' : displayState === 'sending' ? '发送中' : displayState === 'running' ? '回复中' : displayState === 'background' ? '后台运行' : displayState === 'error' ? '出错' : displayState === 'ended' ? '已结束' : '可继续'
  return <span className={`hl-session-runtime hl-session-runtime-${displayState}`}><i aria-hidden="true" />{label}</span>
}

function sessionDate(timestamp?: number): string {
  if (!timestamp) return ''
  const date = new Date(timestamp * 1000)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function dayGroup(timestamp?: number): string {
  if (!timestamp) return '更早'
  const date = new Date(timestamp * 1000)
  if (Number.isNaN(date.getTime())) return '更早'
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((start(new Date()) - start(date)) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return '本周'
  return date.toLocaleDateString('zh-CN', { year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', month: 'long', day: 'numeric' })
}

export function SessionsView({
  bots, sessions, groups, mode, profileFilter, query, selectedSession, selectedGroupId, selectedGroupProfile,
  runtimeStates, pagination, onModeChange, onProfileFilterChange, onQueryChange,
  onOpenSession, onOpenGroup, onNewSession, onNewGroup, creatingGroup, creatingSession,
  groupLoading, groupError, onRetryGroups, children, archived = false, onArchiveFilterChange
}: SessionsViewProps) {
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const selection = mode === 'group' ? selectedGroupId && `${selectedGroupProfile || 'default'}:${selectedGroupId}` : selectedSession && `${selectedSession.profile}:${selectedSession.id}`
  const panels = useWorkspacePanels(selection || creatingGroup || creatingSession ? 'conversation' : 'list', {
    continuityKey: JSON.stringify([mode, selection, creatingGroup, creatingSession, profileFilter]), availablePanels: ['list', 'conversation'],
  })
  useEffect(() => { panels.show(selection || creatingGroup || creatingSession ? 'conversation' : 'list') }, [mode, selection, creatingGroup, creatingSession, profileFilter])
  const newConversation = () => { if (mode === 'group') onNewGroup?.(); else onNewSession(); panels.show('conversation') }
  const allProfiles = !profileFilter || profileFilter === 'all'
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const showSearchBar = searchOpen || Boolean(query)
  useEffect(() => { if (searchOpen) searchInputRef.current?.focus() }, [searchOpen])
  const visibleSessions = useMemo(() => sessions.filter(({ bot, session }) =>
    (allProfiles || bot.id === profileFilter) &&
    (!normalizedQuery || `${session.title} ${session.preview} ${bot.name}`.toLocaleLowerCase().includes(normalizedQuery))
  ), [sessions, allProfiles, profileFilter, normalizedQuery])
  const visibleGroups = useMemo(() => groups.filter(group =>
    (allProfiles || group.ownerProfile === profileFilter || group.members.some(member => member.profile === profileFilter)) &&
    (!normalizedQuery || `${group.name} ${group.members.map(member => member.displayName || member.profile || '').join(' ')}`.toLocaleLowerCase().includes(normalizedQuery))
  ), [groups, allProfiles, profileFilter, normalizedQuery])
  const count = mode === 'single' ? visibleSessions.length : visibleGroups.length
  const paged = mode === 'single' ? pagination : undefined
  const partial = Boolean(paged && (paged.hasMore || paged.notice || paged.loading || paged.error))
  const totalCount = paged?.total !== undefined ? paged.total : count
  const countLabel = mode === 'group'
    ? `${count} 个群聊`
    : normalizedQuery
      ? `${count} / ${totalCount}`
      : `${totalCount} 个会话`

  return <section className="hl-session-workspace hl-session-layout wl-workspace" aria-label="会话工作区">
    <WorkspacePanelTabs panels={panels} items={[{ id: 'list', label: mode === 'group' ? '群聊列表' : '会话列表' }, { id: 'conversation', label: creatingGroup ? '新建群聊' : creatingSession ? '新建会话' : mode === 'group' ? '群聊内容' : '当前会话' }]} />
    <div className="wl-columns hl-session-columns">
    <WorkspacePane panels={panels} id="list" label="会话列表" heading={false} className="hl-session-list-pane">
    <aside className="hl-session-sidebar" aria-label="会话列表与筛选">
      <header className="hl-session-sidebar-heading">
        <div className="hl-session-heading-title"><h1>{mode === 'single' && archived ? '已归档对话' : '对话'}</h1><span>{countLabel}</span></div>
        <div className="hl-session-list-actions">
          <div className="hl-session-mode" aria-label="会话类型">
            <button type="button" aria-pressed={mode === 'single'} className={mode === 'single' ? 'is-active' : ''} onClick={() => { onModeChange('single'); panels.show('list') }}>单聊</button>
            <button type="button" aria-pressed={mode === 'group'} className={mode === 'group' ? 'is-active' : ''} onClick={() => { onModeChange('group'); panels.show('list') }}>群聊</button>
          </div>
          <button type="button" className="hl-session-new-button" onClick={newConversation} disabled={mode === 'group' && !onNewGroup} aria-label={mode === 'group' ? '新建群聊' : '新建单聊'} title={mode === 'group' ? '新建群聊' : '新建单聊'}><Plus size={16} /></button>
        </div>
      </header>
      <div className="hl-session-filters">
        <div className="hl-session-toolbar">
          <Select
            className={`hl-session-profile-filter${!allProfiles ? ' is-filtered' : ''}`}
            aria-label={mode === 'group' ? '筛选 BOT 创建或参与的群' : '筛选 BOT'}
            value={allProfiles ? '' : profileFilter}
            onChange={profile => { onProfileFilterChange(profile); panels.show('list') }}
            options={[
              { value: '', label: '全部 BOT', icon: <Users size={15} className="hl-session-all-bots-icon" aria-hidden="true" /> },
              ...bots.map(bot => ({ value: bot.id, label: bot.name, icon: <BotAvatar bot={bot} size={20} showOnline={false} /> })),
            ]}
          />
          {!allProfiles && <button type="button" className="hl-session-clear-bot" aria-label="清除 BOT 筛选" title="显示全部 BOT" onClick={() => { onProfileFilterChange(''); panels.show('list') }}><X size={13} /></button>}
          <button
            type="button"
            className={`hl-session-icon-btn${showSearchBar ? ' is-active' : ''}`}
            aria-label="打开会话搜索"
            aria-expanded={showSearchBar}
            title={showSearchBar ? '收起搜索' : '搜索会话'}
            onClick={() => {
              if (showSearchBar) { if (query) onQueryChange(''); setSearchOpen(false) }
              else setSearchOpen(true)
            }}
          ><Search size={15} /></button>
          {mode === 'single' && onArchiveFilterChange && <button type="button" className={`hl-session-icon-btn${archived ? ' is-active' : ''}`} aria-pressed={archived} aria-label={archived ? '返回常规会话' : '查看已归档会话'} title={archived ? '正在查看已归档（点击返回）' : '查看已归档会话'} onClick={() => { onArchiveFilterChange(!archived); panels.show('list') }}><Archive size={15} /></button>}
        </div>
        {showSearchBar && <div className="hl-session-search-overlay">
          <label className="hl-session-search">
            <Search size={14} />
            <input
              ref={searchInputRef}
              aria-label="搜索会话"
              value={query}
              onChange={event => onQueryChange(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  if (query) onQueryChange('')
                  setSearchOpen(false)
                }
              }}
              placeholder={mode === 'single' ? '搜索会话' : '搜索群聊'}
            />
            <button type="button" className="hl-session-search-close" aria-label="关闭搜索" onClick={() => { if (query) onQueryChange(''); setSearchOpen(false) }}><X size={13} /></button>
          </label>
        </div>}
        {mode === 'group' && <p className="hl-session-search-note">筛选 BOT 创建或参与的群聊。</p>}
        {normalizedQuery && partial && <p className="hl-session-search-note">{paged?.notice ? '仅搜索已加载会话，更早记录受当前接口限制。' : paged?.hasMore ? '仅搜索已加载会话，可继续加载更早记录。' : '仅搜索已加载会话。'}</p>}
      </div>

      <div className="hl-session-list">
        {mode === 'group' && groupLoading && <p className="hl-session-page-feedback" role="status">正在读取原生群聊…</p>}
        {paged?.loading && <p className="hl-session-page-feedback" role="status">正在读取最近会话…</p>}
        {mode === 'single' && visibleSessions.map(({ bot, session }, index) => {
          const key = `${bot.id}:${session.id}`
          const group = dayGroup(session.lastActive || session.startedAt)
          const heading = index === 0 || group !== dayGroup(visibleSessions[index - 1].session.lastActive || visibleSessions[index - 1].session.startedAt) ? group : ''
          const selected = selectedSession?.profile === bot.id && selectedSession.id === session.id
          const rowState = runtimeStates?.[key] ?? (session.running === true ? 'running' : 'idle')
          return <Fragment key={key}>{heading && <div className="hl-session-day">{heading}</div>}<button type="button" className={`hl-session-row ${selected ? 'is-selected' : ''}`} aria-current={selected ? 'true' : undefined} onClick={() => { onOpenSession(bot, session); panels.show('conversation') }}>
            <BotAvatar bot={bot} size={52} className="hl-session-avatar" showOnline={false} state={toAvatarState(rowState)} />
            <span className="hl-session-row-body">
              <span className="hl-session-row-top"><strong>{session.title || '未命名会话'}</strong><RuntimeBadge state={rowState} endedAt={session.endedAt} /><time>{sessionDate(session.lastActive ?? session.startedAt)}</time></span>
              <span className="hl-session-row-preview">{session.preview || '暂无消息预览'}</span>
              <span className="hl-session-row-meta"><span>{bot.name}</span>{typeof session.messageCount === 'number' && <span className="hl-session-msg-count">· {session.messageCount} 条</span>}{session.pinned && <span className="hl-session-flag">置顶</span>}{session.unread && <span className="hl-session-flag hl-session-flag-unread">未读</span>}</span>
            </span>
          </button></Fragment>
        })}
        {mode === 'group' && visibleGroups.map(group => {
          const ownerProfile = group.ownerProfile || 'default'
          const groupKey = `${ownerProfile}:${group.roomId}`
          const selected = selectedGroupId === group.roomId && (selectedGroupProfile || 'default') === ownerProfile
          const groupState = runtimeStates?.[`group:${groupKey}`]
          return <button type="button" key={groupKey} className={`hl-session-row ${selected ? 'is-selected' : ''}`} aria-current={selected ? 'true' : undefined} onClick={() => { onOpenGroup(group); panels.show('conversation') }}>
            <span className="hl-session-group-avatar" aria-hidden="true"><Users size={22} /></span>
            <span className="hl-session-row-body">
              <span className="hl-session-row-top"><strong>{group.name}</strong><RuntimeBadge state={groupState} /><time>{sessionDate(group.updatedAt)}</time></span>
              <span className="hl-session-row-preview">{group.members.map(member => member.displayName || member.profile).filter(Boolean).join('、') || '暂无成员信息'}</span>
              <span className="hl-session-row-meta"><span>{group.members.length} 个成员</span></span>
            </span>
          </button>
        })}
        {!count && !paged?.loading && !paged?.error && !(mode === 'group' && (groupLoading || groupError)) && <div className="hl-session-list-empty"><MessageSquare size={19} /><p>{partial ? '已加载的会话中没有匹配结果。' : normalizedQuery || !allProfiles ? mode === 'group' ? '没有符合筛选条件的群聊。' : '没有符合筛选条件的会话。' : mode === 'single' ? archived ? '还没有已归档的会话。' : '还没有会话，开始一个新的对话吧。' : '还没有可用的群聊。'}</p></div>}
        {mode === 'group' && groupError && <div className="hl-session-pagination" role="alert"><p>{groupError}</p>{onRetryGroups && <button type="button" disabled={groupLoading} onClick={onRetryGroups}>重试群聊列表</button>}</div>}
        {paged && <div className="hl-session-pagination">
          {paged.refreshing && <p role="status">正在更新最近会话…</p>}
          {paged.notice && <p>{paged.notice}</p>}
          {paged.error && <div role="alert"><p>{paged.error}</p>{paged.onRetry && <button type="button" onClick={paged.onRetry} disabled={paged.loading || paged.refreshing || paged.loadingMore}>重试会话列表</button>}</div>}
          {paged.hasMore && paged.onLoadMore && <button type="button" onClick={paged.onLoadMore} disabled={paged.loading || paged.loadingMore || paged.refreshing}>{paged.loadingMore ? '正在加载更早会话…' : '加载更多会话'}</button>}
        </div>}
      </div>
    </aside>
    </WorkspacePane>

    <WorkspacePane panels={panels} id="conversation" label="对话内容" heading={false} className="hl-session-chat-pane">
    <div className="hl-session-content">
      {children || <div className="hl-session-welcome"><span className="hl-session-welcome-icon"><MessageSquare size={26} /></span><h2>{mode === 'group' ? '开始一段群聊' : '继续一段对话'}</h2><p>{mode === 'group' ? '从列表选择群聊，或邀请 BOT 开始讨论。' : '从列表选择会话，或开始一次新的交流。'}</p><button type="button" className="hl-session-welcome-action" disabled={mode === 'group' && !onNewGroup} onClick={newConversation}>{mode === 'group' ? '创建一个群聊' : '新建会话'} <ArrowUpRight size={16} /></button></div>}
    </div>
    </WorkspacePane>
    </div>
  </section>
}

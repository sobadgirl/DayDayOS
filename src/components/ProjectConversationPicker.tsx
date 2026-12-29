import { Archive, ArrowDownUp, Check, ChevronDown, ChevronRight, CircleDot, Copy, Info, MoreHorizontal, Pencil, Pin, PinOff, RefreshCw, RotateCcw, Search, SquarePen, Trash2 } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Bot, SessionSummary } from '../domain/types'
import type { ProjectChatHistory } from './ChatView'
import { BotAvatar } from './BotAvatar'
import './project-conversation-picker.css'

type Props = {
  history: ProjectChatHistory
  bot: Bot
  session?: SessionSummary
  projectName?: string | null
  triggerRef?: RefObject<HTMLButtonElement | null>
  canRegenerateTitle?: boolean
  onRegenerateTitle?: () => void
}
type Row = ProjectChatHistory['sessions'][number]
type RowSource = 'linked' | 'native' | 'directory'
type HoveredAvatar = { bot: Bot; projectLabel: string; style: CSSProperties }
type ContextMenuState = { row: Row; style: CSSProperties; updatedText: string }
const identity = (row: Row) => JSON.stringify([row.bot.id, row.session.id])

export type ProjectSessionSort = 'active' | 'created'
const SORT_STORAGE_KEY = 'hermes.lite.projectSessionSort'
const SORT_EVENT = 'hl:project-sort-change'

function readProjectSessionSort(): ProjectSessionSort {
  if (typeof window === 'undefined') return 'active'
  try {
    return window.localStorage.getItem(SORT_STORAGE_KEY) === 'created' ? 'created' : 'active'
  } catch {
    return 'active'
  }
}

export function useProjectSessionSort(): [ProjectSessionSort, (next: ProjectSessionSort) => void] {
  const [sort, setSort] = useState<ProjectSessionSort>(readProjectSessionSort)
  useEffect(() => {
    const sync = () => setSort(readProjectSessionSort())
    window.addEventListener(SORT_EVENT, sync)
    return () => window.removeEventListener(SORT_EVENT, sync)
  }, [])
  const update = (next: ProjectSessionSort) => {
    setSort(next)
    try { window.localStorage.setItem(SORT_STORAGE_KEY, next) } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent(SORT_EVENT))
  }
  return [sort, update]
}

export function sortProjectRows<T extends { session: SessionSummary }>(rows: T[], sort: ProjectSessionSort): T[] {
  const timeOf = (s: SessionSummary) => sort === 'created' ? (s.startedAt ?? s.lastActive ?? 0) : (s.lastActive ?? s.startedAt ?? 0)
  return [...rows].sort((a, b) => timeOf(b.session) - timeOf(a.session))
}

function formatRelativeTime(seconds?: number): string {
  if (!seconds) return ''
  const diff = Date.now() / 1000 - seconds
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天`
  const date = new Date(seconds * 1000)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

/** A project change starts a fresh finder, including A → B → A. No discovery is persisted here. */
export function ProjectConversationPicker(props: Props) {
  return <PickerScope key={props.history.scopeKey ?? ''} {...props} />
}

function PickerScope({ history, bot, session, projectName, triggerRef, canRegenerateTitle = false, onRegenerateTitle }: Props) {
  const uid = useId(), ownTrigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const submenuRef = useRef<HTMLDivElement>(null)
  const trigger = triggerRef ?? ownTrigger
  const lastPopupFocus = useRef<HTMLElement | null>(null)
  const [open, setOpen] = useState(false), [query, setQuery] = useState('')
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' })
  const [hoveredAvatar, setHoveredAvatar] = useState<HoveredAvatar | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [renameSubmenuStyle, setRenameSubmenuStyle] = useState<CSSProperties | null>(null)
  const [copyError, setCopyError] = useState('')
  const [sortMode, setSortMode] = useProjectSessionSort()
  const directory = history.directory
  const current = session ? JSON.stringify([bot.id, session.id]) : undefined
  const seen = new Set<string>()
  const unique = (rows: Row[]) => rows.filter(row => {
    const key = identity(row)
    if (seen.has(key)) return false
    seen.add(key); return true
  })
  const nativeRows = sortProjectRows(unique(history.sessions), sortMode)
  const directoryRows = sortProjectRows(unique(directory?.sessions ?? []), sortMode)
  const linkedRows: Row[] = session && current && !seen.has(current) ? [{ bot, session }] : []
  const term = query.trim().toLocaleLowerCase()
  const title = (row: Row) => (identity(row) === current ? session?.title : row.session.title)?.trim() || '未命名对话'
  const filtered = (rows: Row[]) => rows.filter(row => !term || `${title(row)} ${row.bot.name} ${row.bot.id} ${row.session.cwd ?? ''}`.toLocaleLowerCase().includes(term))
  const canOpen = Boolean(directory || session || nativeRows.length || history.loading || history.error)
  const close = (restore = false) => {
    setOpen(false)
    setHoveredAvatar(null)
    setContextMenu(null)
    setRenameSubmenuStyle(null)
    setCopyError('')
    if (restore) trigger.current?.focus({ preventScroll: true })
  }
  const choose = (row: Row) => {
    if (identity(row) === current) { close(true); return }
    // A dirty-file/session guard may refuse navigation. Keep both the current
    // identity and the finder intact; do not claim the requested row was opened.
    if (history.onSelect(row.bot, row.session) === false) return
    close(true)
  }

  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const anchor = trigger.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect(), viewport = window.visualViewport
      const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0
      const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight
      const margin = 8, gap = 6
      if (rect.bottom < top || rect.top > top + height || anchor.closest('[hidden], [inert]')) { setOpen(false); return }
      const popupWidth = Math.min(Math.max(rect.width, 340), 440, Math.max(0, width - margin * 2))
      const below = Math.max(0, top + height - rect.bottom - gap - margin), above = Math.max(0, rect.top - top - gap - margin)
      const placeBelow = below >= 300 || below >= above
      setPosition({ left: Math.max(left + margin, Math.min(rect.left, left + width - popupWidth - margin)), width: popupWidth,
        maxHeight: Math.min(500, placeBelow ? below : above),
        ...(placeBelow ? { top: Math.max(top + margin, rect.bottom + gap) } : { bottom: window.innerHeight - rect.top + gap }) })
    }
    measure(); search.current?.focus({ preventScroll: true })
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true)
    window.visualViewport?.addEventListener('resize', measure); window.visualViewport?.addEventListener('scroll', measure)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    if (trigger.current) observer?.observe(trigger.current)
    return () => {
      window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true)
      window.visualViewport?.removeEventListener('resize', measure); window.visualViewport?.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!(event.target instanceof Node)) return
      if (contextMenuRef.current?.contains(event.target) || submenuRef.current?.contains(event.target)) return
      if (!popup.current?.contains(event.target) && !trigger.current?.contains(event.target)) close()
      else if (contextMenu && !(event.target instanceof Element && event.target.closest('.project-picker-more'))) { setContextMenu(null); setRenameSubmenuStyle(null) }
    }
    document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside)
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside) }
  }, [open, contextMenu])
  useLayoutEffect(() => {
    const previous = lastPopupFocus.current
    if (!open || !previous || document.activeElement !== document.body) return
    // Loading can replace the start/more action. Keep Escape and search reachable
    // only when that same popup control disappeared; never steal outside focus.
    if (!previous.isConnected || previous instanceof HTMLButtonElement && previous.disabled) search.current?.focus({ preventScroll: true })
  })

  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      if (renameSubmenuStyle) { setRenameSubmenuStyle(null); return }
      if (contextMenu) { setContextMenu(null); return }
      close(true); return
    }
    const options = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[data-project-choice]') ?? [])]
    const index = options.indexOf(event.target as HTMLButtonElement)
    if ((event.target === search.current || index >= 0) && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      if (event.target === search.current && ['Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : event.key === 'ArrowDown' ? (index + 1) % options.length : (index - 1 + options.length) % options.length
      options[index < 0 && event.key === 'ArrowUp' ? options.length - 1 : next]?.focus({ preventScroll: true })
      options[index < 0 && event.key === 'ArrowUp' ? options.length - 1 : next]?.scrollIntoView?.({ block: 'nearest' })
    } else if (index >= 0 && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault(); options[index].click()
    } else if (event.key === 'Tab') {
      const controls = [...(popup.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])]
      // The popup is a portal: leave from the trigger's document position rather
      // than sending the next Tab to the end of body. Inner controls remain tabbable.
      if (event.shiftKey && event.target === controls[0]) { event.preventDefault(); close(true) }
      else if (!event.shiftKey && event.target === controls.at(-1)) close(true)
    }
  }

  const projectLabelFor = (row: Row, source: RowSource) => {
    const explicit = row.session.projectName?.trim()
    if (source === 'native') return explicit || projectName?.trim() || '当前项目'
    if (source === 'directory') return explicit ? `${explicit}（同目录）` : '未归属当前项目（同目录）'
    return explicit || projectName?.trim() || '当前对话'
  }

  const showAvatarTip = (element: HTMLElement, row: Row, source: RowSource) => {
    const rect = element.getBoundingClientRect()
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth
    const left = Math.max(8, Math.min(rect.left, viewportWidth - 248))
    const placeAbove = rect.top > 90
    setHoveredAvatar({
      bot: row.bot,
      projectLabel: projectLabelFor(row, source),
      style: placeAbove
        ? { left, bottom: window.innerHeight - rect.top + 6 }
        : { left, top: rect.bottom + 6 },
    })
  }

  const openContextMenu = (button: HTMLElement, row: Row, timeText: string) => {
    if (contextMenu && identity(contextMenu.row) === identity(row)) {
      setContextMenu(null)
      setRenameSubmenuStyle(null)
      return
    }
    const rect = button.getBoundingClientRect()
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight
    const menuWidth = 200
    const left = Math.max(8, Math.min(rect.right - menuWidth, viewportWidth - menuWidth - 8))
    const placeAbove = viewportHeight - rect.bottom < 220 && rect.top > 220
    setHoveredAvatar(null)
    setRenameSubmenuStyle(null)
    setContextMenu({
      row,
      updatedText: timeText ? (timeText === '刚刚' ? '上次更新时间为刚刚' : timeText.includes('月') ? `上次更新时间为 ${timeText}` : `上次更新时间为 ${timeText}前`) : '',
      style: placeAbove
        ? { left, bottom: window.innerHeight - rect.top + 4, width: menuWidth }
        : { left, top: rect.bottom + 4, width: menuWidth },
    })
  }

  const openRenameSubmenu = (button: HTMLElement) => {
    const rect = button.getBoundingClientRect()
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth
    const submenuWidth = 172
    const placeLeft = rect.right + submenuWidth + 12 > viewportWidth
    setRenameSubmenuStyle({
      left: placeLeft ? Math.max(8, rect.left - submenuWidth - 4) : rect.right + 4,
      top: Math.max(8, rect.top - 4),
      width: submenuWidth,
    })
  }

  const runRegenerateTitle = () => {
    if (!contextMenu || !onRegenerateTitle) return
    if (identity(contextMenu.row) !== current || !canRegenerateTitle) return
    close(false)
    onRegenerateTitle()
  }

  const copySessionId = () => {
    if (!contextMenu) return
    const id = contextMenu.row.session.id
    setCopyError('')
    setContextMenu(null)
    setRenameSubmenuStyle(null)
    void Promise.resolve().then(() => {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      return navigator.clipboard.writeText(id)
    }).catch(() => setCopyError('复制会话 ID 失败，请检查剪贴板权限。'))
  }

  const runRowAction = (action: 'rename' | 'pin' | 'unpin' | 'unread' | 'read' | 'archive' | 'delete') => {
    if (!contextMenu || !history.onSessionAction) return
    const target = contextMenu.row
    close(false)
    history.onSessionAction(target.bot, target.session, action)
  }

  const rows = (items: Row[], label: string, source: RowSource) => <div role="listbox" aria-label={label} className="project-picker-options">
    {filtered(items).map(row => {
      const rowTitle = title(row)
      const timeText = formatRelativeTime(row.session.lastActive || row.session.startedAt)
      const projectLabel = projectLabelFor(row, source)
      const avatarTooltip = `${row.bot.name} (${row.bot.id}) · 项目：${projectLabel}`
      const selected = identity(row) === current
      const menuOpen = Boolean(contextMenu && identity(contextMenu.row) === identity(row))
      return <div key={identity(row)} className={'project-picker-row' + (selected ? ' is-selected' : '') + (menuOpen ? ' is-menu-open' : '')}>
        <button type="button" role="option" tabIndex={-1} data-project-choice aria-selected={selected}
          className="project-picker-option" onClick={() => choose(row)} title={rowTitle}>
          <BotAvatar
            bot={row.bot}
            className="project-picker-avatar"
            title={avatarTooltip}
            aria-label={avatarTooltip}
            onMouseEnter={event => showAvatarTip(event.currentTarget, row, source)}
            onMouseLeave={() => setHoveredAvatar(null)}
          />
          <span className="project-picker-title">{rowTitle}</span>
          <span className="project-picker-meta">
            {row.session.archived && <span className="project-picker-archived">归档</span>}
            {timeText && <time>{timeText}</time>}
            {selected && <Check size={14} aria-hidden="true" className="project-picker-check" />}
          </span>
        </button>
        {history.onSessionAction && <button type="button" className="project-picker-more" aria-label={`会话操作：${rowTitle}`}
          aria-haspopup="menu" aria-expanded={menuOpen} title="更多操作"
          onClick={event => { event.stopPropagation(); openContextMenu(event.currentTarget, row, timeText) }}>
          <MoreHorizontal size={15} aria-hidden="true" />
        </button>}
      </div>
    })}
  </div>

  return <>
    <h2 className="chat-session-title" aria-label={session?.title || '新对话'}>
      <button ref={trigger} type="button" role="combobox" className="hl-select-trigger project-conversation-title" aria-label="切换项目对话"
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? `${uid}-dialog` : undefined} disabled={!canOpen}
        title={session?.title || '新对话'} onClick={() => { if (open) close(); else { setQuery(''); setOpen(true) } }}
        onKeyDown={event => { if (!event.nativeEvent.isComposing && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setQuery(''); setOpen(true) } }}>
        <span className="hl-select-value">{session?.title?.trim() || '新对话'}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
    </h2>
    {open && createPortal(<div ref={popup} id={`${uid}-dialog`} role="dialog" aria-label="选择项目中的对话" className="project-conversation-popup" style={position} onKeyDown={keyboard}
      onFocusCapture={event => { if (event.target instanceof HTMLElement) lastPopupFocus.current = event.target }}>
      <div className="project-picker-search-bar">
        <label className="project-picker-search"><Search size={14} aria-hidden="true" /><input ref={search} type="search" aria-label="搜索项目对话" value={query}
          onChange={event => setQuery(event.target.value)} placeholder="搜索对话标题或 BOT…" /></label>
        <button type="button" className="project-picker-sort-btn" aria-label={`当前按${sortMode === 'active' ? '活跃时间' : '创建时间'}排序，点击切换`}
          title={`按${sortMode === 'active' ? '活跃时间' : '创建时间'}排序（点击切换）`}
          onClick={() => setSortMode(sortMode === 'active' ? 'created' : 'active')}>
          <ArrowDownUp size={13} aria-hidden="true" />
          <span>{sortMode === 'active' ? '活跃' : '创建'}</span>
        </button>
      </div>
      {copyError && <div role="alert" className="project-picker-error"><p>{copyError}</p></div>}
      <div className="project-picker-body" onScroll={() => { setHoveredAvatar(null); setContextMenu(null); setRenameSubmenuStyle(null) }}>
        {linkedRows.length > 0 && <section><h4>当前对话</h4>{rows(linkedRows, '当前对话', 'linked')}</section>}
        <section>
          <div className="project-picker-section-head">
            <h4>项目对话</h4>
            {history.onRefresh && <button type="button" className="project-picker-icon-btn" title="刷新项目对话" aria-label="刷新项目对话"
              disabled={history.loading || history.disabled} onClick={history.onRefresh}><RefreshCw size={13} aria-hidden="true" /></button>}
          </div>
          {history.loading && <p className="project-picker-empty" role="status">正在读取项目对话…</p>}
          {history.error && <div role="alert" className="project-picker-error"><p>{history.error}</p>{history.onRetry && <button type="button" disabled={history.loading || history.disabled} onClick={history.onRetry}>重试项目对话</button>}</div>}
          {rows(nativeRows, '项目对话', 'native')}
          {history.issues && history.issues.length > 0 && <div role="alert" className="project-picker-error"><p>部分目录尚未查完，已有结果仍可打开。</p>
            <ul>{history.issues.map(issue => <li key={JSON.stringify([issue.profile, issue.root])}><span>BOT {issue.profile}</span><code>{issue.root}</code><span>{issue.message}</span></li>)}</ul>
            {history.onRetry && <button type="button" disabled={history.loading || history.disabled} onClick={history.onRetry}>重试未完成的目录查询</button>}
          </div>}
          {history.hasMore && history.onLoadMore && <button type="button" className="project-picker-action" disabled={history.loading || history.disabled} onClick={history.onLoadMore}>加载更多对话</button>}
          {!filtered(nativeRows).length && !history.loading && !history.error && <p className="project-picker-empty">{term ? '没有匹配的项目对话' : '暂无项目对话'}</p>}
        </section>
        {directory && <section className="project-picker-directory">
          <div className="project-picker-section-head">
            <h4>同目录其他 BOT 对话</h4>
            <span className="project-picker-info" title="按工作目录查找，不改变对话的项目归属。更多归档记录可到「对话」查看。" aria-label="按工作目录查找，不改变对话的项目归属">
              <Info size={13} aria-hidden="true" />
            </span>
            {directory.started && !directory.unavailable && <button type="button" className="project-picker-icon-btn" title="刷新目录对话" aria-label="刷新目录对话"
              disabled={directory.loading || directory.disabled} onClick={directory.onRefresh}><RefreshCw size={13} aria-hidden="true" /></button>}
          </div>
          {directory.disabled && <p className="project-picker-empty" role="status">连接恢复后可继续查找。</p>}
          {directory.unavailable ? <p className="project-picker-empty" role="status">{directory.unavailable}</p> : !directory.started
            ? <button type="button" className="project-picker-action" disabled={directory.loading || directory.disabled} onClick={directory.onStart}>
                <Search size={14} aria-hidden="true" /><span>查找其他BOT对话</span>
              </button>
            : <>
              {directory.loading && <p className="project-picker-empty" role="status">正在读取目录对话…</p>}
              {rows(directoryRows, '其他BOT在项目目录的对话', 'directory')}
              {directory.issues.length > 0 && <div role="alert" className="project-picker-error"><p>部分目录尚未查完，已有结果仍可打开。</p>
                <ul>{directory.issues.map(issue => <li key={JSON.stringify([issue.profile, issue.root])}><span>BOT {issue.profile}</span><code>{issue.root}</code><span>{issue.message}</span></li>)}</ul>
                <button type="button" disabled={directory.loading || directory.disabled} onClick={directory.onRetry}>重试未完成的目录查询</button>
              </div>}
              {directory.hasMore && <>
                <button type="button" className="project-picker-action" disabled={directory.loading || directory.disabled} onClick={directory.onLoadMore}>加载更多目录对话</button>
                <p className="project-picker-hint">只搜索已加载的对话；仍有更早记录可加载。</p>
              </>}
              {!filtered(directoryRows).length && !directory.loading && <p className="project-picker-empty">{term ? '已加载的目录对话中没有匹配结果'
                : directory.hasMore || directory.issues.length ? '当前已读结果中没有其他 BOT 对话，查询尚未完成。' : '这些目录中没有其他 BOT 对话'}</p>}
            </>}
        </section>}
      </div>
    </div>, document.body)}
    {open && hoveredAvatar && !contextMenu && createPortal(<div className="project-picker-avatar-popover" role="tooltip" style={hoveredAvatar.style}>
      <div><span>Profile</span><strong>{hoveredAvatar.bot.name} · {hoveredAvatar.bot.id}</strong></div>
      <div><span>Project</span><strong>{hoveredAvatar.projectLabel}</strong></div>
    </div>, document.body)}
    {open && contextMenu && createPortal(<div ref={contextMenuRef} role="menu" aria-label="会话操作" className="project-picker-context-menu" style={contextMenu.style}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenameSubmenuStyle(null); setContextMenu(null) } }}>
      <button type="button" role="menuitem" onMouseEnter={() => setRenameSubmenuStyle(null)} onClick={() => runRowAction(contextMenu.row.session.pinned ? 'unpin' : 'pin')}>
        {contextMenu.row.session.pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
        <span>{contextMenu.row.session.pinned ? '取消固定' : '固定'}</span>
      </button>
      <button type="button" role="menuitem" onMouseEnter={() => setRenameSubmenuStyle(null)} onClick={() => runRowAction(contextMenu.row.session.unread ? 'read' : 'unread')}>
        <CircleDot size={14} aria-hidden="true" />
        <span>{contextMenu.row.session.unread ? '标记为已读' : '标记为未读'}</span>
      </button>
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={Boolean(renameSubmenuStyle)}
        className={'project-picker-submenu-trigger' + (renameSubmenuStyle ? ' is-open' : '')}
        onMouseEnter={event => openRenameSubmenu(event.currentTarget)}
        onClick={event => { if (renameSubmenuStyle) setRenameSubmenuStyle(null); else openRenameSubmenu(event.currentTarget) }}>
        <Pencil size={14} aria-hidden="true" />
        <span>重命名</span>
        <ChevronRight size={14} aria-hidden="true" className="project-picker-submenu-arrow" />
      </button>
      <button type="button" role="menuitem" onMouseEnter={() => setRenameSubmenuStyle(null)} onClick={copySessionId}>
        <Copy size={14} aria-hidden="true" />
        <span>复制会话 ID</span>
      </button>
      {!contextMenu.row.session.archived && <button type="button" role="menuitem" onMouseEnter={() => setRenameSubmenuStyle(null)} onClick={() => runRowAction('archive')}>
        <Archive size={14} aria-hidden="true" />
        <span>归档</span>
      </button>}
      <button type="button" role="menuitem" className="is-danger" onMouseEnter={() => setRenameSubmenuStyle(null)} onClick={() => runRowAction('delete')}>
        <Trash2 size={14} aria-hidden="true" />
        <span>删除</span>
      </button>
      {contextMenu.updatedText && <div className="project-picker-menu-footer">{contextMenu.updatedText}</div>}
    </div>, document.body)}
    {open && contextMenu && renameSubmenuStyle && createPortal(<div ref={submenuRef} role="menu" aria-label="重命名方式" className="project-picker-context-menu project-picker-submenu" style={renameSubmenuStyle}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenameSubmenuStyle(null) } }}>
      <button type="button" role="menuitem"
        disabled={identity(contextMenu.row) !== current || !canRegenerateTitle || !onRegenerateTitle}
        title={identity(contextMenu.row) !== current ? '打开此会话后可重新生成标题' : !canRegenerateTitle ? '有对话正文后可重新生成标题' : '根据当前对话重新生成标题'}
        onClick={runRegenerateTitle}>
        <RotateCcw size={14} aria-hidden="true" />
        <span>重新生成标题</span>
      </button>
      <button type="button" role="menuitem" onClick={() => runRowAction('rename')}>
        <SquarePen size={14} aria-hidden="true" />
        <span>编辑标题</span>
      </button>
    </div>, document.body)}
  </>
}

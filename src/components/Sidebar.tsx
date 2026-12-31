import { Archive, Bot as BotIcon, ChevronDown, ChevronRight, Cloud, Copy, ExternalLink, Folder, FolderKanban, House, Mail, MailOpen, Maximize2, Menu, MessageSquare, MessagesSquare, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, Settings, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { RecentConversation, RecentConversationGroup } from '../app/hooks/useRecentConversations'
import type { AppView, ProjectItem } from '../domain/types'
import { projectPinKey } from '../features/project-pins'
import { isHubEnabled } from '../features/hub/config'
import { BrandMark } from './BrandMark'
import { HermesStatusPopover, type HermesStatusSnapshot } from './HermesStatusPopover'
import { PaneResizer, usePaneWidth } from './PaneResizer'
import './project-sidebar.css'
import { RowContextMenu, RowMenu, type MenuAction } from './SidebarMenu'

export type SidebarSessionAction = 'rename' | 'pin' | 'unpin' | 'unread' | 'read' | 'archive' | 'delete'
export type SidebarProjectAction = 'immersive' | 'new' | 'settings' | 'files' | 'rename' | 'delete'

type SidebarProps = {
  activeView?: AppView
  recentGroups: RecentConversationGroup[]
  recentsLoading: boolean
  recentsError: string
  onRetryRecents: () => void
  activeConversation?: { kind: 'session' | 'group'; profile: string; id: string }
  onOpenRecent: (item: RecentConversation, project?: ProjectItem) => boolean | void
  onViewChange: (view: AppView) => boolean | void
  onNewSession?: () => boolean | void
  onLogout?: () => void
  onReconnect?: () => void
  onOpenAuth?: () => void
  onSwitchBackend?: () => void
  hermesStatus?: HermesStatusSnapshot
  connected: boolean
  onProjectAction: (project: ProjectItem, action: SidebarProjectAction) => boolean | void
  onSessionAction: (item: Extract<RecentConversation, { kind: 'session' }>, action: SidebarSessionAction) => void
  onOpenInNewTab: (item: RecentConversation, project?: ProjectItem) => void
  onReorderQuickAccess?: (order: string[]) => void
  onLoadMoreGroup?: (projectKey: string) => void
  expandedGroups?: Set<string>
  onToggleGroup?: (groupKey: string) => void
  actionError?: string
  onDismissActionError?: () => void
  /** Entry left behind by a hosted action, such as an unconfirmed receipt waiting to be checked. */
  actionHost?: ReactNode
  /** Quiet status row rendered directly above the Hermes status button (e.g. background file index). */
  footerTop?: ReactNode
  onOpenSettings?: () => void
}

const navigation: Array<{ view: AppView; label: string; icon: typeof House }> = [
  { view: 'home', label: '首页', icon: House },
  { view: 'bots', label: 'BOT', icon: BotIcon },
  { view: 'sessions', label: '对话', icon: MessagesSquare },
  { view: 'projects', label: '项目', icon: FolderKanban },
  { view: 'hubs', label: 'Hub', icon: Cloud }
]
const drawerBreakpoint = '(max-width: 850px)'

// Keep labels short until the visible name is ambiguous, then fall back to native identity.
function distinguish<T>(items: T[], title: (item: T) => string, hint: (item: T) => string, identity: (item: T) => string) {
  const labels = new Map(items.map(item => [item, title(item)]))
  for (const detail of [hint, identity]) {
    const counts = new Map<string, number>()
    for (const name of labels.values()) counts.set(name, (counts.get(name) ?? 0) + 1)
    for (const [item, name] of labels) {
      if (counts.get(name)! > 1) labels.set(item, name + ' · ' + detail(item))
    }
  }
  return labels
}

type RowHandlers = Pick<SidebarProps, 'activeConversation' | 'onOpenRecent' | 'onProjectAction' | 'onSessionAction' | 'onOpenInNewTab' | 'onNewSession'> & {
  copy: (text: string) => void
  connected: boolean
}

type ProjectDragState = {
  dragging: boolean
  dropPosition?: 'before' | 'after'
  onDragStart: (event: DragEvent<HTMLDivElement>) => void
  onDragEnd: () => void
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDragLeave: (event: DragEvent<HTMLDivElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
  onStep: (delta: -1 | 1) => void
}

function RecentGroup({ group, label, activeConversation, onOpenRecent, onProjectAction, onSessionAction, onOpenInNewTab, onNewSession, onLoadMoreGroup, expanded, onToggle, copy, connected, drag }: RowHandlers & {
  group: RecentConversationGroup
  label: string
  onLoadMoreGroup?: (projectKey: string) => void
  expanded?: boolean
  onToggle?: () => void
  drag?: ProjectDragState
}) {
  const [internalOpen, setInternalOpen] = useState(true)
  const isControlled = expanded !== undefined
  const open = isControlled ? expanded : internalOpen
  const toggleOpen = () => {
    if (isControlled) onToggle?.()
    else setInternalOpen(prev => !prev)
  }
  const listId = useId()
  const rows = group.items.map(item => item.kind === 'group'
    ? { item, title: item.group.name || '未命名群聊', profile: item.group.ownerProfile, id: item.group.roomId, hint: '群聊' }
    : { item, title: item.session.title || '未命名会话', profile: item.bot.id, id: item.session.id, hint: item.bot.name || item.bot.id })
  const labels = distinguish(rows, row => row.title, row => row.hint, row => [row.profile, row.id].join(' / '))
  const project = group.project
  const projectActions: MenuAction[][] = project ? [
    [
      { label: '重命名', icon: Pencil, opensDialog: true, disabled: !connected, onSelect: () => onProjectAction(project, 'rename') },
      { label: '项目设置', icon: Settings, onSelect: () => onProjectAction(project, 'settings') },
      { label: '打开项目文件', icon: Folder, onSelect: () => onProjectAction(project, 'files') }
    ],
    [
      { label: '复制项目名称', icon: Copy, onSelect: () => copy(project.name) },
      { label: '复制路径', icon: Copy, disabled: !project.primaryPath, onSelect: () => copy(project.primaryPath ?? '') }
    ],
    [{ label: '删除项目…', icon: Trash2, danger: true, opensDialog: true, disabled: !connected, onSelect: () => onProjectAction(project, 'delete') }]
  ] : []
  const heading = <button type="button" className="ps-project-heading" aria-controls={listId} aria-expanded={open} title={label}
    onKeyDown={drag ? event => {
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault()
        drag.onStep(event.key === 'ArrowUp' ? -1 : 1)
      }
    } : undefined}
    onClick={toggleOpen}>
    {open ? <ChevronDown className="ps-chevron" /> : <ChevronRight className="ps-chevron" />}
    {group.pinned ? <Pin /> : project ? <Folder /> : <MessagesSquare />}
    <span>{label}</span>
  </button>
  const projectClass = 'ps-project' + (drag?.dragging ? ' is-dragging' : '') + (drag?.dropPosition ? ` is-drop-${drag.dropPosition}` : '')
  return <div className={projectClass} onDragOver={drag?.onDragOver} onDragLeave={drag?.onDragLeave} onDrop={drag?.onDrop}>
    {project ? <RowContextMenu groups={projectActions}><div className="ps-row ps-project-row" draggable={Boolean(drag)} onDragStart={drag?.onDragStart} onDragEnd={drag?.onDragEnd}>
      {heading}
      <div className="ps-row-actions">
        <button type="button" className="ps-row-action" aria-label={`进入 ${label} 沉浸式工作`} title="沉浸式工作" onClick={() => onProjectAction(project, 'immersive')}><Maximize2 aria-hidden="true" /></button>
        <RowMenu label="项目操作" title={`${label} 的项目操作`} groups={projectActions} />
        <button type="button" className="ps-row-action" aria-label={`在 ${label} 中新建对话`} title="在项目中新建对话" onClick={() => onProjectAction(project, 'new')}><Plus aria-hidden="true" /></button>
      </div>
    </div></RowContextMenu> : group.key === 'other' && onNewSession ? <div className="ps-row ps-project-row">
      {heading}
      <div className="ps-row-actions">
        <button type="button" className="ps-row-action" aria-label={`在 ${label} 中新建对话`} title="新建对话" onClick={() => onNewSession()}><Plus aria-hidden="true" /></button>
      </div>
    </div> : heading}
    <div className="ps-threads" id={listId} hidden={!open}>
      {!rows.length && !group.loadingMore && !group.error && <p className="ps-note">暂无最近对话</p>}
      {!rows.length && group.loadingMore && <p className="ps-note">正在读取…</p>}
      {group.error && <p className="ps-note" role="alert">{group.error}</p>}
      {rows.map(row => {
        const item = row.item
        const rowProject = item.project ?? group.project
        const selected = activeConversation?.kind === item.kind && activeConversation.profile === row.profile && activeConversation.id === row.id
        const name = labels.get(row)!
        const newTab: MenuAction = { label: '在新标签页打开', icon: ExternalLink, onSelect: () => onOpenInNewTab(item, rowProject) }
        const actions: MenuAction[][] = item.kind === 'group'
          ? [[newTab], [{ label: '复制名称', icon: Copy, onSelect: () => copy(row.title) }]]
          : [
            [newTab],
            [
              { label: '重命名', icon: Pencil, opensDialog: true, disabled: !connected, onSelect: () => onSessionAction(item, 'rename') },
              item.session.pinned
                ? { label: '取消置顶', icon: PinOff, disabled: !connected, onSelect: () => onSessionAction(item, 'unpin') }
                : { label: '置顶', icon: Pin, disabled: !connected, onSelect: () => onSessionAction(item, 'pin') },
              item.session.unread
                ? { label: '标记为已读', icon: MailOpen, disabled: !connected, onSelect: () => onSessionAction(item, 'read') }
                : { label: '标记为未读', icon: Mail, disabled: !connected, onSelect: () => onSessionAction(item, 'unread') },
              { label: '复制 ID', icon: Copy, onSelect: () => copy(item.session.id) },
              { label: '复制标题', icon: Copy, onSelect: () => copy(row.title) }
            ],
            [
              { label: '归档', icon: Archive, disabled: !connected, onSelect: () => onSessionAction(item, 'archive') },
              { label: '删除…', icon: Trash2, danger: true, opensDialog: true, disabled: !connected, onSelect: () => onSessionAction(item, 'delete') }
            ]
          ]
        return <RowContextMenu key={JSON.stringify([item.kind, row.profile, row.id])} groups={actions}><div className="ps-row ps-thread-row">
          <button type="button" className="ps-thread" aria-current={selected ? 'page' : undefined} title={name} onClick={() => onOpenRecent(item, rowProject)}>
            {item.kind === 'group' ? <MessagesSquare aria-label="群聊" /> : <MessageSquare />}<span>{name}</span>
            {item.kind === 'session' && item.session.unread && <i className="ps-unread" role="img" aria-label="未读" />}
          </button>
          <div className="ps-row-actions"><RowMenu label="对话操作" title={`${name} 的对话操作`} groups={actions} /></div>
        </div></RowContextMenu>
      })}
      {group.hasMore && project && onLoadMoreGroup && (
        <button type="button" className="ps-load-more" disabled={group.loadingMore} onClick={() => onLoadMoreGroup(projectPinKey(project))}>
          {group.loadingMore ? '正在加载…' : '加载更多'}
        </button>
      )}
    </div>
  </div>
}

export function Sidebar({ activeView, recentGroups, recentsLoading, recentsError, onRetryRecents, activeConversation, onOpenRecent, onViewChange, onNewSession, onLogout, onReconnect, onOpenAuth, onSwitchBackend, hermesStatus, connected, onProjectAction, onSessionAction, onOpenInNewTab, onReorderQuickAccess, onLoadMoreGroup, expandedGroups, onToggleGroup, actionError, onDismissActionError, actionHost, footerTop, onOpenSettings }: SidebarProps) {
  const hubEnabled = isHubEnabled()
  const visibleNavigation = hubEnabled ? navigation : navigation.filter(item => item.view !== 'hubs')
  const [copyError, setCopyError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [sidebarWidth, setSidebarWidth] = usePaneWidth('sidebar')
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ key: string; position: 'before' | 'after' } | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const groups = recentGroups.filter(group => group.items.length > 0 || group.quickAccess)
  const labels = distinguish(groups, group => group.label,
    group => group.project?.ownerProfile || '对话分组', group => group.project?.id || group.key)
  const reorderableKeys = groups.flatMap(group => group.quickAccess && group.project ? [projectPinKey(group.project)] : [])
  const canReorder = Boolean(onReorderQuickAccess && connected && reorderableKeys.length > 1)
  const dropPosition = (event: DragEvent<HTMLDivElement>, fromKey: string, targetKey: string): 'before' | 'after' => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.height > 0) return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    return reorderableKeys.indexOf(fromKey) < reorderableKeys.indexOf(targetKey) ? 'after' : 'before'
  }
  const movePin = (fromKey: string, targetKey: string, position: 'before' | 'after') => {
    if (!fromKey || fromKey === targetKey) return
    if (!reorderableKeys.includes(fromKey) || !reorderableKeys.includes(targetKey)) return
    const without = reorderableKeys.filter(key => key !== fromKey)
    const targetIndex = without.indexOf(targetKey)
    if (targetIndex < 0) return
    const next = [...without]
    next.splice(targetIndex + (position === 'after' ? 1 : 0), 0, fromKey)
    if (next.every((key, index) => key === reorderableKeys[index])) return
    onReorderQuickAccess?.(next)
  }
  const stepPin = (key: string, delta: -1 | 1) => {
    const index = reorderableKeys.indexOf(key)
    const target = index + delta
    if (index < 0 || target < 0 || target >= reorderableKeys.length) return
    const next = [...reorderableKeys]
    ;[next[index], next[target]] = [next[target], next[index]]
    onReorderQuickAccess?.(next)
  }
  useEffect(() => {
    const media = window.matchMedia?.(drawerBreakpoint)
    if (!media) return
    const update = () => { if (!media.matches) setMenuOpen(false) }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const close = () => { setMenuOpen(false); toggle.current?.focus() }
  const choose = (result: boolean | void) => { if (menuOpen && result !== false) close(); return result }
  const copy = (text: string) => {
    setCopyError('')
    void Promise.resolve().then(() => navigator.clipboard.writeText(text)).catch(() => setCopyError('复制失败，请检查浏览器剪贴板权限。'))
  }
  const handleKey = (event: KeyboardEvent) => {
    // An open row menu owns its own Escape and Tab.
    if (!menuOpen || event.defaultPrevented) return
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key !== 'Tab') return
    const controls = Array.from(frame.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []).filter(button => button.offsetWidth > 0)
    const first = controls[0], last = controls[controls.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
  }
  const resized = !collapsed && sidebarWidth !== undefined
  return <>
  <aside
    className={'project-sidebar' + (collapsed ? ' ps-collapsed' : '') + (menuOpen ? ' ps-open' : '')}
    data-resized={resized || undefined}
    style={resized ? { '--ps-width': `${sidebarWidth}px` } as CSSProperties : undefined}
  >
    {menuOpen && <div className="ps-overlay" aria-hidden="true" onClick={close} />}
    <div className="ps-frame" ref={frame} onKeyDown={handleKey} role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen || undefined} aria-label={menuOpen ? '导航菜单' : undefined}>
      <div className="ps-brand"><BrandMark small /><strong>DayDay<span>OS</span></strong>
        <button className="ps-desktop-toggle" type="button" aria-label={collapsed ? '展开主导航' : '收起主导航'} title={collapsed ? '展开主导航' : '收起主导航'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}</button>
        <button className="ps-menu-toggle" type="button" ref={toggle} aria-label={menuOpen ? '关闭导航菜单' : '打开导航菜单'} aria-expanded={menuOpen} aria-controls="global-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button>
      </div>
      <div className="ps-navigation" id="global-navigation">
        <nav className="ps-primary" aria-label="主导航">{visibleNavigation.map(({ view, label, icon: Icon }) => <button type="button" key={view} aria-current={activeView === view ? 'page' : undefined} title={label} onClick={() => choose(onViewChange(view))}><Icon /><span>{label}</span></button>)}</nav>
        <section className="ps-projects" aria-label="快速访问"><h2>快速访问</h2>
          {recentsError && <p className="ps-note" role="alert">{recentsError}{connected && <button type="button" onClick={onRetryRecents}>重试</button>}</p>}
          {!groups.length && !recentsError && <p className="ps-note" role="status">{!connected ? '连接后可查看快速访问。' : recentsLoading ? '正在读取快速访问…' : '暂无快速访问'}</p>}
          {(actionError || copyError) && <p className="ps-note" role="alert">{actionError || copyError}<button type="button" onClick={() => { setCopyError(''); onDismissActionError?.() }}>知道了</button></p>}
          {actionHost}
          {groups.map(group => {
            const pinKey = canReorder && group.quickAccess && group.project ? projectPinKey(group.project) : undefined
            const drag: ProjectDragState | undefined = pinKey ? {
              dragging: draggingKey === pinKey,
              dropPosition: dropTarget?.key === pinKey ? dropTarget.position : undefined,
              onDragStart: event => {
                setDraggingKey(pinKey)
                setDropTarget(null)
                if (event.dataTransfer) {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', pinKey)
                }
              },
              onDragEnd: () => { setDraggingKey(null); setDropTarget(null) },
              onDragOver: event => {
                const fromKey = draggingKey ?? event.dataTransfer?.getData('text/plain')
                if (!fromKey || fromKey === pinKey) return
                event.preventDefault()
                if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
                const position = dropPosition(event, fromKey, pinKey)
                setDropTarget(prev => prev?.key === pinKey && prev.position === position ? prev : { key: pinKey, position })
              },
              onDragLeave: event => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                setDropTarget(prev => prev?.key === pinKey ? null : prev)
              },
              onDrop: event => {
                event.preventDefault()
                const fromKey = draggingKey ?? event.dataTransfer?.getData('text/plain') ?? ''
                const position = dropPosition(event, fromKey, pinKey)
                setDraggingKey(null)
                setDropTarget(null)
                movePin(fromKey, pinKey, position)
              },
              onStep: delta => stepPin(pinKey, delta)
            } : undefined
            const groupPinKey = group.quickAccess && group.project ? projectPinKey(group.project) : undefined
            const controlledExpanded = groupPinKey && expandedGroups ? expandedGroups.has(groupPinKey) : undefined
            return <RecentGroup key={group.key} group={group} label={labels.get(group)!} activeConversation={activeConversation} connected={connected} copy={copy} drag={drag} onLoadMoreGroup={onLoadMoreGroup}
              expanded={controlledExpanded} onToggle={groupPinKey && onToggleGroup ? () => onToggleGroup(groupPinKey) : undefined}
              onOpenRecent={(item, project) => choose(onOpenRecent(item, project))} onNewSession={onNewSession ? () => choose(onNewSession()) : undefined} onSessionAction={onSessionAction} onOpenInNewTab={onOpenInNewTab}
              onProjectAction={(project, action) => action === 'rename' || action === 'delete' ? onProjectAction(project, action) : choose(onProjectAction(project, action))} />
          })}
        </section>
      </div>
      <footer className="ps-footer">
        {footerTop}
        <div className="ps-footer-row">
          <HermesStatusPopover
            status={hermesStatus ?? { phase: connected ? 'connected' : 'error' }}
            onReconnect={onReconnect}
            onOpenAuth={onOpenAuth}
            onSwitchBackend={onSwitchBackend}
            onLogout={onLogout}
          />
          {onOpenSettings && (
            <button
              type="button"
              className="fw-tree-settings-btn ps-settings-btn"
              aria-label="设置"
              title="设置"
              onClick={() => choose(onOpenSettings())}
            >
              <Settings aria-hidden="true" />
            </button>
          )}
        </div>
      </footer>
    </div>
  </aside>
  {!collapsed && <PaneResizer label="调整侧边栏宽度" side="before" min={196} reserve={480} onResize={setSidebarWidth} />}
  </>
}

import { Archive, Bot as BotIcon, ChevronDown, ChevronRight, Columns3, Copy, ExternalLink, Files, Folder, FolderKanban, House, LogOut, Mail, MailOpen, Menu, MessageSquare, MessagesSquare, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, Settings, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { RecentConversation, RecentConversationGroup } from '../app/hooks/useRecentConversations'
import type { AppView, ProjectItem } from '../domain/types'
import { BrandMark } from './BrandMark'
import './project-sidebar.css'
import { RowContextMenu, RowMenu, type MenuAction } from './SidebarMenu'

export type SidebarSessionAction = 'rename' | 'pin' | 'unpin' | 'unread' | 'read' | 'archive' | 'delete'
export type SidebarProjectAction = 'new' | 'settings' | 'files' | 'rename' | 'delete'

type SidebarProps = {
  activeView?: AppView
  /** Whether the sidebar should auto-collapse for the current route (e.g. sessions list, not quick-access detail). */
  autoCollapse?: boolean
  recentGroups: RecentConversationGroup[]
  recentsLoading: boolean
  recentsError: string
  onRetryRecents: () => void
  activeConversation?: { kind: 'session' | 'group'; profile: string; id: string }
  onOpenRecent: (item: RecentConversation, project?: ProjectItem) => boolean | void
  onViewChange: (view: AppView) => boolean | void
  onLogout?: () => void
  connected: boolean
  onProjectAction: (project: ProjectItem, action: SidebarProjectAction) => boolean | void
  onSessionAction: (item: Extract<RecentConversation, { kind: 'session' }>, action: SidebarSessionAction) => void
  onOpenInNewTab: (item: RecentConversation, project?: ProjectItem) => void
  actionError?: string
  onDismissActionError?: () => void
  /** Entry left behind by a hosted action, such as an unconfirmed receipt waiting to be checked. */
  actionHost?: ReactNode
}

const navigation: Array<{ view: AppView; label: string; icon: typeof House }> = [
  { view: 'home', label: '首页', icon: House },
  { view: 'bots', label: 'BOT', icon: BotIcon },
  { view: 'sessions', label: '对话', icon: MessagesSquare },
  { view: 'projects', label: '项目', icon: FolderKanban },
  { view: 'boards', label: '看板', icon: Columns3 },
  { view: 'files', label: '文件', icon: Files }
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

type RowHandlers = Pick<SidebarProps, 'activeConversation' | 'onOpenRecent' | 'onProjectAction' | 'onSessionAction' | 'onOpenInNewTab'> & {
  copy: (text: string) => void
  connected: boolean
}

function RecentGroup({ group, label, activeConversation, onOpenRecent, onProjectAction, onSessionAction, onOpenInNewTab, copy, connected }: RowHandlers & {
  group: RecentConversationGroup
  label: string
}) {
  const [open, setOpen] = useState(true)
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
  const heading = <button type="button" className="ps-project-heading" aria-controls={listId} aria-expanded={open} title={label} onClick={() => setOpen(!open)}>
    {open ? <ChevronDown className="ps-chevron" /> : <ChevronRight className="ps-chevron" />}
    {group.pinned ? <Pin /> : project ? <Folder /> : <MessagesSquare />}
    <span>{label}</span>
  </button>
  return <div className="ps-project">
    {project ? <RowContextMenu groups={projectActions}><div className="ps-row ps-project-row">
      {heading}
      <div className="ps-row-actions">
        <RowMenu label="项目操作" title={`${label} 的项目操作`} groups={projectActions} />
        <button type="button" className="ps-row-action" aria-label={`在 ${label} 中新建对话`} title="在项目中新建对话" onClick={() => onProjectAction(project, 'new')}><Plus aria-hidden="true" /></button>
      </div>
    </div></RowContextMenu> : heading}
    <div className="ps-threads" id={listId} hidden={!open}>
      {!rows.length && <p className="ps-note">暂无最近对话</p>}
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
    </div>
  </div>
}

export function Sidebar({ activeView, autoCollapse, recentGroups, recentsLoading, recentsError, onRetryRecents, activeConversation, onOpenRecent, onViewChange, onLogout, connected, onProjectAction, onSessionAction, onOpenInNewTab, actionError, onDismissActionError, actionHost }: SidebarProps) {
  const shouldCollapse = autoCollapse ?? (activeView === 'sessions')
  const [copyError, setCopyError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(shouldCollapse)
  const savedCollapsed = useRef<boolean | null>(shouldCollapse ? false : null)
  const prevCollapse = useRef(shouldCollapse)
  const toggle = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (prevCollapse.current === shouldCollapse) return
    if (!prevCollapse.current && shouldCollapse) {
      savedCollapsed.current = collapsed
      setCollapsed(true)
    } else if (prevCollapse.current && !shouldCollapse) {
      if (savedCollapsed.current !== null) {
        setCollapsed(savedCollapsed.current)
        savedCollapsed.current = null
      }
    }
    prevCollapse.current = shouldCollapse
  }, [shouldCollapse, collapsed])
  const groups = recentGroups.filter(group => group.items.length > 0 || group.quickAccess)
  const labels = distinguish(groups, group => group.label,
    group => group.project?.ownerProfile || '对话分组', group => group.project?.id || group.key)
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
  return <aside className={'project-sidebar' + (collapsed ? ' ps-collapsed' : '') + (menuOpen ? ' ps-open' : '')}>
    {menuOpen && <div className="ps-overlay" aria-hidden="true" onClick={close} />}
    <div className="ps-frame" ref={frame} onKeyDown={handleKey} role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen || undefined} aria-label={menuOpen ? '导航菜单' : undefined}>
      <div className="ps-brand"><BrandMark small /><strong>DayDay<span>OS</span></strong>
        <button className="ps-desktop-toggle" type="button" aria-label={collapsed ? '展开主导航' : '收起主导航'} title={collapsed ? '展开主导航' : '收起主导航'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}</button>
        <button className="ps-menu-toggle" type="button" ref={toggle} aria-label={menuOpen ? '关闭导航菜单' : '打开导航菜单'} aria-expanded={menuOpen} aria-controls="global-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button>
      </div>
      <div className="ps-navigation" id="global-navigation">
        <nav className="ps-primary" aria-label="主导航">{navigation.map(({ view, label, icon: Icon }) => <button type="button" key={view} aria-current={activeView === view ? 'page' : undefined} title={label} onClick={() => choose(onViewChange(view))}><Icon /><span>{label}</span></button>)}</nav>
        <section className="ps-projects" aria-label="快速访问"><h2>快速访问</h2>
          {recentsError && <p className="ps-note" role="alert">{recentsError}{connected && <button type="button" onClick={onRetryRecents}>重试</button>}</p>}
          {!groups.length && !recentsError && <p className="ps-note" role="status">{!connected ? '连接后可查看快速访问。' : recentsLoading ? '正在读取快速访问…' : '暂无快速访问'}</p>}
          {(actionError || copyError) && <p className="ps-note" role="alert">{actionError || copyError}<button type="button" onClick={() => { setCopyError(''); onDismissActionError?.() }}>知道了</button></p>}
          {actionHost}
          {groups.map(group => <RecentGroup key={group.key} group={group} label={labels.get(group)!} activeConversation={activeConversation} connected={connected} copy={copy}
            onOpenRecent={(item, project) => choose(onOpenRecent(item, project))} onSessionAction={onSessionAction} onOpenInNewTab={onOpenInNewTab}
            onProjectAction={(project, action) => action === 'rename' || action === 'delete' ? onProjectAction(project, action) : choose(onProjectAction(project, action))} />)}
        </section>
      </div>
      <footer className="ps-footer"><div className="backend-status" role="status" aria-label={connected ? '已连接 Hermes' : 'Hermes 未连接'} title={connected ? '已连接 Hermes' : 'Hermes 未连接'}><span className={'status-pulse' + (connected ? ' gateway' : '')} /><span className="ps-status-label">{connected ? '已连接 Hermes' : 'Hermes 未连接'}</span></div>
        {onLogout && <button type="button" className="sidebar-settings" aria-label="退出登录" title="退出登录" onClick={onLogout}><LogOut /><span>退出登录</span></button>}
      </footer>
    </div>
  </aside>
}

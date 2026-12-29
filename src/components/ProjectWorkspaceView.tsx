import { ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronRight, Columns3, Eye, EyeOff, FolderOpen, Folders, Maximize2, MessagesSquare, Pencil, PencilLine, Pin, PinOff, Plus, RefreshCw, RotateCcw, Search, Tag, Trash2, TriangleAlert, UserRound, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { BoardItem, BoardSnapshot, Bot, FileContent, FileItem, ProjectItem, ProjectMember, SessionSummary } from '../domain/types'
import { FileWorkspacePanel, type FileRoot } from './FileWorkspacePanel'
import { Select } from './ui/Select'
import { BotAvatar } from './BotAvatar'
import { KanbanColumns } from './KanbanColumns'
import { ProjectHubBadge } from './ProjectHubBadge'
import { RowMenu } from './SidebarMenu'
import type { ProjectDialogAction } from './ProjectActionDialog'
import { projectPinKey } from '../features/project-pins'
import { useWorkspacePanels, type WorkspacePanelState } from './WorkspacePanels'
import type { BoardProgress } from '../app/hooks/useBlockedTasks'
import type { ProjectSummary } from '../app/hooks/useProjectSessions'
import './workspace-layout.css'
import './project-workspace.css'
import './adaptive-workspace.css'

export type ProjectWorkspaceViewProps = {
  projects: ProjectItem[]
  selectedProject?: ProjectItem
  path?: string
  selectedFilePath?: string
  members: ProjectMember[]
  bots: Bot[]
  files: FileItem[]
  fileContent?: FileContent | null
  /** 读取子目录，用于只读目录树逐级展开。 */
  loadFolder?: (path: string) => Promise<FileItem[]>
  /** 变化时静默重读已展开的子目录。 */
  treeRefreshSignal?: unknown
  /** 附加到项目目录底栏（与设置、回收站并列）的控件。 */
  treeFooterExtra?: ReactNode
  onSelectProject: (project: ProjectItem) => void
  onAllProjects?: () => void
  /** 打开新建项目对话框；未连接时由调用方禁用。 */
  onCreateProject?: () => void
  createDisabled?: boolean
  /** 已固定到快速访问的项目（`profile:projectId`）；未读到时为 undefined，按钮禁用。 */
  pinnedProjects?: Set<string>
  pinBusy?: Set<string>
  pinError?: string
  pinDisabled?: boolean
  onTogglePin?: (project: ProjectItem, pinned: boolean) => void
  onRetryPins?: () => void
  /** 打开项目操作对话框（重命名、删除项目）。 */
  onProjectAction?: (project: ProjectItem, action: ProjectDialogAction) => void
  projectActionDisabled?: boolean
  query?: string
  onQueryChange?: (query: string) => void
  panelState?: WorkspacePanelState
  onPanelStateChange?: (state: WorkspacePanelState) => void
  onOpenFile: (file: FileItem) => boolean | void
  onCloseFile: () => boolean | void
  onOpenFolder: (file: FileItem) => void
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  /** 进入工作区（沉浸模式）：编辑文件与对话都在那里进行。 */
  onEnterImmersive: () => void
  /** 从项目列表卡片直接进入指定项目的沉浸式工作模式。 */
  onEnterImmersiveProject?: (project: ProjectItem) => void
  onAddMember: (profileId: string) => void
  onRemoveMember: (memberId: string) => void
  roots?: FileRoot[]
  onNavigatePath?: (path: string) => boolean | void
  fileLoading?: boolean
  fileError?: string
  onRetryFile?: () => void
  loading?: boolean
  error?: string
  onRetryFiles?: () => void
  onOpenBot?: (bot: Bot) => void
  linkedBoard?: BoardItem | null
  onOpenBoard?: (board: BoardItem) => void
  onOpenHubs?: () => void
  /** 关联看板的读数；受阻任务来自原生看板，读取失败时为空。 */
  blockedTasks?: Array<{ key: string; title: string; assignee?: string }>
  /** 关联看板按状态的任务数（原生看板快照）。 */
  boardProgress?: BoardProgress
  /** 原生 projects.project_sessions 的项目合计。 */
  summary?: ProjectSummary
  /** 最近一次项目对话，用于“继续上次对话”（在工作区打开）。 */
  latestSession?: { botName: string; title: string; lastActive?: number }
  onContinueLatest?: () => void
  /** 绑定看板的原生快照，供“看板”页签只读展示。 */
  boardSnapshot?: BoardSnapshot | null
  boardLoading?: boolean
  boardError?: string
  onRefreshBoard?: () => void
  /** 原生 projects.project_sessions 返回的项目对话（只读列表，点击后在工作区打开）。 */
  conversations?: Array<{ bot: Bot; session: SessionSummary }>
  conversationsLoading?: boolean
  conversationsError?: string
  onRetryConversations?: () => void
  onOpenConversation?: (bot: Bot, session: SessionSummary) => void
  onNewConversation?: () => void
}

/** 原生 description 为空时数据层回填的占位文字，不当作项目说明展示。 */
const placeholderDescription = 'Hermes project'
const projectDescription = (project: ProjectItem) => project.description && project.description !== placeholderDescription ? project.description : ''

function relativeTime(seconds?: number) {
  if (!seconds) return ''
  const diff = Date.now() / 1000 - seconds
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`
  return new Date(seconds * 1000).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })
}

function compactNumber(value: number) {
  if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M`
  if (value >= 1e3) return `${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1)}K`
  return value.toLocaleString('zh-CN')
}

function dayGroup(seconds?: number) {
  if (!seconds) return '更早'
  const date = new Date(seconds * 1000)
  if (Number.isNaN(date.getTime())) return '更早'
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((start(new Date()) - start(date)) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return '本周'
  return date.toLocaleDateString('zh-CN', { year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', month: 'long', day: 'numeric' })
}

function conversationTime(seconds?: number) {
  if (!seconds) return ''
  const date = new Date(seconds * 1000)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function ProjectConversations({ items, loading, error, onRetry, onOpen, onNew }: {
  items: Array<{ bot: Bot; session: SessionSummary }>
  loading?: boolean
  error?: string
  onRetry?: () => void
  onOpen?: (bot: Bot, session: SessionSummary) => void
  onNew?: () => void
}) {
  const [botFilter, setBotFilter] = useState('')
  const [needle, setNeedle] = useState('')
  const time = (session: SessionSummary) => session.lastActive || session.startedAt || 0
  const sorted = [...items].sort((left, right) => time(right.session) - time(left.session))
  const botsPresent = sorted.reduce<Bot[]>((list, item) => list.some(bot => bot.id === item.bot.id) ? list : [...list, item.bot], [])
  const query = needle.trim().toLocaleLowerCase()
  const visible = sorted.filter(({ bot, session }) => (!botFilter || bot.id === botFilter)
    && (!query || `${session.title} ${session.preview}`.toLocaleLowerCase().includes(query)))
  return <div className="prj-convos">
    <div className="prj-convo-toolbar">
      {botsPresent.length > 1 ? <div className="prj-convo-filter" role="group" aria-label="按 BOT 筛选对话">
        <button type="button" aria-pressed={!botFilter} onClick={() => setBotFilter('')}>全部</button>
        {botsPresent.map(bot => <button key={bot.id} type="button" aria-pressed={botFilter === bot.id} onClick={() => setBotFilter(botFilter === bot.id ? '' : bot.id)}>{bot.name}</button>)}
      </div> : <span className="prj-convo-count">{items.length} 次对话</span>}
      <label className="prj-search prj-convo-search"><Search size={14} /><input aria-label="搜索项目对话" placeholder="搜索标题或摘要" value={needle} onChange={event => setNeedle(event.target.value)} /></label>
      {onNew && <button type="button" className="ghost-action prj-convo-new" onClick={onNew}><Plus size={14} />新对话</button>}
    </div>
    {loading && !items.length ? <p className="prj-convo-empty" role="status">正在读取项目对话…</p>
      : error && !items.length ? <div className="hl-chat-error" role="alert"><span>项目对话暂不可用：{error}</span>{onRetry && <button type="button" onClick={onRetry}><RotateCcw size={13} />重试</button>}</div>
      : !items.length ? <div className="prj-convo-empty"><p>这个项目还没有对话。</p>{onNew && <button type="button" className="primary-action" onClick={onNew}><MessagesSquare size={15} />开始对话</button>}</div>
      : !visible.length ? <p className="prj-convo-empty">没有符合条件的对话。</p>
      : <ul className="prj-convo-list" aria-label="项目对话列表">{visible.map(({ bot, session }, index) => {
        const group = dayGroup(time(session))
        const heading = index === 0 || group !== dayGroup(time(visible[index - 1].session)) ? group : ''
        return <li key={`${bot.id}:${session.id}`}>
          {heading && <h3 className="prj-convo-day">{heading}</h3>}
          <button type="button" className="prj-convo" onClick={() => onOpen?.(bot, session)} disabled={!onOpen} title="在工作区打开这段对话">
            <BotAvatar bot={bot} state={session.running ? 'running' : 'idle'} />
            <span className="prj-convo-main"><strong>{session.title || '未命名对话'}</strong><span>{session.preview || '暂无摘要'}</span></span>
            <span className="prj-convo-meta">
              <time>{session.running ? <span className="prj-convo-running">进行中</span> : conversationTime(time(session))}</time>
              <small>{bot.name}{typeof session.messageCount === 'number' ? `，${session.messageCount} 条` : ''}</small>
            </span>
          </button>
        </li>
      })}</ul>}
  </div>
}

/** 删除前的确认弹窗：Esc 或点遮罩取消，默认焦点在“取消”。 */
function ConfirmDialog({ title, body, confirmLabel, onCancel, onConfirm }: { title: string; body: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const cancel = useRef(onCancel)
  cancel.current = onCancel
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel.current() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); previous?.focus({ preventScroll: true }) }
  }, [])
  return <div className="prj-confirm-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onCancel() }}>
    <div className="prj-confirm" role="alertdialog" aria-modal="true" aria-labelledby="prj-confirm-title" aria-describedby="prj-confirm-body">
      <h3 id="prj-confirm-title">{title}</h3>
      <p id="prj-confirm-body">{body}</p>
      <div className="prj-confirm-actions">
        <button ref={cancelRef} type="button" className="ghost-action" onClick={onCancel}>取消</button>
        <button type="button" className="prj-confirm-danger" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </div>
  </div>
}

function formatDate(seconds?: number) {
  if (!seconds) return ''
  return new Date(seconds * 1000).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}

type MemberEntry = { member: ProjectMember; bot?: Bot; name: string; tags: string[] }
type MemberTagGroup = { key: string; label: string; tag?: string; entries: MemberEntry[] }

const HIDDEN_MEMBER_GROUPS_KEY = 'daydayos.project-member-hidden-groups.v1'

function readAllHiddenMemberGroups(): Record<string, string[]> {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(HIDDEN_MEMBER_GROUPS_KEY) ?? 'null')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, string[]> = {}
    for (const [key, value] of Object.entries(raw)) {
      if (Array.isArray(value)) out[key] = [...new Set(value.filter((item): item is string => typeof item === 'string' && Boolean(item)))]
    }
    return out
  } catch {
    return {}
  }
}

function readHiddenMemberGroups(projectKey: string): string[] {
  if (!projectKey) return []
  return readAllHiddenMemberGroups()[projectKey] ?? []
}

function writeHiddenMemberGroups(projectKey: string, keys: string[]) {
  if (!projectKey) return
  try {
    const all = readAllHiddenMemberGroups()
    if (keys.length) all[projectKey] = [...new Set(keys)]
    else delete all[projectKey]
    if (Object.keys(all).length) globalThis.localStorage?.setItem(HIDDEN_MEMBER_GROUPS_KEY, JSON.stringify(all))
    else globalThis.localStorage?.removeItem(HIDDEN_MEMBER_GROUPS_KEY)
  } catch { /* ignore storage restrictions */ }
}

/** 按 BOT 标签分组项目成员；多标签成员会出现在每个对应标签组内，无标签成员排在末尾。 */
function groupMembersByTag(members: ProjectMember[], bots: Bot[]): { entries: MemberEntry[]; groups: MemberTagGroup[]; hasTags: boolean } {
  const entries: MemberEntry[] = members.map(member => {
    const bot = bots.find(item => item.id === member.profileId)
    const tags = [...new Set((bot?.tags ?? []).map(tag => tag.trim()).filter(Boolean))]
    return { member, bot, name: bot?.name ?? member.profileId, tags }
  })
  const byTag = new Map<string, MemberEntry[]>()
  const untagged: MemberEntry[] = []
  for (const entry of entries) {
    if (!entry.tags.length) {
      untagged.push(entry)
      continue
    }
    for (const tag of entry.tags) {
      const list = byTag.get(tag)
      if (list) list.push(entry)
      else byTag.set(tag, [entry])
    }
  }
  if (!byTag.size) return { entries, groups: [], hasTags: false }
  const groups: MemberTagGroup[] = [...byTag.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh-Hans-CN'))
    .map(([tag, groupEntries]) => ({ key: `tag:${tag}`, label: tag, tag, entries: groupEntries }))
  if (untagged.length) groups.push({ key: 'untagged', label: '未打标签', entries: untagged })
  return { entries, groups, hasTags: true }
}

export function ProjectWorkspaceView(props: ProjectWorkspaceViewProps) {
  const { projects, selectedProject, selectedFilePath, fileContent, fileLoading, fileError, loading, error, path, members, bots, files, onOpenBot, onAllProjects, onOpenFile, onOpenFolder, onCloseFile } = props
  const [localQuery, setLocalQuery] = useState('')
  // 成员默认只读；点“编辑成员”才出现添加与移除，移除前再确认一次。
  const [editingMembers, setEditingMembers] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string } | null>(null)
  const [pendingShare, setPendingShare] = useState<string | null>(null)
  const rootFileCount = useRef<number | undefined>(undefined)
  const query = props.query ?? localQuery
  const setQuery = props.onQueryChange ?? setLocalQuery
  const filePath = selectedFilePath ?? fileContent?.path
  const hasFile = Boolean(filePath || fileLoading || fileError)
  const workspaceRef = useRef<HTMLElement>(null)
  const panels = useWorkspacePanels(hasFile ? 'editor' : 'details', {
    state: props.panelState, onChange: props.onPanelStateChange, compactQuery: '(max-width: 1150px)',
    containerRef: workspaceRef, compactWidth: 900,
    continuityKey: JSON.stringify([selectedProject?.ownerProfile, selectedProject?.id, path, selectedFilePath]),
    availablePanels: ['tree', 'editor', 'details', 'members', 'conversations', 'board'],
  })
  // 项目详情只做展示：选项卡为“详情”（成员与项目信息）与“文件”（只读目录树 + 预览）。
  // 编辑文件和对话都在“工作区”（沉浸模式）里进行。
  const detailsOpen = panels.active === 'details'
  const membersOpen = panels.active === 'members'
  const conversationsOpen = panels.active === 'conversations'
  const boardOpen = panels.active === 'board'
  const filesOpen = !detailsOpen && !membersOpen && !conversationsOpen && !boardOpen
  const pageRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLElement>(null)
  // 文件页签的高度 = 滚动区可视高度 − 吸顶选项卡；页面上滚到选项卡吸顶后，下面整块留给目录与预览。
  useEffect(() => {
    const page = pageRef.current
    if (!page || typeof ResizeObserver === 'undefined') return
    const sync = () => page.style.setProperty('--prj-page-h', `${page.clientHeight}px`)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(page)
    return () => observer.disconnect()
  }, [selectedProject?.id])
  const scrollTabsToTop = () => {
    const page = pageRef.current, tabs = tabsRef.current
    if (!page || !tabs) return
    const top = tabs.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop
    if (Math.abs(page.scrollTop - top) > 1) page.scrollTo?.({ top, behavior: 'smooth' })
  }
  const surface = hasFile ? 'editor' : 'tree'
  const owner = bots.find(bot => bot.id === selectedProject?.ownerProfile)
  const ownerName = owner?.name ?? selectedProject?.ownerProfile ?? '未提供'
  const availableMembers = bots.filter(bot => bot.id !== selectedProject?.ownerProfile && !members.some(member => member.profileId === bot.id))
  const currentProjectKey = selectedProject ? projectPinKey(selectedProject) : ''
  useEffect(() => { setPendingShare(null); setPendingRemoval(null) }, [currentProjectKey])
  const hiddenListId = useId()
  const [hiddenState, setHiddenState] = useState<{ projectKey: string; keys: string[] }>(() => ({ projectKey: currentProjectKey, keys: readHiddenMemberGroups(currentProjectKey) }))
  const [hiddenExpandedState, setHiddenExpandedState] = useState<{ projectKey: string; open: boolean }>({ projectKey: currentProjectKey, open: false })
  useEffect(() => {
    setHiddenExpandedState(prev => prev.projectKey === currentProjectKey ? prev : { projectKey: currentProjectKey, open: false })
  }, [currentProjectKey])
  const hiddenKeys = hiddenState.projectKey === currentProjectKey ? hiddenState.keys : readHiddenMemberGroups(currentProjectKey)
  const hiddenSet = new Set(hiddenKeys)
  const pendingGroupFocus = useRef<{ type: 'show' | 'hide' | 'toggle-hidden'; key?: string } | null>(null)
  const { entries: memberEntries, groups: memberGroups, hasTags: hasTagGroups } = groupMembersByTag(members, bots)
  const visibleGroups = hasTagGroups ? memberGroups.filter(group => !hiddenSet.has(group.key)) : []
  const hiddenGroups = hasTagGroups ? memberGroups.filter(group => hiddenSet.has(group.key)) : []
  const hiddenExpanded = hiddenGroups.length > 0 && hiddenExpandedState.projectKey === currentProjectKey && hiddenExpandedState.open
  const visibleMemberIds = new Set(visibleGroups.flatMap(group => group.entries.map(entry => entry.member.id)))
  const hiddenOnlyCount = hasTagGroups && hiddenGroups.length ? memberEntries.filter(entry => !visibleMemberIds.has(entry.member.id)).length : 0
  const updateHiddenKeys = (next: string[]) => {
    const unique = [...new Set(next)]
    setHiddenState({ projectKey: currentProjectKey, keys: unique })
    writeHiddenMemberGroups(currentProjectKey, unique)
  }
  const hideGroup = (key: string) => {
    if (hiddenSet.has(key)) return
    pendingGroupFocus.current = hiddenExpanded ? { type: 'show', key } : { type: 'toggle-hidden' }
    updateHiddenKeys([...hiddenKeys, key])
  }
  const showGroup = (key: string) => {
    if (!hiddenSet.has(key)) return
    pendingGroupFocus.current = { type: 'hide', key }
    if (hiddenGroups.length <= 1) setHiddenExpandedState({ projectKey: currentProjectKey, open: false })
    updateHiddenKeys(hiddenKeys.filter(item => item !== key))
  }
  const showAllGroups = () => {
    const present = new Set(hiddenGroups.map(group => group.key))
    if (hiddenGroups[0]) pendingGroupFocus.current = { type: 'hide', key: hiddenGroups[0].key }
    setHiddenExpandedState({ projectKey: currentProjectKey, open: false })
    updateHiddenKeys(hiddenKeys.filter(item => !present.has(item)))
  }
  const renderMemberItem = ({ member, bot, name }: MemberEntry) => (
    <li key={member.id}><div className="prj-member-card">
      <button type="button" className="member-profile" onClick={() => bot && onOpenBot?.(bot)} disabled={!bot || !onOpenBot} aria-label={'查看 ' + name + ' 的资料'}>
        <BotAvatar bot={bot ?? { id: member.profileId, name }} />
        <span className="prj-member-text"><strong title={name}>{name}</strong><small>BOT</small></span>
      </button>
      {editingMembers && <button type="button" className="prj-member-remove" onClick={() => setPendingRemoval({ id: member.id, name })} aria-label={'移除成员 ' + name} title="移除 BOT"><X size={14} /></button>}
    </div></li>
  )
  const addMemberCard = (
    <div className="prj-member-card is-add">
      <span className="bot-avatar"><Plus size={16} aria-hidden="true" /></span>
      <Select aria-label="添加项目成员" value="" placeholder={availableMembers.length ? '添加 BOT' : '没有可添加的 BOT'} disabled={!availableMembers.length} onChange={value => { if (value) { if (selectedProject?.nativeAgents) setPendingShare(value); else props.onAddMember(value) } }} options={availableMembers.map(bot => ({ value: bot.id, label: bot.name }))} className="prj-member-add-select" />
    </div>
  )
  const roots = props.roots ?? (selectedProject?.folderPaths?.length ? selectedProject.folderPaths.map(folder => ({ path: folder })) : selectedProject?.primaryPath ? [{ path: selectedProject.primaryPath }] : [])
  const fileSurface = useRef<HTMLDivElement>(null)
  const details = useRef<HTMLElement>(null)
  const membersRef = useRef<HTMLElement>(null)
  const conversationsRef = useRef<HTMLElement>(null)
  const boardRef = useRef<HTMLElement>(null)
  const previousFile = useRef(filePath)
  useEffect(() => {
    const request = pendingGroupFocus.current
    if (!request) return
    pendingGroupFocus.current = null
    const button = Array.from(membersRef.current?.querySelectorAll<HTMLButtonElement>('[data-member-group-action]') ?? [])
      .find(element => element.dataset.memberGroupAction === request.type && (request.key === undefined || element.dataset.groupKey === request.key))
    button?.focus({ preventScroll: true })
  }, [hiddenKeys])
  useLayoutEffect(() => {
    const previous = previousFile.current
    previousFile.current = filePath
    if (!filesOpen || filePath === previous) return
    if (filePath) {
      const reader = fileSurface.current?.querySelector<HTMLElement>('[data-pane="editor"]')
      const target = reader ?? fileSurface.current
      target?.focus({ preventScroll: true })
      scrollTabsToTop()
    }
    else if (previous) {
      const row = Array.from(fileSurface.current?.querySelectorAll<HTMLElement>('[data-file-path], [title]') ?? [])
        .find(element => element.dataset.filePath === previous || element.title === previous)
      const focusTarget = row ?? fileSurface.current
      focusTarget?.focus({ preventScroll: true })
    }
  }, [filePath, filesOpen])
  useLayoutEffect(() => {
    if (!document.activeElement?.closest('[hidden]')) return
    const fileTarget = fileSurface.current?.querySelector<HTMLElement>(`[data-pane="${hasFile ? 'editor' : 'tree'}"]`) ?? fileSurface.current
    const target = detailsOpen ? details.current : membersOpen ? membersRef.current : conversationsOpen ? conversationsRef.current : boardOpen ? boardRef.current : fileTarget
    target?.focus({ preventScroll: true })
  }, [detailsOpen, membersOpen, conversationsOpen, boardOpen, panels.compact])

  if (!selectedProject) {
    const activeProjects = projects.filter(project => !project.archived)
    const create = props.onCreateProject && <button type="button" className="primary-action prj-index-create" disabled={props.createDisabled} title={props.createDisabled ? '连接 Hermes 后可新建项目' : undefined} onClick={props.onCreateProject}><Plus size={15} aria-hidden="true" />新建项目</button>
    return <section className="prj-index page-width" aria-label="项目清单">
      <header className="prj-index-header"><h1>项目</h1><span className="view-stat"><Folders size={15} />{activeProjects.length} 个项目</span>{create}</header>
      {props.pinError && <div className="hl-chat-error" role="alert"><span>{props.pinError}</span>{props.onRetryPins && <button type="button" onClick={props.onRetryPins}><RotateCcw size={13} />重试</button>}</div>}
      {activeProjects.length > 0 && <div className="prj-card-grid">{activeProjects.map(project => {
        const projectOwner = bots.find(bot => bot.id === project.ownerProfile)
        const pinKey = projectPinKey(project), pinned = Boolean(props.pinnedProjects?.has(pinKey))
        return <div className={'prj-card-slot' + (pinned ? ' is-pinned' : '')} key={JSON.stringify([project.ownerProfile, project.id])}><button type="button" className="prj-card" onClick={() => props.onSelectProject(project)}>
          <span className="prj-card-heading"><span className="prj-card-icon"><FolderOpen size={18} aria-hidden="true" /></span><strong title={project.name}>{project.name}</strong><ArrowUpRight size={15} aria-hidden="true" /></span>
          <span className="prj-card-description">{projectDescription(project) || '暂无项目说明'}</span>
          <span className="prj-card-path" title={project.primaryPath ?? undefined}>{project.primaryPath || '未设置主目录'}</span>
          <span className="prj-card-footer">
            <span className="prj-card-owner">{projectOwner ? <BotAvatar bot={projectOwner} /> : <UserRound size={14} />}{projectOwner?.name ?? project.ownerProfile ?? '未提供负责人'}</span>
            {project.boardSlug && <span className="prj-card-meta"><Columns3 size={13} aria-hidden="true" />看板</span>}
          </span>
        </button>
        {(props.onEnterImmersiveProject || (props.onTogglePin && project.ownerProfile) || (props.onProjectAction && project.ownerProfile)) && <div className="prj-card-actions">
          {props.onEnterImmersiveProject && <button type="button" className="prj-card-action prj-card-immersive" aria-label={`沉浸式工作：${project.name}`} title="沉浸式工作"
            onClick={() => props.onEnterImmersiveProject?.(project)}>
            <Maximize2 size={14} aria-hidden="true" />
          </button>}
          {props.onTogglePin && project.ownerProfile && <button type="button" className={'prj-card-action prj-card-pin' + (pinned ? ' is-pinned' : '')} aria-pressed={pinned} aria-label={`${pinned ? '取消快速访问' : '固定快速访问'}：${project.name}`} title={pinned ? '取消快速访问' : '固定快速访问'}
            disabled={props.pinDisabled || !props.pinnedProjects || props.pinBusy?.has(pinKey)} onClick={() => props.onTogglePin?.(project, !pinned)}>
            {pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
          </button>}
          {props.onProjectAction && project.ownerProfile && <RowMenu className="prj-card-action prj-card-more" label={`${project.name} 的项目操作`} title={`${project.name} 的项目操作`} groups={[
            [
              { label: '重命名', icon: Pencil, opensDialog: true, disabled: props.projectActionDisabled, onSelect: () => props.onProjectAction?.(project, 'rename') },
            ],
            [
              { label: '删除项目…', icon: Trash2, danger: true, opensDialog: true, disabled: props.projectActionDisabled, onSelect: () => props.onProjectAction?.(project, 'delete') },
            ],
          ]} />}
        </div>}
        </div>
      })}</div>}
      {!activeProjects.length && <p className="prj-note">还没有可用的项目。</p>}
    </section>
  }

  const blocked = props.blockedTasks ?? []
  const progress = props.boardProgress
  const summary = props.summary
  const description = projectDescription(selectedProject)
  const teamSize = members.length + 1
  const lastActive = summary?.lastActive ?? props.latestSession?.lastActive
  const rootPath = selectedProject.primaryPath || roots[0]?.path
  if ((!path || path === rootPath) && !loading && !error) rootFileCount.current = files.filter(file => !file.name.startsWith('.')).length
  const showFiles = () => panels.show(surface)
  const showDetails = () => panels.show('details')
  const showMembers = () => panels.show('members')
  const showConversations = () => panels.show('conversations')
  const showBoard = () => panels.show('board')
  const openBoard = () => props.linkedBoard && props.onOpenBoard?.(props.linkedBoard)
  const continueWork = props.onContinueLatest ?? props.onEnterImmersive
  const tabs: Array<{ id: 'files' | 'details' | 'members' | 'conversations' | 'board'; label: string; ariaLabel?: string; show: () => void }> = [
    { id: 'details', label: '详情', ariaLabel: '项目详情', show: showDetails },
    { id: 'conversations', label: '对话', ariaLabel: '项目对话', show: showConversations },
    { id: 'board', label: '看板', ariaLabel: '项目看板', show: showBoard },
    { id: 'members', label: 'BOT', ariaLabel: '项目成员', show: showMembers },
    { id: 'files', label: '文件', show: showFiles },
  ]
  const activeTab = detailsOpen ? 'details' : membersOpen ? 'members' : conversationsOpen ? 'conversations' : boardOpen ? 'board' : 'files'

  return <section ref={workspaceRef} data-compact={panels.compact} className="wl-workspace page-width prj-workspace" aria-label="项目工作区">
    <div ref={pageRef} className="prj-page">
      {onAllProjects && <button type="button" className="ghost-action prj-back" onClick={onAllProjects} aria-label="全部项目"><ArrowLeft size={14} />全部项目</button>}
      <header className="prj-hero">
        <div className="prj-hero-title">
          <span className="prj-hero-icon"><Folders size={20} aria-hidden="true" /></span>
          <h1 title={selectedProject.name}>{selectedProject.name}</h1>
        </div>
        {description
          ? <>
            <p className="prj-hero-desc">{description}</p>
            <p className="prj-hero-meta">{ownerName} 负责{lastActive ? `，${relativeTime(lastActive)}活跃` : ''}</p>
          </>
          : <p className="prj-hero-subline">
            <span className="prj-hero-desc is-empty">暂无项目简介</span>
            <span className="prj-hero-sep" aria-hidden="true">·</span>
            <span className="prj-hero-meta">{ownerName} 负责{lastActive ? `，${relativeTime(lastActive)}活跃` : ''}</span>
          </p>}

        <div className="prj-stats" aria-label="项目概况">
          <button type="button" onClick={showMembers} title={`负责人 ${ownerName}，另有 ${members.length} 个 BOT`}><strong>{teamSize}</strong><span>个 BOT</span></button>
          <button type="button" onClick={showConversations}><strong>{summary ? summary.sessionCount.toLocaleString('zh-CN') : '—'}</strong><span>次对话</span></button>
          <button type="button" onClick={showFiles} title="主目录第一层，不含隐藏项"><strong>{rootFileCount.current ?? '—'}</strong><span>个文件</span></button>
          {progress && progress.total > 0 && <button type="button" onClick={showBoard}><strong>{progress.done}<small>/{progress.total}</small></strong><span>任务完成</span></button>}
          {typeof summary?.totalTokens === 'number' && summary.totalTokens > 0 && <div title={typeof summary.totalCostUsd === 'number' ? `累计费用约 $${summary.totalCostUsd.toFixed(2)}` : undefined}><strong>{compactNumber(summary.totalTokens)}</strong><span>Tokens</span></div>}
        </div>

        {progress && progress.total > 0 && <div className="prj-progress">
          <div className="prj-progress-bar" role="img" aria-label={`${progress.total} 个任务，完成 ${progress.done}，进行中 ${progress.active}，受阻 ${progress.blocked}`}>
            <i className="is-done" style={{ flexGrow: progress.done }} />
            <i className="is-active" style={{ flexGrow: progress.active }} />
            <i className="is-blocked" style={{ flexGrow: progress.blocked }} />
            <i className="is-rest" style={{ flexGrow: Math.max(0, progress.total - progress.done - progress.active - progress.blocked) }} />
          </div>
          {blocked.length > 0 && <button type="button" className="prj-blocked-link" onClick={showBoard} title={blocked.map(task => task.title).join('、')}>
            <TriangleAlert size={13} aria-hidden="true" />{blocked.length} 个受阻：{blocked[0].title}{blocked.length > 1 ? ' 等' : ''}
          </button>}
        </div>}
        {!props.linkedBoard && selectedProject.boardSlug && <p className="prj-hero-note">关联看板暂不可用</p>}
        <ProjectHubBadge project={selectedProject} onOpenHubs={props.onOpenHubs} />

        <div className="prj-hero-actions">
          <button type="button" className="primary-action" title={props.latestSession && props.onContinueLatest ? `在工作区继续 ${props.latestSession.botName}：${props.latestSession.title}` : '在工作区开始对话'}
            onClick={continueWork}><MessagesSquare size={14} />{props.latestSession && props.onContinueLatest ? '继续上次对话' : '开始对话'}</button>
          <button type="button" className="prj-expand-action" aria-label="沉浸工作" title="进入工作区：编辑文件与对话" onClick={props.onEnterImmersive}>
            <Maximize2 size={14} aria-hidden="true" /><span>沉浸工作</span>
          </button>
        </div>
      </header>

      <nav ref={tabsRef} className="prj-tabs" aria-label="项目栏目">
        <div className="prj-tabs-group">
          {tabs.map(item => <button key={item.id} type="button" aria-label={item.ariaLabel} aria-pressed={activeTab === item.id} onClick={item.show}>{item.label}</button>)}
        </div>
      </nav>

      <div className="prj-panel" data-tab={activeTab}>
        <div ref={fileSurface} className="prj-file-workspace" aria-label="项目文件" hidden={!filesOpen} tabIndex={-1}>
          <FileWorkspacePanel
            contextKey={selectedProject.ownerProfile ?? selectedProject.id}
            files={files}
            path={path}
            roots={roots}
            displayRoots={roots}
            selectedFilePath={filePath ?? null}
            fileContent={fileContent ?? null}
            previewProfile={selectedProject.ownerProfile}
            previewFullscreen={props.previewFullscreen}
            onPreviewFullscreenChange={props.onPreviewFullscreenChange}
            loadFolder={props.loadFolder}
            treeRefreshSignal={props.treeRefreshSignal}
            treeFooterExtra={props.treeFooterExtra}
            onOpenFile={onOpenFile}
            onOpenLink={onOpenFile}
            onOpenFolder={onOpenFolder}
            onNavigatePath={props.onNavigatePath}
            onCloseFile={onCloseFile}
            closeFileLabel="关闭预览"
            loading={loading}
            error={error}
            onRetry={props.onRetryFiles}
            fileLoading={fileLoading}
            fileError={fileError}
            onRetryFile={props.onRetryFile}
            query={query}
            onQueryChange={setQuery}
            searchable={false}
            treeLabel="项目目录"
            editorLabel="文件预览"
            panelTabsLabel="项目文件面板"
            autoShowFile={filesOpen}
            emptyMessage="这个目录目前没有文件。"
            className="prj-shared-file-workspace"
            treeLead={<div className="prj-directory-lead">
              <div className="prj-file-heading"><h2>项目目录</h2><span className="prj-readonly-note">只读</span></div>
              <label className="prj-search"><Search size={14} /><input aria-label="搜索项目目录文件" placeholder="搜索当前目录" value={query} onChange={event => setQuery(event.target.value)} /></label>
            </div>}
          />
        </div>

        <section ref={details} tabIndex={-1} className="prj-scroll" aria-label="项目详情" hidden={!detailsOpen} {...panels.interactionProps('details')}><div className="prj-details">
          <section className="prj-section" aria-label="项目信息">
            <h2>关于项目</h2>
            <dl className="prj-facts">
              <dt>简介</dt><dd>{description || '暂无项目简介'}</dd>
              <dt>{selectedProject.nativeAgents ? "入口 BOT" : "负责人"}</dt><dd>{ownerName}</dd>
              {selectedProject.createdAt ? <><dt>创建于</dt><dd>{formatDate(selectedProject.createdAt)}</dd></> : null}
              {lastActive ? <><dt>最近活跃</dt><dd>{relativeTime(lastActive)}</dd></> : null}
              <dt>对话</dt><dd>{summary ? `${summary.sessionCount.toLocaleString('zh-CN')} 次` : '暂未读取'}{typeof summary?.totalTokens === 'number' && summary.totalTokens > 0 ? `，累计 ${summary.totalTokens.toLocaleString('zh-CN')} Tokens` : ''}{typeof summary?.totalCostUsd === 'number' && summary.totalCostUsd > 0 ? `，约 $${summary.totalCostUsd.toFixed(2)}` : ''}</dd>
              <dt>关联看板</dt><dd>{props.linkedBoard ? <button type="button" className="prj-link" onClick={showBoard}>{props.linkedBoard.name}</button>
                : selectedProject.boardSlug ? '关联看板暂不可用，请到看板页刷新。' : '这个项目尚未绑定看板。'}</dd>
              <dt>项目目录</dt><dd>{roots.length ? <ul>{roots.map(root => <li key={root.path}><code>{root.path}</code></li>)}</ul> : '未设置'}</dd>
            </dl>
          </section>
          {props.onProjectAction && selectedProject.ownerProfile && <section className="prj-section prj-manage-section" aria-label="项目管理">
            <h2>项目管理</h2>
            <div className="prj-manage-row">
              <div><strong>重命名项目</strong><small>修改项目在 Hermes 中的显示名称。</small></div>
              <button type="button" className="ghost-action" disabled={props.projectActionDisabled} onClick={() => props.onProjectAction?.(selectedProject, 'rename')}>重命名</button>
            </div>
            <div className="prj-manage-row is-danger">
              <div><strong>删除项目</strong><small>只删除 Hermes 的项目记录和该项目保存的成员名单；目录、文件、会话和看板都会保留。</small></div>
              <button type="button" className="prj-danger-outline" disabled={props.projectActionDisabled} onClick={() => props.onProjectAction?.(selectedProject, 'delete')}>删除项目…</button>
            </div>
          </section>}
        </div></section>

        <section ref={conversationsRef} tabIndex={-1} className="prj-scroll" aria-label="项目对话面板" hidden={!conversationsOpen} {...panels.interactionProps('conversations')}>
          <ProjectConversations items={props.conversations ?? []} loading={props.conversationsLoading} error={props.conversationsError}
            onRetry={props.onRetryConversations} onOpen={props.onOpenConversation} onNew={props.onNewConversation} />
        </section>

        <section ref={boardRef} tabIndex={-1} className="prj-board" aria-label="项目看板面板" hidden={!boardOpen} {...panels.interactionProps('board')}>
          {props.linkedBoard ? <>
            <header className="prj-board-head">
              <div><strong title={props.linkedBoard.name}>{props.linkedBoard.name}</strong>
                {progress && progress.total > 0 && <span>{progress.done}/{progress.total} 已完成{progress.active ? `，${progress.active} 个进行中` : ''}{progress.blocked ? `，${progress.blocked} 个受阻` : ''}</span>}</div>
              <div className="prj-board-actions">
                {props.onRefreshBoard && <button type="button" className="ghost-action" onClick={props.onRefreshBoard} disabled={props.boardLoading}><RefreshCw size={14} />刷新</button>}
                {props.onOpenBoard && <button type="button" className="ghost-action" onClick={openBoard}><ArrowUpRight size={14} />在看板页打开</button>}
              </div>
            </header>
            {props.boardError && <div className="hl-chat-error" role="alert"><span>{props.boardError}</span>{props.onRefreshBoard && <button type="button" onClick={props.onRefreshBoard}><RotateCcw size={13} />重试</button>}</div>}
            {props.boardLoading && !props.boardSnapshot ? <div className="hl-chat-loading" role="status">正在读取看板…</div>
              : props.boardSnapshot ? <KanbanColumns snapshot={props.boardSnapshot} label={`${props.linkedBoard.name} 任务状态`} />
              : !props.boardError && <p className="prj-convo-empty">暂未读取到看板内容。</p>}
          </> : <div className="prj-convo-empty"><Columns3 size={24} aria-hidden="true" /><p>{selectedProject.boardSlug ? '关联看板暂不可用，请到看板页刷新。' : '这个项目尚未绑定看板。'}</p></div>}
        </section>

        <section ref={membersRef} tabIndex={-1} className="prj-scroll" aria-label="项目成员面板" hidden={!membersOpen} {...panels.interactionProps('members')}><div className="prj-details">
          <section className="prj-section" aria-label="项目成员">
            <div className="prj-member-head">
              <h2>项目 BOT<span className="prj-section-count">{teamSize} 个 BOT</span></h2>
              <button type="button" className={'ghost-action prj-member-edit' + (editingMembers ? ' is-active' : '')} aria-pressed={editingMembers} onClick={() => setEditingMembers(value => !value)}>
                {editingMembers ? <><Check size={14} />完成</> : <><PencilLine size={14} />编辑 BOT</>}
              </button>
            </div>

            <div className="prj-member-row">
              <h3>{selectedProject.nativeAgents ? "项目入口 BOT" : "项目负责人"}</h3>
              <div className="prj-member-grid">
                <button type="button" className="prj-member-card is-owner" aria-label={`${selectedProject.nativeAgents ? "入口 BOT" : "负责人"} · ${ownerName}`} onClick={() => owner && onOpenBot?.(owner)} disabled={!owner || !onOpenBot}>
                  {owner ? <BotAvatar bot={owner} /> : <span className="bot-avatar"><UserRound size={16} /></span>}
                  <span className="prj-member-text"><strong title={ownerName}>{ownerName}</strong><small>{selectedProject.nativeAgents ? "项目入口" : "负责 BOT"}</small></span>
                </button>
              </div>
            </div>

            <div className="prj-member-row">
              <h3>BOT<span>{members.length}</span></h3>
              {hasTagGroups ? <>
                {visibleGroups.length > 0 ? <div className="prj-member-groups">
                  {visibleGroups.map(group => (
                    <section key={group.key} className="prj-member-group" aria-label={group.tag ? `标签 ${group.label}` : group.label}>
                      <h4 className={'prj-member-group-head' + (group.tag ? '' : ' is-untagged')}>
                        {group.tag && <Tag size={13} aria-hidden="true" />}
                        <span>{group.label}</span>
                        <small>{group.entries.length}</small>
                        <button type="button" className="prj-member-group-hide" data-member-group-action="hide" data-group-key={group.key}
                          onClick={() => hideGroup(group.key)} aria-label={`隐藏分组 ${group.label}`} title="隐藏此分组">
                          <EyeOff size={13} aria-hidden="true" />
                        </button>
                      </h4>
                      <ul className={'prj-member-grid' + (editingMembers ? ' is-editing' : '')} aria-label={group.tag ? `标签 ${group.label} 的成员` : '未打标签的成员'}>
                        {group.entries.map(renderMemberItem)}
                      </ul>
                    </section>
                  ))}
                </div> : <p className="prj-member-empty">所有分组已隐藏，可展开下方“已隐藏”重新显示。</p>}
                {editingMembers && <div className="prj-member-grid is-editing prj-member-add-grid">{addMemberCard}</div>}
                {hiddenGroups.length > 0 && <div className="prj-member-hidden" role="region" aria-label="已隐藏的分组">
                  <button type="button" className="prj-member-hidden-toggle" data-member-group-action="toggle-hidden"
                    aria-expanded={hiddenExpanded} aria-controls={hiddenListId}
                    onClick={() => setHiddenExpandedState({ projectKey: currentProjectKey, open: !hiddenExpanded })}>
                    {hiddenExpanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                    <span>已隐藏 {hiddenGroups.length} 个分组</span>
                    {hiddenOnlyCount > 0 && <small>另有 {hiddenOnlyCount} 个 BOT 仅在已隐藏分组中</small>}
                  </button>
                  {hiddenExpanded && <div id={hiddenListId} className="prj-member-hidden-panel">
                    <ul className="prj-member-hidden-list" aria-label="已隐藏的分组标签">
                      {hiddenGroups.map(group => (
                        <li key={group.key} className={'prj-member-hidden-item' + (group.tag ? '' : ' is-untagged')}>
                          {group.tag && <Tag size={13} aria-hidden="true" />}
                          <span>{group.label}</span>
                          <small>{group.entries.length}</small>
                          <button type="button" className="prj-member-group-show" data-member-group-action="show" data-group-key={group.key}
                            onClick={() => showGroup(group.key)} aria-label={`显示分组 ${group.label}`} title="显示此分组">
                            <Eye size={13} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {hiddenGroups.length > 1 && <button type="button" className="prj-link prj-member-show-all" onClick={showAllGroups}>显示全部</button>}
                  </div>}
                </div>}
              </> : <ul className={'prj-member-grid' + (editingMembers ? ' is-editing' : '')} aria-label="成员">
                {memberEntries.map(renderMemberItem)}
                {editingMembers && <li>{addMemberCard}</li>}
              </ul>}
              {!members.length && !editingMembers && <p className="prj-member-empty">还没有其他 BOT。点击右上角“编辑 BOT”添加。</p>}
            </div>
            {pendingShare && <ConfirmDialog title="共享项目给这个 BOT？"
              body={`“${bots.find(bot => bot.id === pendingShare)?.name ?? pendingShare}”将在 Hermes 原生项目列表中看到“${selectedProject.name}”，并按自身权限使用它。不会添加额外的工具或系统权限。`}
              confirmLabel="共享" onCancel={() => setPendingShare(null)} onConfirm={() => { props.onAddMember(pendingShare); setPendingShare(null) }} />}
            {pendingRemoval && <ConfirmDialog title="移除这个 BOT？"
              body={selectedProject.nativeAgents
                ? `取消“${pendingRemoval.name}”对“${selectedProject.name}”的原生项目共享，若它正以该项目为当前工作项目，Hermes 会清除该关联。不会删除 BOT、文件或历史会话。`
                : `将“${pendingRemoval.name}”从“${selectedProject.name}”的项目 BOT 中移除。只影响项目保存的记录，不会删除这个 BOT。`}
              confirmLabel="移除" onCancel={() => setPendingRemoval(null)}
              onConfirm={() => { props.onRemoveMember(pendingRemoval.id); setPendingRemoval(null) }} />}
          </section>
        </div></section>
      </div>
    </div>
  </section>
}

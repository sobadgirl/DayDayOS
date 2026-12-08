import { ArrowLeft, ArrowUpRight, Check, Columns3, FolderOpen, Folders, Maximize2, MessagesSquare, PencilLine, Pin, PinOff, Plus, RefreshCw, RotateCcw, Search, TriangleAlert, UserRound, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BoardItem, BoardSnapshot, Bot, FileContent, FileItem, ProjectItem, ProjectMember, SessionSummary } from '../domain/types'
import { FileWorkspacePanel, type FileRoot } from './FileWorkspacePanel'
import { Select } from './ui/Select'
import { BotAvatar } from './BotAvatar'
import { KanbanColumns } from './KanbanColumns'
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
  query?: string
  onQueryChange?: (query: string) => void
  panelState?: WorkspacePanelState
  onPanelStateChange?: (state: WorkspacePanelState) => void
  onOpenFile: (file: FileItem) => boolean | void
  onCloseFile: () => boolean | void
  onOpenFolder: (file: FileItem) => void
  /** 进入工作区（沉浸模式）：编辑文件与对话都在那里进行。 */
  onEnterImmersive: () => void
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

export function ProjectWorkspaceView(props: ProjectWorkspaceViewProps) {
  const { projects, selectedProject, selectedFilePath, fileContent, fileLoading, fileError, loading, error, path, members, bots, files, onOpenBot, onAllProjects, onOpenFile, onOpenFolder, onCloseFile } = props
  const [localQuery, setLocalQuery] = useState('')
  // 成员默认只读；点“编辑成员”才出现添加与移除，移除前再确认一次。
  const [editingMembers, setEditingMembers] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string } | null>(null)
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
  const roots = props.roots ?? (selectedProject?.folderPaths?.length ? selectedProject.folderPaths.map(folder => ({ path: folder })) : selectedProject?.primaryPath ? [{ path: selectedProject.primaryPath }] : [])
  const fileSurface = useRef<HTMLDivElement>(null)
  const details = useRef<HTMLElement>(null)
  const membersRef = useRef<HTMLElement>(null)
  const conversationsRef = useRef<HTMLElement>(null)
  const boardRef = useRef<HTMLElement>(null)
  const previousFile = useRef(filePath)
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
        {props.onTogglePin && project.ownerProfile && <button type="button" className={'prj-card-pin' + (pinned ? ' is-pinned' : '')} aria-pressed={pinned} aria-label={`${pinned ? '取消快速访问' : '固定快速访问'}：${project.name}`} title={pinned ? '取消快速访问' : '固定快速访问'}
          disabled={props.pinDisabled || !props.pinnedProjects || props.pinBusy?.has(pinKey)} onClick={() => props.onTogglePin?.(project, !pinned)}>
          {pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
        </button>}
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
    { id: 'members', label: '成员', ariaLabel: '项目成员', show: showMembers },
    { id: 'files', label: '文件', show: showFiles },
  ]
  const activeTab = detailsOpen ? 'details' : membersOpen ? 'members' : conversationsOpen ? 'conversations' : boardOpen ? 'board' : 'files'

  return <section ref={workspaceRef} data-compact={panels.compact} className="wl-workspace page-width prj-workspace" aria-label="项目工作区">
    <div ref={pageRef} className="prj-page">
      {onAllProjects && <button type="button" className="ghost-action prj-back" onClick={onAllProjects} aria-label="全部项目"><ArrowLeft size={14} />全部项目</button>}
      <header className="prj-hero">
        <span className="prj-hero-icon"><Folders size={26} aria-hidden="true" /></span>
        <h1 title={selectedProject.name}>{selectedProject.name}</h1>
        <p className={'prj-hero-desc' + (description ? '' : ' is-empty')}>{description || '暂无项目简介'}</p>
        <p className="prj-hero-meta">{ownerName} 负责{lastActive ? `，${relativeTime(lastActive)}活跃` : ''}</p>

        <div className="prj-stats" aria-label="项目概况">
          <button type="button" onClick={showMembers} title={`负责人 ${ownerName}，另有 ${members.length} 位成员`}><strong>{teamSize}</strong><span>位成员</span></button>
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
        {!props.linkedBoard && <p className="prj-hero-note">{selectedProject.boardSlug ? '关联看板暂不可用' : '未绑定看板'}</p>}

        <div className="prj-hero-actions">
          <button type="button" className="primary-action" title={props.latestSession && props.onContinueLatest ? `在工作区继续 ${props.latestSession.botName}：${props.latestSession.title}` : '在工作区开始对话'}
            onClick={continueWork}><MessagesSquare size={15} />{props.latestSession && props.onContinueLatest ? '继续上次对话' : '开始对话'}</button>
          <button type="button" className="ghost-action prj-icon-action" aria-label="沉浸工作" title="进入工作区：编辑文件与对话" onClick={props.onEnterImmersive}><Maximize2 size={15} /></button>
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
            selectedFilePath={filePath ?? null}
            fileContent={fileContent ?? null}
            previewProfile={selectedProject.ownerProfile}
            loadFolder={props.loadFolder}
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
              <dt>负责人</dt><dd>{ownerName}</dd>
              {selectedProject.createdAt ? <><dt>创建于</dt><dd>{formatDate(selectedProject.createdAt)}</dd></> : null}
              {lastActive ? <><dt>最近活跃</dt><dd>{relativeTime(lastActive)}</dd></> : null}
              <dt>对话</dt><dd>{summary ? `${summary.sessionCount.toLocaleString('zh-CN')} 次` : '暂未读取'}{typeof summary?.totalTokens === 'number' && summary.totalTokens > 0 ? `，累计 ${summary.totalTokens.toLocaleString('zh-CN')} Tokens` : ''}{typeof summary?.totalCostUsd === 'number' && summary.totalCostUsd > 0 ? `，约 $${summary.totalCostUsd.toFixed(2)}` : ''}</dd>
              <dt>关联看板</dt><dd>{props.linkedBoard ? <button type="button" className="prj-link" onClick={showBoard}>{props.linkedBoard.name}</button>
                : selectedProject.boardSlug ? '关联看板暂不可用，请到看板页刷新。' : '这个项目尚未绑定看板。'}</dd>
              <dt>项目目录</dt><dd>{roots.length ? <ul>{roots.map(root => <li key={root.path}><code>{root.path}</code></li>)}</ul> : '未设置'}</dd>
            </dl>
          </section>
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
              <h2>项目成员<span className="prj-section-count">{teamSize} 位成员</span></h2>
              <button type="button" className={'ghost-action prj-member-edit' + (editingMembers ? ' is-active' : '')} aria-pressed={editingMembers} onClick={() => setEditingMembers(value => !value)}>
                {editingMembers ? <><Check size={14} />完成</> : <><PencilLine size={14} />编辑成员</>}
              </button>
            </div>
            <p className="prj-note">负责人来自 Hermes 原生项目归属；成员只保存在当前浏览器，用于协作提示，不会自动授权或调度。</p>

            <div className="prj-member-row">
              <h3>项目负责人</h3>
              <div className="prj-member-grid">
                <button type="button" className="prj-member-card is-owner" aria-label={`负责人 · ${ownerName}`} onClick={() => owner && onOpenBot?.(owner)} disabled={!owner || !onOpenBot}>
                  {owner ? <BotAvatar bot={owner} /> : <span className="bot-avatar"><UserRound size={16} /></span>}
                  <span className="prj-member-text"><strong title={ownerName}>{ownerName}</strong><small>牵头负责</small></span>
                </button>
              </div>
            </div>

            <div className="prj-member-row">
              <h3>成员<span>{members.length}</span></h3>
              <ul className={'prj-member-grid' + (editingMembers ? ' is-editing' : '')} aria-label="成员">
                {members.map(member => {
                  const bot = bots.find(item => item.id === member.profileId)
                  const name = bot?.name ?? member.profileId
                  return <li key={member.id}><div className="prj-member-card">
                    <button type="button" className="member-profile" onClick={() => bot && onOpenBot?.(bot)} disabled={!bot || !onOpenBot} aria-label={'查看 ' + name + ' 的资料'}>
                      <BotAvatar bot={bot ?? { id: member.profileId, name }} />
                      <span className="prj-member-text"><strong title={name}>{name}</strong><small>成员</small></span>
                    </button>
                    {editingMembers && <button type="button" className="prj-member-remove" onClick={() => setPendingRemoval({ id: member.id, name })} aria-label={'移除成员 ' + name} title="移除成员"><X size={14} /></button>}
                  </div></li>
                })}
                {editingMembers && <li><div className="prj-member-card is-add">
                  <span className="bot-avatar"><Plus size={16} aria-hidden="true" /></span>
                  <Select aria-label="添加项目成员" value="" placeholder={availableMembers.length ? '添加成员' : '没有可添加的 BOT'} disabled={!availableMembers.length} onChange={value => value && props.onAddMember(value)} options={availableMembers.map(bot => ({ value: bot.id, label: bot.name }))} className="prj-member-add-select" />
                </div></li>}
              </ul>
              {!members.length && !editingMembers && <p className="prj-member-empty">还没有其他成员。点击右上角“编辑成员”添加。</p>}
            </div>
            {pendingRemoval && <ConfirmDialog title="移除这位成员？"
              body={`将“${pendingRemoval.name}”从“${selectedProject.name}”的成员中移除。只影响本浏览器里的成员记录，不会删除这个 BOT。`}
              confirmLabel="移除" onCancel={() => setPendingRemoval(null)}
              onConfirm={() => { props.onRemoveMember(pendingRemoval.id); setPendingRemoval(null) }} />}
          </section>
        </div></section>
      </div>
    </div>
  </section>
}

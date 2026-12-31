import { ArrowLeft, ArrowRight, CloudUpload, FolderOpen, MessageSquare, Pencil, X } from 'lucide-react'
import { BotAvatar } from './BotAvatar'
import { HubPublishDialog } from './HubPublishDialog'
import { HubVersionPopoverButton, useHubManagedStatus } from './HubVersionBadge'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Bot, ProjectItem } from '../domain/types'
import { BotFilesPanel } from '../features/bot-profile/BotFilesPanel'
import { BotWorkspacePanel } from '../features/bot-profile/BotWorkspacePanel'
import { BotSkillsPanel } from '../features/bot-profile/BotSkillsPanel'
import type { BotProfileManagementApi } from '../features/bot-profile/types'
import '../features/bot-profile/bot-profile.css'
import './workspace.css'
import './page-layout.css'

export type BotProfileViewProps = {
  bot: Bot
  onChat: () => void
  onAllBots?: () => void
  onClose?: () => void
  ownedProjects?: ProjectItem[]
  memberProjects?: ProjectItem[]
  onOpenProject?: (project: ProjectItem) => void
  managementApi?: BotProfileManagementApi
  onDirtyChange?: (dirty: boolean) => void
  onOpenWorkspace?: (path: string) => void
  activeTab?: string
  onTabChange?: (tab: string) => void
  extraTabs?: Array<{ id: string; label: string; content: ReactNode | ((onDirtyChange: (dirty: boolean) => void) => ReactNode) }>
}

function ProjectCollection({ title, description, projects, onOpenProject }: {
  title: string
  description: string
  projects: ProjectItem[]
  onOpenProject: (project: ProjectItem) => void
}) {
  return <section className="hl-profile-projects">
    <header className="hl-profile-section-heading"><div><h2>{title}</h2><p>{description}</p></div><span>{projects.length}</span></header>
    {projects.length ? <div className="hl-profile-project-grid">{projects.map(project => <button
      key={`${project.ownerProfile ?? ''}:${project.id}`}
      type="button"
      className="hl-profile-project"
      onClick={() => onOpenProject(project)}
    >
      <span className="hl-profile-project-icon" style={{ color: project.color }}><FolderOpen size={20} /></span>
      <span className="hl-profile-project-copy"><strong>{project.name}</strong><small>{project.description || project.primaryPath || '打开项目工作区'}</small></span>
      <ArrowRight size={16} />
    </button>)}</div> : <div className="hl-profile-empty"><FolderOpen size={17} /><span>暂无项目</span></div>}
  </section>
}

export function BotProfileView(props: BotProfileViewProps) {
  return <BotProfileSession key={props.bot.id} {...props} />
}

function BotProfileSession({ bot, onChat, onAllBots, onClose, ownedProjects = [], memberProjects = [], onOpenProject, managementApi, onDirtyChange, onOpenWorkspace, activeTab, onTabChange, extraTabs = [] }: BotProfileViewProps) {
  const [localTab, setLocalTab] = useState(activeTab ?? 'soul')
  const [settingsOpen, setSettingsOpen] = useState(activeTab === 'settings')
  const [publishOpen, setPublishOpen] = useState(false)
  const pageViewport = useRef<HTMLDivElement>(null)
  const panelViewport = useRef<HTMLDivElement>(null)
  const dirty = useRef(false)
  const settingsDirty = useRef(false)
  const dirtyCallback = useRef(onDirtyChange)
  dirtyCallback.current = onDirtyChange
  const reportDirty = useCallback((value: boolean) => { dirty.current = value; dirtyCallback.current?.(value || settingsDirty.current) }, [])
  const reportSettingsDirty = useCallback((value: boolean) => { settingsDirty.current = value; dirtyCallback.current?.(value || dirty.current) }, [])
  const canDiscard = useCallback(() => !dirty.current || window.confirm('有未保存的修改。确定放弃修改并切换吗？'), [])
  const extraById = new Map(extraTabs.map(item => [item.id, {
    ...item, content: typeof item.content === 'function' ? item.content(item.id === 'settings' ? reportSettingsDirty : reportDirty) : item.content,
  }]))
  const settingsTab = extraById.get('settings')
  useEffect(() => {
    setSettingsOpen(activeTab === 'settings')
  }, [activeTab])
  const knownGroupedIds = new Set(['soul', 'memories', 'journal', 'settings', 'skills', 'mcp', 'automation', 'projects', 'workspace', 'files'])
  const identitySubTabs = [
    ...(managementApi ? [
      { id: 'soul', label: '人设与准则' },
      { id: 'memories', label: '记忆' },
      { id: 'journal', label: '日记' },
    ] : []),
  ]
  const capabilitySubTabs = [
    ...(managementApi ? [{ id: 'skills', label: '技能' }] : []),
    ...(extraById.has('mcp') ? [{ id: 'mcp', label: extraById.get('mcp')!.label }] : []),
  ]
  const workspaceSubTabs = [
    ...(onOpenProject ? [{ id: 'projects', label: '项目' }] : []),
    ...(managementApi ? [
      { id: 'workspace', label: '工作空间' },
      { id: 'files', label: '文件' },
    ] : []),
  ]
  const groups = [
    ...(identitySubTabs.length ? [{ id: 'identity', label: '人设与记忆', subTabs: identitySubTabs }] : []),
    ...(capabilitySubTabs.length ? [{ id: 'capabilities', label: '技能与连接', subTabs: capabilitySubTabs }] : []),
    ...(extraById.has('automation') ? [{ id: 'automation', label: extraById.get('automation')!.label, subTabs: [extraById.get('automation')!] }] : []),
    ...(workspaceSubTabs.length ? [{ id: 'workspace-group', label: '工作区与项目', subTabs: workspaceSubTabs }] : []),
    ...extraTabs.filter(item => !knownGroupedIds.has(item.id)).map(item => ({ id: item.id, label: item.label, subTabs: [item] })),
  ]
  const allLeafIds = groups.flatMap(group => group.subTabs.map(sub => sub.id))
  const requestedTab = activeTab === 'settings' ? allLeafIds[0] : (activeTab ?? localTab)
  const tab = allLeafIds.includes(requestedTab) ? requestedTab : allLeafIds[0] ?? ''
  const activeGroup = groups.find(group => group.subTabs.some(sub => sub.id === tab)) ?? groups[0]
  const [focusedGroup, setFocusedGroup] = useState(activeGroup?.id ?? '')
  const tabPrefix = useId()
  useEffect(() => { if (activeGroup) setFocusedGroup(activeGroup.id) }, [activeGroup?.id])
  useLayoutEffect(() => {
    if (pageViewport.current) pageViewport.current.scrollTop = 0
    if (panelViewport.current) panelViewport.current.scrollTop = 0
  }, [tab])
  const selectTab = (id: string) => {
    if (id === tab) return
    // The app's URL guard owns controlled navigation (including browser Back and manual hashes).
    if (onTabChange) onTabChange(id)
    else if (canDiscard()) setLocalTab(id)
  }
  const closeSettings = () => {
    if (activeTab === 'settings' && onTabChange && allLeafIds[0]) {
      onTabChange(allLeafIds[0])
      return
    }
    if (settingsDirty.current && !window.confirm('基本设置有未保存的修改。确定放弃修改并关闭吗？')) return
    setSettingsOpen(false)
  }
  const tags = bot.tags ?? []
  const hasVerticalNav = Boolean(activeGroup && activeGroup.subTabs.length > 1)
  const { status: hubManaged, refresh: refreshHubManaged } = useHubManagedStatus({ profile: bot.id, checkRemote: true })
  const profileHub = hubManaged?.profiles?.[bot.id]
  const hubLoggedIn = Boolean(hubManaged?.loggedIn)
  const skillUpdateCount = profileHub?.skill_update_count ?? 0
  return <section className="hl-profile-view pl-profile-view is-workbench">
    <div ref={pageViewport} className="pl-profile-page">
      <div className="hl-profile-shell">
        {(onAllBots || onClose || bot.id) && <div className="hl-profile-topbar">
          {onAllBots ? <button type="button" className="ghost-action hl-profile-fixed-back" onClick={onAllBots}><ArrowLeft size={14} />全部 BOT</button> : <span />}
          <span className="hl-profile-topbar-right">
            {profileHub?.managed && profileHub.asset_id && (
              <HubVersionPopoverButton
                kind="profile"
                targetProfile={bot.id}
                assetId={profileHub.asset_id}
                localVersion={profileHub.local_version}
                remoteVersion={profileHub.remote_version}
                remoteRevision={profileHub.remote_revision}
                changelog={profileHub.changelog}
                hubLabel={profileHub.hub_display_name || profileHub.hub_slug || profileHub.hub_id}
                hasUpdate={profileHub.has_update}
                loggedIn={hubManaged?.loggedIn}
                offline={hubManaged?.offline}
                remoteError={profileHub.remote_error}
                onRefresh={refreshHubManaged}
              />
            )}
            <button
              type="button"
              className="hb-publish-btn"
              disabled={!hubLoggedIn}
              title={!hubLoggedIn ? '请先在左侧 Hub 页面登录账号' : (profileHub?.managed ? '发布新版本到 Hub' : '选择或新建 Hub 并同步此 BOT')}
              onClick={() => setPublishOpen(true)}
            >
              <CloudUpload size={11} aria-hidden="true" />
              <span>同步到 Hub</span>
            </button>
            <span className="hl-profile-id">id: {bot.id}</span>
            {onClose && <button type="button" className="icon-button" aria-label="关闭 BOT 详情" onClick={onClose}><X size={16} /></button>}
          </span>
        </div>}
        <header className="hl-profile-workbench-header">
          <div className="hl-profile-workbench-identity">
            {settingsTab ? (
              <button
                type="button"
                className="hl-profile-avatar-btn"
                aria-label="编辑基本设置"
                title="点击编辑基本设置"
                onClick={() => setSettingsOpen(true)}
              >
                <BotAvatar bot={bot} size={70} className="hl-profile-avatar" showOnline={false} />
                <span className="hl-profile-avatar-edit" aria-hidden="true"><Pencil size={13} /></span>
              </button>
            ) : (
              <BotAvatar bot={bot} size={70} className="hl-profile-avatar" showOnline={false} />
            )}
            <div className="hl-profile-hero-copy">
              <div className="hl-profile-hero-title">
                <h1 title={bot.name}>{bot.name}</h1>
                <span className={`hl-profile-status${bot.online ? ' is-online' : ''}`}><i aria-hidden="true" />{bot.online ? '在线' : '离线'}</span>
              </div>
              {bot.description && <p className="hl-profile-hero-desc">{bot.description}</p>}
              <div className="hl-profile-hero-meta">
                {tags.map(tag => <span key={tag} className="hl-profile-tag">#{tag}</span>)}
                {bot.model && <span className="hl-profile-model">默认模型：<strong>{bot.model}</strong></span>}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            {settingsTab && <button type="button" className="ghost-action" onClick={() => setSettingsOpen(true)}>基本设置</button>}
            <button type="button" className="hl-profile-chat-button" onClick={onChat}><MessageSquare size={14} />去聊天</button>
          </div>
        </header>

        {groups.length > 1 && <nav className="hl-bot-tabs" role="tablist" aria-label="BOT 详情栏目" onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
          buttons[next]?.focus()
        }}>{groups.map(group => <button key={group.id} id={`${tabPrefix}-${group.id}`} type="button" role="tab" tabIndex={focusedGroup === group.id ? 0 : -1} aria-selected={activeGroup?.id === group.id} aria-controls={`${tabPrefix}-panel`} onFocus={() => setFocusedGroup(group.id)} onClick={() => selectTab(group.subTabs[0].id)}>
          {group.label}
          {group.id === 'capabilities' && skillUpdateCount > 0 && <span className="hb-tab-update-dot" title={`${skillUpdateCount} 个技能有更新`} aria-label={`${skillUpdateCount} 个技能有更新`} />}
        </button>)}</nav>}

        <div className={`hl-profile-body${hasVerticalNav ? ' has-side-nav' : ''}`}>
          {hasVerticalNav && activeGroup && <nav className="hl-bot-sidenav" aria-label={`${activeGroup.label}子栏目`}>
            {activeGroup.subTabs.map(sub => <button key={sub.id} type="button" aria-current={tab === sub.id ? 'page' : undefined} onClick={() => selectTab(sub.id)}>
              {sub.label}
              {sub.id === 'skills' && skillUpdateCount > 0 && <span className="hb-tab-update-dot" title={`${skillUpdateCount} 个技能有更新`} aria-label={`${skillUpdateCount} 个技能有更新`} />}
            </button>)}
          </nav>}

          <div ref={panelViewport} className="pl-profile-panel" id={`${tabPrefix}-panel`} role={groups.length > 1 ? 'tabpanel' : undefined} aria-labelledby={groups.length > 1 && activeGroup ? `${tabPrefix}-${activeGroup.id}` : undefined} tabIndex={0}>
            {managementApi && tab === 'soul' && <BotFilesPanel key={`${bot.id}:soul`} api={managementApi} profile={bot.id} section="soul" onDirtyChange={reportDirty} canDiscard={canDiscard} />}
            {managementApi && tab === 'memories' && <BotFilesPanel key={`${bot.id}:memories`} api={managementApi} profile={bot.id} section="memories" onDirtyChange={reportDirty} canDiscard={canDiscard} />}
            {managementApi && tab === 'journal' && <BotFilesPanel key={`${bot.id}:journal`} api={managementApi} profile={bot.id} section="journal" onDirtyChange={reportDirty} canDiscard={canDiscard} />}
            {managementApi && tab === 'files' && <BotFilesPanel key={`${bot.id}:files`} api={managementApi} profile={bot.id} section="files" onDirtyChange={reportDirty} canDiscard={canDiscard} />}
            {managementApi && tab === 'workspace' && <BotWorkspacePanel api={managementApi} profile={bot.id} onDirtyChange={reportDirty} onOpenWorkspace={onOpenWorkspace} />}
            {managementApi && tab === 'skills' && <BotSkillsPanel api={managementApi} profile={bot.id} onDirtyChange={reportDirty} canDiscard={canDiscard} hubSkills={profileHub?.skills} hubLoggedIn={hubManaged?.loggedIn} hubOffline={hubManaged?.offline} onHubRefresh={refreshHubManaged} />}
            {onOpenProject && tab === 'projects' && <>
              <ProjectCollection title="拥有的项目" description="这个 BOT 是以下项目的所有者。" projects={ownedProjects} onOpenProject={onOpenProject} />
              <ProjectCollection title="参与的项目" description="这个 BOT 作为成员参与的其他项目。" projects={memberProjects} onOpenProject={onOpenProject} />
            </>}
            {extraById.get(tab)?.content}
          </div>
        </div>
      </div>
    </div>
    {settingsOpen && settingsTab && <div className="hl-profile-settings-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeSettings() }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeSettings() } }}>
      <div className="hl-profile-settings-dialog" role="dialog" aria-modal="true" aria-label={`${bot.name} 基本设置`}>
        <header className="hl-profile-settings-head">
          <h2>基本设置</h2>
          <button type="button" className="icon-button" aria-label="关闭基本设置" onClick={closeSettings}><X size={16} /></button>
        </header>
        <div className="hl-profile-settings-body">{settingsTab.content}</div>
      </div>
    </div>}
    {publishOpen && <HubPublishDialog
      kind="profile"
      profile={bot.id}
      defaultName={bot.name}
      defaultDescription={bot.description}
      boundHubId={profileHub?.hub_id || undefined}
      boundAssetId={profileHub?.asset_id || undefined}
      boundHubLabel={profileHub?.hub_display_name || profileHub?.hub_slug || profileHub?.hub_id || undefined}
      localVersion={profileHub?.local_version || undefined}
      onClose={() => setPublishOpen(false)}
      onPublished={() => refreshHubManaged()}
    />}
  </section>
}

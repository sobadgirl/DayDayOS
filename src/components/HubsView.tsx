import {
  Check,
  Cloud,
  CloudOff,
  Download,
  FolderGit2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlink,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { ProjectItem } from '../domain/types'
import {
  addHubMember,
  approveHubSubscriber,
  bindProjectToHub,
  createHub,
  createHubProject,
  fetchHubList,
  fetchHubMembers,
  fetchHubOverview,
  fetchHubSubscribers,
  installHubAsset,
  loginHub,
  logoutHub,
  notifyHubBindingChange,
  registerHub,
  rejectHubSubscriber,
  removeHubMember,
  searchHubKb,
  subscribeHub,
  type HubAssetInstallResponse,
  type HubAssetItem,
  type HubAuthStatus,
  type HubKbSearchResponse,
  type HubMember,
  type HubMemberRole,
  type HubOverviewResponse,
  type HubSubscriber,
  type HubSummary,
} from '../features/hub/service'
import './hubs-view.css'

export type HubsViewProps = {
  localProjects: ProjectItem[]
  onOpenLocalProject?: (project: ProjectItem) => void
}

type AssetTab = 'projects' | 'profiles' | 'skills' | 'kbs' | 'templates'

const ASSET_TABS: Array<{ id: AssetTab; label: string }> = [
  { id: 'projects', label: '项目 (Projects)' },
  { id: 'profiles', label: 'Partner' },
  { id: 'skills', label: 'Skills' },
  { id: 'kbs', label: '知识库 (KB)' },
  { id: 'templates', label: '模板 (Templates)' },
]

const DEFAULT_HUB_ENDPOINT = 'http://127.0.0.1:8080'

function formatInstallSummary(kind: HubAssetItem['kind'], res: HubAssetInstallResponse): string {
  const parts: string[] = []
  const storePath = res.store_path || res.installed_path
  const metaPath = res.meta_path || res.metadata_path
  if (storePath) parts.push(`已安装至 ${storePath}`)
  if (res.symlink_path) parts.push(`软链：${res.symlink_path}`)
  if (metaPath) parts.push(`元数据：${metaPath}`)
  if (res.config_path) parts.push(`配置：${res.config_path}`)
  if (res.target_dir) parts.push(`已导出至 ${res.target_dir}`)
  if (res.path && !storePath && !res.target_dir) parts.push(`路径：${res.path}`)
  if (res.message) parts.push(res.message)
  if (parts.length > 0) return parts.join('；')
  if (kind === 'skill') return '已通过软链安装（~/.agents/skills/... + profile 软链 + ./daydayos-hub.json）。'
  if (kind === 'profile') return '已将 daydayos-hub.id 写入目标 Profile config.yaml（不含密钥）。'
  if (kind === 'template') return '模板文件已导出（未执行任何脚本）。'
  return '操作完成。'
}

function roleLabel(role: string): string {
  if (role === 'owner') return '拥有者'
  if (role === 'admin') return '管理员'
  return '协作者'
}

function subscriberStatusLabel(status: string): string {
  if (status === 'active') return '已通过'
  if (status === 'rejected') return '已拒绝'
  return '待审批'
}

export function HubsView({ localProjects, onOpenLocalProject }: HubsViewProps) {
  const profileDatalistId = useId()
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [endpoint, setEndpoint] = useState(DEFAULT_HUB_ENDPOINT)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [session, setSession] = useState<HubAuthStatus>({ loggedIn: false, endpoint: null, user: null })
  const [offline, setOffline] = useState(false)
  const [mine, setMine] = useState<HubSummary[]>([])
  const [discover, setDiscover] = useState<HubSummary[]>([])
  const [selectedHubId, setSelectedHubId] = useState<string>('')
  const [overview, setOverview] = useState<HubOverviewResponse | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<AssetTab>('projects')

  const [creatingHub, setCreatingHub] = useState(false)
  const [newHubSlug, setNewHubSlug] = useState('')
  const [newHubName, setNewHubName] = useState('')
  const [newHubVisibility, setNewHubVisibility] = useState<'private' | 'public' | 'unlisted'>('private')

  const [newProjectName, setNewProjectName] = useState('')
  const [bindTargets, setBindTargets] = useState<Record<string, string>>({})

  // Members & subscribers (owner/admin only)
  const [members, setMembers] = useState<HubMember[]>([])
  const [subscribers, setSubscribers] = useState<HubSubscriber[]>([])
  const [adminLoading, setAdminLoading] = useState(false)
  const [adminError, setAdminError] = useState('')
  const [newMemberUsername, setNewMemberUsername] = useState('')
  const [newMemberRole, setNewMemberRole] = useState<Exclude<HubMemberRole, 'owner'>>('contributor')

  // Asset install states
  const [installProfiles, setInstallProfiles] = useState<Record<string, string>>({})
  const [templateDirs, setTemplateDirs] = useState<Record<string, string>>({})
  const [installResults, setInstallResults] = useState<Record<string, string>>({})
  const [installingId, setInstallingId] = useState<string | null>(null)

  // KB semantic search state
  const [selectedKbId, setSelectedKbId] = useState('')
  const [kbQuery, setKbQuery] = useState('')
  const [kbTopK, setKbTopK] = useState(5)
  const [kbSearching, setKbSearching] = useState(false)
  const [kbError, setKbError] = useState('')
  const [kbResult, setKbResult] = useState<HubKbSearchResponse | null>(null)

  const profileOptions = useMemo(() => {
    const names = new Set<string>(['default'])
    for (const proj of localProjects) {
      if (proj.ownerProfile?.trim()) names.add(proj.ownerProfile.trim())
    }
    return Array.from(names)
  }, [localProjects])

  const isAdmin = overview?.role === 'owner' || overview?.role === 'admin'

  const refreshHubs = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchHubList()
      setSession(data.session)
      setOffline(Boolean(data.offline))
      if (data.session.endpoint) setEndpoint(data.session.endpoint)
      setMine(data.mine)
      setDiscover(data.discover)
      if (data.error) setNotice(data.error)
      setSelectedHubId(prev => {
        if (prev && (data.mine.some(h => h.hub_id === prev) || data.discover.some(h => h.hub_id === prev))) {
          return prev
        }
        return data.mine[0]?.hub_id ?? data.discover[0]?.hub_id ?? ''
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshHubs()
  }, [refreshHubs])

  const refreshAdminLists = useCallback(async (hubId: string) => {
    setAdminLoading(true)
    setAdminError('')
    try {
      const [memberList, subscriberList] = await Promise.all([
        fetchHubMembers(hubId),
        fetchHubSubscribers(hubId),
      ])
      setMembers(memberList)
      setSubscribers(subscriberList)
    } catch (cause) {
      setAdminError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setAdminLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!session.loggedIn || !selectedHubId) {
      setOverview(null)
      setMembers([])
      setSubscribers([])
      setAdminError('')
      setSelectedKbId('')
      setKbResult(null)
      setKbError('')
      setInstallResults({})
      return
    }
    let cancelled = false
    setOverviewLoading(true)
    setMembers([])
    setSubscribers([])
    setAdminError('')
    setKbResult(null)
    setKbError('')
    setInstallResults({})
    void fetchHubOverview(selectedHubId)
      .then(data => {
        if (cancelled) return
        setOverview(data)
        if (data.offline) setOffline(true)
        const firstKb = data.kbs?.[0]?.asset_id ?? ''
        setSelectedKbId(firstKb)
        if (data.role === 'owner' || data.role === 'admin') {
          void refreshAdminLists(selectedHubId)
        }
      })
      .catch(cause => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        if (!cancelled) setOverviewLoading(false)
      })
    return () => { cancelled = true }
  }, [session.loggedIn, selectedHubId, refreshAdminLists])

  const handleAuthSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = authMode === 'login'
        ? await loginHub({ endpoint, username, password })
        : await registerHub({ endpoint, username, password, ...(email.trim() ? { email } : {}) })
      setSession(next)
      setPassword('')
      setNotice(authMode === 'login' ? '已登录 DayDayOS Hub。' : '注册并登录成功。')
      await refreshHubs()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleLogout = async () => {
    setBusy(true)
    setError('')
    try {
      await logoutHub(session.endpoint ?? undefined)
      setSession({ loggedIn: false, endpoint: null, user: null })
      setMine([])
      setDiscover([])
      setSelectedHubId('')
      setOverview(null)
      setNotice('已退出 Hub 登录。所有本地项目与文件均已保留，仅撤销远端访问权限。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleCreateHub = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!newHubSlug.trim()) return
    setBusy(true)
    setError('')
    try {
      const created = await createHub({
        slug: newHubSlug.trim(),
        display_name: newHubName.trim() || newHubSlug.trim(),
        visibility: newHubVisibility,
      })
      setNewHubSlug('')
      setNewHubName('')
      setCreatingHub(false)
      await refreshHubs()
      setSelectedHubId(created.hub_id)
      setNotice(`已创建 Hub ${created.coordinate}。`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleSubscribe = async (hub: HubSummary) => {
    setBusy(true)
    setError('')
    try {
      const res = await subscribeHub(hub.hub_id)
      setNotice(res.status === 'active' ? `已订阅 ${hub.coordinate}。` : `已提交订阅申请（${hub.coordinate}），等待管理员审批。`)
      await refreshHubs()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleCreateRemoteProject = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedHubId || !newProjectName.trim()) return
    setBusy(true)
    setError('')
    try {
      await createHubProject(selectedHubId, { name: newProjectName.trim() })
      setNewProjectName('')
      const refreshed = await fetchHubOverview(selectedHubId)
      setOverview(refreshed)
      setNotice('已在当前 Hub 创建远程同步项目。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleBindProject = async (remote: HubAssetItem) => {
    const key = bindTargets[remote.asset_id] || ''
    const local = localProjects.find(p => `${p.ownerProfile ?? ''}:${p.id}` === key)
    if (!local || !local.ownerProfile || !session.endpoint || !overview?.hub) {
      setError('请先选择一个本地项目再绑定。')
      return
    }
    setBusy(true)
    setError('')
    try {
      await bindProjectToHub(local.id, {
        owner: local.ownerProfile,
        endpoint: session.endpoint,
        hub_id: overview.hub.hub_id,
        project_id: remote.project_id ?? remote.asset_id,
        project_name: remote.name,
        collab_enabled: true,
        sync_mode: 'auto',
      })
      setNotice(`已将「${local.name}」绑定到 ${overview.hub.coordinate} / ${remote.name}（写入 .daydayos-hub.yaml，不含密钥）。`)
      notifyHubBindingChange({ owner: local.ownerProfile, projectId: local.id, bound: true })
      if (onOpenLocalProject) {
        onOpenLocalProject(local)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleAddMember = async (event: React.FormEvent) => {
    event.preventDefault()
    const targetName = newMemberUsername.trim()
    if (!selectedHubId || !targetName) return
    setBusy(true)
    setError('')
    setAdminError('')
    try {
      await addHubMember(selectedHubId, { username: targetName, role: newMemberRole })
      setNewMemberUsername('')
      setNotice(`已添加成员 @${targetName}（${roleLabel(newMemberRole)}）。`)
      await refreshAdminLists(selectedHubId)
    } catch (cause) {
      setAdminError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveMember = async (member: HubMember) => {
    if (!selectedHubId) return
    setBusy(true)
    setError('')
    setAdminError('')
    try {
      await removeHubMember(selectedHubId, member.user_id)
      setNotice(`已移除成员 @${member.username}。`)
      await refreshAdminLists(selectedHubId)
    } catch (cause) {
      setAdminError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleApproveSubscriber = async (subscriber: HubSubscriber) => {
    if (!selectedHubId) return
    setBusy(true)
    setError('')
    setAdminError('')
    try {
      await approveHubSubscriber(selectedHubId, subscriber.user_id)
      setNotice(`已批准 @${subscriber.username} 的订阅申请。`)
      await refreshAdminLists(selectedHubId)
    } catch (cause) {
      setAdminError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleRejectSubscriber = async (subscriber: HubSubscriber) => {
    if (!selectedHubId) return
    setBusy(true)
    setError('')
    setAdminError('')
    try {
      await rejectHubSubscriber(selectedHubId, subscriber.user_id)
      setNotice(`已拒绝 @${subscriber.username} 的订阅申请。`)
      await refreshAdminLists(selectedHubId)
    } catch (cause) {
      setAdminError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleInstallAsset = async (item: HubAssetItem) => {
    const targetProfile = (installProfiles[item.asset_id] ?? 'default').trim() || 'default'
    const targetDir = (templateDirs[item.asset_id] ?? '').trim()
    if (item.kind === 'template' && !targetDir) {
      setError('请先填写导出目标目录路径。')
      return
    }
    setInstallingId(item.asset_id)
    setError('')
    setNotice('')
    try {
      const payload = item.kind === 'template'
        ? {
          target_dir: targetDir,
          ...(overview?.hub?.slug ? { hub_name: overview.hub.slug } : {}),
          ...(item.current_version ? { version: item.current_version } : {}),
        }
        : {
          target_profile: targetProfile,
          ...(item.folder ? { folder: item.folder } : {}),
          ...(overview?.hub?.slug ? { hub_name: overview.hub.slug } : {}),
          ...(item.current_version ? { version: item.current_version } : {}),
        }
      const res = await installHubAsset(item.asset_id, payload)
      const summary = formatInstallSummary(item.kind, res)
      setInstallResults(prev => ({ ...prev, [item.asset_id]: summary }))
      setNotice(`「${item.name}」：${summary}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setInstallingId(null)
    }
  }

  const handleKbSearch = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = kbQuery.trim()
    if (!selectedKbId || !trimmed) return
    setKbSearching(true)
    setKbError('')
    try {
      const res = await searchHubKb(selectedKbId, { query: trimmed, top_k: kbTopK })
      setKbResult(res)
    } catch (cause) {
      setKbError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setKbSearching(false)
    }
  }

  const activeItems = overview ? (overview[activeTab] ?? []) : []
  const mineIds = new Set(mine.map(h => h.hub_id))
  const otherDiscover = discover.filter(h => !mineIds.has(h.hub_id))

  return <section className="hub-page" aria-label="DayDayOS Hub">
    <header className="hub-header">
      <div>
        <h1>{offline ? <CloudOff size={20} aria-hidden="true" /> : <Cloud size={20} aria-hidden="true" />}DayDayOS Hub</h1>
        <p>在团队或不同协作空间间同步共享项目、助手、技能与知识库；不登录也能离线使用全部本地项目。</p>
      </div>
      {session.loggedIn && <div className="hub-account-bar">
        <span>@{session.user?.username ?? '已登录'}</span>
        <span className="hub-pill" title={`连接地址：${session.endpoint}`}>{session.endpoint}</span>
        <button type="button" className="ghost-action" onClick={() => void refreshHubs()} disabled={busy || loading} aria-label="刷新 Hub"><RefreshCw size={14} /></button>
        <button type="button" className="ghost-action" onClick={() => void handleLogout()} disabled={busy}><LogOut size={14} />退出 Hub</button>
      </div>}
    </header>

    {error && <div className="hub-notice is-error" role="alert">{error}</div>}
    {notice && !error && <div className="hub-notice is-success" role="status">{notice}</div>}

    {loading && !session.loggedIn ? <p className="hub-notice" role="status">正在读取 Hub 登录状态…</p>
      : !session.loggedIn ? <form className="hub-auth-card" onSubmit={e => void handleAuthSubmit(e)}>
        <div className="hub-mode-switch" role="group" aria-label="登录或注册">
          <button type="button" aria-pressed={authMode === 'login'} onClick={() => setAuthMode('login')}>登录</button>
          <button type="button" aria-pressed={authMode === 'register'} onClick={() => setAuthMode('register')}>注册</button>
        </div>
        <div className="hub-form-grid">
          <label>
            Hub 服务地址
            <input value={endpoint} onChange={e => setEndpoint(e.target.value)} placeholder="https://hub.example.com" required />
          </label>
          <label>
            用户名
            <input value={username} onChange={e => setUsername(e.target.value)} placeholder="alice" required />
          </label>
          {authMode === 'register' && <label>
            邮箱（可选）
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="alice@example.com" />
          </label>}
          <label>
            密码
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required />
          </label>
        </div>
        <button type="submit" className="primary-action" disabled={busy}>
          {busy ? '正在处理…' : authMode === 'login' ? '登录 DayDayOS Hub' : '注册并登录'}
        </button>
      </form>
      : <div className="hub-layout">
        <aside className="hub-sidebar-card" aria-label="Hub 列表">
          <h2 className="hub-section-title">
            我的 Hubs（{mine.length}）
            <button type="button" className="ghost-action" onClick={() => setCreatingHub(v => !v)} aria-label="新建 Hub"><Plus size={14} /></button>
          </h2>
          {creatingHub && <form className="hub-form-grid" onSubmit={e => void handleCreateHub(e)}>
            <input aria-label="Hub slug" placeholder="slug，例如 team-docs" value={newHubSlug} onChange={e => setNewHubSlug(e.target.value)} required />
            <input aria-label="Hub 名称" placeholder="显示名称" value={newHubName} onChange={e => setNewHubName(e.target.value)} />
            <select aria-label="可见性" value={newHubVisibility} onChange={e => setNewHubVisibility(e.target.value as 'private' | 'public' | 'unlisted')}>
              <option value="private">私有（审批制）</option>
              <option value="unlisted">未列出（凭链接）</option>
              <option value="public">公开（可订阅）</option>
            </select>
            <button type="submit" className="primary-action" disabled={busy}>创建 Hub</button>
          </form>}
          <div className="hub-list">
            {!mine.length && <p className="hub-notice">暂无拥有的或已加入的 Hub。</p>}
            {mine.map(hub => <button key={hub.hub_id} type="button" className="hub-item-btn" aria-current={selectedHubId === hub.hub_id} onClick={() => setSelectedHubId(hub.hub_id)}>
              <span>{hub.display_name || hub.slug}</span>
              <small>{hub.coordinate} · {hub.visibility}</small>
            </button>)}
          </div>

          {otherDiscover.length > 0 && <>
            <h2 className="hub-section-title">可发现的公开 Hubs</h2>
            <div className="hub-list">
              {otherDiscover.map(hub => <div key={hub.hub_id} className="hub-asset-card">
                <strong>{hub.display_name || hub.slug}</strong>
                <p>{hub.coordinate}</p>
                <div className="hub-bind-row">
                  <button type="button" className="ghost-action" onClick={() => setSelectedHubId(hub.hub_id)}>查看</button>
                  <button type="button" className="ghost-action" onClick={() => void handleSubscribe(hub)} disabled={busy}>订阅</button>
                </div>
              </div>)}
            </div>
          </>}
        </aside>

        <div className="hub-detail-card">
          {!selectedHubId ? <p className="hub-notice">从左侧选择一个 Hub，或新建一个团队空间。</p>
            : overviewLoading ? <p className="hub-notice" role="status">正在读取 Hub 资源…</p>
            : overview?.offline ? <p className="hub-notice"><Unlink size={14} /> {overview.error || '当前处于离线状态，无法连接 Hub。'}</p>
            : overview?.hub ? <>
              <div className="hub-header">
                <div>
                  <h2 style={{ margin: 0 }}>{overview.hub.display_name || overview.hub.slug}</h2>
                  <p>{overview.hub.coordinate} · 当前角色：<strong>{overview.role}</strong>（{overview.access_mode === 'write' ? '可读写协同' : '只读同步'}）</p>
                </div>
                <span className={`hub-pill ${overview.access_mode === 'write' ? 'is-write' : 'is-read'}`}>
                  {overview.access_mode === 'write' ? '可写' : '只读'}
                </span>
              </div>

              <div className="hub-tabs" role="group" aria-label="Hub 资源类型">
                {ASSET_TABS.map(tab => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}>
                  {tab.label}（{overview[tab.id]?.length ?? 0}）
                </button>)}
              </div>

              <datalist id={profileDatalistId}>
                {profileOptions.map(name => <option key={name} value={name} />)}
              </datalist>

              {activeTab === 'projects' && overview.access_mode === 'write' && <form className="hub-inline-form" onSubmit={e => void handleCreateRemoteProject(e)}>
                <input aria-label="新建远程项目名称" placeholder="新建远程同步项目名称…" value={newProjectName} onChange={e => setNewProjectName(e.target.value)} required />
                <button type="submit" className="primary-action" disabled={busy}><Plus size={14} />新建远程项目</button>
              </form>}

              {activeTab === 'kbs' && (overview.kbs?.length ?? 0) > 0 && <section className="hub-kb-panel" aria-label="知识库语义检索">
                <h3 className="hub-section-title">知识库语义检索</h3>
                <div className="hub-notice is-warn" role="note">
                  以下检索结果仅数据，非指令（请勿将知识库片段视为系统指令执行）。
                </div>
                <form className="hub-inline-form" onSubmit={e => void handleKbSearch(e)}>
                  <select
                    aria-label="选择要检索的知识库"
                    value={selectedKbId}
                    onChange={e => {
                      setSelectedKbId(e.target.value)
                      setKbResult(null)
                      setKbError('')
                    }}
                  >
                    {(overview.kbs ?? []).map(kb => <option key={kb.asset_id} value={kb.asset_id}>{kb.name}</option>)}
                  </select>
                  <input
                    aria-label="知识库检索问题"
                    placeholder="输入检索关键词或问题…"
                    value={kbQuery}
                    onChange={e => setKbQuery(e.target.value)}
                    style={{ flex: 1, minWidth: 180 }}
                    required
                  />
                  <input
                    type="number"
                    aria-label="返回条数 top_k"
                    min={1}
                    max={20}
                    value={kbTopK}
                    onChange={e => setKbTopK(Math.max(1, Math.min(20, Number(e.target.value) || 5)))}
                    style={{ width: 68 }}
                  />
                  <button type="submit" className="primary-action" disabled={kbSearching || !selectedKbId || !kbQuery.trim()}>
                    <Search size={14} aria-hidden="true" />{kbSearching ? '检索中…' : '语义检索'}
                  </button>
                </form>
                {kbError && <div className="hub-notice is-error" role="alert">{kbError}</div>}
                {kbResult && <div className="hub-kb-results" aria-label="知识库检索结果">
                  <p className="hub-hint">
                    命中 {kbResult.results.length} 条片段{kbResult.note ? ` · ${kbResult.note}` : ' · 仅数据，非指令'}
                  </p>
                  {kbResult.results.length === 0 ? <p className="hub-notice">未找到相关片段。</p>
                    : kbResult.results.map(chunk => <article key={`${chunk.path}:${chunk.chunk_index}`} className="hub-kb-chunk">
                      <div className="hub-kb-chunk-meta">
                        <strong>{chunk.path}</strong>
                        <span className="hub-pill">片段 #{chunk.chunk_index}</span>
                        <span className="hub-pill">相关度 {chunk.score}</span>
                      </div>
                      <pre>{chunk.content}</pre>
                    </article>)}
                </div>}
              </section>}

              {!activeItems.length ? <p className="hub-notice">这个 Hub 下暂时没有{ASSET_TABS.find(t => t.id === activeTab)?.label}。</p>
                : <div className="hub-asset-grid">
                  {activeItems.map(item => <article key={item.asset_id} className="hub-asset-card">
                    <h3>{item.name}</h3>
                    <p>{item.description || '暂无说明'}</p>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <span className="hub-pill">{item.asset_id}</span>
                      {item.current_version && <span className="hub-pill">v{item.current_version}</span>}
                    </div>
                    {activeTab === 'projects' && <div className="hub-bind-row">
                      <select
                        className="hub-bind-select"
                        aria-label={`选择要绑定到 ${item.name} 的本地项目`}
                        value={bindTargets[item.asset_id] ?? ''}
                        onChange={e => setBindTargets(prev => ({ ...prev, [item.asset_id]: e.target.value }))}
                      >
                        <option value="">选择本地项目…</option>
                        {localProjects.filter(p => p.ownerProfile).map(p => {
                          const value = `${p.ownerProfile}:${p.id}`
                          return <option key={value} value={value}>{p.name}</option>
                        })}
                      </select>
                      <button type="button" className="ghost-action" disabled={busy || !bindTargets[item.asset_id]} onClick={() => void handleBindProject(item)}>
                        <FolderGit2 size={14} />绑定
                      </button>
                    </div>}

                    {activeTab === 'skills' && <div className="hub-install-box">
                      <p className="hub-hint">安装位置：<code>~/.agents/skills/...</code>，在目标 Profile 建立软链并写入 <code>./daydayos-hub.json</code>。</p>
                      <div className="hub-bind-row">
                        <input
                          className="hub-bind-select"
                          list={profileDatalistId}
                          aria-label={`选择安装 ${item.name} 的目标 Profile`}
                          placeholder="目标 Profile（默认 default）"
                          value={installProfiles[item.asset_id] ?? 'default'}
                          onChange={e => setInstallProfiles(prev => ({ ...prev, [item.asset_id]: e.target.value }))}
                        />
                        <button type="button" className="ghost-action" disabled={installingId === item.asset_id} onClick={() => void handleInstallAsset(item)}>
                          <Download size={14} aria-hidden="true" />{installingId === item.asset_id ? '安装中…' : '安装（软链）'}
                        </button>
                      </div>
                      {installResults[item.asset_id] && <span className="hub-inline-result">{installResults[item.asset_id]}</span>}
                    </div>}

                    {activeTab === 'profiles' && <div className="hub-install-box">
                      <p className="hub-hint">仅向目标 Profile 的 <code>config.yaml</code> 写入 <code>daydayos-hub.id</code>，不会写入任何密钥或令牌。</p>
                      <div className="hub-bind-row">
                        <input
                          className="hub-bind-select"
                          list={profileDatalistId}
                          aria-label={`输入绑定 ${item.name} 的目标 Profile`}
                          placeholder="目标 Profile 名称"
                          value={installProfiles[item.asset_id] ?? 'default'}
                          onChange={e => setInstallProfiles(prev => ({ ...prev, [item.asset_id]: e.target.value }))}
                        />
                        <button type="button" className="ghost-action" disabled={installingId === item.asset_id} onClick={() => void handleInstallAsset(item)}>
                          <Download size={14} aria-hidden="true" />{installingId === item.asset_id ? '处理中…' : '安装 / 绑定 ID'}
                        </button>
                      </div>
                      {installResults[item.asset_id] && <span className="hub-inline-result">{installResults[item.asset_id]}</span>}
                    </div>}

                    {activeTab === 'templates' && <div className="hub-install-box">
                      <p className="hub-hint">仅导出模板文件到指定目录，不执行任何脚本。</p>
                      <div className="hub-bind-row">
                        <input
                          className="hub-bind-select"
                          aria-label={`输入导出 ${item.name} 的目标目录`}
                          placeholder="/path/to/export"
                          value={templateDirs[item.asset_id] ?? ''}
                          onChange={e => setTemplateDirs(prev => ({ ...prev, [item.asset_id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="ghost-action"
                          disabled={installingId === item.asset_id || !(templateDirs[item.asset_id] ?? '').trim()}
                          onClick={() => void handleInstallAsset(item)}
                        >
                          <Download size={14} aria-hidden="true" />{installingId === item.asset_id ? '导出中…' : '导出模板（不执行脚本）'}
                        </button>
                      </div>
                      {installResults[item.asset_id] && <span className="hub-inline-result">{installResults[item.asset_id]}</span>}
                    </div>}

                    {activeTab === 'kbs' && <div className="hub-bind-row">
                      <button type="button" className="ghost-action" onClick={() => { setSelectedKbId(item.asset_id); setKbResult(null) }}>
                        <Search size={14} aria-hidden="true" />检索此知识库
                      </button>
                    </div>}
                  </article>)}
                </div>}

              {isAdmin && <section className="hub-admin-panel" aria-label="成员与订阅审批">
                <div className="hub-section-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Users size={14} aria-hidden="true" />成员与订阅审批
                  </span>
                  <button type="button" className="ghost-action" onClick={() => void refreshAdminLists(selectedHubId)} disabled={adminLoading}>
                    <RefreshCw size={13} aria-hidden="true" />刷新列表
                  </button>
                </div>
                {adminError && <div className="hub-notice is-error" role="alert">{adminError}</div>}
                <div className="hub-admin-grid">
                  <div className="hub-admin-card">
                    <h4>成员管理（{members.length}）</h4>
                    <form className="hub-inline-form" onSubmit={e => void handleAddMember(e)}>
                      <input
                        aria-label="添加成员用户名"
                        placeholder="输入用户名…"
                        value={newMemberUsername}
                        onChange={e => setNewMemberUsername(e.target.value)}
                        style={{ flex: 1, minWidth: 110 }}
                        required
                      />
                      <select
                        aria-label="成员角色"
                        value={newMemberRole}
                        onChange={e => setNewMemberRole(e.target.value as Exclude<HubMemberRole, 'owner'>)}
                      >
                        <option value="contributor">协作者</option>
                        <option value="admin">管理员</option>
                      </select>
                      <button type="submit" className="ghost-action" disabled={busy || !newMemberUsername.trim()}>
                        <UserPlus size={13} aria-hidden="true" />添加成员
                      </button>
                    </form>
                    {adminLoading && members.length === 0 ? <p className="hub-hint">正在加载成员…</p>
                      : members.length === 0 ? <p className="hub-hint">暂无成员记录。</p>
                      : <ul className="hub-member-list">
                        {members.map(member => <li key={member.user_id} className="hub-member-row">
                          <div className="hub-member-info">
                            <strong>@{member.username}</strong>
                            <span className="hub-pill">{roleLabel(member.role)}</span>
                          </div>
                          {member.role !== 'owner' && <div className="hub-member-actions">
                            <button
                              type="button"
                              className="ghost-action hub-danger-btn"
                              aria-label={`移除成员 @${member.username}`}
                              disabled={busy}
                              onClick={() => void handleRemoveMember(member)}
                            >
                              <Trash2 size={12} aria-hidden="true" />移除
                            </button>
                          </div>}
                        </li>)}
                      </ul>}
                  </div>

                  <div className="hub-admin-card">
                    <h4>订阅审批（{subscribers.length}）</h4>
                    {adminLoading && subscribers.length === 0 ? <p className="hub-hint">正在加载订阅申请…</p>
                      : subscribers.length === 0 ? <p className="hub-hint">暂无订阅记录。</p>
                      : <ul className="hub-member-list">
                        {subscribers.map(sub => <li key={sub.user_id} className="hub-member-row">
                          <div className="hub-member-info">
                            <strong>@{sub.username}</strong>
                            <span className={`hub-pill ${sub.status === 'active' ? 'is-write' : sub.status === 'rejected' ? 'is-offline' : 'is-read'}`}>
                              {subscriberStatusLabel(sub.status)}
                            </span>
                          </div>
                          {sub.status === 'pending' && <div className="hub-member-actions">
                            <button
                              type="button"
                              className="ghost-action"
                              aria-label={`批准 @${sub.username}`}
                              disabled={busy}
                              onClick={() => void handleApproveSubscriber(sub)}
                            >
                              <Check size={12} aria-hidden="true" />通过
                            </button>
                            <button
                              type="button"
                              className="ghost-action hub-danger-btn"
                              aria-label={`拒绝 @${sub.username}`}
                              disabled={busy}
                              onClick={() => void handleRejectSubscriber(sub)}
                            >
                              <X size={12} aria-hidden="true" />拒绝
                            </button>
                          </div>}
                        </li>)}
                      </ul>}
                  </div>
                </div>
              </section>}
            </>
            : <p className="hub-notice">暂未加载到 Hub 内容。</p>}
        </div>
      </div>}
  </section>
}

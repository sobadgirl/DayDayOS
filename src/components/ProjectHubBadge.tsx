import { ArrowLeftRight, Cloud, CloudOff, FolderOpen, RefreshCw, Unlink } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { ProjectItem } from '../domain/types'
import {
  fetchProjectHubBinding,
  mintProjectHubSyncTicket,
  notifyHubBindingChange,
  subscribeHubBindingChange,
  syncProjectWithHub,
  unbindProjectFromHub,
  type HubSyncResult,
  type ProjectHubStatus,
} from '../features/hub/service'
import { ProjectHubSyncDrawer } from './ProjectHubSyncDrawer'
import './hubs-view.css'

function formatSyncSummary(result: HubSyncResult): string {
  if (result.status === 'offline' || result.offline) {
    return `离线（${result.error || '已保持本地模式'}）`
  }
  if (result.status === 'readonly') {
    const suffix = result.downloaded.length > 0 ? ` · ↓拉取 ${result.downloaded.length}` : ''
    return `只读${suffix}`
  }
  const parts: string[] = []
  if (result.uploaded.length > 0) parts.push(`↑上传 ${result.uploaded.length}`)
  if (result.downloaded.length > 0) parts.push(`↓拉取 ${result.downloaded.length}`)
  if (result.conflicts.length > 0) parts.push(`⚠冲突 ${result.conflicts.length}`)
  if (result.errors.length > 0) parts.push(`错误 ${result.errors.length}`)
  return parts.length > 0 ? parts.join(' · ') : '已最新'
}

export function ProjectHubBadge({ project, onOpenHubs }: { project?: ProjectItem; onOpenHubs?: () => void }) {
  const [state, setState] = useState<ProjectHubStatus | null>(null)
  const [syncInfo, setSyncInfo] = useState<string>('')
  const [lastSync, setLastSync] = useState<HubSyncResult | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!project?.ownerProfile) {
      setState(null)
      return
    }
    try {
      const next = await fetchProjectHubBinding(project.ownerProfile, project.id)
      setState(next)
      setSyncInfo('')
    } catch {
      setState(null)
    }
  }, [project?.id, project?.ownerProfile])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!project?.ownerProfile) return
    return subscribeHubBindingChange(detail => {
      if (detail.owner === project.ownerProfile && detail.projectId === project.id) {
        void load()
      }
    })
  }, [load, project?.id, project?.ownerProfile])

  if (!project?.ownerProfile || !state || !state.bound || !state.binding) {
    return null
  }

  const handleSync = async () => {
    setBusy(true)
    setSyncInfo('')
    try {
      const result = await syncProjectWithHub(project.ownerProfile!, project.id, 'bidirectional')
      setLastSync(result)
      setSyncInfo(formatSyncSummary(result))
    } catch (cause) {
      setSyncInfo(cause instanceof Error ? cause.message : '同步失败，已保持本地离线模式')
    } finally {
      setBusy(false)
    }
  }

  const handleCheckSync = async () => {
    setBusy(true)
    setSyncInfo('')
    try {
      const ticket = await mintProjectHubSyncTicket(project.ownerProfile!, project.id)
      setSyncInfo(`协同就绪（${ticket.mode === 'write' ? '可写' : '只读'} · ${ticket.role}）`)
    } catch (cause) {
      setSyncInfo(cause instanceof Error ? cause.message : '无法连接 Hub，已保持本地离线模式')
    } finally {
      setBusy(false)
    }
  }

  const handleUnbind = async () => {
    if (!window.confirm('确定解绑 .daydayos-hub.yaml 吗？本地项目文件不会被删除。')) return
    setBusy(true)
    try {
      await unbindProjectFromHub(project.ownerProfile!, project.id)
      notifyHubBindingChange({ owner: project.ownerProfile!, projectId: project.id, bound: false })
      setDrawerOpen(false)
      await load()
    } finally {
      setBusy(false)
    }
  }

  const offlineOrUnauth = state.status === 'unauthenticated' || Boolean(lastSync?.offline || lastSync?.status === 'offline')
  const pillClass = lastSync?.status === 'readonly' || (lastSync?.conflicts.length ?? 0) > 0
    ? 'is-read'
    : offlineOrUnauth
      ? 'is-offline'
      : lastSync?.status === 'ok'
        ? 'is-write'
        : 'is-offline'

  return <>
    <div className="prj-hub-badge" role="status" aria-label="项目 Hub 同步状态">
      {offlineOrUnauth ? <CloudOff size={13} aria-hidden="true" /> : <Cloud size={13} aria-hidden="true" />}
      <span>Hub：{state.binding.project_name || state.binding.project_id}</span>
      <span className={`hub-pill ${pillClass}`}>{syncInfo || (offlineOrUnauth ? '未登录（离线可用）' : '已绑定 .daydayos-hub.yaml')}</span>
      <button type="button" onClick={() => void handleSync()} disabled={busy} title="执行双向文件同步">
        <ArrowLeftRight size={12} aria-hidden="true" />同步
      </button>
      <button type="button" onClick={() => setDrawerOpen(true)} title="查看远程文件清单、锁与批注">
        <FolderOpen size={12} aria-hidden="true" />文件与批注
      </button>
      <button type="button" onClick={() => void handleCheckSync()} disabled={busy} title="检测远程协同连接">
        <RefreshCw size={12} aria-hidden="true" />检测
      </button>
      {onOpenHubs && <button type="button" onClick={onOpenHubs}>管理 Hub</button>}
      <button type="button" onClick={() => void handleUnbind()} disabled={busy} title="仅移除 .daydayos-hub.yaml">
        <Unlink size={12} aria-hidden="true" />解绑
      </button>
    </div>

    {drawerOpen && <ProjectHubSyncDrawer
      project={project}
      binding={state.binding}
      currentUser={state.session?.user ?? null}
      initialSyncResult={lastSync}
      onClose={() => setDrawerOpen(false)}
      onSynced={result => {
        setLastSync(result)
        setSyncInfo(formatSyncSummary(result))
      }}
    />}
  </>
}

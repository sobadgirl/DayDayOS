import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  CloudOff,
  FileText,
  Lock,
  MessageSquare,
  RefreshCw,
  Unlock,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ProjectItem } from '../domain/types'
import {
  acquireProjectFileLock,
  createProjectFileComment,
  fetchProjectFileComments,
  fetchProjectHubFiles,
  releaseProjectFileLock,
  syncProjectWithHub,
  updateProjectFileComment,
  type HubFileComment,
  type HubProjectFile,
  type HubSyncDirection,
  type HubSyncResult,
  type HubUser,
  type ProjectHubBinding,
} from '../features/hub/service'
import './hubs-view.css'

export type ProjectHubSyncDrawerProps = {
  project: ProjectItem
  binding: ProjectHubBinding
  currentUser?: HubUser | null
  initialSyncResult?: HubSyncResult | null
  onClose: () => void
  onSynced?: (result: HubSyncResult) => void
}

function formatBytes(size?: number): string {
  if (size === undefined || size === null || Number.isNaN(size)) return '—'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function formatTimestamp(ts?: number): string {
  if (!ts) return '—'
  const ms = ts > 1e12 ? ts : ts * 1000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function syncStatusLabel(result: HubSyncResult): string {
  if (result.status === 'offline' || result.offline) return '离线'
  if (result.status === 'readonly') return '只读同步'
  if (result.status === 'partial') return '部分完成'
  return '同步完成'
}

export function ProjectHubSyncDrawer({
  project,
  binding,
  currentUser,
  initialSyncResult = null,
  onClose,
  onSynced,
}: ProjectHubSyncDrawerProps) {
  const owner = project.ownerProfile ?? ''
  const titleId = useId()
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  const [files, setFiles] = useState<HubProjectFile[]>([])
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [role, setRole] = useState<string>('')
  const [accessMode, setAccessMode] = useState<'read' | 'write' | ''>('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [busyFileId, setBusyFileId] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<HubSyncResult | null>(initialSyncResult)

  const [openCommentsFileId, setOpenCommentsFileId] = useState<string | null>(null)
  const [commentsByFile, setCommentsByFile] = useState<Record<string, HubFileComment[]>>({})
  const [commentsLoadingId, setCommentsLoadingId] = useState<string | null>(null)
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [commentBusyId, setCommentBusyId] = useState<string | null>(null)

  const isAdmin = role === 'owner' || role === 'admin'
  const isReadonly = accessMode === 'read'

  const loadFiles = useCallback(async () => {
    if (!owner) return
    setLoading(true)
    setError('')
    try {
      const res = await fetchProjectHubFiles(owner, project.id)
      setFiles(res.files ?? [])
      setOffline(Boolean(res.offline))
      if (res.role) setRole(res.role)
      if (res.access_mode) setAccessMode(res.access_mode)
      if (res.error) setError(res.error)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [owner, project.id])

  useEffect(() => {
    void loadFiles()
  }, [loadFiles])

  useEffect(() => {
    setLastSync(initialSyncResult)
  }, [initialSyncResult])

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      previousFocusRef.current?.focus()
    }
  }, [onClose])

  const handleSync = async (direction: HubSyncDirection) => {
    if (!owner) return
    setSyncing(true)
    setError('')
    setNotice('')
    try {
      const result = await syncProjectWithHub(owner, project.id, direction)
      setLastSync(result)
      setOffline(Boolean(result.offline || result.status === 'offline'))
      if (result.role) setRole(result.role)
      if (result.access_mode) setAccessMode(result.access_mode)
      onSynced?.(result)
      if (result.status === 'offline' || result.offline) {
        setError(result.error || '当前处于离线状态，无法连接 Hub。')
      } else if (result.status === 'readonly') {
        setNotice(result.error || '当前为只读权限，仅执行拉取同步。')
      } else if (result.conflicts.length > 0) {
        setNotice(`同步完成，发现 ${result.conflicts.length} 个冲突并已保留冲突副本。`)
      } else {
        setNotice('同步完成。')
      }
      await loadFiles()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSyncing(false)
    }
  }

  const handleLock = async (file: HubProjectFile) => {
    if (!owner) return
    setBusyFileId(file.file_id)
    setError('')
    setNotice('')
    try {
      const res = await acquireProjectFileLock(owner, project.id, file.file_id)
      if (res.acquired === false && res.lock) {
        setError(`「${file.path}」正由 ${res.lock.username} 锁定，无法获取编辑锁。`)
      } else {
        setFiles(prev => prev.map(item => (item.file_id === file.file_id ? { ...item, lock: res.lock } : item)))
        setNotice(`已锁定「${file.path}」。`)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyFileId(null)
    }
  }

  const handleUnlock = async (file: HubProjectFile, force = false) => {
    if (!owner) return
    setBusyFileId(file.file_id)
    setError('')
    setNotice('')
    try {
      await releaseProjectFileLock(owner, project.id, file.file_id, force ? { force: true } : undefined)
      setFiles(prev => prev.map(item => (item.file_id === file.file_id ? { ...item, lock: null } : item)))
      setNotice(force ? `已强制解锁「${file.path}」。` : `已解锁「${file.path}」。`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyFileId(null)
    }
  }

  const loadComments = async (fileId: string) => {
    if (!owner) return
    setCommentsLoadingId(fileId)
    setError('')
    try {
      const list = await fetchProjectFileComments(owner, project.id, fileId)
      setCommentsByFile(prev => ({ ...prev, [fileId]: list }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCommentsLoadingId(null)
    }
  }

  const toggleComments = async (fileId: string) => {
    if (openCommentsFileId === fileId) {
      setOpenCommentsFileId(null)
      return
    }
    setOpenCommentsFileId(fileId)
    await loadComments(fileId)
  }

  const handleCreateComment = async (file: HubProjectFile, event: React.FormEvent) => {
    event.preventDefault()
    const body = (commentDrafts[file.file_id] ?? '').trim()
    if (!owner || !body) return
    setCommentBusyId(file.file_id)
    setError('')
    try {
      const created = await createProjectFileComment(owner, project.id, file.file_id, { body })
      setCommentsByFile(prev => ({ ...prev, [file.file_id]: [...(prev[file.file_id] ?? []), created] }))
      setCommentDrafts(prev => ({ ...prev, [file.file_id]: '' }))
      setNotice(`已为「${file.path}」添加批注。`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCommentBusyId(null)
    }
  }

  const handleToggleCommentResolved = async (file: HubProjectFile, comment: HubFileComment) => {
    if (!owner) return
    setCommentBusyId(comment.comment_id)
    setError('')
    try {
      const updated = await updateProjectFileComment(owner, project.id, file.file_id, comment.comment_id, {
        resolved: !comment.resolved,
      })
      setCommentsByFile(prev => ({
        ...prev,
        [file.file_id]: (prev[file.file_id] ?? []).map(item => (
          item.comment_id === comment.comment_id ? updated : item
        )),
      }))
      setNotice(updated.resolved ? '已将批注标记为已解决。' : '已重新打开批注。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCommentBusyId(null)
    }
  }

  const isLockedBySelf = (file: HubProjectFile) => {
    if (!file.lock || !currentUser) return false
    return file.lock.user_id === currentUser.user_id || file.lock.username === currentUser.username
  }

  return <div className="hub-drawer-backdrop" onClick={onClose}>
    <aside
      className="hub-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={event => event.stopPropagation()}
    >
      <header className="hub-drawer-header">
        <div>
          <h2 id={titleId}>Hub 文件与批注 · {project.name}</h2>
          <p>
            远程项目：{binding.project_name || binding.project_id}
            {role && <> · 角色：{role}</>}
            {offline
              ? <span className="hub-pill is-offline" style={{ marginLeft: 8 }}><CloudOff size={11} aria-hidden="true" />离线</span>
              : accessMode && <span className={`hub-pill ${isReadonly ? 'is-read' : 'is-write'}`} style={{ marginLeft: 8 }}>
                {isReadonly ? '只读' : '可写'}
              </span>}
          </p>
        </div>
        <button ref={closeButtonRef} type="button" className="ghost-action" aria-label="关闭文件与批注面板" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>
      </header>

      <div className="hub-drawer-body">
        <div className="hub-drawer-toolbar" role="group" aria-label="同步操作">
          <button type="button" className="primary-action" onClick={() => void handleSync('bidirectional')} disabled={syncing}>
            <ArrowLeftRight size={14} aria-hidden="true" />{syncing ? '同步中…' : '双向同步'}
          </button>
          <button type="button" className="ghost-action" onClick={() => void handleSync('push')} disabled={syncing || isReadonly}>
            <ArrowUp size={14} aria-hidden="true" />仅推送
          </button>
          <button type="button" className="ghost-action" onClick={() => void handleSync('pull')} disabled={syncing}>
            <ArrowDown size={14} aria-hidden="true" />仅拉取
          </button>
          <button type="button" className="ghost-action" onClick={() => void loadFiles()} disabled={loading}>
            <RefreshCw size={14} aria-hidden="true" />刷新清单
          </button>
        </div>

        {error && <div className="hub-notice is-error" role="alert">{error}</div>}
        {notice && !error && <div className="hub-notice is-success" role="status">{notice}</div>}

        {lastSync && <section className="hub-sync-summary" aria-label="最近一次同步摘要">
          <div className="hub-sync-summary-head">
            <span className={`hub-pill ${lastSync.status === 'offline' ? 'is-offline' : lastSync.status === 'readonly' ? 'is-read' : lastSync.conflicts.length > 0 || lastSync.errors.length > 0 ? 'is-read' : 'is-write'}`}>
              {syncStatusLabel(lastSync)}
            </span>
            <small>最近同步：{formatTimestamp(lastSync.syncedAt)}</small>
          </div>
          <div className="hub-sync-stats">
            <span>↑上传 {lastSync.uploaded.length}</span>
            <span>↓拉取 {lastSync.downloaded.length}</span>
            <span>远端删除 {lastSync.deletedRemote.length}</span>
            <span>本地删除 {lastSync.deletedLocal.length}</span>
            <span>⚠冲突 {lastSync.conflicts.length}</span>
            <span>跳过 {lastSync.skipped.length}</span>
            <span>错误 {lastSync.errors.length}</span>
          </div>
          {lastSync.error && <p className="hub-sync-error-text">{lastSync.error}</p>}
          {lastSync.conflicts.length > 0 && <ul className="hub-sync-detail-list">
            {lastSync.conflicts.map(item => <li key={`${item.path}:${item.copyPath ?? ''}`}>
              <AlertTriangle size={13} aria-hidden="true" />
              <span>
                <strong>{item.path}</strong>
                {item.copyPath && <> → 冲突副本：<code>{item.copyPath}</code></>}
                {item.reason && <>（{item.reason}）</>}
              </span>
            </li>)}
          </ul>}
          {lastSync.errors.length > 0 && <ul className="hub-sync-detail-list is-error">
            {lastSync.errors.map(item => <li key={`${item.path}:${item.message}`}>
              <strong>{item.path}</strong>：{item.message}
            </li>)}
          </ul>}
        </section>}

        <section className="hub-file-section" aria-label="远程文件清单">
          <h3 className="hub-section-title">远程文件清单（{files.length}）</h3>
          {loading ? <p className="hub-notice" role="status">正在加载远程文件清单…</p>
            : offline && files.length === 0 ? <p className="hub-notice">当前处于离线状态，暂无法读取远程文件清单；本地文件仍可正常使用。</p>
            : files.length === 0 ? <p className="hub-notice">远程项目暂时没有文件，可点击「双向同步」或「仅推送」上传。</p>
            : <div className="hub-file-list">
              {files.map(file => {
                const isBinary = file.kind === 'binary'
                const locked = Boolean(file.lock)
                const lockedByMe = isLockedBySelf(file)
                const commentsOpen = openCommentsFileId === file.file_id
                const comments = commentsByFile[file.file_id] ?? []
                const busy = busyFileId === file.file_id

                return <article key={file.file_id} className="hub-file-row">
                  <div className="hub-file-main">
                    <div className="hub-file-title">
                      <FileText size={14} aria-hidden="true" />
                      <strong title={file.path}>{file.path}</strong>
                    </div>
                    <div className="hub-file-meta">
                      <span className="hub-pill">{isBinary ? '二进制' : '协同文档'}</span>
                      <span>v{file.version}</span>
                      <span>{formatBytes(file.byte_size)}</span>
                      <span>{formatTimestamp(file.updated_at)}</span>
                      {locked
                        ? <span className="hub-pill is-read" title={file.lock?.expires_at ? `锁定至 ${formatTimestamp(file.lock.expires_at)}` : undefined}>
                          <Lock size={11} aria-hidden="true" />{file.lock?.username}
                        </span>
                        : <span className="hub-pill is-offline">未锁定</span>}
                    </div>
                  </div>

                  <div className="hub-file-actions">
                    {isBinary && !isReadonly && !offline && <>
                      {!locked && <button type="button" className="ghost-action" onClick={() => void handleLock(file)} disabled={busy}>
                        <Lock size={13} aria-hidden="true" />锁定
                      </button>}
                      {locked && (lockedByMe || !currentUser) && <button type="button" className="ghost-action" onClick={() => void handleUnlock(file, false)} disabled={busy}>
                        <Unlock size={13} aria-hidden="true" />解锁
                      </button>}
                      {locked && !lockedByMe && isAdmin && <button type="button" className="ghost-action hub-danger-btn" onClick={() => void handleUnlock(file, true)} disabled={busy}>
                        <Unlock size={13} aria-hidden="true" />强制解锁
                      </button>}
                    </>}
                    <button
                      type="button"
                      className="ghost-action"
                      aria-expanded={commentsOpen}
                      onClick={() => void toggleComments(file.file_id)}
                    >
                      <MessageSquare size={13} aria-hidden="true" />批注
                    </button>
                  </div>

                  {commentsOpen && <div className="hub-comments-panel" aria-label={`${file.path} 的批注`}>
                    {commentsLoadingId === file.file_id ? <p className="hub-notice" role="status">正在加载批注…</p>
                      : comments.length === 0 ? <p className="hub-notice">暂无批注。</p>
                      : <ul className="hub-comment-list">
                        {comments.map(comment => <li key={comment.comment_id} className={`hub-comment-item ${comment.resolved ? 'is-resolved' : ''}`}>
                          <div className="hub-comment-meta">
                            <span>{comment.author_username || comment.author_id || '协作者'}</span>
                            <small>{formatTimestamp(comment.created_at)}</small>
                            <span className={`hub-pill ${comment.resolved ? 'is-write' : 'is-offline'}`}>
                              {comment.resolved ? '已解决' : '待处理'}
                            </span>
                          </div>
                          <p>{comment.body}</p>
                          <button
                            type="button"
                            className="hub-link-btn"
                            disabled={commentBusyId === comment.comment_id}
                            onClick={() => void handleToggleCommentResolved(file, comment)}
                          >
                            <CheckCircle2 size={12} aria-hidden="true" />
                            {comment.resolved ? '重新打开' : '标记已解决'}
                          </button>
                        </li>)}
                      </ul>}

                    <form className="hub-inline-form" onSubmit={event => void handleCreateComment(file, event)}>
                      <input
                        aria-label={`为 ${file.path} 新建批注`}
                        placeholder="输入批注内容…"
                        value={commentDrafts[file.file_id] ?? ''}
                        onChange={event => setCommentDrafts(prev => ({ ...prev, [file.file_id]: event.target.value }))}
                        disabled={offline}
                      />
                      <button
                        type="submit"
                        className="primary-action"
                        disabled={offline || commentBusyId === file.file_id || !(commentDrafts[file.file_id] ?? '').trim()}
                      >
                        发表批注
                      </button>
                    </form>
                  </div>}
                </article>
              })}
            </div>}
        </section>
      </div>
    </aside>
  </div>
}

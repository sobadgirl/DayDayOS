import { ArrowUpCircle, Cloud, Link2, Loader2, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  fetchHubManagedStatus,
  installHubAsset,
  notifyHubManagedChange,
  subscribeHubManagedChange,
  type HubManagedSkillStatus,
  type HubManagedStatusResponse,
  type HubProfileManagedStatus,
} from '../features/hub/service'
import './hub-version-badge.css'

/**
 * 读取本地 profile 与 skill 的 Hub 托管与版本状态（离线或未登录时仍保留本地标识与版本）。
 * 对非托管对象不产生任何界面元素。
 */
export function useHubManagedStatus(options: { profile?: string; checkRemote?: boolean; enabled?: boolean } = {}) {
  const { profile, checkRemote = true, enabled = true } = options
  const [status, setStatus] = useState<HubManagedStatusResponse | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (refresh = false) => {
    if (!enabled) return
    setLoading(true)
    try {
      const next = await fetchHubManagedStatus({ checkRemote, profile, refresh })
      setStatus(next)
    } catch {
      // 插件未启用或离线时静默降级，不打扰普通本地 BOT/Skill 浏览。
      setStatus(null)
    } finally {
      setLoading(false)
    }
  }, [checkRemote, enabled, profile])

  useEffect(() => {
    void load(false)
  }, [load])

  useEffect(() => {
    if (!enabled) return
    return subscribeHubManagedChange(() => { void load(true) })
  }, [enabled, load])

  return { status, loading, refresh: () => load(true) }
}

export function hubCardUpdateSummary(info?: HubProfileManagedStatus | null): string {
  if (!info) return ''
  const profileUpd = Boolean(info.managed && info.has_update)
  const skillCount = info.skill_update_count ?? 0
  if (profileUpd && skillCount > 0) return `可更新 · 含 ${skillCount} 技能`
  if (profileUpd) return info.remote_version ? `可更新 v${info.remote_version}` : '可更新'
  if (skillCount > 0) return `${skillCount} 技能可更新`
  return ''
}

export function hubCardUpdateTitle(info?: HubProfileManagedStatus | null): string {
  if (!info) return ''
  const lines: string[] = []
  if (info.managed && info.has_update) {
    lines.push(`BOT：${info.local_version || '未知'} → ${info.remote_version || '新版本'}`)
  }
  const updates = info.skill_updates ?? []
  for (const mountName of updates.slice(0, 6)) {
    const sk = info.skills?.[mountName]
    if (sk) lines.push(`技能 ${mountName}：${sk.local_version || '未知'} → ${sk.remote_version || '新版本'}`)
  }
  if (updates.length > 6) lines.push(`…等共 ${updates.length} 个技能有更新`)
  return lines.join('\n')
}

/** BOT 卡片标题旁的克制云图标（仅在托管时显示）。 */
export function BotCardHubMark({ info }: { info?: HubProfileManagedStatus | null }) {
  if (!info?.managed) return null
  const label = `由 DayDayOS Hub 托管${info.local_version ? `（v${info.local_version}）` : ''}`
  return <span className="hb-card-mark" title={label} aria-label={label}>
    <Cloud size={11} aria-hidden="true" />
  </span>
}

/** BOT 卡片上的轻量更新提示胶囊（仅当 BOT 或其技能存在云端更新时出现）。 */
export function BotCardHubUpdatePill({ info }: { info?: HubProfileManagedStatus | null }) {
  const text = hubCardUpdateSummary(info)
  if (!text) return null
  const title = hubCardUpdateTitle(info)
  return <span className="hb-card-update-pill" title={title} aria-label={title || text}>
    <ArrowUpCircle size={11} aria-hidden="true" />
    <span>{text}</span>
  </span>
}

export type HubVersionPopoverButtonProps = {
  kind: 'profile' | 'skill'
  targetProfile: string
  assetId: string
  localVersion?: string
  remoteVersion?: string | null
  remoteRevision?: number | null
  changelog?: string
  hubLabel?: string
  hasUpdate: boolean
  folder?: string
  symlinked?: boolean
  storePath?: string
  loggedIn?: boolean
  offline?: boolean
  remoteError?: string | null
  compact?: boolean
  onRefresh?: () => Promise<void> | void
}

/** 可从 Skill 记录或 Profile 构造统一参数。 */
export function skillPopoverProps(
  profile: string,
  skill: HubManagedSkillStatus,
  meta?: { loggedIn?: boolean; offline?: boolean; onRefresh?: () => Promise<void> | void },
): HubVersionPopoverButtonProps {
  return {
    kind: 'skill',
    targetProfile: profile,
    assetId: skill.asset_id,
    localVersion: skill.local_version,
    remoteVersion: skill.remote_version,
    remoteRevision: skill.remote_revision,
    changelog: skill.changelog,
    hubLabel: skill.hub_display_name || skill.hub_slug || skill.hub_id,
    hasUpdate: skill.has_update,
    folder: skill.folder,
    symlinked: skill.symlinked,
    storePath: skill.store_path,
    loggedIn: meta?.loggedIn,
    offline: meta?.offline,
    remoteError: skill.remote_error,
    onRefresh: meta?.onRefresh,
  }
}

export function HubVersionPopoverButton(props: HubVersionPopoverButtonProps) {
  const [open, setOpen] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [checking, setChecking] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const rootRef = useRef<HTMLSpanElement>(null)
  const dialogId = useId()

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const localText = props.localVersion ? `v${props.localVersion}` : '未标记'
  const remoteText = props.remoteVersion ? `v${props.remoteVersion}` : (props.offline || props.loggedIn === false ? '离线' : '—')
  const triggerLabel = props.hasUpdate && props.remoteVersion
    ? (props.compact ? localText : `${localText} → ${remoteText}`)
    : localText

  const handleUpdate = async () => {
    setUpdating(true)
    setFeedback(null)
    try {
      await installHubAsset(props.assetId, {
        target_profile: props.targetProfile,
        ...(props.kind === 'skill' && props.folder ? { folder: props.folder } : {}),
        ...(props.remoteVersion ? { version: props.remoteVersion } : {}),
      })
      notifyHubManagedChange()
      await props.onRefresh?.()
      setFeedback({ tone: 'ok', text: `已更新至 ${props.remoteVersion ? `v${props.remoteVersion}` : '最新版本'}。` })
    } catch (cause) {
      setFeedback({ tone: 'error', text: cause instanceof Error ? cause.message : '更新失败，请重试。' })
    } finally {
      setUpdating(false)
    }
  }

  const handleRecheck = async () => {
    setChecking(true)
    setFeedback(null)
    try {
      await props.onRefresh?.()
    } finally {
      setChecking(false)
    }
  }

  return <span ref={rootRef} className="hb-ver-anchor" onClick={e => e.stopPropagation()}>
    <button
      type="button"
      className={`hb-ver-trigger${props.hasUpdate ? ' is-update' : ''}${props.compact ? ' is-compact' : ''}`}
      aria-expanded={open}
      aria-controls={open ? dialogId : undefined}
      title={props.hasUpdate ? `有新版本 ${remoteText}，点击查看详情并更新` : `Hub 托管版本 ${localText}（点击查看）`}
      onClick={event => {
        event.stopPropagation()
        setOpen(prev => !prev)
        setFeedback(null)
      }}
    >
      <Cloud size={11} aria-hidden="true" />
      <span>{triggerLabel}</span>
      {props.hasUpdate && <i className="hb-ver-dot" aria-label="有更新" />}
    </button>
    {open && <div id={dialogId} role="dialog" aria-label={props.kind === 'profile' ? 'BOT Hub 版本管理' : '技能 Hub 版本管理'} className="hb-ver-popover">
      <header className="hb-ver-head">
        <strong><Cloud size={13} aria-hidden="true" />Hub 版本</strong>
        <button type="button" className="hb-ver-close" aria-label="关闭版本面板" onClick={() => setOpen(false)}><X size={13} /></button>
      </header>
      <dl className="hb-ver-rows">
        <div><dt>资产 ID</dt><dd><code>{props.assetId}</code></dd></div>
        {props.hubLabel && <div><dt>来源 Hub</dt><dd>{props.hubLabel}</dd></div>}
        <div><dt>本地版本</dt><dd>{localText}</dd></div>
        <div>
          <dt>云端版本</dt>
          <dd className={props.hasUpdate ? 'is-update-text' : undefined}>
            {remoteText}
            {props.remoteRevision ? <small> (r{props.remoteRevision})</small> : null}
          </dd>
        </div>
        {props.kind === 'skill' && props.symlinked !== undefined && (
          <div><dt>安装方式</dt><dd>{props.symlinked ? <span className="hb-inline"><Link2 size={11} />软链（~/.agents/skills）</span> : '本地目录'}</dd></div>
        )}
      </dl>
      {props.changelog && <p className="hb-ver-note">更新说明：{props.changelog}</p>}
      {props.loggedIn === false && <p className="hb-ver-note">未登录 Hub，仅展示本地版本。</p>}
      {props.offline && props.loggedIn !== false && <p className="hb-ver-note">当前离线，无法获取云端最新版本。</p>}
      {props.remoteError && <p className="hb-ver-note is-error">{props.remoteError}</p>}
      {feedback && <p className={`hb-ver-note ${feedback.tone === 'error' ? 'is-error' : 'is-ok'}`} role="status">{feedback.text}</p>}
      <footer className="hb-ver-actions">
        {props.onRefresh && (
          <button type="button" className="ghost-action" disabled={checking || updating} onClick={() => void handleRecheck()}>
            <RefreshCw size={12} className={checking ? 'is-spinning' : undefined} />检查
          </button>
        )}
        {props.hasUpdate && props.loggedIn !== false && !props.offline && (
          <button type="button" className="primary-action" disabled={updating} onClick={() => void handleUpdate()}>
            {updating ? <Loader2 size={12} className="is-spinning" /> : <ArrowUpCircle size={12} />}
            {updating ? '更新中…' : `更新至 ${props.remoteVersion ? `v${props.remoteVersion}` : '新版'}`}
          </button>
        )}
      </footer>
    </div>}
  </span>
}

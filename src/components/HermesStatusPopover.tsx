import { ArrowLeftRight, ChevronsUpDown, KeyRound, LogOut, MonitorSmartphone, RefreshCw } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState } from 'react'
import { isLoopbackOrigin, type HermesIdentity } from '../services/auth'
import type { HermesConnectionPhase } from '../services/hermes-health'
import './hermes-status.css'

export type HermesStatusSnapshot = {
  phase: HermesConnectionPhase
  origin?: string
  hermesVersion?: string
  pluginVersion?: string
  authRequired?: boolean
  identity?: HermesIdentity | null
  error?: string
  lastCheckedAt?: number
  reconnectAttempt?: number
}

export type HermesStatusPopoverProps = {
  status: HermesStatusSnapshot
  onReconnect?: () => void
  onOpenAuth?: () => void
  onSwitchBackend?: () => void
  onOpenConnectionChooser?: () => void
  onLogout?: () => void
}

export function hermesPhaseLabel(phase: HermesConnectionPhase): string {
  switch (phase) {
    case 'connected': return '已连接 Hermes'
    case 'connecting': return '正在连接 Hermes…'
    case 'restarting': return '正在重启 / 重连中…'
    case 'auth_required': return 'Hermes 需要认证'
    case 'plugin_missing': return '插件未就绪'
    case 'error': return 'Hermes 未连接'
  }
}

export function hermesPhaseSummary(status: HermesStatusSnapshot): string {
  switch (status.phase) {
    case 'connected':
      return '后端连接与 DayDayOS 插件均正常。'
    case 'connecting':
      return '正在探测 Hermes 后端与插件状态…'
    case 'restarting':
      return status.reconnectAttempt
        ? `连接中断，正在自动探测恢复（第 ${status.reconnectAttempt} 次）。`
        : 'Hermes 后端可能正在重启或暂时不可达，正在自动重连…'
    case 'auth_required':
      return 'DayDayOS 本身无账号；当前连接的 Hermes 后端开启了 Webapp 认证，完成后即可继续使用。'
    case 'plugin_missing':
      return 'Hermes 后端已在线，但未检测到 DayDayOS 后端插件（/api/plugins/daydayos/health）。'
    case 'error':
      return '当前无法连接 Hermes 后端，可重试连接或切换后台地址。'
  }
}

function formatHost(origin?: string): string {
  if (!origin) return '当前站点'
  try {
    const url = new URL(origin)
    return url.host
  } catch {
    return origin
  }
}

function formatTime(ts?: number): string {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
  } catch {
    return ''
  }
}

export function HermesStatusPopover({ status, onReconnect, onOpenAuth, onSwitchBackend, onOpenConnectionChooser, onLogout }: HermesStatusPopoverProps) {
  const [open, setOpen] = useState(false)
  const label = hermesPhaseLabel(status.phase)
  const origin = status.origin ?? ''
  const isLocal = origin ? isLoopbackOrigin(origin) : true
  const isLoopbackAuth = status.identity?.provider === 'loopback'
  const showLogout = Boolean(onLogout && (!status.identity || !isLoopbackAuth))
  const authModeText = status.phase === 'auth_required'
    ? 'Webapp 认证（待登录）'
    : status.identity
      ? isLoopbackAuth
        ? '本机免认证（loopback）'
        : `Webapp 认证（${status.identity.displayName}）`
      : status.authRequired === false
        ? '免认证（loopback）'
        : status.authRequired === true
          ? 'Webapp 认证'
          : '待确认'
  const pluginText = status.phase === 'plugin_missing'
    ? '未检测到或未启用'
    : status.pluginVersion
      ? `v${status.pluginVersion} · 正常`
      : status.phase === 'connected'
        ? '已就绪'
        : '待确认'
  const triggerMeta = origin ? `${isLocal ? '本机' : '远程'} · ${formatHost(origin)}` : ''
  const checkedAt = formatTime(status.lastCheckedAt)
  const runAndClose = (action?: () => void) => () => {
    setOpen(false)
    action?.()
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="hs-trigger"
          aria-label={label}
          title={origin ? `${label}（${origin}）` : label}
        >
          <span className={`hs-dot is-${status.phase}`} aria-hidden="true" />
          <span className="hs-trigger-copy">
            <span className="hs-trigger-label">{label}</span>
            {triggerMeta && <span className="hs-trigger-meta">{triggerMeta}</span>}
          </span>
          <ChevronsUpDown className="hs-trigger-chevron" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="hs-popover" side="top" align="start" sideOffset={8} collisionPadding={12} aria-label="Hermes 后端状态与连接">
          <div className="hs-pop-head">
            <span className={`hs-dot is-${status.phase}`} aria-hidden="true" />
            <div className="hs-pop-title">
              <strong>{label}</strong>
              <p>{hermesPhaseSummary(status)}</p>
            </div>
          </div>

          <dl className="hs-pop-grid">
            <dt>当前后台</dt>
            <dd>
              <code>{origin || '同源地址'}</code>
              {origin && <span className="hs-badge">{isLocal ? '本机' : '远程'}</span>}
            </dd>
            <dt>认证方式</dt>
            <dd>{authModeText}</dd>
            {status.hermesVersion && (
              <>
                <dt>Hermes 版本</dt>
                <dd><code>{status.hermesVersion}</code></dd>
              </>
            )}
            <dt>DayDayOS 插件</dt>
            <dd>{pluginText}</dd>
            {checkedAt && (
              <>
                <dt>最近检查</dt>
                <dd><code>{checkedAt}</code>{status.phase === 'restarting' && status.reconnectAttempt ? `（第 ${status.reconnectAttempt} 次）` : ''}</dd>
              </>
            )}
          </dl>

          {status.error && status.phase !== 'connected' && (
            <p className="hs-pop-error" role="alert">{status.error}</p>
          )}

          <div className="hs-pop-actions">
            {status.phase === 'auth_required' && onOpenAuth && (
              <button type="button" className="hs-action-btn is-primary" onClick={runAndClose(onOpenAuth)}>
                <KeyRound aria-hidden="true" />
                认证 Hermes 后端
              </button>
            )}
            {(onReconnect || onSwitchBackend) && (
              <div className={onReconnect && onSwitchBackend ? 'hs-pop-row-actions' : undefined}>
                {onReconnect && (
                  <button type="button" className="hs-action-btn" onClick={runAndClose(onReconnect)}>
                    <RefreshCw aria-hidden="true" />
                    {status.phase === 'plugin_missing' ? '重新检查' : '立即重连'}
                  </button>
                )}
                {onSwitchBackend && (
                  <button type="button" className="hs-action-btn" onClick={runAndClose(onSwitchBackend)}>
                    <ArrowLeftRight aria-hidden="true" />
                    切换后台
                  </button>
                )}
              </div>
            )}
            {onOpenConnectionChooser && (
              <button type="button" className="hs-action-btn" onClick={runAndClose(onOpenConnectionChooser)}>
                <MonitorSmartphone aria-hidden="true" />
                打开连接向导（本机启动/安装）
              </button>
            )}
            {showLogout && (
              <button type="button" className="hs-action-btn is-danger" onClick={runAndClose(onLogout)}>
                <LogOut aria-hidden="true" />
                退出后端认证
              </button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

import { ArrowLeftRight, ChevronsUpDown, FolderOpen, KeyRound, LogOut, RefreshCw, TerminalSquare } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState } from 'react'
import { isLoopbackOrigin, type HermesIdentity } from '../services/auth'
import { desktopBridge, type LocalDiagnosticsSnapshot } from '../services/desktop'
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
  onLogout?: () => void
}

export function hermesPhaseLabel(phase: HermesConnectionPhase): string {
  switch (phase) {
    case 'connected': return '已连接 Hermes'
    case 'connecting': return '正在连接 Hermes…'
    case 'restarting': return '正在重启 / 重连中…'
    case 'auth_required': return '需要登录 Hermes'
    case 'plugin_missing': return '插件未加载'
    case 'error': return 'Hermes 未连接'
  }
}

export function hermesPhaseSummary(status: HermesStatusSnapshot): string {
  switch (status.phase) {
    case 'connected':
      return 'Hermes 服务和 DayDayOS 插件都在正常运行。'
    case 'connecting':
      return '正在检查 Hermes 服务和 DayDayOS 插件…'
    case 'restarting':
      return status.reconnectAttempt
        ? `暂时连不上，正在自动重连（第 ${status.reconnectAttempt} 次）。`
        : '暂时连不上服务，正在自动重连…'
    case 'auth_required':
      return 'DayDayOS 本身没有账号；登录后即可使用当前 Hermes 服务。'
    case 'plugin_missing':
      return 'Hermes 服务本身在线，但 DayDayOS 后端插件没有加载成功。'
    case 'error':
      return '当前连不上 Hermes 服务，可重试或切换地址。'
  }
}

function sanitizeDisplayError(raw?: string): string {
  if (!raw) return ''
  return raw
    .replace(/\s*[（(]\/api\/[^）)]*[）)]/g, '')
    .trim()
}

function componentStates(status: HermesStatusSnapshot): {
  hermes: { tone: 'connected' | 'connecting' | 'auth_required' | 'error'; text: string }
  plugin: { tone: 'connected' | 'connecting' | 'error'; text: string }
} {
  const hermes = (() => {
    switch (status.phase) {
      case 'connected':
      case 'plugin_missing':
        return { tone: 'connected' as const, text: status.hermesVersion ? `在线 · ${status.hermesVersion}` : '在线' }
      case 'auth_required':
        return { tone: 'auth_required' as const, text: '在线（待登录）' }
      case 'connecting':
        return { tone: 'connecting' as const, text: '连接中…' }
      case 'restarting':
        return { tone: 'connecting' as const, text: status.reconnectAttempt ? `重连中（第 ${status.reconnectAttempt} 次）` : '重连中…' }
      case 'error':
        return { tone: 'error' as const, text: '未连接' }
    }
  })()
  const plugin = (() => {
    if (status.phase === 'plugin_missing') return { tone: 'error' as const, text: '未加载' }
    if (status.phase === 'connected') return { tone: 'connected' as const, text: status.pluginVersion ? `正常 · v${status.pluginVersion}` : '正常' }
    if (status.phase === 'connecting' || status.phase === 'restarting') return { tone: 'connecting' as const, text: '待检查' }
    return { tone: 'connecting' as const, text: status.pluginVersion ? `v${status.pluginVersion} · 待确认` : '待确认' }
  })()
  return { hermes, plugin }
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

export function HermesStatusPopover({ status, onReconnect, onOpenAuth, onSwitchBackend, onLogout }: HermesStatusPopoverProps) {
  const [open, setOpen] = useState(false)
  const [diagOpen, setDiagOpen] = useState(false)
  const [diagLoading, setDiagLoading] = useState(false)
  const [diagError, setDiagError] = useState('')
  const [diag, setDiag] = useState<LocalDiagnosticsSnapshot | null>(null)
  const [activeLogId, setActiveLogId] = useState<string>('')
  const label = hermesPhaseLabel(status.phase)
  const origin = status.origin ?? ''
  const isLocal = origin ? isLoopbackOrigin(origin) : true
  const bridge = desktopBridge()
  const canInspectLocal = Boolean(isLocal && bridge?.getLocalDiagnostics)
  const canOpenLogs = Boolean(isLocal && bridge?.openLogsFolder)
  const localDisabledReason = !bridge
    ? '仅桌面端连接本机 Hermes 时可用'
    : '仅连接本机 Hermes 时可用'
  const isLoopbackAuth = status.identity?.provider === 'loopback'
  const showLogout = Boolean(onLogout && (!status.identity || !isLoopbackAuth))
  const authModeText = status.phase === 'auth_required'
    ? '账号登录（待登录）'
    : status.identity
      ? isLoopbackAuth
        ? '本机免登录'
        : `账号登录（${status.identity.displayName}）`
      : status.authRequired === false
        ? '本机免登录'
        : status.authRequired === true
          ? '账号登录'
          : '待确认'
  const components = componentStates(status)
  const summary = hermesPhaseSummary(status)
  const cleanError = sanitizeDisplayError(status.error)
  const showErrorBox = Boolean(cleanError && status.phase !== 'connected' && cleanError !== summary)
  const triggerMeta = origin ? `${isLocal ? '本机' : '远程'} · ${formatHost(origin)}` : ''
  const checkedAt = formatTime(status.lastCheckedAt)
  const runAndClose = (action?: () => void) => () => {
    setOpen(false)
    action?.()
  }
  const loadDiagnostics = async () => {
    if (!canInspectLocal || !bridge?.getLocalDiagnostics) return
    setDiagLoading(true)
    setDiagError('')
    try {
      const snapshot = await bridge.getLocalDiagnostics()
      setDiag(snapshot)
      if (snapshot.available && snapshot.logs.length > 0) {
        setActiveLogId(current => snapshot.logs.some(item => item.id === current) ? current : snapshot.logs[0].id)
      }
    } catch (cause) {
      setDiagError(cause instanceof Error ? cause.message : '读取本机进程与日志失败。')
    } finally {
      setDiagLoading(false)
    }
  }
  const toggleDiagnostics = () => {
    if (!canInspectLocal) return
    const next = !diagOpen
    setDiagOpen(next)
    if (next) void loadDiagnostics()
  }
  const openLogs = async () => {
    if (!canOpenLogs || !bridge?.openLogsFolder) return
    setDiagError('')
    try {
      const result = await bridge.openLogsFolder()
      if (!result.ok && result.error) setDiagError(result.error)
    } catch (cause) {
      setDiagError(cause instanceof Error ? cause.message : '打开日志目录失败。')
    }
  }
  const activeLog = diag?.available
    ? (diag.logs.find(item => item.id === activeLogId) ?? diag.logs[0])
    : undefined
  const formatDateTime = (ts?: number | string | null) => {
    if (ts === null || ts === undefined || ts === '') return ''
    try {
      return new Date(ts).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    } catch {
      return String(ts)
    }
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
        <Popover.Content className={'hs-popover' + (diagOpen && canInspectLocal ? ' is-expanded' : '')} side="top" align="start" sideOffset={8} collisionPadding={12} aria-label="Hermes 后端状态与连接">
          <div className="hs-pop-head">
            <span className={`hs-dot is-${status.phase}`} aria-hidden="true" />
            <div className="hs-pop-title">
              <strong>{label}</strong>
              <p>{summary}</p>
            </div>
          </div>

          <div className="hs-layer-list" role="status" aria-label="组件状态">
            <div className="hs-layer-row">
              <span className="hs-layer-name">
                <span className={`hs-dot is-${components.hermes.tone}`} aria-hidden="true" />
                Hermes 后端
              </span>
              <span className="hs-layer-value">{components.hermes.text}</span>
            </div>
            <div className="hs-layer-row">
              <span className="hs-layer-name">
                <span className={`hs-dot is-${components.plugin.tone}`} aria-hidden="true" />
                DayDayOS 插件
              </span>
              <span className="hs-layer-value">{components.plugin.text}</span>
            </div>
          </div>

          <dl className="hs-pop-grid">
            <dt>连接地址</dt>
            <dd>
              <code>{origin || '同源地址'}</code>
              {origin && <span className="hs-badge">{isLocal ? '本机' : '远程'}</span>}
            </dd>
            <dt>登录方式</dt>
            <dd>{authModeText}</dd>
            {checkedAt && (
              <>
                <dt>最近检查</dt>
                <dd><code>{checkedAt}</code>{status.phase === 'restarting' && status.reconnectAttempt ? `（第 ${status.reconnectAttempt} 次）` : ''}</dd>
              </>
            )}
          </dl>

          {showErrorBox && (
            <p className="hs-pop-error" role="alert">{cleanError}</p>
          )}

          {diagOpen && canInspectLocal && (
            <section className="hs-diag-panel" aria-label="本机进程与日志">
              <div className="hs-diag-head">
                <strong>本机进程与日志</strong>
                <button type="button" className="hs-diag-refresh" disabled={diagLoading} onClick={() => void loadDiagnostics()} aria-label="刷新本机状态">
                  <RefreshCw size={12} aria-hidden="true" />
                  {diagLoading ? '读取中…' : '刷新'}
                </button>
              </div>
              {diagError && <p className="hs-pop-error" role="alert">{diagError}</p>}
              {diag && !diag.available && (
                <p className="hs-diag-note">{diag.reason || '当前不可读取本机进程与日志。'}</p>
              )}
              {diag?.available && (
                <>
                  <dl className="hs-diag-grid">
                    <dt>Gateway PID</dt>
                    <dd><code>{diag.pid ?? '未读取到'}</code></dd>
                    <dt>监听 {diag.port} PID</dt>
                    <dd><code>{diag.listenerPid ?? '未监听'}</code></dd>
                    <dt>Gateway 状态</dt>
                    <dd><code>{diag.gatewayState ?? '未知'}</code></dd>
                    {diag.startTime && (
                      <>
                        <dt>启动时间</dt>
                        <dd><code>{formatDateTime(diag.startTime)}</code></dd>
                      </>
                    )}
                    {diag.updatedAt && (
                      <>
                        <dt>最近心跳</dt>
                        <dd><code>{formatDateTime(diag.updatedAt)}</code></dd>
                      </>
                    )}
                    {diag.activeAgents !== null && (
                      <>
                        <dt>活跃 Agent</dt>
                        <dd><code>{diag.activeAgents}</code></dd>
                      </>
                    )}
                    {diag.restartRequested !== null && (
                      <>
                        <dt>重启标志</dt>
                        <dd><code>{diag.restartRequested ? '已请求重启' : '否'}</code></dd>
                      </>
                    )}
                    {diag.exitReason && (
                      <>
                        <dt>退出原因</dt>
                        <dd><code>{diag.exitReason}</code></dd>
                      </>
                    )}
                    {diag.launchdStatus && (
                      <>
                        <dt>launchd</dt>
                        <dd><code>{diag.launchdStatus}</code></dd>
                      </>
                    )}
                  </dl>
                  {diag.logs.length > 0 ? (
                    <div className="hs-diag-logs">
                      <div className="hs-diag-tabs" role="tablist" aria-label="本机日志文件">
                        {diag.logs.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            role="tab"
                            aria-selected={activeLog?.id === item.id}
                            className={'hs-diag-tab' + (activeLog?.id === item.id ? ' is-active' : '')}
                            onClick={() => setActiveLogId(item.id)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                      {activeLog && (
                        <pre className="hs-diag-pre" aria-label={`${activeLog.file} 日志尾部`}>
                          {activeLog.tail || '（日志为空）'}
                        </pre>
                      )}
                    </div>
                  ) : (
                    <p className="hs-diag-note">未找到可读取的本机日志文件。</p>
                  )}
                </>
              )}
            </section>
          )}

          <div className="hs-pop-actions">
            <div className="hs-pop-row-actions">
              <button
                type="button"
                className="hs-action-btn"
                disabled={!canInspectLocal}
                title={canInspectLocal ? '查看本机 Gateway 进程 ID、状态与日志尾部' : localDisabledReason}
                aria-expanded={canInspectLocal ? diagOpen : undefined}
                onClick={toggleDiagnostics}
              >
                <TerminalSquare aria-hidden="true" />
                进程与日志
              </button>
              <button
                type="button"
                className="hs-action-btn"
                disabled={!canOpenLogs}
                title={canOpenLogs ? '在系统文件管理器中打开 ~/.hermes/logs' : localDisabledReason}
                onClick={() => void openLogs()}
              >
                <FolderOpen aria-hidden="true" />
                打开日志目录
              </button>
            </div>
            {!canInspectLocal && (
              <p className="hs-local-only-hint">{localDisabledReason}</p>
            )}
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

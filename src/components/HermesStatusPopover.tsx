import { ArrowLeftRight, ChevronsUpDown, FolderOpen, LogOut, RefreshCw, TerminalSquare } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ConnectionAction, connectionMessage, needsConnectionHelp } from './HermesConnectionNotice'
import { isLoopbackOrigin, type HermesAuthProvider, type HermesIdentity } from '../services/auth'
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
  login?: HermesAuthProvider
  recovery?: 'desktop' | 'start' | 'starting' | 'start_failed' | 'setup' | 'denied' | 'session' | 'methods' | 'local' | 'unavailable'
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
    case 'connected': return '工作台已连接'
    case 'connecting': return '正在连接工作台…'
    case 'restarting': return '正在重新连接…'
    case 'auth_required': return '请登录工作台'
    case 'plugin_missing': return '工作台暂不可用'
    case 'error': return '工作台未连接'
  }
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

export type LocalGatewaySummary = {
  state: 'running' | 'restarting' | 'starting' | 'stopping' | 'stopped'
  tone: 'connected' | 'connecting' | 'error'
  text: string
  summary: string
  stopped: boolean
}

function compactReason(reason: string, maxLen = 18): string {
  const cleaned = reason.replace(/\s+/g, ' ').trim()
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned
}

export function summarizeLocalGateway(
  status: HermesStatusSnapshot,
  diag: LocalDiagnosticsSnapshot | null,
): LocalGatewaySummary | null {
  if (!diag?.available || (status.phase !== 'restarting' && status.phase !== 'error')) return null
  const attemptSuffix = status.phase === 'restarting' && status.reconnectAttempt
    ? `（第 ${status.reconnectAttempt} 次）`
    : ''
  const portChecked = diag.portChecked !== false
  const launchdStopped = Boolean(diag.launchdStatus && /未运行/.test(diag.launchdStatus))
  const pidDead = diag.pidAlive === false
  const isRestarting = diag.restartRequested === true || diag.gatewayState === 'restarting'
  const isStarting = diag.gatewayState === 'starting'
  const isStopping = diag.gatewayState === 'stopping'
  const exitReason = diag.exitReason?.trim() || ''

  if (isRestarting) {
    return {
      state: 'restarting',
      tone: 'connecting',
      text: `正在重启${attemptSuffix}`,
      summary: '本机 Gateway 正在重启，等待恢复连接…',
      stopped: false,
    }
  }
  if (isStarting) {
    return {
      state: 'starting',
      tone: 'connecting',
      text: `正在启动${attemptSuffix}`,
      summary: '本机 Gateway 正在启动，等待服务就绪…',
      stopped: false,
    }
  }
  if (isStopping) {
    return {
      state: 'stopping',
      tone: 'error',
      text: '正在停止',
      summary: '本机 Gateway 正在停止…',
      stopped: false,
    }
  }
  if (diag.listenerPid !== null) {
    return {
      state: 'running',
      tone: 'connecting',
      text: status.phase === 'restarting'
        ? `进程在线 · 无响应${attemptSuffix}`
        : `进程在线（PID ${diag.listenerPid}）· 无响应`,
      summary: `端口 ${diag.port} 仍在监听（PID ${diag.listenerPid}），但暂未响应健康检查。`,
      stopped: false,
    }
  }
  if (portChecked && diag.listenerPid === null) {
    if (exitReason) {
      return {
        state: 'stopped',
        tone: 'error',
        text: `已停止（${compactReason(exitReason)}）`,
        summary: `本机 Gateway 未运行，端口 ${diag.port} 未监听（退出原因：${exitReason}）。`,
        stopped: true,
      }
    }
    if (launchdStopped) {
      return {
        state: 'stopped',
        tone: 'error',
        text: '未运行（launchd 已退出）',
        summary: `本机 Gateway 未运行，${diag.launchdStatus}，端口 ${diag.port} 未监听。`,
        stopped: true,
      }
    }
    if (pidDead || diag.gatewayState === 'stopped') {
      return {
        state: 'stopped',
        tone: 'error',
        text: `已停止（未监听 ${diag.port}）`,
        summary: `本机 Gateway 已停止，端口 ${diag.port} 未监听。`,
        stopped: true,
      }
    }
    return {
      state: 'stopped',
      tone: 'error',
      text: `未运行（未监听 ${diag.port}）`,
      summary: `未检测到端口 ${diag.port} 监听，本机 Gateway 可能已停止。`,
      stopped: true,
    }
  }
  if (launchdStopped || pidDead || diag.gatewayState === 'stopped') {
    return {
      state: 'stopped',
      tone: 'error',
      text: exitReason ? `已停止（${compactReason(exitReason)}）` : '已停止',
      summary: exitReason ? `本机 Gateway 已停止（退出原因：${exitReason}）。` : '本机 Gateway 当前未运行。',
      stopped: true,
    }
  }
  return null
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
  const [gatewayConfirm, setGatewayConfirm] = useState<'start' | 'restart' | null>(null)
  const [gatewayBusy, setGatewayBusy] = useState(false)
  const [gatewayError, setGatewayError] = useState('')
  const diagSeqRef = useRef(0)
  const diagInFlightRef = useRef(false)
  const label = hermesPhaseLabel(status.phase)
  const origin = status.origin ?? ''
  const isLocal = origin ? isLoopbackOrigin(origin) : true
  const bridge = desktopBridge()
  const getLocalDiagnostics = bridge?.getLocalDiagnostics
  const canInspectLocal = Boolean(isLocal && getLocalDiagnostics)
  const canOpenLogs = Boolean(isLocal && bridge?.openLogsFolder)
  const canControlGateway = Boolean(isLocal && bridge?.gatewayAction)
  const localSummary = canInspectLocal ? summarizeLocalGateway(status, diag) : null
  const gatewayOnline = status.phase === 'connected' || status.phase === 'auth_required' || status.phase === 'plugin_missing'
  const localStopped = Boolean(localSummary?.stopped)
  const gatewayActionKind: 'start' | 'restart' = gatewayOnline || localSummary?.state === 'running' ? 'restart' : 'start'
  const gatewayActionLabel = gatewayActionKind === 'restart' ? '重启' : '启动'
  const gatewayActionDisabled = gatewayBusy || status.phase === 'connecting' || (status.phase === 'restarting' && !localStopped)
  const localDisabledReason = !bridge
    ? '仅桌面端连接本机 Hermes 时可用'
    : '仅连接本机 Hermes 时可用'
  const isLoopbackAuth = status.identity?.provider === 'loopback'
  const showLogout = Boolean(onLogout && (!status.identity || !isLoopbackAuth))
  const authModeText = status.login && status.phase === 'auth_required'
    ? status.login.supportsPassword ? '账号登录（待登录）' : status.login.displayName
    : status.identity
      ? isLoopbackAuth
        ? '本机免登录'
        : `账号登录（${status.identity.displayName}）`
      : status.authRequired === false
        ? '本机免登录'
        : status.authRequired === true
          ? '账号登录'
          : '待确认'
  const baseComponents = componentStates(status)
  const components = localSummary
    ? { ...baseComponents, hermes: { tone: localSummary.tone, text: localSummary.text } }
    : baseComponents
  const summary = localSummary?.summary || connectionMessage(status)
  const checkedAt = formatTime(status.lastCheckedAt)
  const runAndClose = (action?: () => void) => () => {
    setOpen(false)
    action?.()
  }
  const loadDiagnostics = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!canInspectLocal || !getLocalDiagnostics) return
    if (silent && diagInFlightRef.current) return
    const seq = ++diagSeqRef.current
    diagInFlightRef.current = true
    if (!silent) {
      setDiagLoading(true)
      setDiagError('')
    }
    try {
      const snapshot = await getLocalDiagnostics()
      if (seq !== diagSeqRef.current) return
      setDiag(snapshot)
      setDiagError('')
      if (snapshot.available && snapshot.logs.length > 0) {
        setActiveLogId(current => snapshot.logs.some(item => item.id === current) ? current : snapshot.logs[0].id)
      }
    } catch (cause) {
      if (seq !== diagSeqRef.current) return
      if (!silent) {
        setDiagError(cause instanceof Error ? cause.message : '读取本机进程与日志失败。')
      }
    } finally {
      if (seq === diagSeqRef.current) {
        diagInFlightRef.current = false
        if (!silent) setDiagLoading(false)
      }
    }
  }, [canInspectLocal, getLocalDiagnostics])

  useEffect(() => {
    return () => {
      diagSeqRef.current += 1
      diagInFlightRef.current = false
    }
  }, [])

  useEffect(() => {
    diagSeqRef.current += 1
    diagInFlightRef.current = false
    setDiag(null)
    setDiagError('')
    setDiagLoading(false)
    setActiveLogId('')
  }, [canInspectLocal, origin])

  useEffect(() => {
    if (!canInspectLocal) return
    if (status.phase !== 'restarting' && status.phase !== 'error') return
    void loadDiagnostics({ silent: true })
  }, [canInspectLocal, origin, status.phase, status.reconnectAttempt, loadDiagnostics])

  useEffect(() => {
    if (!canInspectLocal || !open) return
    if (status.phase !== 'restarting' && status.phase !== 'error') return
    void loadDiagnostics({ silent: true })
  }, [canInspectLocal, open, status.phase, loadDiagnostics])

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
  const runGatewayAction = async (action: 'start' | 'restart') => {
    if (!canControlGateway || !bridge?.gatewayAction || gatewayBusy) return
    setGatewayBusy(true)
    setGatewayError('')
    try {
      const result = await bridge.gatewayAction(action)
      if (!result.ok) {
        setGatewayError(result.error || (action === 'restart' ? '重启 Gateway 失败。' : '启动 Gateway 失败。'))
        return
      }
      setGatewayConfirm(null)
      onReconnect?.()
    } catch (cause) {
      setGatewayError(cause instanceof Error ? cause.message : (action === 'restart' ? '重启 Gateway 失败。' : '启动 Gateway 失败。'))
    } finally {
      setGatewayBusy(false)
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
    <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (!next) { setGatewayConfirm(null); setGatewayError('') } }}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="hs-trigger"
          aria-label={label}
          title={localSummary ? `${label} · ${localSummary.text}` : label}
        >
          <span className={`hs-dot is-${status.phase}`} aria-hidden="true" />
          <span className="hs-trigger-copy">
            <span className="hs-trigger-label">{label}</span>
          </span>
          <ChevronsUpDown className="hs-trigger-chevron" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className={'hs-popover' + (diagOpen && canInspectLocal ? ' is-expanded' : '')} side="top" align="start" sideOffset={8} collisionPadding={12} aria-label="工作台连接状态">
          <div className="hs-pop-head">
            <span className={`hs-dot is-${status.phase}`} aria-hidden="true" />
            <div className="hs-pop-title">
              <strong>{label}</strong>
              {summary !== label + '。' && summary !== label && <p>{summary}</p>}
            </div>
          </div>

          <ConnectionAction key={status.recovery || status.phase} status={status}
            onOpenAuth={onOpenAuth && runAndClose(onOpenAuth)} onReconnect={onReconnect && runAndClose(onReconnect)} />
          <details className="hs-settings">
            <summary>连接设置</summary>
          <div className="hs-layer-list" role="status" aria-label="组件状态">
            <div className="hs-layer-row">
              <span className="hs-layer-name">
                <span className={`hs-dot is-${components.hermes.tone}`} aria-hidden="true" />
                <span>Hermes</span>
                {canControlGateway && (
                  <button
                    type="button"
                    className="hs-gw-inline-btn"
                    disabled={gatewayActionDisabled}
                    onClick={() => { setGatewayError(''); setGatewayConfirm(current => current ? null : gatewayActionKind) }}
                  >
                    {gatewayBusy ? (gatewayActionKind === 'restart' ? '重启中…' : '启动中…') : gatewayActionLabel}
                  </button>
                )}
              </span>
              <span className="hs-layer-value">{components.hermes.text}</span>
            </div>
            {gatewayConfirm && (
              <div className="hs-gw-confirm" role="alertdialog" aria-label={gatewayConfirm === 'restart' ? '确认重启 Gateway' : '确认启动 Gateway'}>
                <span>{gatewayConfirm === 'restart' ? '确认重启 Gateway？连接会短暂断开。' : '确认启动本机 Gateway？'}</span>
                <div className="hs-gw-confirm-actions">
                  <button type="button" className="hs-gw-confirm-ok" disabled={gatewayBusy} onClick={() => void runGatewayAction(gatewayConfirm)}>
                    {gatewayBusy ? '处理中…' : gatewayConfirm === 'restart' ? '确认重启' : '确认启动'}
                  </button>
                  <button type="button" className="hs-gw-confirm-cancel" disabled={gatewayBusy} onClick={() => setGatewayConfirm(null)}>
                    取消
                  </button>
                </div>
              </div>
            )}
            {gatewayError && <p className="hs-pop-error" role="alert">{gatewayError}</p>}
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
              <code>{origin || '当前工作台'}</code>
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
                    <dd><code>{diag.pid ?? '未读取到'}{diag.pidAlive === false ? '（已退出）' : diag.pidAlive === true ? '（运行中）' : ''}</code></dd>
                    <dt>监听 {diag.port} PID</dt>
                    <dd><code>{diag.listenerPid ?? (diag.portChecked === false ? '未检测（当前系统）' : '未监听')}</code></dd>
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
                title={canInspectLocal ? '查看这台电脑的连接详情' : localDisabledReason}
                aria-expanded={canInspectLocal ? diagOpen : undefined}
                onClick={toggleDiagnostics}
              >
                <TerminalSquare aria-hidden="true" />
                诊断信息
              </button>
              <button
                type="button"
                className="hs-action-btn"
                disabled={!canOpenLogs}
                title={canOpenLogs ? '查看本机日志文件' : localDisabledReason}
                onClick={() => void openLogs()}
              >
                <FolderOpen aria-hidden="true" />
                打开日志目录
              </button>
            </div>
            {!canInspectLocal && (
              <p className="hs-local-only-hint">{localDisabledReason}</p>
            )}
            {onReconnect && (status.phase === 'connected' || status.phase === 'auth_required' || needsConnectionHelp(status)) && (
              <button type="button" className="hs-action-btn" onClick={runAndClose(onReconnect)}>
                <RefreshCw aria-hidden="true" />
                立即重连
              </button>
            )}
            {onSwitchBackend && (
              <button type="button" className="hs-action-btn" onClick={runAndClose(onSwitchBackend)}>
                <ArrowLeftRight aria-hidden="true" />
                切换工作台
              </button>
            )}
          </div>
          </details>
          {showLogout && (
              <button type="button" className="hs-action-btn is-danger" onClick={runAndClose(onLogout)}>
                <LogOut aria-hidden="true" />
                退出登录
              </button>
            )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

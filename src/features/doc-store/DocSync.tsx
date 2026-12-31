import { Settings } from 'lucide-react'
import { HoverCard } from 'radix-ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { relativePath } from '../file-links/file-links'
import { describeRecord } from './DocLinks'
import { DocSettingsDialog } from './DocSettingsDialog'
import {
  docJournal,
  docsStatus,
  fixStaleLinks,
  indexHistory,
  reconcileStatus,
  resolveDuplicate,
  resumeIndex,
  resumeVectorIndex,
  retryFailedIndex,
  retryFailedVectors,
  startVectorIndex,
  stopIndex,
  stopVectorIndex,
  triggerReconcile,
  vectorStatus,
  type DocsStatus,
  type DocTarget,
  type IndexChangeRecord,
  type IndexFailureRecord,
  type IndexRunRecord,
  type IndexStats,
  type IndexTaskStatus,
  type JournalRecord,
  type PendingItem,
  type ReconcileKind,
  type ReconcileTaskState,
  type VectorStats,
  type VectorTriggerResult,
} from './service'
import '../session-management/session-management.css'
import '../file-move/file-move.css'
import './doc-store.css'

/** 三类独立对账任务全部由客户端按各自频率触发，后端无定时任务循环。 */
export const INDEX_INTERVAL_MS = 60_000
export const DBASE_INTERVAL_MS = 10 * 60_000
export const TRASH_INTERVAL_MS = 5 * 60_000
/** 仅在某项对账返回 running 时轮询状态，一旦完成立即停止。 */
const STATUS_POLL_MS = 1_500
/** 首次进入项目时若上一项对账长时间未结束，兜底放行下一项避免一直卡住。 */
const INITIAL_FALLBACK_MS = 15_000
const SEEN_ACTIONS = new Set(['新增', '变更', '消失'])

const INDEX_STATUS_LABEL: Record<IndexTaskStatus, string> = {
  idle: '空闲',
  done: '已完成',
  started: '正在启动',
  running: '运行中',
  stopping: '正在停止',
  stopped: '已停止',
  interrupted: '上次中断',
  error: '出错',
}

const RUN_SOURCE_LABEL: Record<string, string> = {
  manual: '手动',
  event: '变动',
  page: '页面',
  timer: '定时',
  watch: '监听',
}

const RUN_OUTCOME_LABEL: Record<string, string> = {
  done: '完成',
  stopped: '已停止',
  error: '出错',
  interrupted: '中断',
}

const isActiveIndex = (state: Pick<ReconcileTaskState, 'running' | 'status'> | undefined) =>
  Boolean(state && (state.running || state.status === 'started' || state.status === 'running' || state.status === 'stopping'))

const toTaskState = (value: ReconcileTaskState): ReconcileTaskState => ({
  running: value.running,
  status: value.status,
  runs: value.runs,
  stage: value.stage,
  done: value.done,
  total: value.total,
  current: value.current,
  startedAt: value.startedAt,
  finishedAt: value.finishedAt,
  checkedAt: value.checkedAt,
  pending: value.pending,
  error: value.error,
  last: value.last,
  deduplicated: value.deduplicated,
  failures: value.failures,
})

export function formatIndexBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

const formatTime = (value: number) => new Date(value).toLocaleString('zh-CN', { hour12: false })
const formatDuration = (ms: number) => ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
const progressText = (state: ReconcileTaskState | undefined) =>
  state && typeof state.done === 'number' && typeof state.total === 'number' && state.total > 0
    ? `${state.done}/${state.total}`
    : ''
const SHOWN = (root: string, path: string) => {
  const base = root.replace(/\/+$/, '')
  return base && path.startsWith(`${base}/`) ? relativePath(`${base}/x`, path) : path
}
const resolveFullPath = (root: string, path: string) => {
  if (!path || path.startsWith('/')) return path
  const base = root.replace(/\/+$/, '')
  return base ? `${base}/${path.replace(/^\/+/, '')}` : path
}

/**
 * 打开项目期间由客户端分别按节奏触发三类幂等、单飞对账：
 * - index（文档/目录索引、补 _id、同名跟随）：每 60 秒
 * - dbase（.<stem>_dbase_config/ 重复检测、移走找回）：每 10 分钟
 * - trash（.trash 回收站索引）：每 5 分钟
 * 仅在页面可见时定时触发；任务运行期间短暂轮询状态，完成后立刻停。
 * 后端版本号增加时调用 `onFilesChanged` 通知目录树刷新。
 */
export function useDocWatch(target: DocTarget | undefined, onFilesChanged?: () => void) {
  const [pending, setPending] = useState(0)
  const [indexState, setIndexState] = useState<ReconcileTaskState | undefined>(undefined)
  const [stats, setStats] = useState<IndexStats | undefined>(undefined)
  const [vectorState, setVectorState] = useState<ReconcileTaskState | undefined>(undefined)
  const [vectorStats, setVectorStats] = useState<VectorStats | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const { projectId, owner } = target ?? {}
  const changed = useRef(onFilesChanged)
  changed.current = onFilesChanged
  const indexStoppedRef = useRef(false)
  const indexActiveRef = useRef(false)
  const vectorActiveRef = useRef(false)
  const startPollRef = useRef<(() => void) | null>(null)
  const stopPollRef = useRef<(() => void) | null>(null)
  const scopeKeyRef = useRef('')

  const applyIndexState = useCallback((next: ReconcileTaskState | undefined) => {
    setIndexState(next)
    indexStoppedRef.current = next?.status === 'stopped'
    indexActiveRef.current = isActiveIndex(next)
    if (indexActiveRef.current) {
      startPollRef.current?.()
    } else if (!vectorActiveRef.current) {
      stopPollRef.current?.()
    }
  }, [])

  const applyVectorState = useCallback((next: ReconcileTaskState | undefined, nextStats?: VectorStats) => {
    setVectorState(next)
    if (nextStats) setVectorStats(nextStats)
    vectorActiveRef.current = isActiveIndex(next)
    if (vectorActiveRef.current) {
      startPollRef.current?.()
    } else if (!indexActiveRef.current) {
      stopPollRef.current?.()
    }
  }, [])

  useEffect(() => {
    const scopeKey = projectId && owner ? `${owner}\0${projectId}` : ''
    if (scopeKey !== scopeKeyRef.current) {
      scopeKeyRef.current = scopeKey
      indexStoppedRef.current = false
      indexActiveRef.current = false
      vectorActiveRef.current = false
      setPending(0)
      setIndexState(undefined)
      setStats(undefined)
      setVectorState(undefined)
      setVectorStats(undefined)
    }
    if (!projectId || !owner) { startPollRef.current = null; stopPollRef.current = null; return }
    const controller = new AbortController()
    const scopeTarget: DocTarget = { projectId, owner }
    let seenRevision = 0
    let pollTimer: number | undefined
    let fallbackTimer: number | undefined
    let waitingInitial = false
    const initialQueue: ReconcileKind[] = ['index', 'trash', 'dbase']
    const bootAt = Date.now()
    const lastRun: Record<ReconcileKind, number> = { index: bootAt, dbase: bootAt, trash: bootAt }

    const applySnapshot = (nextPending: number | undefined, nextRevision: number | undefined) => {
      if (typeof nextPending === 'number') setPending(nextPending)
      if (typeof nextRevision === 'number' && nextRevision > seenRevision) {
        const hadSeen = seenRevision >= 0
        seenRevision = nextRevision
        if (hadSeen && nextRevision > 0) changed.current?.()
      }
    }

    const stopPolling = () => {
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer)
        pollTimer = undefined
      }
    }

    const clearInitialFallback = () => {
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer)
        fallbackTimer = undefined
      }
    }

    const advanceInitialQueue = () => {
      if (controller.signal.aborted || waitingInitial) return
      const next = initialQueue.shift()
      if (!next) return
      if (document.visibilityState === 'hidden') {
        // 页面已隐藏：暂不推进队列，等待切回前台再继续错峰执行。
        initialQueue.unshift(next)
        return
      }
      void fire(next, true)
    }

    const scheduleInitialFallback = () => {
      clearInitialFallback()
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = undefined
        if (controller.signal.aborted || !waitingInitial) return
        waitingInitial = false
        advanceInitialQueue()
      }, INITIAL_FALLBACK_MS)
    }

    const refreshStats = async () => {
      if (controller.signal.aborted) return
      try {
        const state = await reconcileStatus(scopeTarget, controller.signal)
        if (controller.signal.aborted) return
        applySnapshot(state.pending, state.revision)
        if (state.stats) setStats(state.stats)
        if (state.vector) {
          const normalizedVector = toTaskState(state.vector)
          vectorActiveRef.current = isActiveIndex(normalizedVector)
          setVectorState(normalizedVector)
        }
        if (state.vectorStats) setVectorStats(state.vectorStats)
      } catch {
        // 插件缺失或较旧时静默。
      }
    }

    const scheduleStatusPoll = () => {
      if (controller.signal.aborted || pollTimer !== undefined) return
      pollTimer = window.setTimeout(async () => {
        pollTimer = undefined
        if (controller.signal.aborted) return
        try {
          const state = await reconcileStatus(scopeTarget, controller.signal)
          if (controller.signal.aborted) return
          applySnapshot(state.pending, state.revision)
          if (state.stats) setStats(state.stats)
          const nextIndex = state.tasks?.index
          if (nextIndex) {
            const normalized = toTaskState(nextIndex)
            indexStoppedRef.current = normalized.status === 'stopped'
            indexActiveRef.current = isActiveIndex(normalized)
            setIndexState(normalized)
          } else if (!state.running) {
            indexActiveRef.current = false
            setIndexState(prev => {
              if (!prev || !isActiveIndex(prev)) return prev
              const nextStatus: IndexTaskStatus = prev.status === 'stopping' ? 'stopped' : 'idle'
              indexStoppedRef.current = nextStatus === 'stopped'
              return { ...prev, running: false, status: nextStatus, stage: null, done: null, total: null, current: null }
            })
          }
          const nextVector = state.vector
          if (nextVector) {
            const normalizedVector = toTaskState(nextVector)
            vectorActiveRef.current = isActiveIndex(normalizedVector)
            setVectorState(normalizedVector)
          }
          if (state.vectorStats) setVectorStats(state.vectorStats)
          const indexStillRunning = Boolean(state.running || isActiveIndex(nextIndex))
          if (indexStillRunning || isActiveIndex(nextVector)) {
            scheduleStatusPoll()
          }
          if (!indexStillRunning && waitingInitial) {
            clearInitialFallback()
            waitingInitial = false
            advanceInitialQueue()
          }
        } catch {
          // 忽略临时错误；下次客户端定时触发时会再核对。
        }
      }, STATUS_POLL_MS)
    }

    startPollRef.current = scheduleStatusPoll
    stopPollRef.current = stopPolling

    const fire = async (kind: ReconcileKind, fromInitialQueue = false) => {
      if (controller.signal.aborted) return
      try {
        const state = await triggerReconcile(scopeTarget, kind, controller.signal)
        if (controller.signal.aborted) return
        applySnapshot(state.pending, state.revision)
        let active = state.running
        if (kind === 'index') {
          const normalized = toTaskState(state)
          indexStoppedRef.current = normalized.status === 'stopped'
          indexActiveRef.current = isActiveIndex(normalized)
          setIndexState(normalized)
          active = indexActiveRef.current
        }
        if (active) {
          if (fromInitialQueue) {
            waitingInitial = true
            scheduleInitialFallback()
          }
          scheduleStatusPoll()
        } else if (fromInitialQueue) {
          if (kind === 'index') void refreshStats()
          advanceInitialQueue()
        } else if (kind === 'index') {
          void refreshStats()
        }
      } catch {
        // 插件缺失或较旧时静默，停止启动级联，后续由定时周期再试。
        if (fromInitialQueue) {
          clearInitialFallback()
          waitingInitial = false
          initialQueue.length = 0
        }
      }
    }

    const runDue = (kind: ReconcileKind, intervalMs: number, force = false) => {
      if (!force && document.visibilityState === 'hidden') return
      if (kind === 'index' && indexStoppedRef.current) return
      const now = Date.now()
      if (!force && now - lastRun[kind] < intervalMs) return
      lastRun[kind] = now
      void fire(kind)
    }

    // 首次进入项目时错峰顺序执行（index → trash → dbase），避免并发全树遍历争抢 GIL。
    const first = initialQueue.shift()
    if (first) void fire(first, true)

    const indexTimer = window.setInterval(() => runDue('index', INDEX_INTERVAL_MS), INDEX_INTERVAL_MS)
    const dbaseTimer = window.setInterval(() => runDue('dbase', DBASE_INTERVAL_MS), DBASE_INTERVAL_MS)
    const trashTimer = window.setInterval(() => runDue('trash', TRASH_INTERVAL_MS), TRASH_INTERVAL_MS)
    const onWake = () => {
      if (document.visibilityState !== 'visible') return
      if (!waitingInitial && initialQueue.length > 0) advanceInitialQueue()
      runDue('index', INDEX_INTERVAL_MS)
      runDue('dbase', DBASE_INTERVAL_MS)
      runDue('trash', TRASH_INTERVAL_MS)
    }
    document.addEventListener('visibilitychange', onWake)
    return () => {
      controller.abort()
      startPollRef.current = null
      stopPollRef.current = null
      stopPolling()
      clearInitialFallback()
      window.clearInterval(indexTimer)
      window.clearInterval(dbaseTimer)
      window.clearInterval(trashTimer)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [projectId, owner, version])

  return {
    pending,
    indexState,
    stats,
    vectorState,
    vectorStats,
    applyIndexState,
    applyVectorState,
    recheck: useCallback(() => setVersion(value => value + 1), []),
  }
}

function VectorIndexSection({
  target,
  vectorState,
  vectorStats,
  onVectorState,
  onOpenSettings,
  compact = false,
}: {
  target: DocTarget
  vectorState?: ReconcileTaskState
  vectorStats?: VectorStats
  onVectorState?: (next: ReconcileTaskState, stats?: VectorStats) => void
  onOpenSettings?: () => void
  compact?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [localState, setLocalState] = useState<ReconcileTaskState | undefined>(undefined)
  const [localStats, setLocalStats] = useState<VectorStats | undefined>(undefined)

  const effectiveState = vectorState ?? localState
  const effectiveStats = vectorStats ?? localStats
  const vStatus: IndexTaskStatus = effectiveState?.status ?? 'idle'
  const vActive = isActiveIndex(effectiveState)
  const counts = progressText(effectiveState)
  const pct = effectiveState && typeof effectiveState.done === 'number' && typeof effectiveState.total === 'number' && effectiveState.total > 0
    ? Math.max(2, Math.min(100, Math.round((effectiveState.done / effectiveState.total) * 100)))
    : undefined
  const unavailable = effectiveStats?.available === false
  const failedChunks = effectiveStats?.failedChunks ?? 0

  const badgeLabel = unavailable
    ? '未配置'
    : (vStatus === 'idle' && effectiveStats && !effectiveStats.exists)
      ? '未建立'
      : INDEX_STATUS_LABEL[vStatus]

  const runVectorAction = async (call: () => Promise<VectorTriggerResult>) => {
    setBusy(true)
    setActionError('')
    try {
      const reply = await call()
      const next = toTaskState(reply)
      if (onVectorState) {
        onVectorState(next, reply.stats)
      } else {
        setLocalState(next)
        if (reply.stats) setLocalStats(reply.stats)
      }
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '操作未完成。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className={compact ? 'doc-index-vector' : 'doc-sync-item'}
      aria-label="语义索引"
    >
      <div className={compact ? 'doc-index-vector-head' : 'doc-sync-status-row'}>
        <span className="doc-index-title-group">
          <strong>语义索引</strong>
          {onOpenSettings && (
            <button
              type="button"
              className="doc-index-gear"
              aria-label="语义索引设置"
              title="语义索引设置"
              onClick={onOpenSettings}
            >
              <Settings size={13} />
            </button>
          )}
        </span>
        <span className="doc-sync-badge" data-status={unavailable ? 'idle' : vStatus}>{badgeLabel}</span>
      </div>

      {(vActive || (vStatus === 'stopped' && counts)) && (
        <div className="doc-sync-progress">
          <div className="doc-sync-progress-meta">
            <span>{effectiveState?.stage || (vStatus === 'stopped' ? '已暂停' : '构建向量')}</span>
            <span>{counts || '准备中…'}</span>
          </div>
          <div className="doc-sync-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className={`doc-sync-progress-fill${pct === undefined ? ' is-indeterminate' : ''}`} style={pct !== undefined ? { width: `${pct}%` } : undefined} />
          </div>
          {effectiveState?.current && <span className="doc-sync-current" title={effectiveState.current}>{effectiveState.current}</span>}
        </div>
      )}

      {effectiveStats && (
        <dl className="doc-index-metrics">
          <dt>分片数量</dt>
          <dd>
            {typeof effectiveStats.chunks === 'number'
              ? `${effectiveStats.chunks.toLocaleString('zh-CN')} 片`
              : '—'}
            {typeof effectiveStats.doneFiles === 'number' && typeof effectiveStats.totalFiles === 'number' && effectiveStats.totalFiles > 0 && (
              <small>已索引 {effectiveStats.doneFiles}/{effectiveStats.totalFiles} 文件</small>
            )}
          </dd>
          <dt>向量库</dt>
          <dd>{typeof effectiveStats.vectorsBytes === 'number' ? formatIndexBytes(effectiveStats.vectorsBytes) : '—'}</dd>
          {failedChunks > 0 && <>
            <dt>失败分片</dt>
            <dd><strong>{failedChunks.toLocaleString('zh-CN')} 个</strong></dd>
          </>}
        </dl>
      )}

      {unavailable && (
        <p className="doc-index-vector-note">{effectiveStats?.reason || '当前环境未配置语义检索运行时'}</p>
      )}
      {(effectiveState?.error || actionError) && (
        <p className="sm-error doc-index-error" role="alert">{actionError || effectiveState?.error}</p>
      )}

      <div className={compact ? 'doc-index-vector-actions' : 'doc-sync-actions'}>
        {vActive && (
          <button type="button" className="ghost-action" disabled={busy || vStatus === 'stopping'} onClick={() => void runVectorAction(() => stopVectorIndex(target))}>
            停止
          </button>
        )}
        {!vActive && (vStatus === 'stopped' || vStatus === 'interrupted' || vStatus === 'error') && (
          <button type="button" className="ghost-action" disabled={busy || unavailable} onClick={() => void runVectorAction(() => resumeVectorIndex(target))}>
            继续
          </button>
        )}
        {!vActive && vStatus !== 'stopped' && vStatus !== 'interrupted' && vStatus !== 'error' && (
          <button type="button" className="ghost-action" disabled={busy || unavailable} onClick={() => void runVectorAction(() => startVectorIndex(target))}>
            开始
          </button>
        )}
        {!vActive && failedChunks > 0 && (
          <button type="button" className="ghost-action" disabled={busy || unavailable} onClick={() => void runVectorAction(() => retryFailedVectors(target))}>
            重试失败
          </button>
        )}
      </div>
    </section>
  )
}

type Props = {
  target: DocTarget
  roots: string[]
  onChanged?: () => void
  openRequest?: number
  onOpenFile?: (path: string) => void
}

export type DocIndexStatusBarProps = {
  target: DocTarget
  pending: number
  indexState: ReconcileTaskState | undefined
  stats?: IndexStats
  vectorState?: ReconcileTaskState
  vectorStats?: VectorStats
  onIndexState: (next: ReconcileTaskState) => void
  onVectorState?: (next: ReconcileTaskState, stats?: VectorStats) => void
  onOpenDetails: () => void
  onActionError?: () => void
}

/** 贴在左下角状态栏或目录树底栏上方的单行静默索引指示器；鼠标悬停/聚焦时展开容量、数量、进度与操作浮窗。 */
export function DocIndexStatusBar({
  target,
  pending,
  indexState,
  stats,
  vectorState,
  vectorStats,
  onIndexState,
  onVectorState,
  onOpenDetails,
  onActionError,
}: DocIndexStatusBarProps) {
  const [busy, setBusy] = useState(false)
  const [hoverOpen, setHoverOpen] = useState(false)
  const [settingsSection, setSettingsSection] = useState<'index' | 'vector' | null>(null)
  const indexStatus = indexState?.status
  const indexActive = isActiveIndex(indexState)
  const indexStopped = indexStatus === 'stopped'
  const indexInterrupted = indexStatus === 'interrupted'
  const indexErrored = indexStatus === 'error'
  const indexCounts = progressText(indexState)

  const vectorStatusVal = vectorState?.status
  const vectorActive = isActiveIndex(vectorState)
  const vectorStopped = vectorStatusVal === 'stopped'
  const vectorInterrupted = vectorStatusVal === 'interrupted'
  const vectorErrored = vectorStatusVal === 'error'
  const vectorCounts = progressText(vectorState)

  const anyActive = indexActive || vectorActive
  const tone = (indexInterrupted || indexErrored || vectorInterrupted || vectorErrored)
    ? 'bad'
    : (anyActive || indexStopped || vectorStopped || pending > 0)
      ? 'warn'
      : 'ok'
  const dotClass = `doc-index-dot is-${tone}${anyActive && tone === 'warn' ? ' is-active' : ''}`

  const label = indexStatus === 'stopping'
    ? '停止索引中…'
    : indexActive
      ? `索引${indexState?.stage || '核对中'}${indexCounts ? ` ${indexCounts}` : ''}`
      : vectorStatusVal === 'stopping'
        ? '停止语义索引中…'
        : vectorActive
          ? `语义检索建立中${vectorCounts ? ` ${vectorCounts}` : ''}`
          : indexStopped
            ? '索引已停止'
            : vectorStopped
              ? '语义索引已停止'
              : (indexInterrupted || vectorInterrupted)
                ? '索引中断'
                : (indexErrored || vectorErrored)
                  ? '索引出错'
                  : pending > 0
                    ? `待处理 ${pending} 项`
                    : '索引就绪'

  const meta = !anyActive && stats?.exists
    ? formatIndexBytes(stats.totalBytes ?? stats.indexBytes)
    : undefined

  const sizeParts = stats?.exists
    ? [
        typeof stats.indexBytes === 'number' ? `索引库 ${formatIndexBytes(stats.indexBytes)}` : '',
        typeof stats.logsBytes === 'number' && stats.logsBytes > 0 ? `日志库 ${formatIndexBytes(stats.logsBytes)}` : '',
        typeof stats.vectorsBytes === 'number' && stats.vectorsBytes > 0 ? `向量库 ${formatIndexBytes(stats.vectorsBytes)}` : '',
      ].filter(Boolean)
    : []

  const runAction = async (call: () => Promise<ReconcileTaskState>) => {
    setBusy(true)
    try {
      onIndexState(toTaskState(await call()))
    } catch {
      onActionError?.()
      onOpenDetails()
    } finally {
      setBusy(false)
    }
  }

  const pct = indexState && typeof indexState.done === 'number' && typeof indexState.total === 'number' && indexState.total > 0
    ? Math.max(2, Math.min(100, Math.round((indexState.done / indexState.total) * 100)))
    : undefined

  return (
    <>
      <HoverCard.Root open={hoverOpen} onOpenChange={setHoverOpen} openDelay={120} closeDelay={160}>
        <HoverCard.Trigger asChild>
          <button
            type="button"
            className={`doc-index-row is-${tone}`}
            aria-label={`文件索引状态：${label}`}
            onClick={onOpenDetails}
          >
            <span className={dotClass} aria-hidden="true" />
            <span className="doc-index-label">{label}</span>
            {meta && <span className="doc-index-meta">{meta}</span>}
          </button>
        </HoverCard.Trigger>
        <HoverCard.Portal>
          <HoverCard.Content className="doc-index-card" side="top" align="start" sideOffset={8} collisionPadding={12} aria-label="文件索引详情">
            <div className="doc-index-card-head">
              <span className={dotClass} aria-hidden="true" />
              <span className="doc-index-title-group">
                <strong>{label}</strong>
                <button
                  type="button"
                  className="doc-index-gear"
                  aria-label="文件索引设置"
                  title="文件索引设置"
                  onClick={() => { setHoverOpen(false); setSettingsSection('index') }}
                >
                  <Settings size={13} />
                </button>
              </span>
              {pending > 0 && label !== `待处理 ${pending} 项` && <span className="doc-index-pill">待处理 {pending}</span>}
            </div>

            {(indexActive || (indexStopped && indexCounts)) && (
              <div className="doc-sync-progress">
                <div className="doc-sync-progress-meta">
                  <span>{indexState?.stage || (indexStopped ? '已暂停' : '核对文件')}</span>
                  <span>{indexCounts || '准备中…'}</span>
                </div>
                <div className="doc-sync-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div className={`doc-sync-progress-fill${pct === undefined ? ' is-indeterminate' : ''}`} style={pct !== undefined ? { width: `${pct}%` } : undefined} />
                </div>
                {indexState?.current && <span className="doc-sync-current" title={indexState.current}>{indexState.current}</span>}
              </div>
            )}

            <dl className="doc-index-metrics">
              <dt>索引容量</dt>
              <dd>
                {stats?.exists
                  ? <>
                      <strong>{formatIndexBytes(stats.totalBytes ?? stats.indexBytes)}</strong>
                      {sizeParts.length > 0 && (
                        <small className="doc-index-size-parts">
                          {sizeParts.map(part => <span key={part} className="doc-index-nowrap">{part}</span>)}
                        </small>
                      )}
                    </>
                  : '尚未建立'}
              </dd>
              <dt>文件数量</dt>
              <dd>
                {stats?.exists && typeof stats.files === 'number'
                  ? `${stats.files.toLocaleString('zh-CN')} 个${typeof stats.nodes === 'number' ? `（${stats.nodes.toLocaleString('zh-CN')} 篇文档）` : ''}`
                  : '—'}
              </dd>
              <dt>全文可搜</dt>
              <dd>
                {stats?.exists && typeof stats.searchable === 'number'
                  ? `${stats.searchable.toLocaleString('zh-CN')} 个`
                  : '—'}
              </dd>
              <dt>引用关系</dt>
              <dd>{stats?.exists && typeof stats.refs === 'number' ? `${stats.refs.toLocaleString('zh-CN')} 条` : '—'}</dd>
              <dt>分片目录</dt>
              <dd>{stats?.exists && typeof stats.shards === 'number' ? `${stats.shards.toLocaleString('zh-CN')} 个` : '—'}</dd>
              <dt>上次核对</dt>
              <dd>{indexState?.checkedAt ? formatTime(indexState.checkedAt) : '尚未完成'}</dd>
              {Boolean(indexState?.failures && (indexState.failures.ignored > 0 || indexState.failures.total > 0)) && <>
                <dt>失败文件</dt>
                <dd>
                  <strong>{indexState!.failures!.ignored > 0 ? `已忽略 ${indexState!.failures!.ignored} 个` : `重试中 ${indexState!.failures!.total} 个`}</strong>
                </dd>
              </>}
            </dl>

            {indexState?.error && <p className="sm-error doc-index-error" role="alert">{indexState.error}</p>}

            {(vectorState || vectorStats) && (
              <VectorIndexSection
                target={target}
                vectorState={vectorState}
                vectorStats={vectorStats}
                onVectorState={onVectorState}
                onOpenSettings={() => { setHoverOpen(false); setSettingsSection('vector') }}
                compact
              />
            )}

            <div className="doc-index-card-actions">
              {indexActive && (
                <button type="button" className="ghost-action" disabled={busy || indexStatus === 'stopping'} onClick={() => void runAction(() => stopIndex(target))}>
                  停止核对
                </button>
              )}
              {(indexStopped || indexInterrupted || indexErrored) && (
                <button type="button" className="ghost-action" disabled={busy} onClick={() => void runAction(() => resumeIndex(target))}>
                  继续
                </button>
              )}
              {!indexActive && !indexStopped && !indexInterrupted && !indexErrored && (
                <button type="button" className="ghost-action" disabled={busy} onClick={() => void runAction(() => triggerReconcile(target, 'index'))}>
                  立即核对
                </button>
              )}
              {Boolean(indexState?.failures && (indexState.failures.ignored > 0 || indexState.failures.total > 0)) && (
                <button type="button" className="ghost-action" disabled={busy} onClick={() => void runAction(() => retryFailedIndex(target))}>
                  重试失败
                </button>
              )}
              <button type="button" className="ghost-action" onClick={() => { setHoverOpen(false); onOpenDetails() }}>
                详情与记录
              </button>
            </div>
          </HoverCard.Content>
        </HoverCard.Portal>
      </HoverCard.Root>
      {settingsSection && (
        <DocSettingsDialog
          target={target}
          section={settingsSection}
          onClose={() => setSettingsSection(null)}
        />
      )}
    </>
  )
}

/** 独立渲染入口：内联单行状态指示器 + 详情对话框（不再使用遮挡界面的固定悬浮条）。 */
export function DocSync({ target, roots, onChanged, openRequest, onOpenFile }: Props) {
  const { pending, indexState, stats, vectorState, vectorStats, applyIndexState, applyVectorState, recheck } = useDocWatch(target, onChanged)
  const [open, setOpen] = useState(false)
  const lastOpenRequest = useRef(0)

  useEffect(() => {
    if (openRequest && openRequest > lastOpenRequest.current) {
      lastOpenRequest.current = openRequest
      setOpen(true)
    }
  }, [openRequest])

  return <>
    <DocIndexStatusBar
      target={target}
      pending={pending}
      indexState={indexState}
      stats={stats}
      vectorState={vectorState}
      vectorStats={vectorStats}
      onIndexState={applyIndexState}
      onVectorState={applyVectorState}
      onOpenDetails={() => setOpen(true)}
    />
    {open && <DocSyncDialog
      target={target}
      root={roots[0] ?? ''}
      indexState={indexState}
      vectorState={vectorState}
      vectorStats={vectorStats}
      onIndexState={applyIndexState}
      onVectorState={applyVectorState}
      onOpenFile={onOpenFile}
      onClose={() => { setOpen(false); recheck() }}
      onChanged={() => { recheck(); onChanged?.() }}
    />}
  </>
}

export function DocSyncDialog({
  target,
  root,
  indexState,
  vectorState,
  vectorStats,
  onIndexState,
  onVectorState,
  onOpenFile,
  onClose,
  onChanged,
}: {
  target: DocTarget
  root: string
  indexState: ReconcileTaskState | undefined
  vectorState?: ReconcileTaskState
  vectorStats?: VectorStats
  onIndexState: (next: ReconcileTaskState) => void
  onVectorState?: (next: ReconcileTaskState, stats?: VectorStats) => void
  onOpenFile?: (path: string) => void
  onClose: () => void
  onChanged: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<DocsStatus>()
  const [fetchedVectorState, setFetchedVectorState] = useState<ReconcileTaskState | undefined>(undefined)
  const [fetchedVectorStats, setFetchedVectorStats] = useState<VectorStats | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [runs, setRuns] = useState<IndexRunRecord[]>([])
  const [changes, setChanges] = useState<IndexChangeRecord[]>([])
  const [indexFailures, setIndexFailures] = useState<IndexFailureRecord[]>([])
  const [legacyRecords, setLegacyRecords] = useState<JournalRecord[]>([])
  const [settingsSection, setSettingsSection] = useState<'index' | 'vector' | null>(null)
  const prevActiveRef = useRef(isActiveIndex(indexState))

  const handleVectorState = useCallback((next: ReconcileTaskState, nextStats?: VectorStats) => {
    setFetchedVectorState(next)
    if (nextStats) setFetchedVectorStats(nextStats)
    onVectorState?.(next, nextStats)
  }, [onVectorState])

  const loadVector = useCallback(async () => {
    try {
      const next = await vectorStatus(target)
      if (next?.task && typeof next.task.status === 'string') {
        handleVectorState(toTaskState(next.task), next.stats)
      } else if (next?.stats && typeof next.stats.available === 'boolean') {
        setFetchedVectorStats(next.stats)
      }
    } catch {
      // 插件较旧或未启用向量接口时静默。
    }
  }, [target, handleVectorState])

  const loadHistory = useCallback(async () => {
    try {
      const history = await indexHistory(target, 30)
      setRuns(Array.isArray(history?.runs) ? history.runs : [])
      setChanges(Array.isArray(history?.changes) ? history.changes : [])
      setIndexFailures(Array.isArray(history?.index_failures) ? history.index_failures : [])
      setLegacyRecords([])
    } catch (cause) {
      const err = cause as { status?: number; routeMissing?: boolean } | null
      if (err?.routeMissing || err?.status === 404 || err?.status === 405) {
        setRuns([])
        setChanges([])
        setLegacyRecords((await docJournal(target, 10).catch(() => [])).slice().reverse())
      }
    }
  }, [target])

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const [nextStatus] = await Promise.all([docsStatus(target), loadHistory(), loadVector()])
      setStatus(nextStatus)
      if (nextStatus.index) onIndexState(toTaskState(nextStatus.index))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '没有取得整理结果。')
    } finally {
      setBusy(false)
    }
  }, [target, loadHistory, loadVector, onIndexState])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])

  // 后台索引从运行中变为结束时，刷新一次状态与历史记录。
  useEffect(() => {
    const nowActive = isActiveIndex(indexState)
    if (prevActiveRef.current && !nowActive) {
      void docsStatus(target).then(next => { setStatus(next); setError('') }).catch(() => {})
      void loadHistory()
    }
    prevActiveRef.current = nowActive
  }, [indexState, target, loadHistory])

  const act = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(''); setNotice('')
    try {
      await action()
      setNotice(done)
      onChanged()
      const nextStatus = await docsStatus(target)
      setStatus(nextStatus)
      if (nextStatus.index) onIndexState(toTaskState(nextStatus.index))
      await loadHistory()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作未完成。')
    } finally {
      setBusy(false)
    }
  }

  const runIndexAction = async (action: () => Promise<ReconcileTaskState>, done: string, refreshAfter = false) => {
    setBusy(true); setError(''); setNotice('')
    try {
      const next = toTaskState(await action())
      onIndexState(next)
      if (done) setNotice(done)
      if (refreshAfter) {
        const [nextStatus] = await Promise.all([docsStatus(target), loadHistory()])
        setStatus(nextStatus)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作未完成。')
    } finally {
      setBusy(false)
    }
  }

  const handleRecheck = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      const triggered = await triggerReconcile(target, 'index').catch(() => null)
      if (triggered) onIndexState(toTaskState(triggered))
      const [nextStatus] = await Promise.all([docsStatus(target), loadHistory()])
      setStatus(nextStatus)
      if (!triggered && nextStatus.index) onIndexState(toTaskState(nextStatus.index))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '没有取得整理结果。')
    } finally {
      setBusy(false)
    }
  }

  const shown = (path: string) => SHOWN(root, path)
  const stale = status?.links?.过期 ?? 0
  const effectiveIndex = indexState ?? status?.index
  const effectiveVectorState = vectorState ?? fetchedVectorState
  const effectiveVectorStats = vectorStats ?? fetchedVectorStats
  const taskStatus: IndexTaskStatus = effectiveIndex?.status ?? 'idle'
  const taskActive = isActiveIndex(effectiveIndex)
  const hasDeterminateProgress = Boolean(effectiveIndex && typeof effectiveIndex.done === 'number' && typeof effectiveIndex.total === 'number' && effectiveIndex.total > 0)
  const pct = hasDeterminateProgress ? Math.max(0, Math.min(100, Math.round((effectiveIndex!.done! / effectiveIndex!.total!) * 100))) : 0
  const autoChanges = changes.filter(item => !SEEN_ACTIONS.has(item.action))
  const fileChanges = changes.filter(item => SEEN_ACTIONS.has(item.action))
  const canOpenChange = (item: IndexChangeRecord) => Boolean(onOpenFile && item.path && !item.path.endsWith('/') && item.action !== '消失')

  return <>
    <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label="文档整理" onCancel={event => { event.preventDefault(); if (!busy && !settingsSection) onClose() }}>
      <div>
        <header><h2>文档整理</h2></header>
        <section className="doc-sync-item" aria-label="后台文件索引">
          <div className="doc-sync-status-row">
            <span className="doc-index-title-group">
              <strong>后台文件索引</strong>
              <button
                type="button"
                className="doc-index-gear"
                aria-label="文件索引设置"
                title="文件索引设置"
                onClick={() => setSettingsSection('index')}
              >
                <Settings size={13} />
              </button>
            </span>
            <span className="doc-sync-badge" data-status={taskStatus}>{INDEX_STATUS_LABEL[taskStatus]}</span>
          </div>
        {taskActive && <div className="doc-sync-progress">
          <div className="doc-sync-progress-meta">
            <span>{effectiveIndex?.stage || '等待中'}</span>
            {hasDeterminateProgress && <span>{effectiveIndex!.done} / {effectiveIndex!.total}</span>}
          </div>
          <div className="doc-sync-progress-bar" role="progressbar"
            aria-valuemin={0} aria-valuemax={hasDeterminateProgress ? effectiveIndex!.total! : undefined}
            aria-valuenow={hasDeterminateProgress ? effectiveIndex!.done! : undefined}>
            <div className={`doc-sync-progress-fill${hasDeterminateProgress ? '' : ' is-indeterminate'}`}
              style={hasDeterminateProgress ? { width: `${pct}%` } : undefined} />
          </div>
          {effectiveIndex?.current && <code className="doc-sync-current" title={shown(effectiveIndex.current)}>{shown(effectiveIndex.current)}</code>}
        </div>}
        {effectiveIndex?.checkedAt ? <p className="fm-note">上次核对：{formatTime(effectiveIndex.checkedAt)}</p> : null}
        {effectiveIndex?.error && <p role="alert" className="sm-error">{effectiveIndex.error}</p>}
        <div className="doc-sync-actions">
          <button type="button" className="ghost-action" disabled={busy} onClick={() => void runIndexAction(() => triggerReconcile(target, 'index'), '已触发核对。', true)}>立即核对</button>
          {taskActive && <button type="button" className="ghost-action" disabled={busy || taskStatus === 'stopping'} onClick={() => void runIndexAction(() => stopIndex(target), '已请求停止后台索引。')}>停止</button>}
          {(taskStatus === 'stopped' || taskStatus === 'interrupted' || taskStatus === 'error') && <button type="button" className="ghost-action" disabled={busy} onClick={() => void runIndexAction(() => resumeIndex(target), '已继续后台索引。')}>继续</button>}
          {(indexFailures.length > 0 || Boolean(effectiveIndex?.failures && (effectiveIndex.failures.total > 0 || effectiveIndex.failures.ignored > 0))) && (
            <button type="button" className="ghost-action" disabled={busy} onClick={() => void runIndexAction(() => retryFailedIndex(target), '已重置失败次数并重新触发核对。', true)}>重试失败</button>
          )}
        </div>
        {indexFailures.length > 0 && (
          <details className="doc-sync-item" style={{ marginTop: 8 }}>
            <summary>失败记录（{indexFailures.length} 项，其中已忽略 {indexFailures.filter(item => item.ignored).length} 项）</summary>
            <ul className="doc-sync-runs">
              {indexFailures.map(item => (
                <li key={`${item.scope}:${item.path}`} className="doc-sync-run-row">
                  <span title={item.path}>{item.path}</span> · {item.scope} · 失败 {item.attempts} 次{item.ignored ? '（已忽略）' : ''} · {item.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      {(effectiveVectorState || effectiveVectorStats) && (
        <VectorIndexSection
          target={target}
          vectorState={effectiveVectorState}
          vectorStats={effectiveVectorStats}
          onVectorState={handleVectorState}
          onOpenSettings={() => setSettingsSection('vector')}
        />
      )}
      {!status && !error && <p role="status" className="fm-note">正在检查…</p>}
      {status && !status.pending?.length && !stale && <p className="fm-note">没有需要处理的事项。</p>}
      {status?.pending?.map((item, index) => <Item key={index} item={item} shown={shown} busy={busy}
        keepOriginal={id => act(() => resolveDuplicate(target, id), '已处理：新出现的文档重建了编号，并补齐了子文档文件夹。')}
        keep={(id, path) => act(() => resolveDuplicate(target, id, path), '已处理：其余文档重建了编号，并补齐了子文档文件夹。')} />)}
      {stale > 0 && <section className="doc-sync-item">
        <p><strong>{stale} 篇文档里有链接的路径已过期</strong>（目标文档被改名或移动过，链接里的编号仍能找到它）。</p>
        <p className="fm-note">更新只改链接的路径，保留标题和编号；改过的文档会在日志里留下记录。</p>
        <button type="button" className="ghost-action" disabled={busy} onClick={() => void act(() => fixStaleLinks(target), '已更新过期的链接路径。')}>更新这些链接</button>
      </section>}
      {(runs.length > 0 || changes.length > 0) && <details className="doc-sync-item" open>
        <summary>运行记录与自动改动（{runs.length} 次运行 / {autoChanges.length} 条自动改动）</summary>
        {runs.length > 0 && <ul className="doc-sync-runs">
          {runs.map(run => {
            const parts: string[] = []
            if (run.added) parts.push(`新增 ${run.added}`)
            if (run.modified) parts.push(`变更 ${run.modified}`)
            if (run.removed) parts.push(`消失 ${run.removed}`)
            if (run.automatic) parts.push(`自动 ${run.automatic}`)
            const summary = parts.length ? parts.join('、') : '无变化'
            const source = RUN_SOURCE_LABEL[run.source] ?? run.source
            const outcome = RUN_OUTCOME_LABEL[run.outcome] ?? run.outcome
            return <li key={run.id} className="doc-sync-run-row">
              {formatTime(run.started_at)} · {source} · {formatDuration(run.took_ms)} · {summary}{run.times > 1 ? ` ×${run.times}` : ''} · {outcome}
              {run.error && <p className="sm-error">{run.error}</p>}
            </li>
          })}
        </ul>}
        {autoChanges.length > 0 && <>
          <p className="fm-note">自动改动</p>
          <ul className="fm-list">
            {autoChanges.map(item => <li key={item.id}>
              {formatTime(item.at)} {item.action}：{canOpenChange(item)
                ? <button type="button" className="doc-link-open" onClick={() => { onOpenFile?.(resolveFullPath(root, item.path)); onClose() }}>{shown(item.path)}</button>
                : <code>{shown(item.path)}</code>}
              {item.note ? `（${shown(item.note)}）` : ''}
            </li>)}
          </ul>
        </>}
        {fileChanges.length > 0 && <>
          <p className="fm-note">文件变动</p>
          <ul className="fm-list">
            {fileChanges.map(item => <li key={item.id}>
              {formatTime(item.at)} {item.action}：{canOpenChange(item)
                ? <button type="button" className="doc-link-open" onClick={() => { onOpenFile?.(resolveFullPath(root, item.path)); onClose() }}>{shown(item.path)}</button>
                : <code>{shown(item.path)}</code>}
              {item.note ? `（${item.note}）` : ''}
            </li>)}
          </ul>
        </>}
        <p className="fm-note">只能查看；需要撤销请手动改回，或用版本管理恢复。</p>
      </details>}
      {runs.length === 0 && changes.length === 0 && legacyRecords.length > 0 && <details className="doc-sync-item">
        <summary>最近的自动改动（{legacyRecords.length}）</summary>
        <ul className="fm-list">{legacyRecords.map((record, index) => <li key={index}>{formatTime(record.时间)} {describeRecord(record, root)}</li>)}</ul>
        <p className="fm-note">只能查看；需要撤销请手动改回，或用版本管理恢复。</p>
      </details>}
      {notice && <p role="status" className="fm-note">{notice}</p>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="button" className="ghost-action" disabled={busy} onClick={() => void handleRecheck()}>重新检查</button>
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>关闭</button>
      </footer>
    </div>
  </dialog>
  {settingsSection && (
    <DocSettingsDialog
      target={target}
      section={settingsSection}
      onClose={() => setSettingsSection(null)}
      onSaved={() => onChanged()}
    />
  )}
  </>
}

function Item({ item, shown, busy, keepOriginal, keep }: { item: PendingItem; shown: (path: string) => string; busy: boolean; keepOriginal: (id: string) => void; keep: (id: string, path: string) => void }) {
  if (item.类型 === '重复编号') {
    return <section className="doc-sync-item">
      <p><strong>有 {item.路径.length} 篇文档用了同一个编号</strong>，通常是在 Finder 里复制出来的。</p>
      <ul className="fm-list">{item.路径.map(path => <li key={path}><code>{shown(path)}</code>{path === item.原件 && '（原件）'}
        {!item.原件 && <> <button type="button" className="ghost-action" disabled={busy} onClick={() => keep(item.id, path)}>保留这篇，其余重建编号</button></>}</li>)}</ul>
      {item.原件 && <button type="button" className="ghost-action" disabled={busy} onClick={() => keepOriginal(item.id)}>保留原件，其余重建编号并补齐子文档</button>}
      {!item.原件 && <p className="fm-note">分不出哪篇是原件，请选择要保留编号的那一篇。</p>}
    </section>
  }
  const mismatch = item.类型 === '名称不一致' ? item : undefined
  const paths = mismatch ? [mismatch.文档, mismatch.文件夹] : (item as Extract<PendingItem, { 路径: string[] }>).路径
  const text = mismatch ? `文档和它的同名文件夹对不上（${mismatch.原因}）`
    : item.类型 === '重复文件夹' ? '有多个文件夹声明属于同一篇文档'
      : '这个文件夹声明属于一篇找不到的文档'
  return <section className="doc-sync-item">
    <p><strong>{item.类型}：</strong>{text}。</p>
    <ul className="fm-list">{paths.map(path => <li key={path}><code>{shown(path)}</code></li>)}</ul>
    <p className="fm-note">请在文件树里把两边改成同名（或移走多余的一份），再点“重新检查”。程序不会替你猜。</p>
  </section>
}

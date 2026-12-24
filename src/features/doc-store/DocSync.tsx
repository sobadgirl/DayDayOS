import { useCallback, useEffect, useRef, useState } from 'react'
import { relativePath } from '../file-links/file-links'
import { describeRecord } from './DocLinks'
import {
  docJournal,
  docsStatus,
  fixStaleLinks,
  reconcileStatus,
  resolveDuplicate,
  triggerReconcile,
  type DocsStatus,
  type DocTarget,
  type JournalRecord,
  type PendingItem,
  type ReconcileKind,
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
  const [version, setVersion] = useState(0)
  const { projectId, owner } = target ?? {}
  const changed = useRef(onFilesChanged)
  changed.current = onFilesChanged
  useEffect(() => {
    if (!projectId || !owner) { setPending(0); return }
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

    const scheduleStatusPoll = () => {
      if (controller.signal.aborted || pollTimer !== undefined) return
      pollTimer = window.setTimeout(async () => {
        pollTimer = undefined
        if (controller.signal.aborted) return
        try {
          const state = await reconcileStatus(scopeTarget, controller.signal)
          if (controller.signal.aborted) return
          applySnapshot(state.pending, state.revision)
          if (state.running) {
            scheduleStatusPoll()
          } else if (waitingInitial) {
            clearInitialFallback()
            waitingInitial = false
            advanceInitialQueue()
          }
        } catch {
          // 忽略临时错误；下次客户端定时触发时会再核对。
        }
      }, STATUS_POLL_MS)
    }

    const fire = async (kind: ReconcileKind, fromInitialQueue = false) => {
      if (controller.signal.aborted) return
      try {
        const state = await triggerReconcile(scopeTarget, kind, controller.signal)
        if (controller.signal.aborted) return
        applySnapshot(state.pending, state.revision)
        if (state.running) {
          if (fromInitialQueue) {
            waitingInitial = true
            scheduleInitialFallback()
          }
          scheduleStatusPoll()
        } else if (fromInitialQueue) {
          advanceInitialQueue()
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
      stopPolling()
      clearInitialFallback()
      window.clearInterval(indexTimer)
      window.clearInterval(dbaseTimer)
      window.clearInterval(trashTimer)
      document.removeEventListener('visibilitychange', onWake)
      setPending(0)
    }
  }, [projectId, owner, version])
  return { pending, recheck: useCallback(() => setVersion(value => value + 1), []) }
}

const SHOWN = (root: string, path: string) => path.startsWith(`${root}/`) ? relativePath(`${root}/x`, path) : path

type Props = { target: DocTarget; roots: string[]; onChanged?: () => void }

/** 有事项要决定时在左下角提示，点开逐项处理。没有事项时不占位置。 */
export function DocSync({ target, roots, onChanged }: Props) {
  const { pending, recheck } = useDocWatch(target, onChanged)
  const [open, setOpen] = useState(false)
  if (!pending && !open) return null
  return <>
    {pending > 0 && !open && <div className="doc-sync-notice" role="status">
      <span>文档整理发现 {pending} 处需要你决定。</span>
      <button type="button" className="ghost-action" onClick={() => setOpen(true)}>查看</button>
    </div>}
    {open && <DocSyncDialog target={target} root={roots[0] ?? ''} onClose={() => { setOpen(false); recheck() }} onChanged={() => { recheck(); onChanged?.() }} />}
  </>
}

function DocSyncDialog({ target, root, onClose, onChanged }: { target: DocTarget; root: string; onClose: () => void; onChanged: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<DocsStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [records, setRecords] = useState<JournalRecord[]>([])

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setStatus(await docsStatus(target)); setError('')
      setRecords((await docJournal(target, 10).catch(() => [])).slice().reverse())
    } catch (cause) { setError(cause instanceof Error ? cause.message : '没有取得整理结果。') }
    finally { setBusy(false) }
  }, [target])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])

  const act = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(''); setNotice('')
    try { await action(); setNotice(done); onChanged(); setStatus(await docsStatus(target)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '操作未完成。') }
    finally { setBusy(false) }
  }
  const shown = (path: string) => SHOWN(root, path)
  const stale = status?.links?.过期 ?? 0

  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label="文档整理" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div>
      <header><h2>文档整理</h2></header>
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
      {records.length > 0 && <details className="doc-sync-item">
        <summary>最近的自动改动（{records.length}）</summary>
        <ul className="fm-list">{records.map((record, index) => <li key={index}>{new Date(record.时间).toLocaleString('zh-CN', { hour12: false })} {describeRecord(record, root)}</li>)}</ul>
        <p className="fm-note">只能查看；需要撤销请手动改回，或用版本管理恢复。</p>
      </details>}
      {notice && <p role="status" className="fm-note">{notice}</p>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        <button type="button" className="ghost-action" disabled={busy} onClick={() => void load()}>重新检查</button>
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>关闭</button>
      </footer>
    </div>
  </dialog>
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

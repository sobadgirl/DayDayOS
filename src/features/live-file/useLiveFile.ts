import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTabRetention } from '../file-tabs/tab-retention'
import { sessionDraftStore, type LiveFileDraftStore } from './draft-store'
import { LiveFileSync, type LiveFileIo, type LiveFileState } from './sync-engine'

/**
 * 实时编辑的数据来源。发现外部修改的方式可以替换或叠加：
 * - 网页：定时读当前文件（可见时 2 秒，后台 15 秒）、窗口切回时立即读；
 * - signal 变化时立即读（例如对话里 Agent 的工具执行完）；
 * - watch：以后接 Electron 系统文件监听，变化时回调。定时读继续作为兜底。
 */
export type LiveFileSource = {
  io: LiveFileIo & { close?: () => void }
  signal?: unknown
  watch?: (onChange: () => void) => () => void
  /** 为 false 时（如后台标签页）暂停定时轮询，重新激活时立即检查一次。 */
  active?: boolean
}

const VISIBLE_POLL_MS = 2000
const HIDDEN_POLL_MS = 15000
const noSubscription = () => () => undefined
const noState = () => null

/** 每个打开的文件一个同步引擎；卸载时先写完未保存内容再释放。 */
export function useLiveFile(
  key: string,
  initialText: string,
  source: LiveFileSource | undefined,
  options?: { localScope?: string; structured?: boolean; draftKey?: string; draftStore?: LiveFileDraftStore },
) {
  const initial = useRef(initialText)
  const sourceRef = useRef(source)
  sourceRef.current = source
  const localScope = useRef(options?.localScope).current
  const structured = Boolean(options?.structured)
  const draftKey = options?.draftKey
  const draftStore = options?.draftStore ?? (draftKey ? sessionDraftStore : undefined)
  const io = source?.io
  const [engine, setEngine] = useState<LiveFileSync | null>(null)

  useEffect(() => {
    if (!io) { setEngine(null); return }
    const next = new LiveFileSync(initial.current, io, { structured, draftKey, draftStore, localScope })
    setEngine(next)
    return () => {
      // 换源时下一轮 effect 会设置新引擎或 null。卸载时排入更新会额外保留整批正文。
      void next.dispose().then(() => {
        // 写过盘或载入过外部修改时，让只读预览重读一次。
        const last = next.getState()
        if (last.savedAt !== undefined || last.notice) io.close?.()
      })
    }
  }, [key, io, structured, draftKey, draftStore, localScope])

  // 定时读与窗口切回；后台隐藏标签暂停轮询以减少无谓请求，切回前台立即检查一次。
  const active = source?.active !== false
  const wasActive = useRef(active)
  useEffect(() => {
    if (!engine) return
    const becameActive = !wasActive.current && active
    wasActive.current = active
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      if (!active) return
      timer = setTimeout(tick, document.visibilityState === 'visible' ? VISIBLE_POLL_MS : HIDDEN_POLL_MS)
    }
    const tick = () => { void engine.check(); schedule() }
    const wake = () => {
      if (!active) return
      if (document.visibilityState !== 'visible') { schedule(); return }
      void engine.check()
      schedule()
    }
    // 页面被关闭、刷新或隐藏时先把未落盘修改同步暂存到 sessionStorage，再尽量触发写入（后台常驻标签同样生效）。
    const hide = () => {
      if (!engine.hasUnsavedText()) return
      engine.saveDraftNow()
      void engine.flush()
    }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!engine.hasUnsavedText()) return
      engine.saveDraftNow()
      void engine.flush()
      event.preventDefault()
      event.returnValue = ''
    }
    if (becameActive && document.visibilityState === 'visible') void engine.check()
    schedule()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    window.addEventListener('pagehide', hide)
    window.addEventListener('beforeunload', beforeUnload)
    const unwatch = active ? sourceRef.current?.watch?.(() => void engine.check()) : undefined
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('beforeunload', beforeUnload)
      unwatch?.()
    }
  }, [engine, active])

  // 外部信号（如 Agent 工具执行完）变化时立即读一次（仅活跃标签）。
  const signal = source?.signal
  const lastSignal = useRef(signal)
  useEffect(() => {
    if (!engine || !active || Object.is(lastSignal.current, signal)) return
    lastSignal.current = signal
    void engine.check()
  }, [engine, active, signal])

  const state: LiveFileState | null = useSyncExternalStore(engine?.subscribe ?? noSubscription, engine?.getState ?? noState)
  // 包括恢复中的草稿、保存防抖期、写后核对和冲突。嵌入编辑器也保护所属文件标签。
  useTabRetention(Boolean(engine?.needsRetention()))
  return { engine, state }
}

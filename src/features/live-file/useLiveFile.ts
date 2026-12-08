import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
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
}

const VISIBLE_POLL_MS = 2000
const HIDDEN_POLL_MS = 15000
const noSubscription = () => () => undefined
const noState = () => null

/** 每个打开的文件一个同步引擎；卸载时先写完未保存内容再释放。 */
export function useLiveFile(key: string, initialText: string, source: LiveFileSource | undefined) {
  const initial = useRef(initialText)
  const sourceRef = useRef(source)
  sourceRef.current = source
  const io = source?.io
  const [engine, setEngine] = useState<LiveFileSync | null>(null)

  useEffect(() => {
    if (!io) { setEngine(null); return }
    const next = new LiveFileSync(initial.current, io)
    setEngine(next)
    return () => {
      setEngine(current => current === next ? null : current)
      void next.dispose().then(() => {
        // 写过盘或载入过外部修改时，让只读预览重读一次。
        const last = next.getState()
        if (last.savedAt !== undefined || last.notice) io.close?.()
      })
    }
  }, [key, io])

  // 定时读与窗口切回。
  useEffect(() => {
    if (!engine) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(tick, document.visibilityState === 'visible' ? VISIBLE_POLL_MS : HIDDEN_POLL_MS)
    }
    const tick = () => { void engine.check(); schedule() }
    const wake = () => {
      if (document.visibilityState !== 'visible') { schedule(); return }
      void engine.check()
      schedule()
    }
    // 页面被关闭或隐藏时尽量把内容写出去。
    const hide = () => { if (engine.hasUnsavedText()) void engine.flush() }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!engine.hasUnsavedText()) return
      void engine.flush()
      event.preventDefault()
      event.returnValue = ''
    }
    schedule()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    window.addEventListener('pagehide', hide)
    window.addEventListener('beforeunload', beforeUnload)
    const unwatch = sourceRef.current?.watch?.(() => void engine.check())
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('beforeunload', beforeUnload)
      unwatch?.()
    }
  }, [engine])

  // 外部信号（如 Agent 工具执行完）变化时立即读一次。
  const signal = source?.signal
  const lastSignal = useRef(signal)
  useEffect(() => {
    if (!engine || Object.is(lastSignal.current, signal)) return
    lastSignal.current = signal
    void engine.check()
  }, [engine, signal])

  const state: LiveFileState | null = useSyncExternalStore(engine?.subscribe ?? noSubscription, engine?.getState ?? noState)
  return { engine, state }
}

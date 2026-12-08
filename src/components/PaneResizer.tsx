import { useCallback, useState, type KeyboardEvent, type PointerEvent } from 'react'
import './pane-resizer.css'

/** 只是本机的版面偏好：读写失败时退回默认宽度。 */
export function usePaneWidth(key: string) {
  const storageKey = `daydayos.paneWidth.${key}`
  const [width, setWidth] = useState<number | undefined>(() => {
    try {
      const value = Number(globalThis.localStorage?.getItem(storageKey))
      return value > 0 ? value : undefined
    } catch { return undefined }
  })
  const change = useCallback((next: number | undefined) => {
    setWidth(next)
    try {
      if (next === undefined) globalThis.localStorage?.removeItem(storageKey)
      else globalThis.localStorage?.setItem(storageKey, String(next))
    } catch { /* 本次页面内仍然生效 */ }
  }, [storageKey])
  return [width, change] as const
}

type Props = {
  label: string
  /** 被调整的栏在分隔线的哪一侧。 */
  side: 'before' | 'after'
  min: number
  /** 另一侧至少保留的宽度。 */
  reserve: number
  onResize: (width: number | undefined) => void
}

const STEP = 16

/** 两栏之间的分隔线：拖动或用左右方向键调整，双击恢复默认。 */
export function PaneResizer({ label, side, min, reserve, onResize }: Props) {
  const [dragging, setDragging] = useState(false)
  const measure = (handle: HTMLElement) => {
    const pane = (side === 'before' ? handle.previousElementSibling : handle.nextElementSibling) as HTMLElement
    const total = handle.parentElement!.getBoundingClientRect().width
    const width = pane.getBoundingClientRect().width
    return { width, clamp: (next: number) => Math.round(Math.max(min, Math.min(next, Math.max(min, total - reserve)))) }
  }
  const direction = side === 'before' ? 1 : -1
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    const { width, clamp } = measure(handle)
    const origin = event.clientX
    handle.setPointerCapture?.(event.pointerId)
    setDragging(true)
    const move = (next: globalThis.PointerEvent) => onResize(clamp(width + (next.clientX - origin) * direction))
    const stop = () => {
      setDragging(false)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
      handle.removeEventListener('lostpointercapture', stop)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
    handle.addEventListener('lostpointercapture', stop)
  }
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const { width, clamp } = measure(event.currentTarget)
    onResize(clamp(width + (event.key === 'ArrowRight' ? STEP : -STEP) * direction))
  }
  return <div className="wl-resizer" data-dragging={dragging || undefined} role="separator" aria-orientation="vertical" aria-label={label}
    title="拖动调整宽度，双击恢复默认" tabIndex={0} onPointerDown={start} onKeyDown={keys} onDoubleClick={() => onResize(undefined)} />
}

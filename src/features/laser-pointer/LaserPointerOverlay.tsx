import { LaserPointer } from '@excalidraw/laser-pointer'
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react'
import './laser-pointer.css'

type PendingDrag = { startX: number; startY: number; startTime: number; pointerId: number; dragging: boolean }
type TapRecord = { x: number; y: number; time: number }
type ActiveTrail = { pointer: LaserPointer; lastPointAt: number }

const DECAY_TIME_MS = 1000
const DECAY_LENGTH = 50
/** Stroke radius in px (peak diameter is ~3.6px, tapering smoothly to a needle tail). */
const LASER_RADIUS = 1.8
const LASER_STREAMLINE = 0.4
const DRAG_THRESHOLD_PX = 4
const TAP_MAX_MS = 400
const DOUBLE_CLICK_MS = 320
const DOUBLE_CLICK_RADIUS_PX = 12

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t) * (1 - t)
}

function createTrail(): ActiveTrail {
  const pointer = new LaserPointer({
    size: LASER_RADIUS,
    streamline: LASER_STREAMLINE,
    simplify: 0,
    keepHead: true,
    sizeMapping: c => {
      const t = Math.max(0, 1 - (performance.now() - c.pressure) / DECAY_TIME_MS)
      const l = (DECAY_LENGTH - Math.min(DECAY_LENGTH, c.totalLength - c.currentIndex)) / DECAY_LENGTH
      return Math.min(easeOut(l), easeOut(t))
    },
  })
  return { pointer, lastPointAt: performance.now() }
}

/**
 * Converts an outline polygon into smooth quadratic Bezier SVG curves
 * (same smoothing formula used by Excalidraw's native laser pointer).
 */
function getSvgPathFromStroke(points: number[][], closed = true): string {
  const len = points.length
  if (len < 4) return ''
  let a = points[0]
  let b = points[1]
  const c = points[2]
  let result = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${((b[0] + c[0]) / 2).toFixed(2)},${((b[1] + c[1]) / 2).toFixed(2)} T`
  for (let i = 2, max = len - 1; i < max; i++) {
    a = points[i]
    b = points[i + 1]
    result += `${((a[0] + b[0]) / 2).toFixed(2)},${((a[1] + b[1]) / 2).toFixed(2)} `
  }
  if (closed) result += 'Z'
  return result
}

function getPointerSamples(event: ReactPointerEvent<HTMLDivElement>): Array<{ clientX: number; clientY: number }> {
  const native = event.nativeEvent
  if (typeof native.getCoalescedEvents === 'function') {
    const coalesced = native.getCoalescedEvents()
    if (coalesced.length > 0) return coalesced
  }
  return [{ clientX: event.clientX, clientY: event.clientY }]
}

function forwardSingleClick(overlay: HTMLElement, clientX: number, clientY: number) {
  let hit: Element | null = null
  const prev = overlay.style.pointerEvents
  overlay.style.pointerEvents = 'none'
  try {
    hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(clientX, clientY) : null
  } finally {
    overlay.style.pointerEvents = prev
  }
  if (!hit || overlay.contains(hit)) return
  // Cross-origin sandboxed iframes (HTML preview) cannot receive injected clicks from the parent.
  if (hit.tagName === 'IFRAME') return

  const mouseInit: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX,
    clientY,
    button: 0,
    buttons: 0,
  }
  if (typeof PointerEvent === 'function') {
    hit.dispatchEvent(new PointerEvent('pointerdown', { ...mouseInit, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }))
  }
  hit.dispatchEvent(new MouseEvent('mousedown', { ...mouseInit, buttons: 1 }))
  if (typeof PointerEvent === 'function') {
    hit.dispatchEvent(new PointerEvent('pointerup', { ...mouseInit, pointerId: 1, pointerType: 'mouse', isPrimary: true }))
  }
  hit.dispatchEvent(new MouseEvent('mouseup', mouseInit))
  if (hit instanceof HTMLElement) {
    hit.click()
  } else {
    hit.dispatchEvent(new MouseEvent('click', mouseInit))
  }
}

function findScrollableAncestor(start: Element | null, deltaX: number, deltaY: number): Element | null {
  let node: Element | null = start
  while (node && node !== document.documentElement) {
    if (node instanceof HTMLElement) {
      const style = window.getComputedStyle(node)
      const canY = deltaY !== 0 && /(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight
      const canX = deltaX !== 0 && /(auto|scroll|overlay)/.test(style.overflowX) && node.scrollWidth > node.clientWidth
      if (canY || canX) return node
    }
    node = node.parentElement
  }
  return null
}

export type LaserPointerOverlayProps = {
  active: boolean
  className?: string
  /** Called when the user single-clicks the laser toggle button underneath the overlay. */
  onRequestDeactivate?: () => void
}

/**
 * Full-screen transparent SVG overlay rendered once for the immersive workspace when laser mode is enabled:
 * - Left-drag draws a smooth, tapered fading red laser trail across the whole screen (tree, viewer, chat, fullscreen).
 * - Single-clicking a `.laser-pointer-btn` underneath immediately deactivates laser mode.
 * - Left double-click forwards a single click to any same-origin DOM element underneath.
 * - Wheel events pass through so scrolling/zooming continues to work while presenting.
 */
// Matches Excalidraw's native laser pointer wand cursor (with white backing so it stays legible on dark and light surfaces).
const LASER_CURSOR_SVG = `<svg viewBox="0 0 24 24" stroke-width="1" width="28" height="28" xmlns="http://www.w3.org/2000/svg"><path d="M6.164 11.755a5.314 5.314 0 0 1-4.932-5.298 5.314 5.314 0 0 1 5.311-5.311 5.314 5.314 0 0 1 5.307 5.113l8.773 8.773a3.322 3.322 0 0 1 0 4.696l-.895.895a3.322 3.322 0 0 1-4.696 0l-8.868-8.868Z" style="fill:#fff"/><path stroke="#1b1b1f" fill="#fff" d="m7.868 11.113 7.773 7.774a2.359 2.359 0 0 0 1.667.691 2.368 2.368 0 0 0 2.357-2.358c0-.625-.248-1.225-.69-1.667L11.201 7.78 9.558 9.469l-1.69 1.643v.001Zm10.273 3.606-3.333 3.333m-3.25-6.583 2 2m-7-7 3 3M3.664 3.625l1 1M2.529 6.922l1.407-.144m5.735-2.932-1.118.866M4.285 9.823l.758-1.194m1.863-6.207-.13 1.408"/></svg>`
const LASER_CURSOR_CSS = `url("data:image/svg+xml,${encodeURIComponent(LASER_CURSOR_SVG)}") 7 7, auto`

export function LaserPointerOverlay({ active, className = '', onRequestDeactivate }: LaserPointerOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const corePathRef = useRef<SVGPathElement>(null)
  const currentTrailRef = useRef<ActiveTrail | null>(null)
  const pastTrailsRef = useRef<ActiveTrail[]>([])
  const pendingRef = useRef<PendingDrag | null>(null)
  const lastTapRef = useRef<TapRecord | null>(null)
  const rafRef = useRef<number | null>(null)
  const forwardingWheelRef = useRef(false)

  useEffect(() => {
    if (active) return
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    currentTrailRef.current = null
    pastTrailsRef.current = []
    pendingRef.current = null
    lastTapRef.current = null
  }, [active])

  useEffect(() => () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  if (!active) return null

  const renderFrame = () => {
    rafRef.current = null
    const now = performance.now()
    const pathParts: string[] = []
    const alive: ActiveTrail[] = []

    for (const trail of pastTrailsRef.current) {
      if (now - trail.lastPointAt > DECAY_TIME_MS + 100) continue
      const outline = trail.pointer.getStrokeOutline()
      if (outline.length === 0) continue
      const d = getSvgPathFromStroke(outline, true)
      if (d) pathParts.push(d)
      alive.push(trail)
    }
    pastTrailsRef.current = alive

    const current = currentTrailRef.current
    if (current) {
      const outline = current.pointer.getStrokeOutline()
      const d = getSvgPathFromStroke(outline, true)
      if (d) pathParts.push(d)
    }

    corePathRef.current?.setAttribute('d', pathParts.join(' ').trim())

    if (current || alive.length > 0) {
      rafRef.current = requestAnimationFrame(renderFrame)
    }
  }

  const scheduleRender = () => {
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(renderFrame)
    }
  }

  const toLocal = (clientX: number, clientY: number) => {
    const rect = overlayRef.current?.getBoundingClientRect()
    return {
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0),
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const overlay = overlayRef.current
    if (overlay && onRequestDeactivate) {
      let hit: Element | null = null
      const prev = overlay.style.pointerEvents
      overlay.style.pointerEvents = 'none'
      try {
        hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(event.clientX, event.clientY) : null
      } finally {
        overlay.style.pointerEvents = prev
      }
      if (hit?.closest('.laser-pointer-btn')) {
        lastTapRef.current = null
        pendingRef.current = null
        onRequestDeactivate()
        return
      }
    }
    pendingRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startTime: performance.now(),
      pointerId: event.pointerId,
      dragging: false,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic events or unsupported environments can skip capture safely.
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pending = pendingRef.current
    if (!pending || pending.pointerId !== event.pointerId) return
    event.preventDefault()
    const now = performance.now()
    if (!pending.dragging) {
      if (Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) < DRAG_THRESHOLD_PX) {
        return
      }
      pending.dragging = true
      lastTapRef.current = null
      const trail = createTrail()
      const start = toLocal(pending.startX, pending.startY)
      trail.pointer.addPoint([start.x, start.y, pending.startTime])
      for (const sample of getPointerSamples(event)) {
        const local = toLocal(sample.clientX, sample.clientY)
        trail.pointer.addPoint([local.x, local.y, now])
      }
      trail.lastPointAt = now
      currentTrailRef.current = trail
      scheduleRender()
      return
    }
    const current = currentTrailRef.current
    if (current) {
      for (const sample of getPointerSamples(event)) {
        const local = toLocal(sample.clientX, sample.clientY)
        current.pointer.addPoint([local.x, local.y, now])
      }
      current.lastPointAt = now
      scheduleRender()
    }
  }

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const pending = pendingRef.current
    if (!pending || pending.pointerId !== event.pointerId) return
    pendingRef.current = null
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Ignore synthetic release failures.
    }
    if (pending.dragging) {
      const current = currentTrailRef.current
      if (current) {
        current.pointer.close()
        current.pointer.options.keepHead = false
        current.lastPointAt = performance.now()
        pastTrailsRef.current.push(current)
        currentTrailRef.current = null
        scheduleRender()
      }
      return
    }
    if (cancelled) return
    const now = performance.now()
    if (now - pending.startTime > TAP_MAX_MS) return

    const lastTap = lastTapRef.current
    if (
      lastTap
      && now - lastTap.time <= DOUBLE_CLICK_MS
      && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= DOUBLE_CLICK_RADIUS_PX
    ) {
      lastTapRef.current = null
      const overlay = overlayRef.current
      if (overlay) forwardSingleClick(overlay, event.clientX, event.clientY)
      return
    }
    lastTapRef.current = { x: event.clientX, y: event.clientY, time: now }
  }

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    const overlay = overlayRef.current
    if (!overlay || forwardingWheelRef.current) return
    forwardingWheelRef.current = true
    let hit: Element | null = null
    const prev = overlay.style.pointerEvents
    overlay.style.pointerEvents = 'none'
    try {
      hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(event.clientX, event.clientY) : null
    } finally {
      overlay.style.pointerEvents = prev
    }
    try {
      if (!hit || overlay.contains(hit)) return
      const forwarded = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: event.clientX,
        clientY: event.clientY,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaZ: event.deltaZ,
        deltaMode: event.deltaMode,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      })
      hit.dispatchEvent(forwarded)
      if (!forwarded.defaultPrevented && !event.ctrlKey && !event.metaKey) {
        const scroller = findScrollableAncestor(hit, event.deltaX, event.deltaY)
        if (scroller && typeof scroller.scrollBy === 'function') {
          scroller.scrollBy({ left: event.deltaX, top: event.deltaY })
        }
      }
    } finally {
      forwardingWheelRef.current = false
    }
  }

  return (
    <div
      ref={overlayRef}
      className={`laser-pointer-overlay${className ? ` ${className}` : ''}`}
      data-laser-active="true"
      aria-hidden="true"
      style={{ cursor: LASER_CURSOR_CSS }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={event => finishPointer(event, false)}
      onPointerCancel={event => finishPointer(event, true)}
      onWheel={handleWheel}
    >
      <svg className="laser-pointer-svg" aria-hidden="true">
        <path ref={corePathRef} className="laser-pointer-core" />
      </svg>
    </div>
  )
}

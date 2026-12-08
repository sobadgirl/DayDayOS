import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { captureReadingAnchor, readingViewport, restoreReadingAnchor, sameReadingViewport, type LayoutReadingAnchor, type ReadingViewport } from '../../components/reading-layout-anchor'

type ReadingChange = { phase: 'before' | 'after'; anchor: HTMLElement }
type ReadingAnchor = { scope: string; element: HTMLElement; offset: number; height: number }

/** View-only reading intent. Programmatic scroll events cannot end an explicit reading action. */
export function useMessageReadingScroll(scope: string, options?: { onLayoutSettled?: (node: HTMLDivElement) => void }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const followLatestRef = useRef(true)
  const pausedForReading = useRef(false)
  const readingAnchor = useRef<ReadingAnchor | null>(null)
  const layoutScrollTop = useRef<number | null>(null)
  const contentAnchor = useRef<LayoutReadingAnchor | null>(null)
  const viewport = useRef<ReadingViewport | null>(null)
  const wasHidden = useRef(false)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const [awayFromLatest, setAwayFromLatest] = useState(false)

  useLayoutEffect(() => {
    readingAnchor.current = null
    layoutScrollTop.current = null
    contentAnchor.current = null
    viewport.current = null
    wasHidden.current = false
    pausedForReading.current = false
    followLatestRef.current = true
    setAwayFromLatest(false)
  }, [scope])

  const recordProgrammaticScroll = useCallback(() => {
    const node = scrollRef.current
    if (!node) return
    const size = readingViewport(node)
    if (!size) { wasHidden.current = true; return }
    layoutScrollTop.current = node.scrollTop
    viewport.current = size
    contentAnchor.current = captureReadingAnchor(node)
  }, [])

  const settleViewport = useCallback((fromScroll = false) => {
    const node = scrollRef.current
    if (!node) return false
    const size = readingViewport(node)
    if (!size) { wasHidden.current = true; return true }
    if (fromScroll && !viewport.current) {
      viewport.current = size
      wasHidden.current = false
      contentAnchor.current = captureReadingAnchor(node)
      return false
    }
    if (!wasHidden.current && sameReadingViewport(viewport.current, size)) return false
    if (followLatestRef.current) node.scrollTop = Math.max(0, node.scrollHeight - node.clientHeight)
    else if (contentAnchor.current) restoreReadingAnchor(node, contentAnchor.current)
    wasHidden.current = false
    recordProgrammaticScroll()
    optionsRef.current?.onLayoutSettled?.(node)
    return true
  }, [recordProgrammaticScroll])

  // ResizeObserver runs after layout. A browser can dispatch its layout scroll
  // first, so onScroll also reconciles dimensions before remembering any position.
  useLayoutEffect(() => { settleViewport() })
  useLayoutEffect(() => {
    const node = scrollRef.current
    if (!node) return
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => { settleViewport() })
    observer?.observe(node)
    const resize = () => { settleViewport() }
    window.addEventListener('resize', resize)
    return () => { observer?.disconnect(); window.removeEventListener('resize', resize) }
  }, [scope, settleViewport])

  const onUserScrollIntent = useCallback(() => {
    // Reconcile the old viewport before wheel/touch/key default scrolling. The
    // subsequent real scroll may establish a new reading position at this size.
    settleViewport()
    layoutScrollTop.current = null
  }, [settleViewport])

  const scrollFollowingLatest = useCallback(() => {
    const node = scrollRef.current
    if (!node || !followLatestRef.current || node.closest('[hidden]')) return
    node.scrollTo({ top: node.scrollHeight, behavior: 'auto' })
    recordProgrammaticScroll()
  }, [recordProgrammaticScroll])

  const onReadingChange = useCallback(({ phase, anchor }: ReadingChange) => {
    const node = scrollRef.current
    if (!node || !node.contains(anchor)) return
    if (phase === 'before') {
      const rect = anchor.getBoundingClientRect()
      readingAnchor.current = { scope, element: anchor, offset: rect.top - node.getBoundingClientRect().top, height: rect.height }
      pausedForReading.current = true
      followLatestRef.current = false
      setAwayFromLatest(true)
      return
    }
    const previous = readingAnchor.current
    readingAnchor.current = null
    if (!previous || previous.scope !== scope || previous.element !== anchor) return
    if (node.clientHeight > 0) {
      // The top control survives both layouts. A bottom collapse can begin with
      // that control off-screen; bring it back into the viewport instead of
      // preserving an impossible offset into content that is now folded away.
      const targetOffset = Math.max(0, Math.min(previous.offset, node.clientHeight - previous.height))
      const currentOffset = anchor.getBoundingClientRect().top - node.getBoundingClientRect().top
      node.scrollTop = Math.max(0, Math.min(node.scrollTop + currentOffset - targetOffset, node.scrollHeight - node.clientHeight))
    }
    // Browsers dispatch this scroll after the layout effect. It is neither a
    // request for older history nor permission to resume following new text.
    layoutScrollTop.current = node.scrollTop
    recordProgrammaticScroll()
    optionsRef.current?.onLayoutSettled?.(node)
  }, [scope, recordProgrammaticScroll])

  const onScroll = useCallback((node: HTMLDivElement) => {
    if (settleViewport(true)) return false
    const fromLayout = layoutScrollTop.current !== null && Math.abs(node.scrollTop - layoutScrollTop.current) < 1
    if (fromLayout) return false
    if (!fromLayout) layoutScrollTop.current = null
    if (!fromLayout) contentAnchor.current = captureReadingAnchor(node)
    if (pausedForReading.current) {
      followLatestRef.current = false
      setAwayFromLatest(true)
      return !fromLayout
    }
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 80
    followLatestRef.current = nearBottom
    setAwayFromLatest(!nearBottom)
    return !fromLayout
  }, [settleViewport])

  const jumpToLatest = useCallback(() => {
    readingAnchor.current = null
    layoutScrollTop.current = null
    pausedForReading.current = false
    followLatestRef.current = true
    setAwayFromLatest(false)
    scrollFollowingLatest()
  }, [scrollFollowingLatest])

  return { scrollRef, followLatestRef, awayFromLatest, onReadingChange, onScroll, onUserScrollIntent, recordProgrammaticScroll, scrollFollowingLatest, jumpToLatest }
}

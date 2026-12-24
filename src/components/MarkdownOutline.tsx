import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { extractMarkdownOutline } from './markdown-outline'
import './markdown-outline.css'

type Props = {
  text: string
  scrollContainerRef: RefObject<HTMLDivElement | null>
  posTopRef?: RefObject<((pos: number) => number | null) | null>
  editorReady?: number
  onSelect: (from: number) => void
  onActiveChange?: (from: number) => void
}

const HEADING_SELECTOR = '.cm-editor.cm-md-live .cm-line.cm-md-h1, .cm-editor.cm-md-live .cm-line.cm-md-h2, .cm-editor.cm-md-live .cm-line.cm-md-h3, .cm-editor.cm-md-live .cm-line.cm-md-h4, .cm-editor.cm-md-live .cm-line.cm-md-h5, .cm-editor.cm-md-live .cm-line.cm-md-h6'
const DOCK_RADIUS = 68

/** Notion + macOS Dock 风格右侧浮动目录：无底框，平时为右对齐短线，悬停时在短线左侧自然浮现标题并随指针呈现波浪凸起。 */
export function MarkdownOutline({ text, scrollContainerRef, posTopRef, editorReady, onSelect, onActiveChange }: Props) {
  const headings = useMemo(() => extractMarkdownOutline(text), [text])
  const [activeIndex, setActiveIndex] = useState(0)
  const itemRefs = useRef<(HTMLLIElement | null)[]>([])
  const activeIndexRef = useRef(0)
  activeIndexRef.current = activeIndex
  const onActiveChangeRef = useRef(onActiveChange)
  onActiveChangeRef.current = onActiveChange

  const minLevel = useMemo(
    () => headings.reduce((min, item) => Math.min(min, item.level), 6),
    [headings],
  )

  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container || headings.length === 0) return

    let raf = 0
    let scheduled = false
    const computeActive = (notify: boolean) => {
      scheduled = false
      raf = 0
      const threshold = Math.max(0, container.getBoundingClientRect().top) + 88
      let current = 0
      const getPosTop = posTopRef?.current
      if (getPosTop) {
        let measured = false
        for (let i = 0; i < headings.length; i++) {
          const top = getPosTop(headings[i].from)
          if (top === null) continue
          measured = true
          if (top <= threshold) current = i
          else break
        }
        if (measured) {
          if (current !== activeIndexRef.current) {
            setActiveIndex(current)
            if (notify) onActiveChangeRef.current?.(headings[current].from)
          }
          return
        }
      }
      const elements = [...container.querySelectorAll<HTMLElement>(HEADING_SELECTOR)]
      if (elements.length === 0) return
      for (let i = 0; i < elements.length && i < headings.length; i++) {
        if (elements[i].getBoundingClientRect().top <= threshold) current = i
        else break
      }
      if (current !== activeIndexRef.current) {
        setActiveIndex(current)
        if (notify) onActiveChangeRef.current?.(headings[current].from)
      }
    }

    const schedule = (notify: boolean) => {
      if (scheduled) return
      scheduled = true
      raf = requestAnimationFrame(() => computeActive(notify))
    }
    const onScroll = () => schedule(true)
    const onResize = () => schedule(false)

    computeActive(false)
    container.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', onResize, { passive: true })
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => schedule(false))
      : null
    observer?.observe(container, { childList: true, subtree: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      container.removeEventListener('scroll', onScroll)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [headings, scrollContainerRef, posTopRef, editorReady])

  const handleMouseMove = (event: MouseEvent<HTMLElement>) => {
    const navRect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--dock-y', `${(event.clientY - navRect.top).toFixed(1)}px`)
    const y = event.clientY
    for (let i = 0; i < headings.length; i++) {
      const el = itemRefs.current[i]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      const dist = Math.abs(y - (rect.top + rect.bottom) / 2)
      const prox = dist < DOCK_RADIUS ? Math.pow(Math.cos((dist / DOCK_RADIUS) * (Math.PI / 2)), 1.5) : 0
      el.style.setProperty('--dock-prox', prox.toFixed(3))
    }
  }

  const handleMouseLeave = () => {
    for (let i = 0; i < headings.length; i++) {
      itemRefs.current[i]?.style.setProperty('--dock-prox', '0')
    }
  }

  if (headings.length === 0) return null

  return (
    <div className="md-outline-anchor">
      <nav
        className="md-outline"
        aria-label="文档大纲"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        <ul className="md-outline-list">
          {headings.map((item, index) => {
            const depth = Math.min(3, Math.max(0, item.level - minLevel))
            const active = index === activeIndex
            return (
              <li
                key={`${item.line}:${item.from}`}
                ref={el => { itemRefs.current[index] = el }}
                className={`md-outline-item${active ? ' is-active' : ''}`}
                style={{ '--md-outline-depth': depth, '--dock-prox': 0 } as React.CSSProperties}
              >
                <button
                  type="button"
                  className="md-outline-btn"
                  title={item.text}
                  aria-current={active ? 'location' : undefined}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    setActiveIndex(index)
                    onActiveChangeRef.current?.(item.from)
                    onSelect(item.from)
                  }}
                >
                  <span className="md-outline-label">{item.text}</span>
                  <span className="md-outline-bar" aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}

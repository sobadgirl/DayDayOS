import { Minimize2 } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

export type ViewerFullscreenOptions = {
  active: boolean
  /** When true, Esc is reserved for exiting laser mode first. */
  blockEscape?: boolean
  onExit: () => void
}

/**
 * Shared fullscreen side effects: body scroll lock, focus save/restore, and Esc dismissal.
 */
export function useViewerFullscreen({ active, blockEscape = false, onExit }: ViewerFullscreenOptions) {
  const exitBtnRef = useRef<HTMLButtonElement | null>(null)
  const lastFocusedRef = useRef<HTMLElement | null>(null)
  const wasActiveRef = useRef(false)
  const onExitRef = useRef(onExit)
  onExitRef.current = onExit
  const blockEscapeRef = useRef(blockEscape)
  blockEscapeRef.current = blockEscape

  const rememberTrigger = () => {
    if (document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement
    }
  }

  useEffect(() => {
    if (wasActiveRef.current && !active) {
      const target = lastFocusedRef.current
      lastFocusedRef.current = null
      if (target && target.isConnected) target.focus()
    }
    wasActiveRef.current = active
  }, [active])

  useEffect(() => {
    if (!active) return
    if (!lastFocusedRef.current && document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    exitBtnRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || blockEscapeRef.current) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('.base-popover, .peek-layer, .cm-editor, .cm-tooltip, [role="menu"], [data-radix-popper-content-wrapper]:not([data-laser-tooltip="true"])')) return
      if (document.querySelector('.base-popover, .peek-layer, [role="menu"], [data-radix-popper-content-wrapper]:not([data-laser-tooltip="true"])')) return
      event.preventDefault()
      onExitRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [active])

  return { exitBtnRef, rememberTrigger }
}

export type ViewerFullscreenBarProps = {
  name: string
  path: string
  badge: string
  className?: string
  exitBtnRef: React.RefObject<HTMLButtonElement | null>
  centerActions?: ReactNode
  extraActions?: ReactNode
  onExit: () => void
}

export function ViewerFullscreenBar({
  name,
  path,
  badge,
  className = '',
  exitBtnRef,
  centerActions,
  extraActions,
  onExit,
}: ViewerFullscreenBarProps) {
  return (
    <header className={`html-preview-fullscreen-bar${centerActions ? ' has-center-action' : ''}${className ? ` ${className}` : ''}`}>
      <div className="html-preview-fullscreen-info">
        <strong title={path}>{name}</strong>
        <span className="html-preview-fullscreen-badge">{badge}</span>
      </div>
      {centerActions && <div className="html-preview-fullscreen-center">{centerActions}</div>}
      <div className="html-preview-fullscreen-actions">
        {extraActions}
        <button
          ref={exitBtnRef}
          type="button"
          className="html-preview-toolbar-btn is-exit"
          aria-label="退出全屏"
          title="退出全屏视图（Esc）"
          onClick={onExit}
        >
          <Minimize2 size={14} aria-hidden="true" />
          <span>退出全屏</span>
        </button>
      </div>
    </header>
  )
}

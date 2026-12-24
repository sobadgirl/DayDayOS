import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { LaserPointerOverlay } from './LaserPointerOverlay'
import { hasBlockingOverlay, isEditableTarget, LASER_POINTER_SHORTCUT, matchesShortcut } from './shortcut'

export type LaserPointerContextValue = {
  /** Only true inside ImmersiveWorkspaceView. */
  available: boolean
  active: boolean
  setActive: (next: boolean | ((previous: boolean) => boolean)) => void
  toggle: () => void
}

const UNAVAILABLE: LaserPointerContextValue = {
  available: false,
  active: false,
  setActive: () => undefined,
  toggle: () => undefined,
}

const LaserPointerContext = createContext<LaserPointerContextValue>(UNAVAILABLE)

/**
 * Provides immersive-workspace-scoped laser pointer state and renders one shared
 * full-screen overlay covering the directory tree, middle file viewer, AI chat,
 * and fullscreen previews. Unmounting when leaving immersive mode clears everything.
 */
export function ImmersiveLaserProvider({ children }: { children: ReactNode }) {
  const [active, setActiveState] = useState(false)

  const setActive = useCallback((next: boolean | ((previous: boolean) => boolean)) => {
    setActiveState(prev => (typeof next === 'function' ? next(prev) : next))
  }, [])

  const toggle = useCallback(() => {
    setActiveState(prev => !prev)
  }, [])

  // While active, Esc closes laser first (capture on window fires before fullscreen handlers),
  // and Space toggles laser off from anywhere inside the immersive screen.
  useEffect(() => {
    if (!active) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const isEsc = event.key === 'Escape'
      const isToggleOff = matchesShortcut(event, LASER_POINTER_SHORTCUT)
      if (!isEsc && !isToggleOff) return
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement) || hasBlockingOverlay()) return
      event.preventDefault()
      event.stopPropagation()
      setActiveState(false)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [active])

  const value = useMemo<LaserPointerContextValue>(
    () => ({ available: true, active, setActive, toggle }),
    [active, setActive, toggle],
  )

  return (
    <LaserPointerContext.Provider value={value}>
      {children}
      <LaserPointerOverlay
        active={active}
        className="is-screen-overlay"
        onRequestDeactivate={() => setActiveState(false)}
      />
    </LaserPointerContext.Provider>
  )
}

export function useLaserPointer(): LaserPointerContextValue {
  return useContext(LaserPointerContext)
}

/**
 * Turns laser pointer off when the currently visible tab leaves reading mode
 * (e.g. switches to edit, source, or conflict).
 */
export function useLaserAvailabilitySync(canUse: boolean, isActiveTab: boolean) {
  const { available, active, setActive } = useLaserPointer()
  useEffect(() => {
    if (!available || !isActiveTab || canUse || !active) return
    setActive(false)
  }, [available, isActiveTab, canUse, active, setActive])
}

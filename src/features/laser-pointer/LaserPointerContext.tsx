import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LaserPointerOverlay } from './LaserPointerOverlay'
import {
  hasBlockingOverlay,
  isEditableTarget,
  LASER_LONG_PRESS_MS,
  LASER_POINTER_SHORTCUT,
  matchesShortcut,
} from './shortcut'

export type LaserPointerContextValue = {
  /** Only true inside ImmersiveWorkspaceView. */
  available: boolean
  active: boolean
  setActive: (next: boolean | ((previous: boolean) => boolean)) => void
  toggle: () => void
  /** Begins a Space press: switches immediately on keydown; short tap keeps it, long press reverts on keyup. */
  startSpacePress: () => void
}

type SpacePressSession = {
  startActive: boolean
  startedAt: number
}

const UNAVAILABLE: LaserPointerContextValue = {
  available: false,
  active: false,
  setActive: () => undefined,
  toggle: () => undefined,
  startSpacePress: () => undefined,
}

const LaserPointerContext = createContext<LaserPointerContextValue>(UNAVAILABLE)

/**
 * Provides immersive-workspace-scoped laser pointer state and renders one shared
 * full-screen overlay covering the directory tree, middle file viewer, AI chat,
 * and fullscreen previews. Unmounting when leaving immersive mode clears everything.
 */
export function ImmersiveLaserProvider({ children }: { children: ReactNode }) {
  const [active, setActiveState] = useState(false)
  const activeRef = useRef(active)
  activeRef.current = active
  const spacePressRef = useRef<SpacePressSession | null>(null)

  const clearSpacePress = useCallback((restore: boolean) => {
    const session = spacePressRef.current
    if (!session) return
    spacePressRef.current = null
    if (restore) {
      setActiveState(session.startActive)
    }
  }, [])

  const setActive = useCallback((next: boolean | ((previous: boolean) => boolean)) => {
    clearSpacePress(false)
    setActiveState(prev => (typeof next === 'function' ? next(prev) : next))
  }, [clearSpacePress])

  const toggle = useCallback(() => {
    clearSpacePress(false)
    setActiveState(prev => !prev)
  }, [clearSpacePress])

  const startSpacePress = useCallback(() => {
    if (spacePressRef.current) return
    const startActive = activeRef.current
    spacePressRef.current = { startActive, startedAt: performance.now() }
    // Switch immediately on keydown so both tap and hold feel instantaneous.
    setActiveState(!startActive)
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if (event.key === 'Escape' && activeRef.current && !event.defaultPrevented) {
        if (isEditableTarget(event.target) || hasBlockingOverlay()) return
        event.preventDefault()
        event.stopPropagation()
        clearSpacePress(false)
        setActiveState(false)
        return
      }
      if (event.code !== LASER_POINTER_SHORTCUT.code) return
      if (spacePressRef.current) {
        // Swallow OS repeat events while a Space hold/tap session is in progress.
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (!activeRef.current) return
      if (!matchesShortcut(event, LASER_POINTER_SHORTCUT)) return
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement) || hasBlockingOverlay()) return
      event.preventDefault()
      event.stopPropagation()
      startSpacePress()
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code !== LASER_POINTER_SHORTCUT.code) return
      const session = spacePressRef.current
      if (!session) return
      spacePressRef.current = null
      event.preventDefault()
      event.stopPropagation()
      // Long press reverts back to original mode; short tap keeps the immediate switch.
      if (performance.now() - session.startedAt >= LASER_LONG_PRESS_MS) {
        setActiveState(session.startActive)
      }
    }

    const handleBlur = () => {
      clearSpacePress(true)
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') clearSpacePress(true)
    }

    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('keyup', handleKeyUp, true)
    window.addEventListener('blur', handleBlur)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('keyup', handleKeyUp, true)
      window.removeEventListener('blur', handleBlur)
      document.removeEventListener('visibilitychange', handleVisibility)
      clearSpacePress(false)
    }
  }, [clearSpacePress, startSpacePress])

  const value = useMemo<LaserPointerContextValue>(
    () => ({ available: true, active, setActive, toggle, startSpacePress }),
    [active, setActive, toggle, startSpacePress],
  )

  return (
    <LaserPointerContext.Provider value={value}>
      {children}
      <LaserPointerOverlay
        active={active}
        className="is-screen-overlay"
        onRequestDeactivate={() => {
          clearSpacePress(false)
          setActiveState(false)
        }}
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

import { useEffect, useRef, type RefObject } from 'react'

export type ShortcutSpec = {
  /** KeyboardEvent.code value, e.g. 'Space'. */
  code: string
  /** Short keycap label shown inside hover tooltip. */
  label: string
  /** Human-readable name for assistive text and fallbacks. */
  display: string
  /** Standard aria-keyshortcuts attribute value. */
  ariaKeyShortcuts: string
}

/** Single source of truth for both the listener and hover tooltip display. */
export const LASER_POINTER_SHORTCUT: ShortcutSpec = {
  code: 'Space',
  label: 'Space',
  display: '空格',
  ariaKeyShortcuts: 'Space',
}

/** Hold duration (ms) above which releasing Space reverts the immediate switch made on keydown. */
export const LASER_LONG_PRESS_MS = 220

export function matchesShortcut(event: KeyboardEvent, spec: ShortcutSpec): boolean {
  if (event.repeat || event.isComposing) return false
  if (event.metaKey || event.ctrlKey || event.altKey) return false
  return event.code === spec.code
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true
  }
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return Boolean(target.closest('[contenteditable="true"], [role="textbox"], .cm-editor, .jse-text-mode, .cm-content'))
}

export function hasBlockingOverlay(): boolean {
  if (typeof document === 'undefined') return false
  const selectors = [
    '[role="menu"]',
    '[data-radix-popper-content-wrapper]:not([data-laser-tooltip="true"])',
    '.peek-layer',
    '.base-popover',
    '.cm-tooltip',
    '[role="dialog"]:not(.is-viewer-fullscreen):not(.html-preview-fullscreen)',
  ]
  for (const selector of selectors) {
    const matches = document.querySelectorAll(selector)
    for (const node of matches) {
      if (node.closest('[data-laser-tooltip="true"]')) continue
      return true
    }
  }
  return false
}

export type PointerScopedShortcutOptions = {
  enabled: boolean
  shortcut: ShortcutSpec
  scopeRef: RefObject<HTMLElement | null>
  onTrigger: () => void
}

/**
 * Triggers a shortcut only while the pointer sits inside `scopeRef` and focus
 * is not in an editable control or blocking overlay.
 */
let lastGlobalPointer: { x: number; y: number; target: EventTarget | null } | null = null

export function usePointerScopedShortcut({ enabled, shortcut, scopeRef, onTrigger }: PointerScopedShortcutOptions) {
  const hoveredRef = useRef(false)
  const lastTargetRef = useRef<EventTarget | null>(null)
  const onTriggerRef = useRef(onTrigger)
  onTriggerRef.current = onTrigger

  useEffect(() => {
    if (!enabled) {
      hoveredRef.current = false
      lastTargetRef.current = null
      return
    }
    const scope = scopeRef.current
    if (!scope) {
      hoveredRef.current = false
      return
    }

    const isPointInRect = (el: HTMLElement, x: number, y: number) => {
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    }

    // Seed hover state when a new scope (e.g. fullscreen portal) mounts under a stationary cursor.
    if (lastGlobalPointer) {
      if (lastGlobalPointer.target instanceof Node && scope.contains(lastGlobalPointer.target)) {
        hoveredRef.current = true
      } else if (isPointInRect(scope, lastGlobalPointer.x, lastGlobalPointer.y)) {
        hoveredRef.current = true
      }
    }

    const handleEnter = () => {
      hoveredRef.current = true
    }
    const handleLeave = () => {
      hoveredRef.current = false
      lastTargetRef.current = null
      const currentScope = scopeRef.current
      if (lastGlobalPointer && currentScope && lastGlobalPointer.target instanceof Node && currentScope.contains(lastGlobalPointer.target)) {
        lastGlobalPointer = null
      }
    }
    const handlePointerMove = (event: PointerEvent) => {
      lastGlobalPointer = { x: event.clientX, y: event.clientY, target: event.target }
      lastTargetRef.current = event.target
      const currentScope = scopeRef.current
      if (!currentScope) {
        hoveredRef.current = false
        return
      }
      hoveredRef.current = event.target instanceof Node && currentScope.contains(event.target)
    }
    const handleMouseLeaveWindow = () => {
      hoveredRef.current = false
      lastTargetRef.current = null
      lastGlobalPointer = null
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, shortcut)) return
      const currentScope = scopeRef.current
      if (!currentScope) return
      const lastTarget = lastTargetRef.current
      const inside = hoveredRef.current
        || (lastTarget instanceof Node && currentScope.contains(lastTarget))
        || (lastGlobalPointer ? isPointInRect(currentScope, lastGlobalPointer.x, lastGlobalPointer.y) : false)
      if (!inside) return
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return
      if (hasBlockingOverlay()) return
      event.preventDefault()
      event.stopPropagation()
      onTriggerRef.current()
    }

    scope.addEventListener('pointerenter', handleEnter)
    scope.addEventListener('pointerleave', handleLeave)
    scope.addEventListener('mouseenter', handleEnter)
    scope.addEventListener('mouseleave', handleLeave)
    window.addEventListener('pointermove', handlePointerMove, { passive: true, capture: true })
    document.documentElement.addEventListener('mouseleave', handleMouseLeaveWindow)
    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      scope.removeEventListener('pointerenter', handleEnter)
      scope.removeEventListener('pointerleave', handleLeave)
      scope.removeEventListener('mouseenter', handleEnter)
      scope.removeEventListener('mouseleave', handleLeave)
      window.removeEventListener('pointermove', handlePointerMove, true)
      document.documentElement.removeEventListener('mouseleave', handleMouseLeaveWindow)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [enabled, shortcut, scopeRef])
}

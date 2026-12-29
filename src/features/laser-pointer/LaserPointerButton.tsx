import { Tooltip } from 'radix-ui'
import { LASER_POINTER_SHORTCUT, type ShortcutSpec } from './shortcut'
import './laser-pointer.css'

export type LaserPointerButtonProps = {
  active: boolean
  onToggle: () => void
  shortcut?: ShortcutSpec
  className?: string
}

function LaserIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 19L15 9" />
      <path d="M18 4v2" />
      <path d="M20 8h-2" />
      <path d="M15.5 5.5l1 1" />
      <path d="M18.5 11.5l1 1" />
      <circle cx="15" cy="9" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}

/**
 * Toggle button bound to the same shortcut spec that drives the keyboard listener,
 * so the hover tooltip stays synchronized without separate manual strings.
 */
export function LaserPointerButton({
  active,
  onToggle,
  shortcut = LASER_POINTER_SHORTCUT,
  className = '',
}: LaserPointerButtonProps) {
  const stateLabel = active ? '关闭激光笔' : '开启激光笔'
  return (
    <Tooltip.Provider delayDuration={160}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            className={`html-preview-toolbar-btn laser-pointer-btn${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
            aria-pressed={active}
            aria-label={stateLabel}
            aria-keyshortcuts={shortcut.ariaKeyShortcuts}
            onClick={onToggle}
          >
            <LaserIcon />
            <span>激光笔</span>
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="laser-pointer-tooltip"
            data-laser-tooltip="true"
            side="bottom"
            sideOffset={6}
            collisionPadding={8}
          >
            <span>{stateLabel} · 短按切换 / 长按临时</span>
            <kbd>{shortcut.label}</kbd>
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}

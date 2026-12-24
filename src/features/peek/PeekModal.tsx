/* 居中弹窗（对应 Notion 的 center peek）。挂在 body 上，层级低于菜单和浮层，它们照常盖在上面。 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './peek.css'

const FIELD = 'input, textarea, select, [contenteditable="true"]'

export function PeekModal({
  label,
  onClose,
  sideActions,
  children,
}: {
  label: string
  onClose: () => void
  /** Optional floating controls placed beside the left/right edges of the dialog. */
  sideActions?: ReactNode
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  // 只有按下和松开都在遮罩上才算“点外面”，拖选文字拖出框外不关闭。
  const pressed = useRef(false)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus({ preventScroll: true })
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }) }
  }, [])
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    // 弹窗叠着弹窗时，只关最上面这一层。
    event.stopPropagation()
    if (event.defaultPrevented) return
    const target = event.target as HTMLElement
    // 正在输入时第一下 Esc 只退出输入框（输入框失焦时保存）。
    if (target !== box.current && target.matches(FIELD)) box.current?.focus()
    else onClose()
  }
  return createPortal(<div className="peek-layer"
    onMouseDown={event => { pressed.current = event.target === event.currentTarget }}
    onClick={event => { if (pressed.current && event.target === event.currentTarget) onClose() }}>
    <div className="peek-shell">
      <div ref={box} className="peek-box" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={keys}>{children}</div>
      {sideActions}
    </div>
  </div>, document.body)
}

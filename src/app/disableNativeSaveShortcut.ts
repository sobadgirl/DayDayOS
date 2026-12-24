const EDITOR_SURFACE_SELECTOR = [
  '.cm-editor',
  '.live-code-editor',
  '.base-inline-editor',
  '.file-editor-panel',
  '.base-view',
  '.base-panel',
  '.base-embed',
  '.live-file-editor-slot',
].join(', ')

const OPEN_EDITOR_SELECTOR = '.file-editor-panel, .base-view, .base-inline-editor, .live-code-editor'
const TIP_MESSAGE = '内容会自动保存，无需手动保存'
const TIP_DURATION_MS = 2200

function isSaveShortcut(event: KeyboardEvent): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false
  return event.key === 's' || event.key === 'S' || event.code === 'KeyS'
}

function isInEditorContext(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest(EDITOR_SURFACE_SELECTOR)) return true
  const active = document.activeElement
  if (active instanceof Element && active.closest(EDITOR_SURFACE_SELECTOR)) return true
  const atRoot = !active || active === document.body || active === document.documentElement
  return atRoot && Boolean(document.querySelector(OPEN_EDITOR_SELECTOR))
}

/**
 * 全局禁用浏览器原生的 Ctrl+S / Command+S「保存网页」弹窗。
 * 使用捕获阶段但不调用 stopPropagation，以便 CodeMirror 等编辑器内的 Mod-s 快捷键仍可继续执行（如立即 flush / 提交浮层）；
 * 当用户处于编辑器或数据库界面时，弹出轻提示告知内容会自动保存。
 */
export function disableNativeSaveShortcut(): () => void {
  let tipEl: HTMLDivElement | null = null
  let hideTimer: number | undefined

  const showTip = () => {
    if (!tipEl || !tipEl.isConnected) {
      tipEl = document.createElement('div')
      tipEl.className = 'app-save-tip'
      tipEl.setAttribute('role', 'status')
      tipEl.setAttribute('aria-live', 'polite')
      tipEl.textContent = TIP_MESSAGE
      document.body.appendChild(tipEl)
    }
    tipEl.setAttribute('data-open', 'true')
    if (hideTimer !== undefined) window.clearTimeout(hideTimer)
    hideTimer = window.setTimeout(() => {
      tipEl?.removeAttribute('data-open')
      hideTimer = undefined
    }, TIP_DURATION_MS)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isSaveShortcut(event)) return
    event.preventDefault()
    if (event.repeat) return
    if (isInEditorContext(event.target)) showTip()
  }

  window.addEventListener('keydown', onKeyDown, true)
  return () => {
    window.removeEventListener('keydown', onKeyDown, true)
    if (hideTimer !== undefined) {
      window.clearTimeout(hideTimer)
      hideTimer = undefined
    }
    tipEl?.remove()
    tipEl = null
  }
}

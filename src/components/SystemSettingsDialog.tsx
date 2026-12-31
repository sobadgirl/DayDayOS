import { useEffect, useRef } from 'react'
import type { ChatMode } from '../features/bot-mode/app-config'
import { FontSizeSettingsSection } from './FontSizeSettings'
import './system-settings.css'

export type SystemSettingsDialogProps = {
  chatMode: ChatMode
  chatModeBusy?: boolean
  chatModeError?: string
  onChatModeChange: (mode: ChatMode) => void
  onClose: () => void
}

export function SystemSettingsDialog({
  chatMode,
  chatModeBusy,
  chatModeError,
  onChatModeChange,
  onClose,
}: SystemSettingsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') {
      if (!node.open) node.showModal()
    } else {
      node.setAttribute('open', '')
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="sm-dialog sm-native fw-tree-settings-dialog"
      aria-label="设置"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === dialog.current) onClose() }}
    >
      <form method="dialog" onSubmit={event => { event.preventDefault(); onClose() }}>
        <header>
          <h2>设置</h2>
          <button type="button" className="icon-button" aria-label="关闭设置" onClick={onClose}>×</button>
        </header>

        <section className="sys-settings-section sys-settings-first" aria-label="对话模式">
          <div className="sys-settings-section-head">
            <h3>对话模式</h3>
            <span className="sys-mode-current">{chatMode === 'bot' ? 'Bot 模式' : '经典会话'}</span>
          </div>
          <p className="sys-font-desc">
            {chatMode === 'bot'
              ? '首页直连单一常驻长对话，并在界面中隐藏 default 助手与它的旧会话。'
              : '保留完整的经典首页（选择 BOT / 工作目录）以及全部多会话列表。'}
          </p>
          <div className="sys-mode-switch" role="group" aria-label="切换对话模式">
            <button
              type="button"
              aria-pressed={chatMode === 'bot'}
              disabled={chatModeBusy}
              onClick={() => { if (chatMode !== 'bot') onChatModeChange('bot') }}
            >
              <strong>Bot 模式</strong>
              <small>首页叠层卡片长对话</small>
            </button>
            <button
              type="button"
              aria-pressed={chatMode === 'session'}
              disabled={chatModeBusy}
              onClick={() => { if (chatMode !== 'session') onChatModeChange('session') }}
            >
              <strong>经典会话</strong>
              <small>完整多会话与原首页</small>
            </button>
          </div>
          {chatModeError && <p className="hs-pop-error" role="alert">{chatModeError}</p>}
        </section>

        <FontSizeSettingsSection />

        <footer>
          <button type="submit" className="primary-action">完成</button>
        </footer>
      </form>
    </dialog>
  )
}

import { Globe, MonitorSmartphone, X } from 'lucide-react'
import { FormEvent, useEffect, useRef, useState } from 'react'
import { DEFAULT_HERMES_API_ORIGIN } from '../services/auth'
import './hermes-status.css'

export type BackendSwitchDialogProps = {
  currentOrigin: string
  hasDesktopChooser?: boolean
  onSwitch: (origin: string) => Promise<void>
  onOpenChooser?: () => void
  onClose: () => void
}

export function BackendSwitchDialog({ currentOrigin, hasDesktopChooser = false, onSwitch, onOpenChooser, onClose }: BackendSwitchDialogProps) {
  const [url, setUrl] = useState(currentOrigin || DEFAULT_HERMES_API_ORIGIN)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const node = dialog.current
      if (!node) return
      if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
      else node.setAttribute('open', '')
      input.current?.select()
    })
    return () => window.clearTimeout(timer)
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = url.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError('')
    try {
      await onSwitch(trimmed)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法切换到该 Hermes 后台。')
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="hs-dialog" aria-label="切换 Hermes 后台" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
      <form className="hs-dialog-body" onSubmit={submit}>
        <div className="hs-dialog-head">
          <div>
            <h2>切换 Hermes 后台</h2>
            <p>DayDayOS 直连你选择的 Hermes 服务。切换后会重新检查连接状态与插件版本。</p>
          </div>
          <button type="button" className="hs-dialog-close" aria-label="关闭" disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <label className="hs-field">
          <span>Hermes 后台地址</span>
          <div className="login-input">
            <Globe size={16} />
            <input
              ref={input}
              type="text"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              disabled={busy}
              value={url}
              onChange={event => setUrl(event.target.value)}
              placeholder={DEFAULT_HERMES_API_ORIGIN}
            />
          </div>
        </label>

        <div className="hs-preset-row">
          <button type="button" className="hs-preset-btn" disabled={busy} onClick={() => setUrl(DEFAULT_HERMES_API_ORIGIN)}>
            本机默认 ({DEFAULT_HERMES_API_ORIGIN})
          </button>
        </div>

        <p className="hs-dialog-note">
          当前连接：<code>{currentOrigin || DEFAULT_HERMES_API_ORIGIN}</code>。若网页托管在 Hermes 插件直出或静态代理下，可能需要通过桌面端或代理配置切换远程地址。
        </p>

        {error && <div className="login-error" role="alert">{error}</div>}

        <div className="hs-dialog-footer">
          {hasDesktopChooser && onOpenChooser && (
            <button type="button" className="ghost-action" disabled={busy} onClick={() => { onClose(); onOpenChooser() }}>
              <MonitorSmartphone size={14} /> 打开连接向导
            </button>
          )}
          <div className="hs-dialog-footer-right">
            <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
            <button type="submit" className="primary-action" disabled={busy || !url.trim()}>
              {busy ? '正在切换…' : '连接并切换'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}

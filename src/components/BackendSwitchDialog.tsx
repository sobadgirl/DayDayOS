import { Globe, X } from 'lucide-react'
import { FormEvent, useEffect, useRef, useState } from 'react'
import { DEFAULT_HERMES_API_ORIGIN, HermesAuthError } from '../services/auth'
import './hermes-status.css'

export type BackendSwitchDialogProps = {
  remoteOnly?: boolean
  currentOrigin: string
  onSwitch: (origin: string) => Promise<void>
  onClose: () => void
}

export function BackendSwitchDialog({ currentOrigin, onSwitch, onClose, remoteOnly = false }: BackendSwitchDialogProps) {
  const [url, setUrl] = useState(remoteOnly ? '' : currentOrigin || DEFAULT_HERMES_API_ORIGIN)
  const title = remoteOnly ? '连接远程工作台' : '切换工作台'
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
      setError(cause instanceof HermesAuthError ? cause.message : '连接失败，请核对工作台地址后重试。')
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="hs-dialog" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
      <form className="hs-dialog-body" onSubmit={submit}>
        <div className="hs-dialog-head">
          <div>
            <h2>{title}</h2>
            <p>{remoteOnly ? '粘贴你收到的工作台地址。' : '切换后，你会看到所选工作台里的助手和项目。'}</p>
          </div>
          <button type="button" className="hs-dialog-close" aria-label="关闭" disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <label className="hs-field">
          <span>工作台地址</span>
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
              placeholder={remoteOnly ? 'https://hermes.example.com' : DEFAULT_HERMES_API_ORIGIN}
            />
          </div>
        </label>

        {!remoteOnly && <><div className="hs-preset-row">
          <button type="button" className="hs-preset-btn" disabled={busy} onClick={() => setUrl(DEFAULT_HERMES_API_ORIGIN)}>
            使用本机默认地址
          </button>
        </div>

        <p className="hs-dialog-note">
          当前工作台 <code>{currentOrigin || DEFAULT_HERMES_API_ORIGIN}</code>
        </p></>}

        {error && <div className="login-error" role="alert">{error}</div>}

        <div className="hs-dialog-footer">
          <div className="hs-dialog-footer-right">
            <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>取消</button>
            <button type="submit" className="primary-action" disabled={busy || !url.trim()}>
              {remoteOnly ? busy ? '正在连接…' : '连接远程工作台' : busy ? '正在切换…' : '连接并切换'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}

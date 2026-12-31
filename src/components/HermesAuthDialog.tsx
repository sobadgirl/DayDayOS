import { FormEvent, useEffect, useRef, useState } from 'react'
import { ArrowRight, LockKeyhole, UserRound, X } from 'lucide-react'
import { HermesAuthError, isLoopbackOrigin } from '../services/auth'
import { BrandMark } from './BrandMark'
import './hermes-status.css'

type HermesAuthFormProps = {
  currentOrigin: string
  onLogin: (username: string, password: string) => Promise<void>
  onClose?: () => void
}

function loginError(cause: unknown): string {
  if (cause instanceof HermesAuthError) {
    if (cause.status === 401) return '用户名或密码不正确，请重新输入。'
    if (cause.status === 429) return '登录次数过多，请稍后再试。'
    if (cause.status === 403) return '这个账号没有访问权限，请联系安装人员。'
  }
  return '暂时无法确认登录结果，请稍后重试。'
}

export function HermesAuthForm({ currentOrigin, onLogin, onClose }: HermesAuthFormProps) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const passwordInput = useRef<HTMLInputElement>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!username || !password || pending.current) return
    pending.current = true
    setError('')
    setBusy(true)
    try {
      await onLogin(username, password)
    } catch (cause) {
      setError(loginError(cause))
      setPassword('')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  useEffect(() => { if (error) passwordInput.current?.focus() }, [error])

  return (
    <div className={onClose ? 'login-card' : 'setup-login'}>
      {onClose && <><div className="login-card-top">
        <BrandMark />
        <button type="button" className="hs-dialog-close" aria-label="关闭" disabled={busy} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <h1>登录工作台</h1>
      <p className="login-copy">
        {currentOrigin && !isLoopbackOrigin(currentOrigin)
          ? <>使用 <code>{currentOrigin}</code> 的用户名和密码进入工作台。</>
          : '请输入你在这台电脑上使用的 Hermes 用户名和密码。'}
      </p></>}
      {error && <div className="login-error" role="alert">{error}</div>}
      <form className="login-form" onSubmit={submit}>
        <label>
          <span>用户名</span>
          <div className="login-input"><UserRound size={16} /><input disabled={busy} autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} /></div>
        </label>
        <label>
          <span>密码</span>
          <div className="login-input"><LockKeyhole size={16} /><input ref={passwordInput} disabled={busy} type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></div>
        </label>
        <button className="login-submit" type="submit" disabled={busy || !username || !password}>
          {busy ? '正在登录…' : '登录并连接'} <ArrowRight size={16} />
        </button>
      </form>
    </div>
  )
}

export function HermesAuthDialog(props: HermesAuthFormProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  function close() {
    // Native close restores focus to the button that opened this dialog before React unmounts it.
    dialog.current?.close?.()
    props.onClose()
  }
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const node = dialog.current
      if (!node) return
      if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
      else node.setAttribute('open', '')
      node.querySelector('input')?.focus()
    })
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <dialog ref={dialog} className="hs-auth-dialog" aria-label="登录工作台" onCancel={event => {
      event.preventDefault()
      if (!dialog.current?.querySelector('.hs-dialog-close:disabled')) close()
    }}>
      <HermesAuthForm {...props} onClose={close} />
    </dialog>
  )
}

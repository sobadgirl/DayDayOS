import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, ArrowRight, Globe, LockKeyhole, UserRound, X } from 'lucide-react'
import { getSavedHermesApiOrigin, type HermesAuthProvider } from '../services/auth'
import { BrandMark } from './BrandMark'
import { Select } from './ui/Select'

type LoginViewProps = {
  providers: HermesAuthProvider[]
  initialError?: string
  initialRemoteUrl?: string
  currentOrigin?: string
  onLogin: (provider: string, username: string, password: string, remoteUrl?: string) => Promise<void>
  onClose?: () => void
  onSwitchBackend?: () => void
}

export function LoginView({ providers, initialError, initialRemoteUrl, currentOrigin, onLogin, onClose, onSwitchBackend }: LoginViewProps) {
  const passwordProviders = useMemo(() => providers.filter(provider => provider.supportsPassword), [providers])
  const externalProviders = useMemo(() => providers.filter(provider => !provider.supportsPassword), [providers])
  const [provider, setProvider] = useState(passwordProviders[0]?.name ?? '')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showRemoteUrl, setShowRemoteUrl] = useState(false)
  const [remoteUrl, setRemoteUrl] = useState(initialRemoteUrl || currentOrigin || getSavedHermesApiOrigin())
  const [error, setError] = useState(initialError ?? '')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const pending = useRef(false)
  const busy = isSubmitting

  useEffect(() => {
    setProvider(current => passwordProviders.some(item => item.name === current) ? current : passwordProviders[0]?.name ?? '')
  }, [passwordProviders])
  useEffect(() => { setError(initialError ?? '') }, [initialError])
  useEffect(() => {
    if (initialRemoteUrl) setRemoteUrl(initialRemoteUrl)
  }, [initialRemoteUrl])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!provider || !username || !password || (showRemoteUrl && !remoteUrl.trim()) || pending.current) return
    pending.current = true
    setError('')
    setIsSubmitting(true)
    try {
      await (showRemoteUrl ? onLogin(provider, username, password, remoteUrl.trim()) : onLogin(provider, username, password))
    } catch (cause) {
      if (cause instanceof TypeError && /fetch|network/i.test(cause.message)) {
        setError('无法连接到 Hermes 服务，请检查网络或确认网关已启动。')
      } else {
        setError(cause instanceof Error && cause.message ? cause.message : 'Hermes 认证失败（未知错误，请稍后重试）。')
      }
    } finally {
      pending.current = false
      setIsSubmitting(false)
    }
  }

  const remoteField = showRemoteUrl ? (
    <label>
      <span>远程 Hermes 地址</span>
      <div className="login-input"><Globe size={16} /><input disabled={busy} type="text" inputMode="url" autoComplete="url" value={remoteUrl} onChange={event => setRemoteUrl(event.target.value)} placeholder={getSavedHermesApiOrigin()} /></div>
    </label>
  ) : null

  return (
    <section className="login-page">
      <div className="login-card">
        <div className="login-card-top">
          <BrandMark />
          {onClose && (
            <button type="button" className="hs-dialog-close" aria-label="返回首页" disabled={busy} onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="eyebrow">Hermes Webapp 认证</div>
        <h1>认证当前 Hermes 后端</h1>
        <p className="login-copy">
          DayDayOS 本身没有账号。{currentOrigin ? <>当前连接的 Hermes 后端（<code>{currentOrigin}</code>）开启了 Webapp 认证，</> : '当前连接的 Hermes 后端开启了 Webapp 认证，'}请输入该后端的账号信息继续。
        </p>
        {error && <div className="login-error" role="alert">{error}</div>}
        {passwordProviders.length > 0 && <form className="login-form" onSubmit={submit}>
          {remoteField}
          {passwordProviders.length > 1 && <label>
            <span>认证方式</span>
            <Select aria-label="认证方式" disabled={busy} value={provider} onChange={setProvider} options={passwordProviders.map(item => ({ value: item.name, label: item.displayName }))} />
          </label>}
          <label>
            <span>用户名</span>
            <div className="login-input"><UserRound size={16} /><input disabled={busy} autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} placeholder="输入 Hermes 用户名" /></div>
          </label>
          <label>
            <span>密码</span>
            <div className="login-input"><LockKeyhole size={16} /><input disabled={busy} type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="输入密码" /></div>
          </label>
          <button className="login-submit" type="submit" disabled={busy || !provider || !username || !password || (showRemoteUrl && !remoteUrl.trim())}>
            {isSubmitting ? '正在认证 Hermes…' : '登录 Hermes'} <ArrowRight size={16} />
          </button>
        </form>}
        {!passwordProviders.length && showRemoteUrl && <div className="login-form login-remote-solo">{remoteField}</div>}
        {externalProviders.length > 0 && <div className="login-empty login-external">
          <p>{passwordProviders.length ? '也可以使用以下方式认证' : '选择一种认证方式'}</p>
          {externalProviders.map(item => <a key={item.name} aria-disabled={busy} tabIndex={busy ? -1 : undefined} onClick={event => { if (busy) event.preventDefault() }} href={`/auth/login?provider=${encodeURIComponent(item.name)}&next=%2F`}>
            使用 {item.displayName} 登录 <ArrowRight size={15} />
          </a>)}
        </div>}
        {!providers.length && <div className="login-empty"><p>暂时无法读取可用的认证方式，或打开 Hermes 登录页。</p><a href="/login">打开 Hermes 登录页 <ArrowRight size={15} /></a></div>}
        <div className="login-remote-hint">
          {onSwitchBackend ? (
            <button type="button" className="login-remote-toggle" disabled={busy} onClick={onSwitchBackend}>
              <ArrowLeftRight size={12} /> 切换 Hermes 后台
            </button>
          ) : (
            <button type="button" className="login-remote-toggle" disabled={busy} onClick={() => setShowRemoteUrl(current => !current)}>
              {showRemoteUrl ? '收起远程 Hermes 地址' : '登录远程 Hermes'}
            </button>
          )}
          {onClose && (
            <button type="button" className="login-remote-toggle" disabled={busy} onClick={onClose}>
              暂不认证，返回首页
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

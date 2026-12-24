import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Globe, LockKeyhole, UserRound } from 'lucide-react'
import { getSavedHermesApiOrigin, type HermesAuthProvider } from '../services/auth'
import { BrandMark } from './BrandMark'
import { Select } from './ui/Select'

type LoginViewProps = {
  providers: HermesAuthProvider[]
  initialError?: string
  initialRemoteUrl?: string
  onLogin: (provider: string, username: string, password: string, remoteUrl?: string) => Promise<void>
}

export function LoginView({ providers, initialError, initialRemoteUrl, onLogin }: LoginViewProps) {
  const passwordProviders = useMemo(() => providers.filter(provider => provider.supportsPassword), [providers])
  const externalProviders = useMemo(() => providers.filter(provider => !provider.supportsPassword), [providers])
  const [provider, setProvider] = useState(passwordProviders[0]?.name ?? '')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showRemoteUrl, setShowRemoteUrl] = useState(false)
  const [remoteUrl, setRemoteUrl] = useState(initialRemoteUrl || getSavedHermesApiOrigin())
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
        setError(cause instanceof Error && cause.message ? cause.message : 'Hermes 登录失败（未知错误，请稍后重试）。')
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
        <BrandMark />
        <div className="eyebrow">DayDayOS</div>
        <h1>登录你的工作空间</h1>
        <p className="login-copy">使用 Hermes 账号登录，继续和你的 BOT 一起工作。</p>
        {error && <div className="login-error" role="alert">{error}</div>}
        {passwordProviders.length > 0 && <form className="login-form" onSubmit={submit}>
          {remoteField}
          {passwordProviders.length > 1 && <label>
            <span>登录方式</span>
            <Select aria-label="登录方式" disabled={busy} value={provider} onChange={setProvider} options={passwordProviders.map(item => ({ value: item.name, label: item.displayName }))} />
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
            {isSubmitting ? '正在连接 Hermes…' : '登录 Hermes'} <ArrowRight size={16} />
          </button>
        </form>}
        {!passwordProviders.length && showRemoteUrl && <div className="login-form login-remote-solo">{remoteField}</div>}
        {externalProviders.length > 0 && <div className="login-empty login-external">
          <p>{passwordProviders.length ? '也可以使用以下方式登录' : '选择一种登录方式'}</p>
          {externalProviders.map(item => <a key={item.name} aria-disabled={busy} tabIndex={busy ? -1 : undefined} onClick={event => { if (busy) event.preventDefault() }} href={`/auth/login?provider=${encodeURIComponent(item.name)}&next=%2F`}>
            使用 {item.displayName} 登录 <ArrowRight size={15} />
          </a>)}
        </div>}
        {!providers.length && <div className="login-empty"><p>暂时无法读取可用的登录方式，或打开 Hermes 登录页。</p><a href="/login">打开 Hermes 登录页 <ArrowRight size={15} /></a></div>}
        <div className="login-remote-hint">
          <button type="button" className="login-remote-toggle" disabled={busy} onClick={() => setShowRemoteUrl(current => !current)}>
            {showRemoteUrl ? '收起远程 Hermes 地址' : '登录远程 Hermes'}
          </button>
        </div>
      </div>
    </section>
  )
}

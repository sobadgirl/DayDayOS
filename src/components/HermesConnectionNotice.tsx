import { useState } from 'react'
import { BrandMark } from './BrandMark'
import type { HermesStatusPopoverProps, HermesStatusSnapshot } from './HermesStatusPopover'
import './hermes-status.css'

/** 只使用固定文案生成求助信息。地址、账号、原始报错和日志都不进剪贴板。 */
export function HelpAction({ message }: { message: string }) {
  const [result, setResult] = useState<'copied' | 'manual'>()
  const text = `我在使用 DayDayOS 时遇到了问题。${message}请帮我检查一下。`
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch { setResult('manual') }
  }
  if (result === 'manual') {
    return <label>请复制这段话给安装人员<input readOnly value={text} onFocus={event => event.target.select()} /></label>
  }
  return result === 'copied'
    ? <span role="status">已复制，请发给帮你安装 DayDayOS 的人。</span>
    : <button type="button" className="primary-action" onClick={copy}>复制求助信息</button>
}

function OpenDesktop() {
  const [opened, setOpened] = useState(false)
  return opened
    ? <span role="status">如果没有弹出窗口，请双击电脑上的 DayDayOS 图标。</span>
    : <a className="primary-action" href="daydayos://open" onClick={() => window.setTimeout(() => setOpened(true), 0)}>打开 DayDayOS 桌面版</a>
}

export function connectionMessage(status: HermesStatusSnapshot): string {
  switch (status.recovery) {
    case 'desktop': return '这台电脑的工作台需要用桌面版打开。'
    case 'start': return '这台电脑上的工作台还没有启动。'
    case 'starting': return '正在启动工作台…'
    case 'start_failed': return '工作台未能启动。请复制求助信息，发给帮你安装的人。'
    case 'setup': return '工作台还没有可用的登录方式。'
    case 'denied': return '当前账号没有访问工作台的权限。'
    case 'session': return '登录成功后，工作台没有保存登录状态。'
    case 'methods': return '暂时无法读取登录方式。'
    case 'local': return '暂时连不上这台电脑上的工作台。'
    case 'unavailable': return '仍然无法连接工作台。请复制求助信息，发给帮你安装的人。'
  }
  switch (status.phase) {
    case 'connecting': return '正在连接工作台…'
    case 'connected': return '工作台已连接。'
    case 'restarting': return '连接已中断，正在自动重连…'
    case 'auth_required': return status.login ? '请登录工作台。' : status.error || '登录已过期。'
    case 'plugin_missing': return '工作台还不能使用。请复制求助信息，发给帮你安装的人。'
    case 'error': return '暂时无法连接工作台，请稍后重试。'
  }
}

export function needsConnectionHelp(status: HermesStatusSnapshot) {
  return status.phase === 'plugin_missing' || status.recovery === 'setup' || status.recovery === 'denied'
    || status.recovery === 'session' || status.recovery === 'start_failed' || status.recovery === 'unavailable'
}

export function ConnectionAction({ status, onOpenAuth, onReconnect }: HermesStatusPopoverProps) {
  if (status.recovery === 'desktop') return <OpenDesktop />
  if (needsConnectionHelp(status)) {
    return <HelpAction message={connectionMessage(status)} />
  }
  if (status.phase === 'connecting' || status.phase === 'connected') return null
  if (status.phase === 'auth_required' && onOpenAuth) {
    const provider = status.login
    if (provider && !provider.supportsPassword) {
      const next = window.location.pathname
      const params = new URLSearchParams({ provider: provider.name, next })
      return <a className="primary-action" href={`/auth/login?${params}`}>使用{provider.displayName}登录</a>
    }
    return <button type="button" className="primary-action" onClick={onOpenAuth}>登录</button>
  }
  return onReconnect && <button type="button" className="primary-action" onClick={onReconnect}>
    {status.recovery === 'start' ? '启动并连接' : '重新连接'}
  </button>
}

export function HermesConnectionNotice({ initial, ...props }: HermesStatusPopoverProps & { initial?: boolean }) {
  const { status } = props
  const failed = status.phase === 'error' || status.phase === 'plugin_missing'
  if (initial) {
    return (
      <div className="hs-welcome">
        <section key={status.recovery || status.phase} role={failed ? 'alert' : 'status'}>
          <BrandMark />
          <h1>欢迎使用 DayDayOS</h1>
          <p>{connectionMessage(status)}</p>
          <ConnectionAction {...props} />
        </section>
      </div>
    )
  }
  return (
    <div className={`hermes-status-banner is-${status.phase}`} role={failed ? 'alert' : 'status'}>
      <div className="hermes-status-banner-main">
        <span className={`hs-dot is-${status.phase}`} aria-hidden="true" />
        <span>{connectionMessage(status)}</span>
      </div>
      <ConnectionAction key={status.recovery || status.phase} {...props} />
    </div>
  )
}

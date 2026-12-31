import { useState } from 'react'
import { BrandMark } from '../../components/BrandMark'
import { HermesAuthForm } from '../../components/HermesAuthDialog'
import { BackendSwitchDialog } from '../../components/BackendSwitchDialog'
import { ConnectionAction, connectionMessage } from '../../components/HermesConnectionNotice'
import type { HermesStatusPopoverProps } from '../../components/HermesStatusPopover'
import { HermesAuthError, connectHermesApi, isLoopbackOrigin, normalizeHermesApiOrigin } from '../../services/auth'
import type { ModelSelection, NativeModelRequest } from '../chat-composer/model-service'
import type { SetupController } from './useDesktopSetup'
import { SetupAction, SetupBusy, SetupFrame, SetupProgressPanel } from './SetupFrame'
import { ProviderSetup } from './ProviderSetup'

type Props = HermesStatusPopoverProps & {
  controller: SetupController
  defaultAvailable: boolean
  request: NativeModelRequest
  onLogin: (username: string, password: string) => Promise<void>
  onComplete: (selection: ModelSelection) => void
}

function RemoteLink() {
  const [open, setOpen] = useState(false)
  const connect = async (address: string) => {
    const url = normalizeHermesApiOrigin(address)
    if (isLoopbackOrigin(url)) throw new HermesAuthError('这是本机地址。要在这台电脑上安装，请点「取消」，再点「立即安装」。')
    await connectHermesApi(url)
    // Start a clean workspace identity. No local setup state or pending login
    // should be carried across to the newly selected remote target.
    window.location.reload()
  }
  return <>
    <button type="button" className="setup-link" onClick={() => setOpen(true)}>连接远程工作台</button>
    {open && <BackendSwitchDialog remoteOnly currentOrigin="" onClose={() => setOpen(false)} onSwitch={connect} />}
  </>
}

const localSteps = {
  inspect: ['正在检查这台电脑', '无法确认是否已安装 Hermes', ''],
  runtime: ['正在安装 Hermes', 'Hermes 安装未完成', ''],
  plugin: ['正在安装 DayDayOS 插件', 'DayDayOS 插件安装未完成', ''],
  connect: ['正在连接工作台', '暂时连不上工作台', ''],
}

export function DesktopSetup({ controller, status, defaultAvailable, request, onComplete, onReconnect, onOpenAuth, onLogin }: Props) {
  const { stage, setup, run, stop, log } = controller
  if (!setup || stage.kind === 'workspace') return null
  if (stage.kind === 'checking') return <div className="setup-check"><SetupBusy>正在打开 DayDayOS…</SetupBusy></div>
  if (stage.kind === 'stopping') return <div className="setup-check"><SetupBusy>正在停止安装，已完成的设置会保留…</SetupBusy></div>
  if (stage.kind === 'stopFailed') return <div className="setup-check">
    <p role="alert">暂时无法确认安装是否已停止。</p>
    <SetupAction onClick={stop}>重试停止</SetupAction>
  </div>
  if (stage.kind === 'welcome') return <main className="dd-setup setup-welcome" aria-labelledby="setup-title">
    <div className="setup-inner">
      <BrandMark />
      <h1 id="setup-title">欢迎使用 DayDayOS</h1>
      <p className="setup-subtitle">在这台电脑上设置你的 AI 助手。</p>
      {stage.stopped && <p className="setup-stopped" role="status">安装已停止，已完成的设置会保留。</p>}
      <div className="setup-welcome-actions">
        <SetupAction onClick={run}>立即安装</SetupAction>
        <RemoteLink />
      </div>
    </div>
  </main>
  if (stage.kind === 'upgrade') return <SetupFrame step="plugin" title="更新工作台插件" onStop={stop}
    action={<SetupAction onClick={run}>备份并更新</SetupAction>}>
    <p>旧版插件可能会覆盖其他助手的技能。我们会先备份原插件，再更新默认助手的插件。已有的技能和记忆会保留。</p>
  </SetupFrame>
  if (stage.kind === 'installing' || stage.kind === 'blocked') {
    const [title, failure, subtitle] = localSteps[stage.step]
    if (stage.kind === 'blocked') return <SetupFrame step={stage.step} failed title={failure}
      onStop={stop}
      action={<SetupAction onClick={run}>重新检查</SetupAction>}>
      <p role="alert">{stage.error}</p>
      {log.length > 0 && <details><summary>查看安装详情</summary><pre className="log-box">{log.join('\n')}</pre></details>}
    </SetupFrame>
    return <SetupFrame step={stage.step} title={title} subtitle={subtitle} onStop={stop}>
      <SetupProgressPanel step={stage.step} lines={log} />
    </SetupFrame>
  }
  if (stage.kind !== 'connecting') return null
  if (status.phase === 'connected' && status.origin === stage.origin && defaultAvailable) {
    return <ProviderSetup key={JSON.stringify([stage.origin, status.identity?.userId, status.identity?.provider])}
      origin={stage.origin} setup={setup} request={request} onStop={stop}
      onComplete={onComplete} onReconnect={onReconnect} />
  }
  const pending = status.phase === 'connecting' || status.phase === 'restarting'
  const unexpected = status.phase === 'connected' || (status.phase === 'auth_required' && status.origin !== stage.origin)
  const authenticate = status.phase === 'auth_required' && !unexpected
  if (authenticate && status.login?.supportsPassword) {
    return <SetupFrame step="connect" onStop={stop} title="登录工作台"
      subtitle="请输入你在这台电脑上使用的 Hermes 用户名和密码。">
      <HermesAuthForm currentOrigin={stage.origin} onLogin={onLogin} />
    </SetupFrame>
  }
  const pluginMissing = status.phase === 'plugin_missing'
  const retryConnection = status.recovery === 'unavailable' || status.recovery === 'start_failed'
  const message = retryConnection ? '工作台还没有连上。请稍后点「重新连接」。' :
    unexpected ? '暂时找不到你的默认助手，请重新连接。' :
    pluginMissing ? '请等当前任务结束后，重新打开 Hermes，再点「重新连接」。' :
    connectionMessage({ ...status, error: undefined })
  return <SetupFrame step={pluginMissing ? 'plugin' : 'connect'} failed={!pending && !authenticate} onStop={stop}
    title={pending ? '正在连接工作台' : authenticate ? '登录工作台' : pluginMissing ? 'DayDayOS 插件尚未生效' : '暂时连不上工作台'}
    action={!pending && (unexpected || pluginMissing || retryConnection
      ? <SetupAction onClick={onReconnect}>重新连接</SetupAction>
      : <ConnectionAction status={status} onReconnect={onReconnect} onOpenAuth={onOpenAuth} />)}>
    {pending ? <SetupBusy>{message}</SetupBusy> : <p role={authenticate ? 'status' : 'alert'}>{message}</p>}
  </SetupFrame>
}

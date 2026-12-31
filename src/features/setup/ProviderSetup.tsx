import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight, ExternalLink, Plus, Search } from 'lucide-react'
import { HelpAction } from '../../components/HermesConnectionNotice'
import type { DesktopSetupBridge } from '../../services/desktop'
import type { ModelSelection, NativeModelRequest } from '../chat-composer/model-service'
import { BotProviderImport, type BotRef } from '../bot-directory/BotProviderImport'
import { createProviderSetup, ProviderSetupError, type ExistingService, type ProviderChoice, type ProviderStep } from './provider'
import { SetupAction, SetupBusy, SetupFrame } from './SetupFrame'
import { SetupConversation } from './SetupConversation'

type Props = {
  request: NativeModelRequest
  origin: string
  onStop: () => void
  onReconnect?: () => void
  onComplete: (selection: ModelSelection) => void
} & (
  | { setup: DesktopSetupBridge; settings?: never }
  | { setup?: never; settings: { mode: 'add' | 'import'; target: BotRef; bots: readonly BotRef[] } }
)
type Api = ReturnType<typeof createProviderSetup>
type Screen = Exclude<ProviderStep, { kind: 'choose' }>
  | { kind: 'busy'; message: string }
  | { kind: 'import' }
  | { kind: 'choices'; rows: ProviderChoice[]; canReturn?: boolean; search: string }
  | { kind: 'problem'; error: ProviderSetupError }
type Task = (api: Api) => Promise<ProviderStep>
const methods = { oauth: '账号登录', apiKey: 'API 密钥', custom: '服务地址', unsupported: '暂不可用' }
const openLogin = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

function Selection({ label, model }: { label: string; model?: string }) {
  return <><span>当前选择</span><strong>{label}{model && <> · {model}</>}</strong></>
}

function ExistingServices({ services, picked, onPick, onAdd }: {
  services: ExistingService[]; picked: string; onPick: (provider: string) => void; onAdd: () => void
}) {
  return <>
    <div className="setup-existing-head">
      <h2 id="setup-existing-title">已有 AI 服务</h2>
      <button type="button" className="setup-link" onClick={onAdd}><Plus size={16} aria-hidden />添加 AI 服务</button>
    </div>
    <div className="setup-existing" role="radiogroup" aria-labelledby="setup-existing-title">
      {services.map(service => <label key={service.provider}>
        <input type="radio" name="setup-provider" checked={picked === service.provider}
          onChange={() => onPick(service.provider)} />
        <span className="setup-existing-name"><strong>{service.label}</strong>
          {service.needsLogin && <span>需要重新连接</span>}
        </span>
        {service.current && <span className="setup-current">当前默认</span>}
      </label>)}
    </div>
  </>
}

function Services({ rows, initialSearch, onSelect }: { rows: ProviderChoice[]; initialSearch: string; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState(initialSearch)
  const query = search.trim().toLowerCase()
  const choices = rows.filter(row => [row.label, row.provider, row.methodLabel ?? methods[row.method],
    row.provider === 'anthropic' ? 'Claude' : ''].join(' ').toLowerCase().includes(query))
  return <>
    <label className="setup-search"><Search size={16} aria-hidden />
      <input type="search" placeholder="搜索 AI 服务" aria-label="搜索 AI 服务" value={search} onChange={event => setSearch(event.target.value)} />
    </label>
    <ul key={query} className="setup-providers" aria-label="AI 服务">
      {choices.map(row => <li key={row.id}>
        <button onClick={() => onSelect(row.id)} type="button">
          <strong>{row.label}</strong>
          {row.connected && <span className="setup-connected">已连接</span>}
          <span>{row.methodLabel ?? methods[row.method]}</span>
          <ChevronRight aria-hidden size={15} />
        </button>
      </li>)}
      {!choices.length && <li><p role="status">找不到这项服务，请换个名称试试。</p></li>}
    </ul>
  </>
}

function ServiceForm({ id, step, forBot, onSubmit }: { id: string; step: Extract<ProviderStep, { kind: 'connect' }>; forBot: boolean; onSubmit: (task: Task) => void }) {
  const custom = step.method === 'custom'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const apiKey = String(data.get('apiKey') ?? '')
    const url = String(data.get('url') ?? '')
    const model = String(data.get('model') ?? '')
    form.reset()
    onSubmit(api => custom ? api.custom({ url, model, apiKey }) : api.start(apiKey))
  }
  return <form id={id} className="setup-fields" autoComplete="off" onSubmit={submit}>
    {custom && <label>服务地址<input type="url" name="url" required spellCheck={false} placeholder="粘贴你的 AI 服务地址" /></label>}
    <label>API 密钥{custom && '（可选）'}<input type="password" name="apiKey" required={!custom}
      autoComplete="new-password" placeholder="粘贴服务商提供的 API Key" /></label>
    {custom && <label>模型名称<input name="model" placeholder="仅有一个模型时可留空" spellCheck={false} /></label>}
    <p>{forBot
      ? step.shared ? '更换密钥会影响这个助手中使用同一密钥的其他服务。' : '密钥将保存在这个助手的设置里。'
      : step.shared ? '更换密钥会影响共用它的其他助手。' : '密钥会保存在这台电脑上，其他助手也可以使用。'}</p>
  </form>
}

export function ProviderSetup({ request, origin, setup, settings, onStop, onComplete, onReconnect }: Props) {
  const uid = useId()
  const formId = settings ? uid : 'setup-service'
  const profile = settings?.target.id
  const mode = settings?.mode
  const [screen, setScreen] = useState<Screen>({ kind: 'busy', message: settings ? '正在读取 AI 服务…' : '正在检查默认助手…' })
  const [phase, setPhase] = useState<'provider' | 'verify'>('provider')
  const [picked, setPicked] = useState('')
  const [model, setModel] = useState('')
  const session = useRef<Api | null>(null)
  const running = useRef<symbol | null>(null)

  // One attempt owns one verified connection. Do not resume an old poll or
  // dispatch a write after the user changes the account or leaves the step.
  async function run(task: Task, message: string) {
    const api = session.current
    if (!api || running.current) return
    const attempt = running.current = Symbol()
    const current = () => session.current === api && running.current === attempt
    setPhase('provider')
    setScreen({ kind: 'busy', message })
    try {
      let step = await task(api)
      if (!current()) return
      if (step.kind === 'waiting') {
        setScreen(step)
        openLogin(step.url)
        step = await api.poll()
        if (!current()) return
      }
      if (step.kind === 'ready' && settings) {
        onComplete(step)
      } else if (step.kind === 'choose') {
        setPhase('provider')
        const rows = await api.list()
        if (current()) setScreen({ kind: 'choices', rows, canReturn: step.canReturn,
          search: rows.find(row => row.provider === step.reconnect)?.label ?? '' })
      } else {
        if (step.kind === 'existing') setPicked(step.services.find(service => service.current)?.provider ?? '')
        if (step.kind === 'configure') setModel(step.model)
        setScreen(step)
      }
    } catch (cause) {
      if (!current()) return
      const error = cause instanceof ProviderSetupError ? cause : new ProviderSetupError('暂时无法确认设置结果，请重新检查。')
      setScreen({ kind: 'problem', error })
    } finally {
      if (current()) running.current = null
    }
  }

  function reselect() {
    running.current = null
    if (mode === 'import') {
      const api = session.current
      if (!api) return
      void api.cancel().then(() => {
        if (session.current === api && !running.current) setScreen({ kind: 'import' })
      })
      return
    }
    void run(async api => {
      await api.cancel()
      return api.reselect()
    }, '正在读取 AI 服务…')
  }
  useEffect(() => {
    const api: Api = createProviderSetup({ request, origin, profile, isCurrent: () => session.current === api,
      onVerify: () => {
        if (session.current !== api || !running.current) return
        setPhase('verify')
        setScreen({ kind: 'busy', message: profile ? '正在检查所选模型…' : '正在检查默认助手能否使用所选模型…' })
      },
    })
    session.current = api
    if (mode === 'import') setScreen({ kind: 'import' })
    else if (mode === 'add') void run(async () => ({ kind: 'choose' }), '正在读取 AI 服务…')
    else void run(client => client.inspect(), '正在检查默认助手…')
    return () => {
      session.current = null
      running.current = null
      void api.cancel()
    }
  }, [request, origin, setup, profile, mode])

  function stop() {
    running.current = null
    void session.current?.cancel()
    onStop()
  }

  const back = <button className="setup-link" type="button" onClick={reselect}>
    <ArrowLeft size={15} aria-hidden />{screen.kind === 'waiting' ? '取消授权并返回' : '重新选择 AI 服务'}</button>
  const retry = () => void run(api => api.retry(), '正在核对现有设置…')
  let title = '配置 AI 服务'
  let subtitle = ''
  let content: ReactNode, action: ReactNode, secondary: ReactNode, selection: ReactNode
  switch (screen.kind) {
    case 'busy':
      if (phase === 'verify') title = '正在检查模型'
      content = <SetupBusy>{screen.message}</SetupBusy>
      break
    case 'import':
      if (!settings || !session.current) return null
      title = '从其他助手导入'
      content = <BotProviderImport target={settings.target} bots={settings.bots} load={session.current.importChoices}
        onImport={(source, id) => void run(api => api.importProvider(source, id), '正在连接 AI 服务…')} />
      break
    case 'existing': {
      const choice = screen.services.find(service => service.provider === picked)
      const keep = choice?.current && choice.model && !choice.needsLogin
      title = '选择 AI 服务'
      subtitle = settings ? '请选择这个助手要使用的 AI 服务。'
        : keep ? '已选中默认助手正在使用的服务和模型。' : '请选择默认助手要使用的 AI 服务。'
      if (choice) selection = <Selection label={choice.label} model={choice.model} />
      content = <ExistingServices services={screen.services} picked={picked} onPick={setPicked}
        onAdd={() => void run(async () => ({ kind: 'choose', canReturn: true }), '正在读取 AI 服务…')} />
      action = <SetupAction disabled={!choice} onClick={() => void run(api => api.useExisting(picked), '正在检查这项服务…')}>
        {choice?.needsLogin ? '重新连接' : keep && settings ? '保留当前模型' : keep || !choice ? '下一步' : '选择模型'}
      </SetupAction>
      break
    }
    case 'choices':
      title = screen.canReturn || settings ? screen.search ? '重新连接 AI 服务' : '添加 AI 服务' : '选择 AI 服务'
      subtitle = '请选择你已经在用的 AI 服务。'
      if (screen.canReturn) secondary = <button className="setup-link" type="button" onClick={reselect}>
        <ArrowLeft size={15} aria-hidden />返回已有服务</button>
      content = <Services rows={screen.rows} initialSearch={screen.search}
        onSelect={id => void run(api => api.select(id), '正在检查这项服务…')} />
      break
    case 'connect':
      title = '连接 ' + screen.label
      secondary = back
      if (screen.method === 'oauth') {
        if (settings) subtitle = '部分服务会在多个助手之间共用登录状态。'
        content = <p>点击登录后，请在浏览器中完成授权，再回到这里继续。</p>
        action = <SetupAction onClick={() => void run(api => api.start(), '正在打开授权页面…')}>登录 {screen.label}</SetupAction>
      } else {
        if (settings && screen.method === 'custom') subtitle = '连接后，这个助手的新对话将使用你填写的模型。'
        content = <ServiceForm id={formId} forBot={!!settings} step={screen} onSubmit={task => void run(task, '正在检查并连接服务…')} />
        action = <SetupAction form={formId}>{screen.method === 'custom' ? '连接并使用' : '验证并连接'}</SetupAction>
      }
      break
    case 'waiting':
      title = '登录 ' + screen.label
      subtitle = '在浏览器中完成授权后，这里会自动继续。'
      secondary = back
      content = <>
        {screen.code && <><h2>在服务商的网页输入此验证码</h2><code className="setup-code">{screen.code}</code></>}
        <SetupBusy>等待你完成授权…</SetupBusy>
        <button className="setup-link" type="button" onClick={() => openLogin(screen.url)}>重新打开授权页 <ExternalLink size={14} aria-hidden /></button>
      </>
      break
    case 'configure':
      title = '设置默认模型'
      selection = <Selection label={screen.label} model={model} />
      subtitle = settings ? `已连接 ${screen.label}。设为默认后，新对话将使用这个模型。`
        : '默认助手将使用 ' + screen.label + '，之后可以在工作台里更换模型。'
      secondary = back
      content = <div className="setup-fields"><label>默认模型
        <select value={model} onChange={event => setModel(event.target.value)}>
          {!screen.model && <option value="" disabled>请选择模型</option>}
          {screen.models.map(id => <option value={id} key={id}>{id}{mode !== 'import' && id === screen.model && screen.models.length > 1 ? '（推荐）' : ''}</option>)}
        </select>
      </label>
        {screen.keyVerified === false && <p>{settings ? '请在新对话中发送一条消息，确认密钥是否可用。' : '下一步发送消息后，就能确认密钥是否可用。'}</p>}
      </div>
      action = <SetupAction disabled={!model} onClick={() => void run(api => api.finish(false, undefined, model), '正在保存并核对默认模型…')}>{settings ? '设为默认模型' : '设为默认并继续'}</SetupAction>
      break
    case 'confirm':
      title = '确认使用这个模型'
      subtitle = screen.label + ' · ' + screen.model
      secondary = back
      content = <p role="alert">{screen.message}</p>
      action = <SetupAction onClick={() => void run(api => api.finish(true), '正在保存并核对默认模型…')}>确认使用</SetupAction>
      break
    case 'problem':
      title = phase === 'verify' ? '未能验证 AI 服务' : '暂时无法连接 AI 服务'
      content = <p role="alert">{screen.error.message}</p>
      secondary = screen.error.action === 'choose' ? undefined : back
      action = screen.error.action === 'choose' ? <SetupAction onClick={reselect}>重新选择 AI 服务</SetupAction>
        : screen.error.action === 'help' ? <HelpAction message={screen.error.message} />
        : screen.error.action === 'reconnect' && onReconnect ? <SetupAction onClick={onReconnect}>重新连接工作台</SetupAction>
        : <SetupAction onClick={retry}>重新检查</SetupAction>
      break
    case 'ready':
      if (!setup) return null
      return <SetupConversation api={session.current!} selection={screen} setup={setup} origin={origin}
        onStop={stop} onReselect={reselect} onReconnect={onReconnect} onComplete={onComplete} />
  }
  if (settings) return <section className="bd-provider-editor" aria-label={title}>
    <button type="button" className="setup-link" onClick={stop} disabled={screen.kind === 'busy'}>
      <ArrowLeft size={15} aria-hidden />{screen.kind === 'waiting' ? '取消授权并返回' : '返回基本设置'}
    </button>
    <header><h3>{title}</h3><p>当前助手 · {settings.target.name}{settings.target.name !== profile && `（${profile}）`}</p></header>
    {subtitle && <p>{subtitle}</p>}
    {content}
    {(secondary || action) && screen.kind !== 'waiting' && <div className="bd-settings-actions">
      {screen.kind === 'configure' ? <button type="button" className="ghost-action" onClick={stop}>暂不更换模型</button> : secondary}
      {action}
    </div>}
  </section>
  return <SetupFrame step={phase} onStop={stop}
    failed={screen.kind === 'problem'} title={title} subtitle={subtitle}
    selection={selection} secondary={secondary} action={action}>{content}</SetupFrame>
}

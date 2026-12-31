import { useEffect, useId, useState } from 'react'
import { Select } from '../../components/ui/Select'
import type { Bot } from '../../domain/types'
import { ProviderSetupError, type ImportChoice } from '../setup/provider'
import { SetupAction, SetupBusy } from '../setup/SetupFrame'

export type BotRef = Pick<Bot, 'id' | 'name'> & { isHome?: boolean }
type Props = {
  target: BotRef
  bots: readonly BotRef[]
  load: (source: string, signal: AbortSignal) => Promise<ImportChoice[]>
  onImport: (source: string, service: string) => void
}

const actions = { import: '确认导入', reuse: '使用已有连接', login: '继续登录', unavailable: '无法导入' }
const identify = (bot: BotRef) => bot.isHome || bot.name === bot.id ? bot.name : `${bot.name}（${bot.id}）`

export function BotProviderImport({ target, bots, load, onImport }: Props) {
  const uid = useId()
  const [source, setSource] = useState('')
  const [choices, setChoices] = useState<ImportChoice[]>()
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const sources = bots.filter(bot => bot.id !== target.id)
  const from = sources.find(bot => bot.id === source)
  const choice = choices?.find(item => item.id === selected && item.method !== 'unavailable')

  useEffect(() => {
    if (!from) return
    const controller = new AbortController()
    const { signal } = controller
    load(from.id, signal).then(rows => {
      if (!signal.aborted) setChoices(rows)
    }, cause => {
      if (!signal.aborted) setError(cause instanceof ProviderSetupError ? cause.message : '暂时无法读取这个助手的 AI 服务。')
    })
    return () => controller.abort()
  }, [from?.id, load, retry])

  if (!sources.length) return <p role="status">还没有其他助手。请返回基本设置，直接添加 AI 服务。</p>
  return <>
    <div className="bd-provider-source">
      <label htmlFor={uid}>来源助手</label>
      <Select id={uid} aria-label="来源助手" value={from?.id ?? ''} placeholder="选择一个助手" searchable
        disabled={!!from && !choices && !error}
        options={sources.map(bot => ({ value: bot.id, label: bot.name, description: bot.isHome ? '安装时设置的助手' : bot.name !== bot.id ? bot.id : undefined }))}
        onChange={id => {
          if (id === source) return
          setChoices(undefined); setSelected(''); setError(''); setSource(id)
        }} />
    </div>
    {from && (error ? <>
      <p role="alert">{error}</p>
      <button className="ghost-action" type="button" onClick={() => { setError(''); setRetry(value => value + 1) }}>重新读取</button>
    </> : !choices ? <SetupBusy>正在读取 AI 服务…</SetupBusy>
      : !choices.length ? <p role="status">这个助手还没有可导入的 AI 服务，请换一个助手。</p>
      : <>
        <div className="setup-existing" role="radiogroup" aria-label="选择要导入的 AI 服务">
          {choices.map(item => <label key={item.id}>
            <input type="radio" name={uid} checked={item.id === selected} disabled={item.method === 'unavailable'}
              onChange={() => setSelected(item.id)} />
            <span className="setup-existing-name"><strong>{item.label}</strong>{item.model && <span>{item.model}</span>}</span>
            <span className="setup-current">{item.method === 'unavailable' ? '无法导入' : item.current ? '来源助手的默认服务' : ''}</span>
          </label>)}
        </div>
        {choice && <>
          <p className="bd-provider-summary" role="status">
            {choice.method === 'import' && <>将「{identify(from)}」的 {choice.label} 添加到「{identify(target)}」。两个助手可能共用同一账号的额度。来源助手的设置保持不变。</>}
            {choice.method === 'reuse' && <>「{identify(target)}」已连接 {choice.label}。将使用自己的连接，不会替换为「{identify(from)}」的账号。</>}
            {choice.method === 'login' && <>「{identify(from)}」的 {choice.label} 需要重新授权。请为「{identify(target)}」登录，不会复制登录信息。</>}
          </p>
          <div className="bd-settings-actions">
            <SetupAction onClick={() => onImport(from.id, choice.id)}>{actions[choice.method]}</SetupAction>
          </div>
        </>}
        {choices.every(item => item.method === 'unavailable') && <p role="status">这些服务无法直接导入，请返回基本设置，选择「添加 AI 服务」。</p>}
      </>)}
  </>
}

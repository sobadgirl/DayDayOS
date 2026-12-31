import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, LoaderCircle, Square } from 'lucide-react'
import { BrandMark } from '../../components/BrandMark'
import type { LocalStep } from '../../services/desktop'
import './setup.css'

const steps = {
  inspect: '检查是否已安装 Hermes',
  runtime: '安装 Hermes',
  plugin: '安装并启用 DayDayOS 插件',
  connect: '启动并连接工作台',
  provider: '为默认助手选择 AI 服务',
  verify: '验证 AI 服务',
  save: '保存设置',
  enter: '进入 DayDayOS',
}
const order = Object.keys(steps) as (keyof typeof steps)[]

// DayDayOS Setup (desktop/connect.html): keep the brand, stepper, progress
// and log panels inside the same trusted window as the workspace.
type Props = {
  step: keyof typeof steps
  title: string
  subtitle?: string
  children: ReactNode
  selection?: ReactNode
  action?: ReactNode
  secondary?: ReactNode
  failed?: boolean
  onStop?: () => void
}
export function SetupFrame({ step, title, subtitle, children, selection, action, secondary, failed, onStop }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const current = order.indexOf(step)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [title])
  return <main className="dd-setup" aria-labelledby="setup-title">
    <div className="setup-inner" id="setup-view">
      <BrandMark />
      <div className="setup-eyebrow">第 {current + 1} / {order.length} 步</div>
      <h1 id="setup-title" tabIndex={-1} ref={heading}>{title}</h1>
      {subtitle && <p className="setup-subtitle">{subtitle}</p>}
      <div className="setup-layout">
        <section className="stepper-panel" aria-label="安装步骤">
          <ol className="stepper">
            {order.map((key, index) => {
              const status = index < current ? 'done' : key === step ? failed ? 'error' : 'running' : 'pending'
              return <li key={key} className="step" data-status={status} aria-current={key === step ? 'step' : undefined}>
                <span className="step-dot" aria-hidden>{status === 'done' ? <Check size={14} /> : status === 'error' ? '!' : index + 1}</span>
                {steps[key]}
              </li>
            })}
          </ol>
        </section>
        <section className="log-panel">{children}</section>
      </div>
      <footer className="setup-footer">
        {onStop && <button type="button" className="setup-stop" onClick={onStop}>
          <Square size={13} aria-hidden />停止安装
        </button>}
        {selection && <div className="setup-selection" role="status" aria-atomic="true">{selection}</div>}
        <div className="setup-actions">{secondary}{action}</div>
      </footer>
    </div>
  </main>
}

export function SetupAction({ children, onClick, disabled, form }: { children: ReactNode; onClick?: () => void; disabled?: boolean; form?: string }) {
  return <button type={form ? 'submit' : 'button'} form={form} className="primary-action" disabled={disabled} onClick={onClick}>
    {children}<ChevronRight size={16} aria-hidden />
  </button>
}

export function SetupBusy({ children }: { children: ReactNode }) {
  return <p className="setup-live" role="status"><LoaderCircle size={16} aria-hidden className="hl-chat-spinner" />{children}</p>
}

export function SetupProgressPanel({ step, lines }: { step: LocalStep; lines: string[] }) {
  const [seconds, setSeconds] = useState(0)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const copy = async () => {
    try { await navigator.clipboard.writeText(lines.join('\n')); setCopied('已复制') }
    catch { setCopied('请手动选择日志复制') }
  }
  return <>
    <div className="log-head"><h2>安装进度</h2>
      <span>{[Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')}</span></div>
    <progress aria-label="安装进度" value={order.indexOf(step)} max={order.length} />
    <SetupBusy>{step === 'connect' ? '正在启动这台电脑上的 Hermes…' : lines.at(-1) || '正在' + steps[step] + '…'}</SetupBusy>
    {lines.length > 0 && <details><summary>查看安装详情</summary>
      <pre className="log-box">{lines.join('\n')}</pre>
      <button className="setup-link" type="button" onClick={() => void copy()}>{copied || '复制详情'}</button>
    </details>}
  </>
}

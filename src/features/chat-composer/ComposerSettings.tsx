import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Popover as Radix } from 'radix-ui'
import { compactNumber, DEFAULT_REASONING_EFFORT, REASONING_EFFORTS } from '@hermes/shared'
import { Check, ChevronDown, RefreshCw, ShieldCheck } from 'lucide-react'
import { loadModelCatalog, type ModelOption, type NativeModelRequest } from './model-service'
import { compressSession, readContextBreakdown, readContextUsage, readEditPolicy, readSessionSettings, setEditPolicy, type EditPolicy, type ContextBreakdown, type ContextUsage, type SessionSettings, type SpeedTier } from './session-controls'
import { speedLabel, type useSessionCommand } from './useSessionCommand'
import './composer-controls.css'

export const EFFORT_LABELS: Record<string, string> = { none: '关闭', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高', ultra: 'Ultra' }
/** Desktop's category names (its zh strings); an unknown id keeps Hermes' own label. */
const CATEGORY_LABELS: Record<string, string> = { system_prompt: '系统提示词', tool_definitions: '工具定义', rules: '规则', skills: '技能', mcp: 'MCP', subagent_definitions: '子代理定义', memory: '记忆', conversation: '对话' }
const effortLabel = (effort: string) => EFFORT_LABELS[effort] ?? effort

function effortBars(effort: string): number {
  switch (effort) {
    case 'none': return 0
    case 'minimal': return 1
    case 'low': return 2
    case 'high':
    case 'xhigh':
    case 'max':
    case 'ultra': return 4
    case 'medium':
    default: return 3
  }
}

function SignalStrengthIcon({ level }: { level: number }) {
  const heights = [3.5, 6, 8.5, 11]
  return (
    <svg className="composer-signal-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      {heights.map((h, i) => (
        <rect
          key={i}
          x={1.25 + i * 3.15}
          y={12.5 - h}
          width="2.1"
          height={h}
          rx="0.9"
          fill="currentColor"
          opacity={level === 0 ? 0.22 : i < level ? 1 : 0.25}
        />
      ))}
      {level === 0 && (
        <line x1="1.5" y1="12.5" x2="12.5" y2="1.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      )}
    </svg>
  )
}

type Props = {
  request: NativeModelRequest
  profile: string
  sessionId?: string
  /** An existing conversation whose runtime is not attached yet must not be edited as a draft. */
  existingSession?: boolean
  command: ReturnType<typeof useSessionCommand>
  disabled?: boolean
  running?: boolean
}

/** One popover button: closes on Escape or an outside press and gives focus back. */
function Popover({ name, label, title, ariaLabel, disabled, children, onOpen }: { name: string; label: ReactNode; title: string; ariaLabel?: string; disabled?: boolean; children: (close: () => void) => ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const changeOpen = (next: boolean) => {
    if (next) {
      // An expanded composer lives in the browser top layer, above body portals.
      setContainer(trigger.current?.closest<HTMLElement>('.native-composer.is-expanded') ?? null)
      onOpen?.()
    }
    setOpen(next)
  }
  return <div className={`composer-popover composer-popover-${name}`}>
    <Radix.Root open={open} onOpenChange={changeOpen}>
      <Radix.Trigger ref={trigger} type="button" className="composer-pill is-icon" aria-label={ariaLabel ?? title} title={title} disabled={disabled}>{label}</Radix.Trigger>
      <Radix.Portal container={container}>
        <Radix.Content className={`composer-panel composer-panel-${name}`} aria-label={ariaLabel ?? title}
          side="top" align="end" sideOffset={6} collisionPadding={12}
          onEscapeKeyDown={event => { if (event.isComposing) event.preventDefault() }}>
          {children(() => setOpen(false))}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  </div>
}

/** Model, thinking/speed and context controls — Desktop's composer pills plus its context meter. */
export function ComposerSettings({ request, profile, sessionId, existingSession = false, command, disabled = false, running = false }: Props) {
  const [settings, setSettings] = useState<SessionSettings>()
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const scope = JSON.stringify([profile, sessionId ?? null])
  const loadedScope = useRef('')
  const waiting = existingSession && !sessionId

  useEffect(() => {
    if (loadedScope.current !== scope) { loadedScope.current = scope; setSettings(undefined) }
    setFailed(false)
    if (!profile || waiting) return
    let current = true
    void readSessionSettings(request, profile, sessionId).then(result => {
      if (!current) return
      setSettings(result)
      if (result.showReasoning !== undefined) command.setReasoningVisibility(result.showReasoning)
    })
      .catch(() => { if (current) setFailed(true) })
    return () => { current = false }
    // A finished turn can apply a deferred pick, so `running` re-reads too.
  }, [request, scope, waiting, reload, command.applied, running])

  const draftModel = sessionId ? undefined : command.draftModel
  const options = settings?.catalog.options ?? []
  const picked: ModelOption | undefined = draftModel
    ? options.find(option => option.model === draftModel.model && option.provider === draftModel.provider)
    : options.find(option => option.current)
  const model = draftModel?.model ?? settings?.catalog.current?.model
  const effort = (sessionId ? undefined : command.draftReasoning) ?? settings?.effort ?? ''
  const tier: SpeedTier = (sessionId ? undefined : command.draftSpeed) ?? settings?.tier ?? 'normal'
  // For a new conversation the picked model, not the profile default, decides what is offered.
  const tiers: SpeedTier[] = draftModel
    ? picked?.fast ? ['normal', 'fast', ...(picked.ultrafast ? ['ultrafast' as const] : [])] : []
    : settings?.tiers ?? []
  const canReason = draftModel ? picked?.reasoning !== false : settings?.canReason !== false
  const canDisable = draftModel ? picked?.canDisableReasoning !== false : settings?.canDisableReasoning !== false
  const thinking = effort !== 'none'
  const locked = disabled || waiting || command.busy || command.uncertain || Boolean(command.confirmation) || running

  const refresh = async () => {
    setRefreshing(true)
    try {
      const catalog = await loadModelCatalog(request, profile, sessionId, true)
      setSettings(value => value ? { ...value, catalog } : value)
      setFailed(false)
    } catch { setFailed(true) } finally { setRefreshing(false) }
  }
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = options.filter(option => terms.every(term => `${option.model} ${option.provider} ${option.providerName}`.toLowerCase().includes(term)))
  const providers = [...new Set(matches.map(option => option.provider))]
  const retry = <div role="alert" className="composer-panel-note">暂时无法读取模型和思考设置。<button type="button" onClick={() => setReload(value => value + 1)}>重试</button></div>
  const scopeNote = sessionId ? '只修改当前会话' : '随下一次发送创建的新会话生效'

  return <div className="composer-settings" aria-label="会话设置">
    <Popover name="model" ariaLabel="选择模型" title={`模型：${model ?? (failed ? '模型不可用' : '读取模型…')}`} disabled={disabled || waiting || !profile} onOpen={() => setQuery('')} label={<span className="composer-pill-model">{model ?? (failed ? '模型不可用' : '读取模型…')}</span>}>{close => <>
      {failed ? retry : !settings ? <p role="status" className="composer-panel-note">正在读取模型目录…</p> : <>
        <input autoFocus aria-label="搜索模型" placeholder="搜索模型或服务商…" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
        <div className="composer-panel-scroll">
          {providers.map(provider => <div key={provider} role="group" aria-label={matches.find(option => option.provider === provider)!.providerName}>
            <div className="composer-panel-label">{matches.find(option => option.provider === provider)!.providerName}</div>
            {matches.filter(option => option.provider === provider).map(option => {
              const selected = option === picked
              return <button type="button" key={option.model} className="composer-panel-row" aria-pressed={selected} disabled={locked || option.unavailable} title={option.unavailable ? option.warning ?? '暂不可用' : option.model}
                onClick={() => { close(); if (!selected) void command.pickModel({ model: option.model, provider: option.provider }) }}>
                <span>{option.model}{option.unavailable && <small>暂不可用</small>}</span>{selected && <Check size={14} aria-hidden="true" />}
              </button>
            })}
          </div>)}
          {!matches.length && <p className="composer-panel-note">没有匹配的模型。</p>}
        </div>
      </>}
      <button type="button" className="composer-panel-row composer-panel-footer" disabled={refreshing} onClick={() => void refresh()}><span><RefreshCw size={13} aria-hidden="true" /> {refreshing ? '正在刷新…' : '刷新模型列表'}</span></button>
      <p className="composer-panel-note">{running ? '回复进行中，结束后可切换。' : scopeNote}</p>
    </>}</Popover>

    {(canReason || tiers.length > 0 || !settings) && <Popover name="reasoning" ariaLabel="思考深度与速度" title={`思考：${!canReason || !thinking ? '关闭' : effort ? effortLabel(effort) : '默认'}${tier !== 'normal' ? ` · ${speedLabel(tier)}` : ''}`} disabled={disabled || waiting || !profile} label={<SignalStrengthIcon level={!canReason ? 0 : effortBars(effort)} />}>{() => <>
      {failed ? retry : !settings ? <p role="status" className="composer-panel-note">正在读取…</p> : <>
        {canReason && canDisable && <label className="composer-panel-row"><span>启用思考</span><input type="checkbox" role="switch" checked={thinking} disabled={locked} onChange={event => void command.pickReasoning(event.target.checked ? DEFAULT_REASONING_EFFORT : 'none')} /></label>}
        {tiers.length > 0 && <fieldset disabled={locked}><legend>速度</legend>{tiers.map(value => <label key={value} className="composer-panel-row"><span>{speedLabel(value)}</span><input type="radio" name={`speed-${scope}`} checked={tier === value} onChange={() => void command.pickSpeed(value)} /></label>)}</fieldset>}
        {canReason && <fieldset disabled={locked}><legend>思考深度</legend>{REASONING_EFFORTS.map(value => <label key={value} className="composer-panel-row"><span>{effortLabel(value)}<small>{value}</small></span><input type="radio" name={`effort-${scope}`} checked={effort === value} onChange={() => void command.pickReasoning(value)} /></label>)}</fieldset>}
      </>}
      <p className="composer-panel-note">{running ? '回复进行中，结束后可调整。' : `${scopeNote}；实际档位按模型支持生效。`}</p>
    </>}</Popover>}

    {sessionId && <EditPolicyControl request={request} profile={profile} sessionId={sessionId} running={running} disabled={disabled} />}

    {sessionId && <ContextMeter request={request} profile={profile} sessionId={sessionId} running={running} disabled={disabled} />}
  </div>
}

function ContextMeter({ request, profile, sessionId, running, disabled }: { request: NativeModelRequest; profile: string; sessionId: string; running: boolean; disabled: boolean }) {
  const [usage, setUsage] = useState<ContextUsage>()
  const [breakdown, setBreakdown] = useState<ContextBreakdown>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)
  const [compressing, setCompressing] = useState(false)
  const [reload, setReload] = useState(0)
  const scope = JSON.stringify([profile, sessionId])
  const live = useRef(scope)
  live.current = scope
  useEffect(() => { setUsage(undefined); setBreakdown(undefined); setResult([]); setConfirming(false); setCompressing(false) }, [scope])
  useEffect(() => {
    let current = true
    setError('')
    void readContextUsage(request, profile, sessionId).then(value => { if (current) setUsage(value) })
      .catch(() => { if (current) setError('暂时无法读取上下文用量。') })
    return () => { current = false }
  }, [request, scope, running, reload])
  // As in Desktop: read as soon as the meter is on screen and again when a turn ends.
  // Mid-turn the transcript keeps moving, so the earlier categories are dropped.
  useEffect(() => {
    if (running) { setBreakdown(undefined); setLoading(false); return }
    let current = true
    setLoading(true)
    void readContextBreakdown(request, profile, sessionId).then(value => { if (current) setBreakdown(value) })
      // A failed re-read must not leave numbers from before a turn or compression on screen.
      .catch(() => { if (current) setBreakdown(undefined) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [request, scope, running, reload])
  const compress = async () => {
    const started = scope
    setConfirming(false); setCompressing(true); setError(''); setResult([])
    try {
      const outcome = await compressSession(request, profile, sessionId)
      if (live.current !== started) return
      setResult(outcome.lines); setReload(value => value + 1)
    } catch {
      if (live.current === started) setError('没有收到压缩结果。请刷新历史核实后再决定是否重试。')
    } finally { if (live.current === started) setCompressing(false) }
  }
  // The breakdown wins when it knows the window; otherwise the session's own counters.
  const used = breakdown?.used ?? usage?.used
  const max = breakdown?.max ?? usage?.max
  const mark = breakdown?.used !== undefined && breakdown.estimated ? '~' : ''
  const percent = used !== undefined && max ? Math.max(0, Math.min(100, Math.round(used / max * 100))) : undefined
  const categories = breakdown?.categories ?? []
  const total = categories.reduce((sum, item) => sum + item.tokens, 0)
  // Segments are shares of the window; without a known window, of what was measured.
  const scale = Math.max(max ?? 0, total, 1)
  const label = percent !== undefined ? `${mark}${percent}%` : used !== undefined ? compactNumber(used) : '—'
  return <Popover name="context" ariaLabel="上下文用量" title={`上下文用量：${label}`} onOpen={() => setReload(value => value + 1)} label={<><span className="context-ring context-ring-lg" aria-hidden="true" style={{ '--context-fill': `${percent ?? 0}%` } as CSSProperties} /><span className="composer-sr-only">{label}</span></>}>{() => <>
    <div className="context-head"><strong>上下文用量</strong>{used !== undefined && <span>{mark}{compactNumber(used)}{max ? ` / ${compactNumber(max)}` : ''} Tokens</span>}</div>
    {(percent !== undefined || usage?.compressions) ? <div className="context-head context-sub">{percent !== undefined && <span>{mark}已用 {percent}%</span>}{usage?.compressions ? <span>已压缩 {usage.compressions} 次</span> : null}</div> : null}
    {categories.length > 0 ? <>
      <div className="context-bar" role="img" aria-label={percent !== undefined ? `上下文占用 ${percent}%` : '上下文分类占比'}>
        {categories.map(item => <span key={item.id} style={{ background: item.color, width: `${item.tokens / scale * 100}%` }} />)}
      </div>
      <ul className="context-list">
        {categories.map(item => <li key={item.id}><span className="context-swatch" style={{ background: item.color }} aria-hidden="true" /><span>{CATEGORY_LABELS[item.id] ?? item.label}</span><span>~{compactNumber(item.tokens)}</span></li>)}
        {max ? <li><span className="context-swatch context-swatch-free" aria-hidden="true" /><span>剩余空间</span><span>~{compactNumber(Math.max(0, max - total))}</span></li> : null}
      </ul>
    </> : <p role="status" className="composer-panel-note">{running ? '回复进行中，结束后显示分类明细。' : loading ? '正在读取分类明细…' : '暂无分类明细。'}</p>}
    {error && <p role="alert" className="composer-panel-note">{error}<button type="button" onClick={() => setReload(value => value + 1)}>重新读取</button></p>}
    {compressing ? <p role="status" className="composer-panel-note">正在压缩对话…</p>
      : confirming ? <div className="composer-panel-confirm" role="group" aria-label="确认压缩对话"><p>压缩会用摘要替换较早的上下文，会调用模型。</p><button type="button" disabled={running} onClick={() => void compress()}>确认压缩</button><button type="button" onClick={() => setConfirming(false)}>取消</button></div>
      : <button type="button" className="composer-panel-row composer-panel-footer" disabled={disabled || running} onClick={() => setConfirming(true)}><span>压缩对话…</span></button>}
    {result.map((line, index) => <p role="status" className="composer-panel-note" key={index}>{line}</p>)}
  </>}</Popover>
}

const POLICY_LABELS: Record<EditPolicy, { label: string; note: string }> = {
  ask: { label: '每次询问', note: '写入文件前每次都需要你确认' },
  workspace_session: { label: '本工作区免确认', note: '本次会话中，工作目录内的文件写入不再询问' },
  session: { label: '本会话免确认', note: '本次会话中的所有文件写入都不再询问' }
}

/** Desktop's per-session file-edit permission: stops one approval card per write. */
function EditPolicyControl({ request, profile, sessionId, running, disabled }: { request: NativeModelRequest; profile: string; sessionId: string; running: boolean; disabled: boolean }) {
  const [policy, setPolicy] = useState<EditPolicy>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const scope = JSON.stringify([profile, sessionId])
  const live = useRef(scope)
  live.current = scope
  const load = () => {
    const started = scope
    setError('')
    void readEditPolicy(request, profile, sessionId).then(value => { if (live.current === started) setPolicy(value) })
      .catch(() => { if (live.current === started) setError('暂时无法读取文件写入权限。') })
  }
  useEffect(() => { setPolicy(undefined); setError(''); load() }, [request, scope])
  const pick = async (next: EditPolicy, close: () => void) => {
    const started = scope
    setBusy(true); setError('')
    try {
      const confirmed = await setEditPolicy(request, profile, sessionId, next)
      if (live.current === started) { setPolicy(confirmed); close() }
    } catch { if (live.current === started) setError('没有收到设置结果，请重新打开菜单核对后再试。') }
    finally { setBusy(false) }
  }
  return <Popover name="permission" ariaLabel="文件写入权限" title={`文件写入权限：${policy ? POLICY_LABELS[policy].label : '…'}`} disabled={disabled} onOpen={load}
    label={<ShieldCheck size={14} aria-hidden="true" />}>{close => <>
    <fieldset disabled={busy || running}><legend>写入文件时</legend>
      {(Object.keys(POLICY_LABELS) as EditPolicy[]).map(value => <label key={value} className="composer-panel-row">
        <span>{POLICY_LABELS[value].label}<small>{POLICY_LABELS[value].note}</small></span>
        <input type="radio" name={`edit-policy-${scope}`} checked={policy === value} onChange={() => void pick(value, close)} />
      </label>)}
    </fieldset>
    {error && <p role="alert" className="composer-panel-note">{error}</p>}
    <p className="composer-panel-note">{running ? '回复进行中，结束后可调整。' : '只修改当前会话，不改动 BOT 的全局配置。'}</p>
  </>}</Popover>
}

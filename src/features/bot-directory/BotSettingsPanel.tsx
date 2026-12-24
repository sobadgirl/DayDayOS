import { useEffect, useId, useRef, useState } from 'react'
import { LoaderCircle, RefreshCw, Save } from 'lucide-react'
import { Select } from '../../components/ui/Select'
import type { NativeModelRequest } from '../chat-composer/model-service'
import { BotSettingsError, botSettingsDraft, createBotSettingsAttempt, loadBotSettings, type BotSettingsDraft, type BotSettingsSnapshot } from './settings-service'
import './bot-settings.css'

export type BotSettingsPanelProps = {
  profile: string
  request: NativeModelRequest
  identityKey?: string | number
  onDirtyChange?: (dirty: boolean) => void
  onSaved?: (profile: string) => void | Promise<void>
}
const modelKey = (model?: { model: string; provider: string }) => model ? JSON.stringify([model.provider, model.model]) : ''
const sameDraft = (left?: BotSettingsDraft, right?: BotSettingsDraft) => left?.displayName === right?.displayName && left?.description === right?.description && modelKey(left?.model) === modelKey(right?.model)

export function BotSettingsPanel(props: BotSettingsPanelProps) {
  return <BotSettingsForm key={JSON.stringify([props.profile, props.identityKey ?? 0])} {...props} />
}

function BotSettingsForm({ profile, request, onDirtyChange, onSaved }: BotSettingsPanelProps) {
  const uid = useId(), [snapshot, setSnapshot] = useState<BotSettingsSnapshot>(), [draft, setDraft] = useState<BotSettingsDraft>()
  const [loading, setLoading] = useState(true), [phase, setPhase] = useState<'idle' | 'saving' | 'refreshing'>('idle'), [blocked, setBlocked] = useState(false)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [confirmation, setConfirmation] = useState('')
  const alive = useRef(true), lock = useRef(false), read = useRef<AbortController | null>(null), work = useRef<AbortController | null>(null)
  const attempt = useRef<ReturnType<typeof createBotSettingsAttempt> | null>(null)
  const confirmButton = useRef<HTMLButtonElement>(null), saveButton = useRef<HTMLButtonElement>(null), hadConfirmation = useRef(false)
  const callbacks = useRef({ onDirtyChange, onSaved }); callbacks.current = { onDirtyChange, onSaved }
  const busy = phase !== 'idle'
  const dirty = Boolean(snapshot && draft && !sameDraft(snapshot, draft))

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; read.current?.abort(); work.current?.abort(); callbacks.current.onDirtyChange?.(false) }
  }, [])
  useEffect(() => { callbacks.current.onDirtyChange?.(dirty) }, [dirty])
  useEffect(() => {
    if (confirmation) confirmButton.current?.focus()
    else if (hadConfirmation.current) saveButton.current?.focus()
    hadConfirmation.current = Boolean(confirmation)
  }, [confirmation])

  async function refresh(notify = false) {
    if (lock.current) return
    if (notify && dirty && !window.confirm('有未保存的修改，重新读取会替换当前草稿。继续吗？')) return
    read.current?.abort()
    const controller = new AbortController(); read.current = controller
    setLoading(true); setError(''); setConfirmation(''); setNotice('')
    try {
      const next = await loadBotSettings(request, profile, controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setSnapshot(next); setDraft(botSettingsDraft(next)); setBlocked(false); attempt.current = null
      if (notify) {
        setNotice('已读取 Hermes 的最新资料。')
        try { await callbacks.current.onSaved?.(profile) }
        catch { if (alive.current && !controller.signal.aborted) setNotice('资料已重新读取，但目录刷新失败。可再次重新读取以刷新目录。') }
      }
    } catch (cause) {
      if (alive.current && !controller.signal.aborted) setError(cause instanceof BotSettingsError ? cause.message : '资料读取失败，请重试。')
    } finally { if (alive.current && !controller.signal.aborted) setLoading(false) }
  }
  useEffect(() => {
    work.current?.abort(); lock.current = false; setPhase('idle'); setSnapshot(undefined); setDraft(undefined); setBlocked(false)
    void refresh()
    return () => { read.current?.abort(); work.current?.abort() }
  }, [profile, request])

  function update(next: BotSettingsDraft) {
    setDraft(next); setError(''); setNotice(''); setConfirmation(''); attempt.current = null
  }
  async function save(confirm = false) {
    if (lock.current || blocked || loading || !snapshot || !draft || !dirty) return
    if (!confirm) {
      try { attempt.current = createBotSettingsAttempt(request, snapshot, draft) }
      catch (cause) { setError(cause instanceof BotSettingsError ? cause.message : '请检查填写的资料。'); return }
    }
    if (!attempt.current) return
    const controller = new AbortController(); work.current = controller
    lock.current = true; setPhase('saving'); setError(''); setNotice('')
    try {
      const result = await attempt.current.apply(confirm, controller.signal)
      if (!alive.current || controller.signal.aborted) return
      if (result.type === 'confirmation') { setConfirmation(result.message); return }
      setSnapshot(result.snapshot); setDraft(botSettingsDraft(result.snapshot)); setConfirmation(''); attempt.current = null
      // The native read-back has committed this draft; directory refresh is a separate read.
      callbacks.current.onDirtyChange?.(false)
      setPhase('refreshing')
      setNotice('BOT 资料已保存。正在更新目录…')
      try {
        await callbacks.current.onSaved?.(profile)
        if (alive.current && !controller.signal.aborted) setNotice('BOT 资料已保存。新的默认模型用于之后创建的会话。')
      }
      catch { if (alive.current && !controller.signal.aborted) setNotice('BOT 资料已保存，但目录刷新失败。请重新读取以刷新目录。') }
    } catch (cause) {
      if (!alive.current || controller.signal.aborted) return
      setConfirmation('')
      setError(cause instanceof BotSettingsError ? cause.message : '保存未完成，请重新读取后核对。')
      setBlocked(!(cause instanceof BotSettingsError) || cause.requiresRefresh)
    } finally { if (alive.current && !controller.signal.aborted) { lock.current = false; setPhase('idle') } }
  }

  const unavailableCurrent = draft?.model && !snapshot?.catalog.options.some(option => modelKey(option) === modelKey(draft.model))
  const options = (snapshot?.catalog.options ?? []).map(option => ({ value: modelKey(option), label: option.model,
    description: `${option.providerName}${option.current ? ' · 当前默认' : ''}${option.unavailable ? ' · 当前不可用' : ''}`, disabled: option.unavailable }))
  if (unavailableCurrent && draft?.model) options.unshift({ value: modelKey(draft.model), label: draft.model.model, description: `${draft.model.provider} · 当前配置未在可选目录中`, disabled: true })
  const fixed = busy || loading || blocked || Boolean(confirmation)
  return <section className="bd-settings" aria-label="BOT 基本设置">
    <header><div><h2>基本设置</h2><p>修改展示资料和新会话的默认模型。BOT 标识保持不变。</p></div><button type="button" className="ghost-action" disabled={busy || loading} onClick={() => void refresh(true)}><RefreshCw size={14} />重新读取资料</button></header>
    {loading && <p role="status"><LoaderCircle size={14} className="hl-chat-spinner" />正在读取 BOT 资料…</p>}
    {error && <p role="alert" className="bd-settings-error">{error}</p>}
    {snapshot && draft && <form onSubmit={event => { event.preventDefault(); if (!confirmation) void save() }} aria-busy={busy}>
      <label htmlFor={`${uid}-name`}>显示名称<input id={`${uid}-name`} value={draft.displayName} disabled={fixed} maxLength={120} onChange={event => update({ ...draft, displayName: event.target.value })} autoComplete="off" /></label>
      <label htmlFor={`${uid}-description`}><span id={`${uid}-description-label`}>简介</span><textarea id={`${uid}-description`} aria-labelledby={`${uid}-description-label`} aria-describedby={`${uid}-description-hint`} value={draft.description} disabled={fixed} rows={3} maxLength={1000} onChange={event => update({ ...draft, description: event.target.value })} /><small id={`${uid}-description-hint`}>简要说明这个助手的职责。角色人设与行为准则可在“人设与记忆 → 人设与准则”中编辑。</small></label>
      <label><span>默认模型</span><Select aria-label="BOT 默认模型" value={modelKey(draft.model)} options={options} searchable disabled={fixed} placeholder="请选择默认模型" onChange={value => {
        const selected = snapshot.catalog.options.find(option => modelKey(option) === value && !option.unavailable)
        if (selected) update({ ...draft, model: { model: selected.model, provider: selected.provider } })
      }} /><small>仅影响之后创建的会话；已有会话继续保留自己的模型设置。</small></label>
      {confirmation && <div className="bd-settings-confirm" role="alertdialog" aria-labelledby={`${uid}-confirm`} aria-describedby={`${uid}-warning`}><h3 id={`${uid}-confirm`}>确认更换默认模型</h3><p id={`${uid}-warning`}>{confirmation}</p><div className="bd-settings-actions"><button ref={confirmButton} type="button" className="primary-action" disabled={busy} onClick={() => void save(true)}>{busy ? '保存中…' : '确认更换并保存'}</button><button type="button" className="ghost-action" disabled={busy} onClick={() => { setConfirmation(''); attempt.current = null }}>暂不更换</button></div></div>}
      <div className="bd-settings-actions"><button ref={saveButton} type="submit" className="primary-action" disabled={fixed || !dirty || !draft.displayName.trim()}><Save size={14} />{phase === 'saving' ? '保存中…' : '保存资料'}</button><button type="button" className="ghost-action" disabled={busy || loading || !dirty} onClick={() => { setDraft(botSettingsDraft(snapshot)); setConfirmation(''); setNotice(''); if (!blocked) setError(''); attempt.current = null }}>取消修改</button></div>
      {blocked && <p>请先重新读取核对实际资料，再继续修改。</p>}
    </form>}
    {notice && <p role="status" className="bd-settings-status">{notice}</p>}
  </section>
}

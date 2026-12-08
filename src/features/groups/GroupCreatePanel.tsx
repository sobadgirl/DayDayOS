import { useEffect, useRef, useState } from 'react'
import { Users } from 'lucide-react'
import type { Bot, BotGroup } from '../../domain/types'
import { Select } from '../../components/ui/Select'
import { createGroupAttempt, groupCreationIntents, loadGroupCapabilities, type GroupCapabilities, type GroupCreationAttempt, type GroupCreationRegistry, type GroupRequest } from './service'
import './groups.css'

export type GroupCreatePanelProps = {
  bots: Bot[]; request: GroupRequest; initialOwner?: string; contextKey: string | number; connected: boolean
  onCreated: (group: BotGroup) => void | Promise<void>; onCancel: () => void
  /** Optional isolated store for another client instance. Pending form intents only, never business persistence. */
  registry?: GroupCreationRegistry
}

export function GroupCreatePanel(props: GroupCreatePanelProps) {
  return <GroupCreateForm key={String(props.contextKey)} {...props} />
}

function GroupCreateForm({ bots, request, initialOwner, contextKey, connected, onCreated, onCancel, registry = groupCreationIntents }: GroupCreatePanelProps) {
  const key = String(contextKey)
  const retained = registry.get(key)
  const defaultOwner = initialOwner && bots.some(bot => bot.id === initialOwner) ? initialOwner : bots.some(bot => bot.id === 'default') ? 'default' : bots[0]?.id || ''
  const [owner, setOwner] = useState(retained?.input.profile || defaultOwner)
  const [name, setName] = useState(retained?.input.name || '')
  const [selected, setSelected] = useState(retained?.input.members.map(member => member.profile) || [])
  const [capabilities, setCapabilities] = useState<GroupCapabilities>()
  const [loading, setLoading] = useState(false)
  const [capabilityError, setCapabilityError] = useState('')
  const [error, setError] = useState(retained?.error?.message || '')
  const [attempt, setAttempt] = useState<GroupCreationAttempt | undefined>(retained)
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const live = useRef(true)
  const submitting = useRef(false)
  const connection = useRef({ connected, request, generation: 0 })
  if (connection.current.connected !== connected || connection.current.request !== request) {
    connection.current = { connected, request, generation: connection.current.generation + 1 }
  }
  const callbacks = useRef({ onCreated }); callbacks.current = { onCreated }
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => {
    let current = true
    setCapabilities(undefined); setCapabilityError('')
    if (!connected || !owner) { setLoading(false); return }
    setLoading(true)
    void loadGroupCapabilities(request, owner).then(value => { if (current) setCapabilities(value) })
      .catch(cause => { if (current) setCapabilityError(cause instanceof Error ? cause.message : '无法读取群聊能力，请重试。') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [owner, request, connected, reload])

  const submit = async (existing = attempt) => {
    if (submitting.current || !connected) return
    const generation = connection.current.generation
    let intent = existing
    try {
      if (!intent) {
        if (!capabilities || loading) return
        intent = createGroupAttempt(request, { profile: owner, name, members: selected.map(profile => ({ profile, displayName: bots.find(bot => bot.id === profile)?.name || profile })) }, capabilities)
        registry.set(key, intent); setAttempt(intent)
      }
      submitting.current = true; setBusy(true); setError('')
      const group = await intent.run()
      if (!live.current || !connection.current.connected || generation !== connection.current.generation) return
      await callbacks.current.onCreated(group)
      // Keep a completed intent until the parent accepts navigation/cache publication.
      if (registry.get(key) === intent) registry.delete(key)
    } catch (cause) {
      if (!live.current) return
      setError(cause instanceof Error ? cause.message : '无法创建群聊，请重试。')
      if (intent?.phase === 'refused') { registry.delete(key); setAttempt(undefined) }
    } finally { if (live.current) { submitting.current = false; setBusy(false) } }
  }
  // A request may finish while this route is hidden/unmounted; rejoin the same intent, never issue a new ID.
  useEffect(() => { if (retained && (retained.phase === 'running' || retained.phase === 'complete')) void submit(retained) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const locked = Boolean(attempt) || busy
  const choices = capabilities?.profiles || []
  const canCreate = connected && !loading && !capabilityError && capabilities?.available && name.trim() && [...name.trim()].length <= 200 && selected.length >= 2 && selected.length <= 6 && selected.every(profile => choices.includes(profile))
  const changeOwner = (profile: string) => { setOwner(profile); setSelected([]); setCapabilities(undefined); setError('') }

  return <section className="group-create-panel" aria-label="新建群聊">
    <header><Users size={22} /><div><h2>新建群聊</h2><p>让 2–6 位 BOT 一起参与讨论，与 Hermes 官方客户端同步。</p></div></header>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <label>群名称<input aria-label="群名称" value={name} disabled={locked} onChange={event => setName(event.target.value)} placeholder="例如：产品讨论" autoFocus /></label>
      <label>创建者<Select aria-label="群创建者" value={owner} onChange={changeOwner} disabled={locked || !bots.length} options={bots.map(bot => ({ value: bot.id, label: bot.name, description: bot.id }))} /></label>
      <p className="group-create-note">群记录属于创建者。创建者只有被选为成员时才参与讨论。</p>
      {!connected && <p role="status">Hermes 连接已断开，恢复连接后可继续。</p>}
      {loading && <p role="status">正在读取当前创建者可用的群成员…</p>}
      {capabilityError && <div role="alert"><p>无法读取原生群聊能力：{capabilityError}</p><button type="button" onClick={() => setReload(value => value + 1)}>重试读取群聊能力</button></div>}
      {capabilities && !capabilities.available && <p role="status">{capabilities.reason}</p>}
      <fieldset disabled={locked || loading || !connected || !capabilities?.available}>
        <legend>群成员（已选 {selected.length}/6）</legend>
        <div className="group-create-members">{choices.map(profile => {
          const bot = bots.find(value => value.id === profile)
          return <label key={profile}><input type="checkbox" aria-label={`群成员 ${bot?.name || profile} (${profile})`} checked={selected.includes(profile)} disabled={!selected.includes(profile) && selected.length >= 6} onChange={event => setSelected(current => event.target.checked ? [...current, profile] : current.filter(value => value !== profile))} /><span><strong>{bot?.name || profile}</strong><small>{profile}</small></span></label>
        })}</div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {attempt?.phase === 'uncertain' && <p className="group-create-note">已保留本次创建请求。离开后返回仍可确认，不会自动再次创建。</p>}
      <div className="group-create-actions"><button type="button" onClick={onCancel} disabled={busy}>返回群聊列表</button><button type="submit" disabled={busy || !connected || (!attempt && !canCreate)}>{busy ? '正在确认…' : attempt?.phase === 'complete' ? '打开已创建的群聊' : attempt ? '重试确认创建结果' : '创建群聊'}</button></div>
    </form>
  </section>
}

import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Save } from 'lucide-react'
import type { BotProfileManagementApi } from './types'
import { messageOf } from './useResource'

export function BotWorkspacePanel({ api, profile, onDirtyChange, onOpenWorkspace }: {
  api: BotProfileManagementApi; profile: string; onDirtyChange: (dirty: boolean) => void; onOpenWorkspace?: (path: string) => void
}) {
  const [baseline, setBaseline] = useState('')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const mounted = useRef(false)
  const busy = useRef(false)
  const dirtyCallback = useRef(onDirtyChange)
  dirtyCallback.current = onDirtyChange
  const dirty = draft !== baseline
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; dirtyCallback.current(false) } }, [])
  useEffect(() => { dirtyCallback.current(dirty) }, [dirty])
  useEffect(() => {
    let current = true
    setLoading(true); setError('')
    void api.getWorkspace(profile).then(path => { if (current) { setBaseline(path); setDraft(path) } })
      .catch(cause => { if (current) setError(messageOf(cause)) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [api, profile, revision])
  const save = async () => {
    if (loading || !dirty || busy.current || !draft.trim()) return
    const submitted = draft.trim()
    busy.current = true; setSaving(true); setError(''); setSaved(false)
    try {
      await api.setWorkspace(profile, submitted)
      if (mounted.current) { setBaseline(submitted); setDraft(submitted); setSaved(true) }
    } catch (cause) { if (mounted.current) setError(messageOf(cause)) }
    finally { busy.current = false; if (mounted.current) setSaving(false) }
  }
  return <section className="hl-bot-management hl-bot-workspace" aria-label="BOT 工作空间">
    <div className="hl-bot-panel-heading"><div><h2>默认工作目录</h2><p>新会话默认从这个目录开始。已有会话继续使用各自的工作目录。</p></div></div>
    {error && <div role="alert" className="hl-chat-error"><span>{error}</span>{!baseline && <button type="button" onClick={() => setRevision(value => value + 1)}>重试</button>}</div>}
    {loading ? <p role="status">正在读取工作目录…</p> : <form onSubmit={event => { event.preventDefault(); void save() }}>
      <label htmlFor="bot-workspace-path">工作目录路径</label>
      <input id="bot-workspace-path" value={draft} disabled={saving || !baseline} onChange={event => { setDraft(event.target.value); setSaved(false) }} placeholder="选择 Hermes 所在环境中已存在的目录" spellCheck={false} />
      <div className="hl-bot-workspace-actions"><button type="submit" className="hl-profile-chat-button" disabled={!dirty || saving || !draft.trim()}><Save size={15} />{saving ? '保存中…' : '保存工作目录'}</button><button type="button" className="ghost-action" disabled={!dirty || saving} onClick={() => { setDraft(baseline); setError('') }}>取消修改</button>{onOpenWorkspace && <button type="button" className="ghost-action" disabled={!baseline || saving} onClick={() => onOpenWorkspace(baseline)}><FolderOpen size={15} />查看工作空间文件</button>}</div>
      <p className="hl-bot-note" role="status">{saved ? '工作目录已保存。' : dirty ? '工作目录有未保存的修改。' : '保存前会检查目录是否存在且可访问。'}</p>
    </form>}
  </section>
}

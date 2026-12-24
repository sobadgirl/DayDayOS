import { Bot as BotIcon, Pencil, Plus, RefreshCw, Search, Tag, Trash2, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Bot } from '../domain/types'
import { BotCard } from './BotCard'
import { useHubManagedStatus } from './HubVersionBadge'
import { CreateBotDialog } from '../features/bot-directory/CreateBotDialog'
import { BotPreviewDialog } from '../features/bot-directory/BotPreviewDialog'
import { applyTag, mergeTags, normalizeTag } from '../features/bot-directory/bot-tags'
import type { BotProfileTab, DepartmentRequest } from '../features/bot-directory/types'
import type { BotDirectoryMetrics } from '../features/bot-directory/metrics-types'
import { botRoleDescription } from '../features/bot-directory/presentation'
import '../features/bot-directory/bot-directory.css'

export type BotsViewProps = {
  bots: Bot[]
  selectedBot: Bot | null
  onOpenBot: (bot: Bot, tab?: BotProfileTab) => void
  onChatBot?: (bot: Bot) => void
  query?: string
  onQueryChange?: (query: string) => void
  selectedTags?: string[]
  onSelectedTagsChange?: (tags: string[]) => void
  request?: DepartmentRequest
  onGroupsChanged?: () => Promise<void> | void
  metrics?: Record<string, BotDirectoryMetrics>
  onRetryMetrics?: (profile: string) => void
  onRefreshMetrics?: () => void
  refreshingMetrics?: boolean
  onDirtyChange?: (dirty: boolean) => void
  identityKey?: number
  onBotCreated?: (profileId: string) => Promise<void> | void
}

export function BotsView(props: BotsViewProps) { return <BotDirectory key={props.identityKey ?? 0} {...props} /> }

// attempted：上次部分保存时写过的名字，重试时不能因为它已出现而判为重名。
type TagDraft = { original?: string; name: string; members: string[]; attempted?: string }

function BotDirectory({ bots, selectedBot, onOpenBot, onChatBot, query: controlledQuery, onQueryChange, selectedTags: controlledTags, onSelectedTagsChange, request, onGroupsChanged, metrics, onRetryMetrics, onRefreshMetrics, refreshingMetrics, onDirtyChange, identityKey, onBotCreated }: BotsViewProps) {
  const [localQuery, setLocalQuery] = useState('')
  const [creatingBot, setCreatingBot] = useState(false)
  const [previewBotId, setPreviewBotId] = useState<string | null>(null)
  const [localTags, setLocalTags] = useState<string[]>([])
  const [editingTags, setEditingTags] = useState(false)
  const [draft, setDraft] = useState<TagDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [tagError, setTagError] = useState('')
  const allTags = mergeTags(bots)
  const { status: hubManaged } = useHubManagedStatus({ checkRemote: true })
  const query = controlledQuery ?? localQuery
  const setQuery = (value: string) => { if (controlledQuery === undefined) setLocalQuery(value); onQueryChange?.(value) }
  const activeTags = controlledTags ?? localTags
  const setActiveTags = (next: string[] | ((current: string[]) => string[])) => {
    const resolved = typeof next === 'function' ? next(activeTags) : next
    if (controlledTags === undefined) setLocalTags(resolved)
    onSelectedTagsChange?.(resolved)
  }
  const term = query.trim().toLowerCase()
  const previewBot = previewBotId ? bots.find(bot => bot.id === previewBotId) : undefined
  // 标签已不存在（没有任何 BOT 带它）时自动退出该筛选。
  const selected = activeTags.filter(tag => allTags.some(item => item.tag === tag))
  // 编辑标签时显示全部 BOT，方便勾选。
  const visible = bots.filter(bot => {
    const tags = bot.tags ?? []
    if (!draft && selected.length && !selected.some(tag => tags.includes(tag))) return false
    return !term || [bot.name, botRoleDescription(bot.description), bot.model, bot.provider, ...tags].join(' ').toLowerCase().includes(term)
  })
  const toggleTag = (tag: string) => setActiveTags(current => current.includes(tag) ? current.filter(item => item !== tag) : [...current.filter(item => allTags.some(entry => entry.tag === item)), tag])
  const selectTag = (tag: string) => setActiveTags(current => {
    const valid = current.filter(item => allTags.some(entry => entry.tag === item))
    return valid.includes(tag) ? valid : [...valid, tag]
  })
  const draftName = draft ? normalizeTag(draft.name) : ''
  const nameTaken = Boolean(draft && draftName && draftName !== draft.original && draftName !== draft.attempted && allTags.some(item => item.tag === draftName))
  // 标签记在 BOT 上：新标签至少要有一个 BOT；已有标签取消全部 BOT 即删除。
  const canSave = Boolean(draft && draftName && !nameTaken && !saving && (draft.original || draft.members.length))
  const closeDraft = () => { setDraft(null); setTagError('') }
  // 未保存的标签草稿与“新建 BOT”弹窗合并上报，一方关闭不会清掉另一方。
  const originalMembers = draft?.original ? bots.filter(bot => bot.tags?.includes(draft.original!)).map(bot => bot.id) : []
  const tagDirty = Boolean(draft && (saving || draft.attempted !== undefined || draft.name !== (draft.original ?? '')
    || draft.members.length !== originalMembers.length || draft.members.some(id => !originalMembers.includes(id))))
  const [createDirty, setCreateDirty] = useState(false)
  const dirty = tagDirty || createDirty
  const reportDirty = useRef(onDirtyChange)
  reportDirty.current = onDirtyChange
  const reported = useRef(false)
  useEffect(() => {
    if (reported.current === dirty) return
    reported.current = dirty
    reportDirty.current?.(dirty)
  }, [dirty])
  useEffect(() => () => { if (reported.current) { reported.current = false; reportDirty.current?.(false) } }, [])
  const startEdit = (tag?: string) => { setTagError(''); setDraft(tag ? { original: tag, name: tag, members: bots.filter(bot => bot.tags?.includes(tag)).map(bot => bot.id) } : { name: '', members: [] }) }
  const toggleMember = (id: string) => { setTagError(''); setDraft(current => current && { ...current, members: current.members.includes(id) ? current.members.filter(item => item !== id) : [...current.members, id] }) }
  const writeTag = async (original: string | undefined, name: string, members: string[]) => {
    if (!request || saving) return
    setSaving(true); setTagError('')
    try {
      const failures = await applyTag(request, original, name, members)
      const refreshed = await Promise.resolve(onGroupsChanged?.()).then(() => true, () => false)
      if (failures.length || !refreshed) {
        setDraft(current => current && { ...current, attempted: name })
        const messages = failures.map(failure => `${bots.find(bot => bot.id === failure.profile)?.name ?? failure.profile}：${failure.message}`)
        if (!refreshed) messages.push('最新列表读取失败，请刷新页面核对。')
        setTagError(messages.join('；'))
        return
      }
      if (original) setActiveTags(current => members.length ? current.map(tag => tag === original ? name : tag) : current.filter(tag => tag !== original))
      closeDraft()
    } catch (cause) {
      setTagError(cause instanceof Error ? cause.message : '标签未保存，请刷新后重试。')
    } finally {
      setSaving(false)
    }
  }
  const save = () => { if (draft && canSave) void writeTag(draft.original, draftName, draft.members) }
  const draftNote = !draft ? '' : tagError || (nameTaken ? '已有同名标签'
    : saving ? '正在保存…'
    : draft.members.length ? `在下方勾选 BOT，已选 ${draft.members.length} 个`
    : draft.original ? '没有选任何 BOT，保存后这个标签会消失'
    : '至少勾选一个 BOT，标签记在 BOT 上')

  return <section className="page-width information-view bot-directory">
    <header className="bd-directory-header">
      <div className="bd-directory-title"><h1>BOT</h1><span className="view-stat"><Users size={15} />{bots.length} 个 BOT</span></div>
      <div className="bd-directory-actions">
        {request && <button type="button" className="ghost-action" disabled={Boolean(draft)} onClick={() => startEdit()}><Tag size={14} />新建标签</button>}
        {onBotCreated && <button type="button" className="primary-action" disabled={!request || creatingBot} onClick={() => setCreatingBot(true)}><Plus size={15} />新建 BOT</button>}
      </div>
    </header>
    <nav className="bd-tag-filter" aria-label="按标签筛选 BOT">
      <button type="button" className="bd-tag-option" aria-pressed={!selected.length} disabled={Boolean(draft)} onClick={() => setActiveTags([])}>全部<span>{bots.length}</span></button>
      {allTags.map(({ tag, count }) => <span className="bd-tag-chip" key={tag}>
        <button type="button" className="bd-tag-option" aria-pressed={selected.includes(tag)} disabled={Boolean(draft)} onClick={() => toggleTag(tag)}><Tag size={12} aria-hidden="true" />{tag}<span>{count}</span></button>
        {editingTags && !draft && request && <button type="button" className="bd-tag-edit" aria-label={`编辑标签 ${tag}`} title="编辑标签" onClick={() => startEdit(tag)}><Pencil size={12} /></button>}
      </span>)}
      {!draft && request && (!editingTags
        ? <button type="button" className="bd-tag-manage" onClick={() => setEditingTags(true)}><Pencil size={13} />编辑</button>
        : <>
            <button type="button" className="bd-tag-new" onClick={() => startEdit()}><Plus size={13} />新建标签</button>
            <button type="button" className="bd-tag-done" onClick={() => setEditingTags(false)}>完成</button>
          </>)}
    </nav>
    {draft && <form className="bd-tag-draft" aria-label={draft.original ? `编辑标签 ${draft.original}` : '新建标签'} onSubmit={event => { event.preventDefault(); save() }}>
      <input autoFocus autoComplete="off" data-1p-ignore data-lpignore="true" aria-label="标签名" placeholder="标签名" maxLength={20} value={draft.name} disabled={saving} onChange={event => { setTagError(''); setDraft({ ...draft, name: event.target.value }) }}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeDraft() } }} />
      <span className={tagError || nameTaken ? 'bd-tag-draft-error' : 'bd-tag-draft-note'} role={tagError ? 'alert' : undefined}>{draftNote}</span>
      <span className="bd-tag-draft-actions">
        {draft.original && <button type="button" className="ghost-action bd-tag-delete" disabled={saving} onClick={() => void writeTag(draft.original, draft.original!, [])}><Trash2 size={14} />删除标签</button>}
        <button type="button" className="ghost-action" disabled={saving} onClick={closeDraft}>取消</button>
        <button type="submit" className="primary-action" disabled={!canSave}>保存</button>
      </span>
    </form>}
    <div className="bd-search-bar">
      <div className="global-search"><Search size={16} /><input aria-label="搜索 BOT" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索 BOT、标签或描述" /></div>
      {onRefreshMetrics && <button type="button" className="ghost-action bd-refresh-btn" disabled={refreshingMetrics} onClick={onRefreshMetrics} aria-label="刷新 BOT 统计" title="刷新全部 BOT 统计"><RefreshCw size={15} className={refreshingMetrics ? 'is-spinning' : undefined} /><span>{refreshingMetrics ? '刷新中' : '刷新'}</span></button>}
    </div>
    {creatingBot && request && onBotCreated && <CreateBotDialog request={request} identityKey={identityKey} onDirtyChange={setCreateDirty} onClose={() => { setCreatingBot(false); setCreateDirty(false) }} onCreated={async profile => { await onBotCreated(profile); setCreatingBot(false) }} />}
    {previewBot && <BotPreviewDialog
      bot={previewBot}
      metrics={metrics?.[previewBot.id]}
      onClose={() => setPreviewBotId(null)}
      onChat={onChatBot ? () => onChatBot(previewBot) : undefined}
      onOpenDetails={() => onOpenBot(previewBot, 'soul')}
      onRetryMetrics={onRetryMetrics ? () => onRetryMetrics(previewBot.id) : undefined}
    />}
    {visible.length > 0 && <div className="bd-bot-grid">{visible.map(bot => {
      return <BotCard key={bot.id} bot={bot} selected={bot.id === selectedBot?.id}
        metrics={metrics?.[bot.id]}
        hubStatus={hubManaged?.profiles?.[bot.id]} dialogOpen={previewBotId === bot.id} onOpen={() => setPreviewBotId(bot.id)}
        onChat={onChatBot ? () => onChatBot(bot) : undefined}
        onDetails={() => onOpenBot(bot, 'soul')}
        onTagClick={selectTag}
        onRetryMetrics={onRetryMetrics ? () => onRetryMetrics(bot.id) : undefined}
        selection={draft ? { checked: draft.members.includes(bot.id), disabled: saving, toggle: () => toggleMember(bot.id) } : undefined} />
    })}</div>}
    {!visible.length && <div className="empty-state"><BotIcon size={20} /><span>{term || selected.length ? '没有符合条件的 BOT。' : '还没有 BOT。'}</span></div>}
  </section>
}

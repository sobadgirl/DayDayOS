import {
  AlertTriangle, Bot as BotIcon, ChevronDown, ChevronRight, Folder, FolderPlus,
  LayoutGrid, MoreHorizontal, Pencil, Plus, RefreshCw, Rows3, Search, Tag, Trash2, Users, X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { Bot } from '../domain/types'
import { BotCard, type BotCardGroupMenu } from './BotCard'
import { useHubManagedStatus } from './HubVersionBadge'
import { CreateBotDialog } from '../features/bot-directory/CreateBotDialog'
import { BotPreviewDialog } from '../features/bot-directory/BotPreviewDialog'
import { applyTag, mergeTags, normalizeTag, setBotTags } from '../features/bot-directory/bot-tags'
import { GroupEditForm, GroupFeedback } from '../features/bot-directory/BotGroupPicker'
import { useGroupEditing, type DirectoryGroup } from '../features/bot-directory/useGroupEditing'
import {
  BOT_DRAG_MIME, readBotDirectoryViewMode, readCollapsedBotGroups,
  writeBotDirectoryViewMode, writeCollapsedBotGroups, type BotDirectoryViewMode,
} from '../features/bot-directory/bot-directory-prefs'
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
const UNGROUPED_KEY = '__ungrouped__'

function BotDirectory({
  bots, selectedBot, onOpenBot, onChatBot, query: controlledQuery, onQueryChange,
  selectedTags: controlledTags, onSelectedTagsChange, request, onGroupsChanged,
  metrics, onRetryMetrics, onRefreshMetrics, refreshingMetrics, onDirtyChange,
  identityKey, onBotCreated,
}: BotsViewProps) {
  const [localQuery, setLocalQuery] = useState('')
  const [creatingBot, setCreatingBot] = useState(false)
  const [previewBotId, setPreviewBotId] = useState<string | null>(null)
  const [localTags, setLocalTags] = useState<string[]>([])
  const [editingTags, setEditingTags] = useState(false)
  const [draft, setDraft] = useState<TagDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [tagError, setTagError] = useState('')
  const [viewMode, setViewMode] = useState<BotDirectoryViewMode>(() => readBotDirectoryViewMode())
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => readCollapsedBotGroups())
  const [draggingBotId, setDraggingBotId] = useState<string | null>(null)
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null)
  const [groupDirty, setGroupDirty] = useState(false)
  const [createDirty, setCreateDirty] = useState(false)

  const groupState = useGroupEditing({
    bots,
    request,
    onChanged: onGroupsChanged,
    onDirtyChange: setGroupDirty,
  })
  const roster = groupState.roster
  const groups = groupState.groups
  const hasGroups = groups.length > 0
  const allTags = mergeTags(roster)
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
  const previewBot = previewBotId ? roster.find(bot => bot.id === previewBotId) : undefined
  // 标签已不存在（没有任何 BOT 带它）时自动退出该筛选。
  const selected = activeTags.filter(tag => allTags.some(item => item.tag === tag))
  const isFiltering = Boolean(term || selected.length)
  const isCreatingGroup = groupState.edit?.kind === 'create'
  const isSelectionMode = Boolean(draft || isCreatingGroup)

  // 编辑标签或新建分组时显示全部 BOT，方便跨组勾选。
  const visible = roster.filter(bot => {
    const tags = bot.tags ?? []
    if (!isSelectionMode && selected.length && !selected.some(tag => tags.includes(tag))) return false
    if (!isSelectionMode && term) {
      const haystack = [bot.name, botRoleDescription(bot.description), bot.model, bot.provider, bot.group, ...tags].join(' ').toLowerCase()
      return haystack.includes(term)
    }
    return true
  })

  const toggleTag = (tag: string) => setActiveTags(current => current.includes(tag) ? current.filter(item => item !== tag) : [...current.filter(item => allTags.some(entry => entry.tag === item)), tag])
  const selectTag = (tag: string) => setActiveTags(current => {
    const valid = current.filter(item => allTags.some(entry => entry.tag === item))
    return valid.includes(tag) ? valid : [...valid, tag]
  })
  const changeViewMode = (mode: BotDirectoryViewMode) => {
    setViewMode(mode)
    writeBotDirectoryViewMode(mode)
  }
  const toggleGroupCollapsed = (key: string) => {
    setCollapsed(current => {
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = true
      writeCollapsedBotGroups(next)
      return next
    })
  }

  const draftName = draft ? normalizeTag(draft.name) : ''
  const nameTaken = Boolean(draft && draftName && draftName !== draft.original && draftName !== draft.attempted && allTags.some(item => item.tag === draftName))
  const canSave = Boolean(draft && draftName && !nameTaken && !saving && (draft.original || draft.members.length))
  const closeDraft = () => { setDraft(null); setTagError('') }
  const originalMembers = draft?.original ? roster.filter(bot => bot.tags?.includes(draft.original!)).map(bot => bot.id) : []
  const tagDirty = Boolean(draft && (saving || draft.attempted !== undefined || draft.name !== (draft.original ?? '')
    || draft.members.length !== originalMembers.length || draft.members.some(id => !originalMembers.includes(id))))
  const dirty = tagDirty || createDirty || groupDirty
  const reportDirty = useRef(onDirtyChange)
  reportDirty.current = onDirtyChange
  const reported = useRef(false)
  useEffect(() => {
    if (reported.current === dirty) return
    reported.current = dirty
    reportDirty.current?.(dirty)
  }, [dirty])
  useEffect(() => () => { if (reported.current) { reported.current = false; reportDirty.current?.(false) } }, [])

  const startEditTag = (tag?: string) => {
    if (groupState.edit || groupState.busy || groupState.verify) return
    setTagError('')
    setDraft(tag ? { original: tag, name: tag, members: roster.filter(bot => bot.tags?.includes(tag)).map(bot => bot.id) } : { name: '', members: [] })
  }
  const toggleTagMember = (id: string) => {
    setTagError('')
    setDraft(current => current && { ...current, members: current.members.includes(id) ? current.members.filter(item => item !== id) : [...current.members, id] })
  }
  const writeTag = async (original: string | undefined, name: string, members: string[]) => {
    if (!request || saving) return
    setSaving(true); setTagError('')
    try {
      const failures = await applyTag(request, original, name, members)
      const refreshed = await Promise.resolve(onGroupsChanged?.()).then(() => true, () => false)
      if (failures.length || !refreshed) {
        setDraft(current => current && { ...current, attempted: name })
        const messages = failures.map(failure => `${roster.find(bot => bot.id === failure.profile)?.name ?? failure.profile}：${failure.message}`)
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
  const saveTag = () => { if (draft && canSave) void writeTag(draft.original, draftName, draft.members) }
  const handleSaveBotTags = async (botId: string, nextTags: string[]) => {
    if (!request) throw new Error('当前连接不支持修改标签。')
    await setBotTags(request, botId, nextTags)
    await onGroupsChanged?.()
  }

  const draftNote = !draft ? '' : tagError || (nameTaken ? '已有同名标签'
    : saving ? '正在保存…'
    : draft.members.length ? `在下方勾选 BOT，已选 ${draft.members.length} 个`
    : draft.original ? '没有选任何 BOT，保存后这个标签会消失'
    : '至少勾选一个 BOT，标签记在 BOT 上')

  const showGrouped = !isSelectionMode && hasGroups && viewMode === 'grouped'
  const canDrag = Boolean(groupState.editable && !groupState.busy && !groupState.edit && !groupState.verify && !draft)

  const handleDragOver = (key: string) => (event: DragEvent<HTMLElement>) => {
    if (!canDrag) return
    const hasMime = event.dataTransfer.types.includes(BOT_DRAG_MIME)
    if (!hasMime && !draggingBotId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    if (dropTargetKey !== key) setDropTargetKey(key)
  }
  const handleDragLeave = (key: string) => (event: DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    if (dropTargetKey === key) setDropTargetKey(null)
  }
  const handleDrop = (target: DirectoryGroup | null) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    const droppedId = event.dataTransfer.getData(BOT_DRAG_MIME) || draggingBotId
    setDropTargetKey(null)
    setDraggingBotId(null)
    if (!canDrag || !droppedId) return
    const bot = roster.find(item => item.id === droppedId)
    if (!bot) return
    if ((bot.sectionId ?? null) === (target?.id ?? null)) return
    void groupState.moveBotDirect(bot, target)
  }

  const renderCard = (bot: Bot) => {
    const groupMenu: BotCardGroupMenu | undefined = groupState.editable && !isSelectionMode ? {
      groups,
      disabled: groupState.busy || Boolean(groupState.edit) || groupState.verify,
      onMove: target => { void groupState.moveBotDirect(bot, target) },
      onCreateWithBot: () => {
        setEditingTags(false)
        groupState.start({ kind: 'create', name: '', members: [bot], anchor: bot.id }, 'bot:' + bot.id)
      },
    } : undefined
    const selection = draft
      ? { checked: draft.members.includes(bot.id), disabled: saving, toggle: () => toggleTagMember(bot.id) }
      : isCreatingGroup && groupState.edit?.kind === 'create'
        ? { checked: groupState.edit.members.some(member => member.id === bot.id), disabled: groupState.busy, toggle: () => groupState.toggleCreateMember(bot) }
        : undefined
    return (
      <BotCard
        key={bot.id}
        bot={bot}
        selected={bot.id === selectedBot?.id}
        metrics={metrics?.[bot.id]}
        hubStatus={hubManaged?.profiles?.[bot.id]}
        dialogOpen={previewBotId === bot.id}
        showGroupBadge={!showGrouped && hasGroups}
        groupMenu={groupMenu}
        dragging={draggingBotId === bot.id}
        onDragStartBot={canDrag ? item => setDraggingBotId(item.id) : undefined}
        onDragEndBot={() => { setDraggingBotId(null); setDropTargetKey(null) }}
        onOpen={() => setPreviewBotId(bot.id)}
        onChat={onChatBot ? () => onChatBot(bot) : undefined}
        onDetails={() => onOpenBot(bot, 'soul')}
        onTagClick={selectTag}
        onRetryMetrics={onRetryMetrics ? () => onRetryMetrics(bot.id) : undefined}
        selection={selection}
      />
    )
  }

  const ungroupedAll = roster.filter(bot => !bot.sectionId)
  const ungroupedVisible = visible.filter(bot => !bot.sectionId)
  const sections: Array<{ key: string; group: DirectoryGroup | null; name: string; total: number; bots: Bot[] }> = groups.map(group => ({
    key: group.id,
    group,
    name: group.name,
    total: group.bots.length,
    bots: visible.filter(bot => bot.sectionId === group.id),
  }))
  if (ungroupedAll.length > 0 || draggingBotId) {
    sections.push({
      key: UNGROUPED_KEY,
      group: null,
      name: '未分组',
      total: ungroupedAll.length,
      bots: ungroupedVisible,
    })
  }
  const activeGroupEdit = groupState.edit && groupState.edit.kind !== 'create' ? groupState.edit : null
  const showDismissFeedback = Boolean(groupState.outcome?.complete && !groupState.verify && !groupState.error)

  return (
    <section className="page-width information-view bot-directory">
      <div className="bd-top-bar">
        <div className="bd-top-inner">
          <header className="bd-directory-header">
            <div className="bd-directory-title">
              <h1>BOT</h1>
              <span className="view-stat"><Users size={14} />{roster.length} 个 BOT</span>
            </div>
            <div className="bd-directory-actions">
              {groupState.editable && (
                <button
                  type="button"
                  id={groupState.focusId('new')}
                  className="ghost-action"
                  disabled={Boolean(draft || groupState.edit || groupState.busy || groupState.verify)}
                  onClick={() => {
                    setEditingTags(false)
                    groupState.start({ kind: 'create', name: '', members: [] }, 'new')
                  }}
                >
                  <FolderPlus size={14} />新建分组
                </button>
              )}
              {onBotCreated && (
                <button type="button" className="primary-action" disabled={!request || creatingBot} onClick={() => setCreatingBot(true)}>
                  <Plus size={15} />新建 BOT
                </button>
              )}
            </div>
          </header>

          <div className="bd-search-bar">
            <div className="global-search">
              <Search size={15} />
              <input aria-label="搜索 BOT" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索 BOT、分组、标签或描述" />
            </div>
            {hasGroups && (
              <div className="bd-view-toggle" role="group" aria-label="视图方式">
                <button type="button" aria-pressed={viewMode === 'grouped'} onClick={() => changeViewMode('grouped')} title="按分组展示">
                  <Rows3 size={14} /><span>分组</span>
                </button>
                <button type="button" aria-pressed={viewMode === 'flat'} onClick={() => changeViewMode('flat')} title="平铺展示">
                  <LayoutGrid size={14} /><span>平铺</span>
                </button>
              </div>
            )}
            {onRefreshMetrics && (
              <button type="button" className="ghost-action bd-refresh-btn" disabled={refreshingMetrics} onClick={onRefreshMetrics} aria-label="刷新 BOT 统计" title="刷新全部 BOT 统计">
                <RefreshCw size={14} className={refreshingMetrics ? 'is-spinning' : undefined} />
                <span>{refreshingMetrics ? '刷新中' : '刷新'}</span>
              </button>
            )}
          </div>

          <nav className="bd-tag-filter" aria-label="按标签筛选 BOT">
            <button type="button" className="bd-tag-option" aria-pressed={!selected.length} disabled={isSelectionMode} onClick={() => setActiveTags([])}>
              全部<span>{roster.length}</span>
            </button>
            {allTags.map(({ tag, count }) => (
              <span className="bd-tag-chip" key={tag}>
                <button type="button" className="bd-tag-option" aria-pressed={selected.includes(tag)} disabled={isSelectionMode} onClick={() => toggleTag(tag)}>
                  <Tag size={12} aria-hidden="true" />{tag}<span>{count}</span>
                </button>
                {editingTags && !isSelectionMode && request && (
                  <button type="button" className="bd-tag-edit" aria-label={`编辑标签 ${tag}`} title="编辑标签" disabled={Boolean(groupState.edit)} onClick={() => startEditTag(tag)}>
                    <Pencil size={12} />
                  </button>
                )}
              </span>
            ))}
            {!isSelectionMode && request && (!editingTags ? (
              <button type="button" className="bd-tag-manage" disabled={Boolean(groupState.edit || groupState.busy || groupState.verify)} onClick={() => setEditingTags(true)}>
                <Pencil size={13} />编辑
              </button>
            ) : (
              <>
                <button type="button" className="bd-tag-new" disabled={Boolean(groupState.edit)} onClick={() => startEditTag()}>
                  <Plus size={13} />新建标签
                </button>
                <button type="button" className="bd-tag-done" onClick={() => setEditingTags(false)}>完成</button>
              </>
            ))}
          </nav>

          {draft && (
            <form className="bd-tag-draft" aria-label={draft.original ? `编辑标签 ${draft.original}` : '新建标签'} onSubmit={event => { event.preventDefault(); saveTag() }}>
              <input autoFocus autoComplete="off" data-1p-ignore data-lpignore="true" aria-label="标签名" placeholder="标签名" maxLength={20} value={draft.name} disabled={saving}
                onChange={event => { setTagError(''); setDraft({ ...draft, name: event.target.value }) }}
                onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeDraft() } }} />
              <span className={tagError || nameTaken ? 'bd-tag-draft-error' : 'bd-tag-draft-note'} role={tagError ? 'alert' : undefined}>{draftNote}</span>
              <span className="bd-tag-draft-actions">
                {draft.original && <button type="button" className="ghost-action bd-tag-delete" disabled={saving} onClick={() => void writeTag(draft.original, draft.original!, [])}><Trash2 size={14} />删除标签</button>}
                <button type="button" className="ghost-action" disabled={saving} onClick={closeDraft}>取消</button>
                <button type="submit" className="primary-action" disabled={!canSave}>保存</button>
              </span>
            </form>
          )}

          {isCreatingGroup && (
            <div className="bd-create-group">
              <GroupEditForm state={groupState} />
            </div>
          )}

          {(groupState.outcome || groupState.error || groupState.verify) && !groupState.edit && (
            <div className="bd-feedback-row">
              <GroupFeedback state={groupState} />
              {showDismissFeedback && (
                <button type="button" className="bd-feedback-dismiss" aria-label="关闭提示" onClick={groupState.clearOutcome}>
                  <X size={13} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="bd-scroll-region">
        <div className="bd-scroll-inner">
          {showGrouped ? (
            sections.length > 0 && visible.length > 0 ? (
              sections.map(section => {
                const isEditingThis = Boolean(activeGroupEdit && (activeGroupEdit.kind === 'rename' || activeGroupEdit.kind === 'remove') && section.group && activeGroupEdit.group.id === section.group.id)
                if (isFiltering && section.bots.length === 0 && !draggingBotId && !isEditingThis) return null
                const isCollapsed = Boolean(collapsed[section.key]) && !isFiltering && !isEditingThis
                const isDropTarget = dropTargetKey === section.key
                const countLabel = isFiltering && section.bots.length !== section.total
                  ? `${section.bots.length} / ${section.total}`
                  : String(section.total)
                return (
                  <section
                    key={section.key}
                    data-group-key={section.key}
                    className={`bd-group-section${isDropTarget ? ' is-drop-target' : ''}`}
                    aria-label={section.name}
                    onDragOver={handleDragOver(section.key)}
                    onDragLeave={handleDragLeave(section.key)}
                    onDrop={handleDrop(section.group)}
                  >
                    <header className={`bd-group-header${isDropTarget ? ' is-drop-target' : ''}`}>
                      <button
                        type="button"
                        className="bd-group-toggle"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleGroupCollapsed(section.key)}
                      >
                        {isCollapsed ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                        <Folder size={14} className="bd-group-folder-icon" aria-hidden="true" />
                        <h2>{section.name}</h2>
                        <span className="bd-group-count">{countLabel}</span>
                      </button>
                      {section.group?.inconsistent && (
                        <button
                          type="button"
                          className="bd-group-inconsistent"
                          title={`成员记录的组名不一致：${section.group.names.join(' / ')}`}
                          disabled={!groupState.editable || Boolean(groupState.edit) || groupState.busy}
                          onClick={() => section.group && groupState.start({ kind: 'rename', group: section.group, name: section.group.name }, 'group:' + section.group.id)}
                        >
                          <AlertTriangle size={12} aria-hidden="true" /><span>名称不一致</span>
                        </button>
                      )}
                      {draggingBotId && <span className="bd-drop-hint">{isDropTarget ? '松开移动到此分组' : '拖到此处'}</span>}
                      {section.group && groupState.editable && !isEditingThis && (
                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger asChild>
                            <button
                              type="button"
                              id={groupState.focusId('group:' + section.group.id)}
                              className="bd-group-menu-btn"
                              aria-label={`${section.name} 分组操作`}
                              disabled={Boolean(groupState.edit || groupState.busy || groupState.verify)}
                            >
                              <MoreHorizontal size={15} />
                            </button>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.Content className="bd-dropdown-menu" sideOffset={6} align="end">
                              <DropdownMenu.Item className="bd-dropdown-item" onSelect={() => section.group && groupState.start({ kind: 'rename', group: section.group, name: section.group.name }, 'group:' + section.group.id)}>
                                <Pencil size={13} aria-hidden="true" /><span>重命名</span>
                              </DropdownMenu.Item>
                              <DropdownMenu.Separator className="bd-dropdown-sep" />
                              <DropdownMenu.Item className="bd-dropdown-item is-danger" onSelect={() => section.group && groupState.start({ kind: 'remove', group: section.group }, 'group:' + section.group.id)}>
                                <Trash2 size={13} aria-hidden="true" /><span>解散分组</span>
                              </DropdownMenu.Item>
                            </DropdownMenu.Content>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                      )}
                    </header>
                    {isEditingThis && (
                      <div className="bd-group-inline-edit">
                        <GroupEditForm state={groupState} />
                      </div>
                    )}
                    {!isCollapsed && section.bots.length > 0 && (
                      <div className="bd-bot-grid">{section.bots.map(renderCard)}</div>
                    )}
                  </section>
                )
              })
            ) : (
              <div className="empty-state"><BotIcon size={20} /><span>{term || selected.length ? '没有符合条件的 BOT。' : '还没有 BOT。'}</span></div>
            )
          ) : (
            visible.length > 0 ? (
              <div className="bd-bot-grid">{visible.map(renderCard)}</div>
            ) : (
              <div className="empty-state"><BotIcon size={20} /><span>{term || selected.length ? '没有符合条件的 BOT。' : '还没有 BOT。'}</span></div>
            )
          )}
        </div>
      </div>

      {creatingBot && request && onBotCreated && (
        <CreateBotDialog
          request={request}
          identityKey={identityKey}
          onDirtyChange={setCreateDirty}
          onClose={() => { setCreatingBot(false); setCreateDirty(false) }}
          onCreated={async profile => { await onBotCreated(profile); setCreatingBot(false) }}
        />
      )}
      {previewBot && (
        <BotPreviewDialog
          bot={previewBot}
          metrics={metrics?.[previewBot.id]}
          availableTags={allTags.map(item => item.tag)}
          onSaveTags={request ? handleSaveBotTags : undefined}
          onClose={() => setPreviewBotId(null)}
          onChat={onChatBot ? () => onChatBot(previewBot) : undefined}
          onOpenDetails={() => onOpenBot(previewBot, 'soul')}
          onRetryMetrics={onRetryMetrics ? () => onRetryMetrics(previewBot.id) : undefined}
        />
      )}
    </section>
  )
}

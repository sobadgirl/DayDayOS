import { ChevronDown, Folder, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { Bot } from '../../domain/types'
import { Select } from '../../components/ui/Select'
import { useGroupEditing, type DirectoryGroup, type GroupEditing, type GroupEditingProps } from './useGroupEditing'
import './bot-directory.css'

function targetLabel(group: DirectoryGroup, groups: DirectoryGroup[]) {
  if (!groups.some(other => other.id !== group.id && other.name === group.name) && group.name !== '未分组') return group.name
  return group.name + ' · ' + group.bots.slice(0, 2).map(bot => bot.name).join('、') + ' (' + group.id + ')'
}

export function GroupFeedback({ state }: { state: GroupEditing }) {
  const { outcome, error, verify } = state
  if (state.edit || !outcome && !error && !verify) return null
  const success = Boolean(outcome?.complete && !verify && !error)
  return <div id={state.focusId('feedback')} tabIndex={-1} className={`bd-group-feedback ${success ? 'is-complete' : ''}`} role={success ? 'status' : 'alert'}>
    {outcome && (outcome.complete ? <span>已更新 {outcome.successProfileIds.length} 个 BOT 的分组。</span> :
      <><strong>已更新 {outcome.successProfileIds.length} 个 BOT，{outcome.failures.length} 个未完成。</strong>
        <ul>{outcome.failures.map(failure => <li key={failure.profile}>{state.roster.find(bot => bot.id === failure.profile)?.name ?? failure.profile} · {failure.message}</li>)}</ul></>)}
    {error && <p>{error}</p>}
    {outcome?.refreshError && <p>{outcome.refreshError}</p>}
    {verify && <button type="button" className="ghost-action" disabled={state.busy} onClick={() => void state.refresh()}><RefreshCw size={13} />刷新分组</button>}
  </div>
}

export function GroupEditForm({ state }: { state: GroupEditing }) {
  const { edit, setEdit, busy } = state
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const control = form.current?.querySelector<HTMLElement>('input, [role="combobox"], button')
    control?.focus()
    if (control instanceof HTMLInputElement && edit?.kind === 'rename') control.select()
  }, [edit?.kind])
  if (!edit) return null
  const { kind } = edit
  const isLast = kind === 'move' && state.groups.find(group => group.id === edit.bot.sectionId)?.bots.length === 1
  const canSubmit = !busy && (kind === 'create' ? Boolean(edit.name.trim() && edit.members.length)
    : kind === 'move' ? edit.target !== undefined
    : kind === 'rename' ? Boolean(edit.name.trim() && (edit.name.trim() !== edit.group.name || edit.group.inconsistent)) : true)
  return <form ref={form} className={`bd-group-editor is-${kind}`}
    aria-label={kind === 'create' ? '新建分组' : kind === 'rename' ? '重命名分组' : kind === 'move' ? '更改分组' : '解散分组'}
    onSubmit={event => { event.preventDefault(); if (canSubmit) void state.submit() }}
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
        event.preventDefault(); state.cancel()
      }
    }}>
    {(kind === 'create' || kind === 'rename') && <input className="bd-group-name" aria-label="分组名称" value={edit.name} placeholder="分组名称" maxLength={80} autoComplete="off" disabled={busy}
      onChange={event => setEdit({ ...edit, name: event.target.value })} />}
    {kind === 'create' && <p className="bd-group-note">{edit.anchor ? `将把 ${state.roster.find(bot => bot.id === edit.anchor)?.name ?? edit.anchor} 加入新分组。`
      : edit.members.length ? `已选择 ${edit.members.length} 个 BOT，创建后移入新分组。` : '在下方卡片选择要放进新分组的 BOT。'}</p>}
    {kind === 'remove' && <p className="bd-group-question">解散「{edit.group.name}」？组内 {edit.group.bots.length} 个 BOT 将回到「未分组」，已有会话和技能会保留。</p>}
    {kind === 'move' && <>
      <Select aria-label="目标分组" value={edit.target === undefined ? '' : edit.target === null ? 'none' : 'group:' + edit.target.id}
        placeholder="选择目标分组" disabled={busy} onChange={value => setEdit({ ...edit, target: value === 'none' ? null : state.groups.find(group => group.id === value.slice(6)) })}
        options={[
          ...(edit.bot.sectionId ? [{ label: '未分组', value: 'none' }] : []),
          ...state.groups.filter(group => group.id !== edit.bot.sectionId)
            .map(group => ({ value: 'group:' + group.id, label: targetLabel(group, state.groups) })),
        ]} />
      {isLast && <p className="bd-group-note">移走最后一个 BOT 后，原分组将不再显示。</p>}
      <button type="button" className="bd-inline-action" disabled={busy}
        onClick={() => setEdit({ kind: 'create', name: '', members: [edit.bot], anchor: edit.bot.id })}><Plus size={13} />新建分组并加入</button>
    </>}
    {state.error && <p className="bd-group-error" role="alert">{state.error}</p>}
    <div className="bd-edit-actions">
      <button type="button" className="ghost-action" disabled={busy} onClick={state.cancel}>取消</button>
      <button type="submit" className={kind === 'remove' ? 'bd-remove-confirm' : 'primary-action'} disabled={!canSubmit}>
        {busy ? '正在保存…' : kind === 'create' ? '创建分组' : kind === 'rename' ? '保存名称' : kind === 'remove' ? '确认解散' : '确认移动'}
      </button>
    </div>
  </form>
}

export function BotGroupControl({ bot, state }: { bot: Bot; state: GroupEditing }) {
  const active = state.edit
  if (active?.kind === 'move' && active.bot.id === bot.id || active?.kind === 'create' && active.anchor === bot.id) return <GroupEditForm state={state} />
  const name = bot.sectionId ? state.groups.find(group => group.id === bot.sectionId)?.name ?? bot.sectionName ?? '未命名分组' : '未分组'
  if (!state.editable) return <span className="bd-static-group">{name}</span>
  return <button type="button" className="bd-group-chip" id={state.focusId('bot:' + bot.id)}
    aria-label={`更改 ${bot.name} 的分组`} title={`更改分组 · ${name}`} disabled={state.busy || Boolean(active) || state.verify}
    onClick={() => state.start(state.groups.length ? { kind: 'move', bot, target: undefined }
      : { kind: 'create', name: '', members: [bot], anchor: bot.id }, 'bot:' + bot.id)}>
    <Folder size={13} aria-hidden="true" /><span>{name}</span><ChevronDown size={13} aria-hidden="true" />
  </button>
}

export function BotGroupPicker({ bot, ...props }: GroupEditingProps & { bot: Bot }) {
  const state = useGroupEditing(props)
  const current = state.roster.find(row => row.id === bot.id)
  return <div className="bd-profile-group"><GroupFeedback state={state} />
    {current ? <BotGroupControl bot={current} state={state} /> : <span>此 BOT 已不在目录中。{state.edit && <button type="button" className="ghost-action" disabled={state.busy} onClick={state.cancel}>取消</button>}</span>}
  </div>
}

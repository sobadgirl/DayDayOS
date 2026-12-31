import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Bot } from '../../domain/types'
import { createDepartmentService } from './department-service'
import type { DepartmentMutationResult, DepartmentRequest, DepartmentSnapshot } from './types'

export type DirectoryGroup = { id: string; name: string; bots: Bot[]; names: string[]; inconsistent: boolean }
export type GroupEdit =
  | { kind: 'create'; name: string; members: Bot[]; anchor?: string }
  | { kind: 'rename'; group: DirectoryGroup; name: string }
  | { kind: 'remove'; group: DirectoryGroup }
  | { kind: 'move'; bot: Bot; target: DirectoryGroup | null | undefined }

export type GroupEditingProps = {
  bots: Bot[]
  request?: DepartmentRequest
  onChanged?: () => Promise<void> | void
  onDirtyChange?: (dirty: boolean) => void
}

function groupBots(bots: Bot[]) {
  const groups = new Map<string, DirectoryGroup>()
  for (const bot of bots) {
    if (!bot.sectionId) continue
    let group = groups.get(bot.sectionId)
    if (!group) {
      group = { id: bot.sectionId, name: '未命名分组', bots: [], names: [], inconsistent: false }
      groups.set(group.id, group)
    }
    group.bots.push(bot)
    if (bot.sectionName && !group.names.includes(bot.sectionName)) group.names.push(bot.sectionName)
  }
  for (const group of groups.values()) {
    group.name = group.names.sort()[0] ?? group.name
    group.inconsistent = group.names.length > 1 || group.names.length === 1 && group.bots.some(bot => !bot.sectionName)
    if (group.inconsistent && group.bots.some(bot => !bot.sectionName)) group.names.push('（名称缺失）')
  }
  return [...groups.values()]
}

export function useGroupEditing({ bots, request, onChanged, onDirtyChange }: GroupEditingProps) {
  const api = useMemo(() => request && createDepartmentService(request), [request])
  const [edit, setEdit] = useState<GroupEdit | null>(null)
  const [outcome, setOutcome] = useState<DepartmentMutationResult | null>(null)
  const [error, setError] = useState('')
  const [verify, setVerify] = useState(false)
  const [busy, setBusy] = useState(false)
  const [readback, setReadback] = useState<{ base: Bot[]; data: DepartmentSnapshot } | null>(null)
  const active = useRef<AbortController | null>(null)
  const callbacks = useRef({ onChanged, onDirtyChange })
  callbacks.current = { onChanged, onDirtyChange }
  const uid = useId()
  const focusTarget = useRef('')
  const restoreFocus = useRef(false)
  const focusId = (key: string) => uid + key

  const roster = useMemo(() => {
    if (readback?.base !== bots) return bots
    const rows = new Map(readback.data.profiles.map(row => [row.id, row]))
    return bots.flatMap(bot => {
      const row = rows.get(bot.id)
      return row ? [{ ...bot, sectionId: row.sectionId, sectionName: row.sectionName, group: row.sectionId ? row.sectionName || '未命名分组' : '未分组' }] : []
    })
  }, [readback, bots])
  const groups = useMemo(() => groupBots(roster), [roster])
  const dirty = edit?.kind === 'create' ? Boolean(edit.name || edit.members.length)
    : edit?.kind === 'rename' ? edit.name !== edit.group.name : edit?.kind === 'move' && edit.target !== undefined
  useEffect(() => { callbacks.current.onDirtyChange?.(busy || dirty === true) }, [dirty, busy])
  useEffect(() => () => { active.current?.abort(); callbacks.current.onDirtyChange?.(false) }, [])

  useEffect(() => {
    if (!edit || busy) return
    const missingBot = (id: string) => !roster.some(bot => bot.id === id)
    const lostSource = edit.kind === 'rename' || edit.kind === 'remove' ? !groups.some(group => group.id === edit.group.id)
      : edit.kind === 'move' ? missingBot(edit.bot.id) : Boolean(edit.anchor && missingBot(edit.anchor))
    if (lostSource) {
      restoreFocus.current = true
      setEdit(null)
      setError('正在编辑的分组或 BOT 已离开目录，这次编辑已取消。')
      return
    }
    if (edit.kind === 'create' && edit.members.some(member => missingBot(member.id))) {
      setEdit({ ...edit, members: edit.members.filter(member => !missingBot(member.id)) })
      setError('部分已选 BOT 已离开目录，请核对其余选择。')
    }
    if (edit.kind === 'move' && edit.target) {
      const chosen = edit.target
      if (!groups.some(group => group.id === chosen.id && group.name === chosen.name)) {
        setEdit({ ...edit, target: undefined })
        setError('所选目标分组已变化，请重新选择。')
      }
    }
  }, [edit, roster, groups, busy])

  useLayoutEffect(() => {
    if (busy || edit || !restoreFocus.current) return
    restoreFocus.current = false
    const feedback = document.getElementById(uid + 'feedback')
    const target = feedback?.getAttribute('role') === 'alert' ? feedback : document.getElementById(focusTarget.current)
    const fallback = document.getElementById(uid + 'new')
    const next = target ?? fallback
    next?.focus()
  }, [busy, edit, uid])

  function start(next: GroupEdit, trigger: string) {
    if (!api || active.current || verify || edit) return
    focusTarget.current = focusId(trigger)
    setError(''); setOutcome(null); setEdit(next)
  }
  function cancel() {
    if (active.current) return
    restoreFocus.current = true
    setEdit(null); setError('')
  }
  function clearOutcome() {
    if (active.current || verify) return
    setOutcome(null); setError('')
  }
  function toggleCreateMember(bot: Bot) {
    if (busy || !edit || edit.kind !== 'create') return
    setError('')
    const exists = edit.members.some(member => member.id === bot.id)
    setEdit({ ...edit, members: exists ? edit.members.filter(member => member.id !== bot.id) : [...edit.members, bot] })
  }
  async function moveBotDirect(bot: Bot, target: DirectoryGroup | null) {
    if (!api || active.current || verify) return false
    const currentId = bot.sectionId ?? null
    const targetId = target?.id ?? null
    if (currentId === targetId) return true
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError(''); setOutcome(null)
    try {
      const result = await api.moveBot(bot.id, target ? { id: target.id, name: target.name } : null, controller.signal, bot)
      if (controller.signal.aborted) return false
      if (result.snapshot) setReadback({ base: bots, data: result.snapshot })
      setOutcome(result)
      setVerify(Boolean(result.refreshError || result.failures.some(failure => failure.kind === 'unknown')))
      try { await callbacks.current.onChanged?.() }
      catch {
        if (!controller.signal.aborted) { setVerify(true); setError('分组操作已结束，目录未能刷新。请重新核对分组。') }
      }
      return result.complete
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '分组未能保存，请重试。')
      return false
    } finally {
      if (!controller.signal.aborted) { active.current = null; setBusy(false) }
    }
  }
  async function refresh() {
    if (!api || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError('')
    try {
      const data = await api.snapshot(controller.signal)
      if (controller.signal.aborted) return
      setReadback({ base: bots, data })
      await callbacks.current.onChanged?.()
      if (controller.signal.aborted) return
      setVerify(false); setOutcome(null)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '无法刷新分组，请重试。')
    } finally {
      if (!controller.signal.aborted) { active.current = null; setBusy(false) }
    }
  }
  async function submit() {
    if (!edit || !api || active.current || verify) return
    if ((edit.kind === 'create' || edit.kind === 'rename') && !edit.name.trim()) { setError('请填写分组名称。'); return }
    if (edit.kind === 'create' && !edit.members.length) { setError('请至少选择一个 BOT。'); return }
    if (edit.kind === 'move' && edit.target === undefined) { setError('请选择目标分组。'); return }
    const target = edit.kind === 'move' ? edit.target : undefined

    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError(''); setOutcome(null)
    try {
      const signal = controller.signal
      const result = edit.kind === 'create' ? await api.create(edit.name, edit.members.map(bot => bot.id), signal, edit.members)
        : edit.kind === 'rename' ? await api.rename(edit.group.id, edit.name, signal, edit.group.bots)
        : edit.kind === 'remove' ? await api.remove(edit.group.id, signal, edit.group.bots)
        : await api.moveBot(edit.bot.id, target ? { id: target.id, name: target.name } : null, signal, edit.bot)
      if (signal.aborted) return
      if (result.snapshot) setReadback({ base: bots, data: result.snapshot })
      const retryable = result.snapshot && !result.refreshError && !result.successProfileIds.length && result.failures.length > 0
        && result.failures.every(failure => failure.kind === 'unavailable' || failure.kind === 'unsupported')
      if (retryable) {
        setError(result.failures.map(failure => {
          const name = roster.find(bot => bot.id === failure.profile)?.name ?? failure.profile
          return name + ' · ' + failure.message
        }).join('；'))
        return
      }
      setOutcome(result)
      setVerify(Boolean(result.refreshError || result.failures.some(failure => failure.kind === 'unknown')))
      restoreFocus.current = true
      setEdit(null)
      try { await callbacks.current.onChanged?.() }
      catch {
        if (!signal.aborted) { setVerify(true); setError('分组操作已结束，目录未能刷新。请重新核对分组。') }
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '分组未能保存，请重试。')
    } finally {
      if (!controller.signal.aborted) { active.current = null; setBusy(false) }
    }
  }
  return { roster, groups, edit, setEdit, outcome, error, verify, busy, editable: Boolean(api), focusId, start, cancel, clearOutcome, toggleCreateMember, moveBotDirect, submit, refresh }
}
export type GroupEditing = ReturnType<typeof useGroupEditing>

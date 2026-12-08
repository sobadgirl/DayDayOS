import type {
  Department, DepartmentFailure, DepartmentFailureKind, DepartmentMutationResult,
  DepartmentProfile, DepartmentRef, DepartmentRequest, DepartmentSnapshot,
} from './types'

const NAMESPACE = 'hermes-bots'
const CAS_ATTEMPTS = 3
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | undefined => typeof value === 'string' ? value.trim() || undefined : undefined
const aborted = (signal?: AbortSignal) => signal?.throwIfAborted()
class DepartmentError extends Error {
  constructor(readonly kind: DepartmentFailureKind, message: string) { super(message); this.name = 'DepartmentError' }
}
type NativeProfile = DepartmentProfile & { meta: Record<string, unknown> | null; revision: number | null }
type Assignment = { id: string | null; name: string | null }
type ProfileGroup = Pick<DepartmentProfile, 'sectionId' | 'sectionName'>
type GroupMember = ProfileGroup & { id: string }
const assignment = (profile: ProfileGroup): Assignment => ({ id: profile.sectionId ?? null, name: profile.sectionName ?? null })
const matches = (left: Assignment, right: Assignment) => left.id === right.id && left.name === right.name
const destination = (target: DepartmentRef | null): Assignment => ({ id: target?.id ?? null, name: target?.name ?? null })

function readProfiles(value: unknown): NativeProfile[] {
  if (!object(value) || !Array.isArray(value.profiles)) throw new DepartmentError('unavailable', 'Hermes 返回的 BOT 列表无效，请刷新后重试。')
  const seen = new Set<string>()
  return value.profiles.map(row => {
    if (!object(row) || !text(row.name) || seen.has(text(row.name)!)) throw new DepartmentError('unavailable', 'Hermes 返回的 BOT 身份无效，请刷新后重试。')
    const id = text(row.name)!
    seen.add(id)
    const namespace = object(row.ui_meta) ? row.ui_meta[NAMESPACE] : undefined
    const invalidContainer = row.ui_meta !== undefined && row.ui_meta !== null && !object(row.ui_meta)
    const meta = invalidContainer ? null : namespace === null || namespace === undefined ? {} : object(namespace) ? namespace : null
    const revisions = object(row.ui_meta_revisions) ? row.ui_meta_revisions : null
    const rawRevision = revisions ? Object.hasOwn(revisions, NAMESPACE) ? revisions[NAMESPACE] : 0 : null
    const revision = typeof rawRevision === 'number' && Number.isSafeInteger(rawRevision) && rawRevision >= 0 ? rawRevision : null
    return { id, name: text(meta?.title) ?? text(row.display_name) ?? id, sectionId: text(meta?.sectionId), sectionName: text(meta?.sectionName), meta, revision }
  })
}

function projectSnapshot(rows: NativeProfile[]): DepartmentSnapshot {
  const profiles: DepartmentProfile[] = rows.map(({ id, name, sectionId, sectionName }) => ({ id, name, sectionId, sectionName }))
  const grouped = new Map<string, { members: string[]; names: Set<string>; hasUnnamed: boolean }>()
  for (const row of profiles) {
    if (!row.sectionId) continue
    const section = grouped.get(row.sectionId) ?? { members: [], names: new Set<string>(), hasUnnamed: false }
    section.members.push(row.id)
    if (row.sectionName) section.names.add(row.sectionName)
    else section.hasUnnamed = true
    grouped.set(row.sectionId, section)
  }
  const departments: Department[] = [...grouped].map(([id, section]) => {
    const observedNames = [...section.names].sort()
    return { id, name: observedNames[0] ?? '未命名分组', memberProfileIds: section.members, namesConflict: observedNames.length > 1 || (section.hasUnnamed && observedNames.length > 0), observedNames }
  })
  return { departments, profiles }
}

function nameOf(value: string): string {
  const name = text(value)
  if (!name) throw new DepartmentError('invalid', '请填写分组名称。')
  return name
}
function targetOf(value: DepartmentRef | null): DepartmentRef | null {
  if (value === null) return null
  const id = text(value.id)
  if (!id) throw new DepartmentError('invalid', '无法识别这个分组，请刷新目录后重新选择。')
  return { id, name: nameOf(value.name) }
}

function existingDestination(rows: NativeProfile[], target: DepartmentRef): Assignment {
  const group = projectSnapshot(rows).departments.find(group => group.id === target.id)
  if (!group || group.name !== target.name) throw new DepartmentError('conflict', '目标分组已更改或移除，请重新选择。')
  if (group.namesConflict) throw new DepartmentError('conflict', '目标分组的名称不一致，请先在目录里统一组名。')
  return { id: group.id, name: group.observedNames[0] ?? null }
}

/** A confirmation only applies to the members and assignments the user saw. */
function changedSelection(
  rows: NativeProfile[], confirmed: readonly GroupMember[] | undefined, current: NativeProfile[],
  target: DepartmentRef | null, message: string,
): DepartmentMutationResult | undefined {
  if (!confirmed) return
  const before = new Map(confirmed.map(member => [member.id, assignment(member)]))
  const after = new Map(current.map(member => [member.id, assignment(member)]))
  const failures: DepartmentFailure[] = []
  for (const profile of new Set([...before.keys(), ...after.keys()])) {
    const original = before.get(profile), latest = after.get(profile)
    if (!original || !latest || !matches(original, latest)) failures.push({ profile, kind: 'conflict', message })
  }
  if (failures.length) return { target, successProfileIds: [], failures, complete: false, snapshot: projectSnapshot(rows) }
}

/** Native profile membership only. There is no separate department database:
 * empty sections and ordering in official Desktop are browser-local plugin preferences.
 */
export function createDepartmentService(request: DepartmentRequest) {
  const queues = new Map<string, Promise<void>>()
  const read = async (profile?: string, signal?: AbortSignal) => {
    aborted(signal)
    let result: unknown
    try { result = await request('profiles.list', { include_sessions: false, ...(profile ? { profile } : {}) }) }
    catch { aborted(signal); throw new DepartmentError('unavailable', '无法读取 Hermes 的分组归属，请刷新后重试。') }
    aborted(signal)
    return readProfiles(result)
  }
  const snapshot = async (signal?: AbortSignal) => projectSnapshot(await read(undefined, signal))

  async function serialized(profile: string, work: () => Promise<void>) {
    const pending = (queues.get(profile) ?? Promise.resolve()).then(work)
    const settled = pending.then(() => undefined, () => undefined)
    queues.set(profile, settled)
    try { await pending } finally { if (queues.get(profile) === settled) queues.delete(profile) }
  }

  async function writeOne(profile: string, target: DepartmentRef | null, expected: Assignment | undefined, signal: AbortSignal | undefined, verifyDestination: boolean) {
    await serialized(profile, async () => {
      let baseline = expected
      for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
        // Existing groups are projected from members. Read the target and source together,
        // including on CAS retries, so a stale picker cannot silently recreate a vanished group.
        const rows = await read(verifyDestination ? undefined : profile, signal)
        const desired = verifyDestination && target ? existingDestination(rows, target) : destination(target)
        const current = rows.find(row => row.id === profile)
        if (!current) throw new DepartmentError('invalid', '这个 BOT 已不存在或当前身份无法访问。')
        if (current.meta === null) throw new DepartmentError('invalid', '这个 BOT 的原生界面资料格式异常，已停止修改以保留原数据。')
        const present = assignment(current)
        if (matches(present, desired)) return
        baseline ??= present
        if (!matches(present, baseline)) throw new DepartmentError('conflict', '这个 BOT 的分组已被其他操作修改，请刷新后重新选择。')
        if (current.revision === null) throw new DepartmentError('unsupported', '当前 Hermes 未提供分组资料的版本校验，已停止修改以避免覆盖其他设置。')
        aborted(signal)
        let reply: unknown
        try {
          reply = await request('profiles.configure', {
            profile, name: profile,
            ui_meta: { [NAMESPACE]: { ...current.meta, sectionId: desired.id, sectionName: desired.name } },
            ui_meta_expected_revisions: { [NAMESPACE]: current.revision },
          })
        } catch {
          aborted(signal)
          // The native write has no request-id receipt. Never blindly resend after a lost response.
          throw new DepartmentError('unknown', '保存回执尚未确认，请先刷新核对这个 BOT 的分组，不要直接重复操作。')
        }
        aborted(signal)
        const applied = object(reply) && object(reply.applied) ? reply.applied : null
        if (applied?.ui_meta === true && !applied.ui_meta_conflicts) return
        if (object(applied?.ui_meta_conflicts) && Object.hasOwn(applied.ui_meta_conflicts, NAMESPACE)) continue
        if (applied?.ui_meta === false) throw new DepartmentError('unavailable', 'Hermes 未保存这个 BOT 的分组资料，请刷新后重试。')
        throw new DepartmentError('unknown', 'Hermes 未提供明确的保存回执，请先刷新核对分组归属。')
      }
      throw new DepartmentError('conflict', '这个 BOT 的资料正在被其他客户端修改，请刷新后重试。')
    })
  }

  async function mutate(profiles: string[], target: DepartmentRef | null, expected?: Map<string, Assignment>, signal?: AbortSignal, verifyDestination = false): Promise<DepartmentMutationResult> {
    const successProfileIds: string[] = [], failures: DepartmentFailure[] = []
    for (const profile of profiles) {
      aborted(signal)
      try { await writeOne(profile, target, expected?.get(profile), signal, verifyDestination); successProfileIds.push(profile) }
      catch (error) {
        aborted(signal)
        failures.push({ profile, kind: error instanceof DepartmentError ? error.kind : 'unavailable', message: error instanceof DepartmentError ? error.message : '分组修改未完成，请刷新后重试。' })
      }
    }
    const result: DepartmentMutationResult = { target, successProfileIds, failures, complete: failures.length === 0 }
    try { result.snapshot = await snapshot(signal) }
    catch { aborted(signal); result.refreshError = '分组操作已结束，但最新列表未能读取。请刷新核对结果。' }
    return result
  }

  return {
    snapshot,
    moveBot: async (profile: string, target: DepartmentRef | null, signal?: AbortSignal, source?: ProfileGroup) => {
      if (!text(profile)) throw new DepartmentError('invalid', '请选择明确的 BOT。')
      const expected = source && new Map([[profile, assignment(source)]])
      return mutate([profile], targetOf(target), expected, signal, target !== null)
    },
    create: async (name: string, profileIds: string[], signal?: AbortSignal, confirmed?: readonly GroupMember[]) => {
      const cleanName = nameOf(name), ids = [...new Set(profileIds)]
      if (!ids.length) throw new DepartmentError('invalid', '至少选择一个 BOT 才能创建分组。')
      const rows = await read(undefined, signal)
      const selected = rows.filter(row => ids.includes(row.id))
      const conflict = changedSelection(rows, confirmed?.filter(row => ids.includes(row.id)), selected, null, '所选 BOT 的分组已变化，请核对后重新选择。')
      if (conflict) return conflict
      if (selected.length !== ids.length) throw new DepartmentError('invalid', '所选 BOT 已变化，请刷新后重新选择。')
      const id = `sec-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`
      return mutate(ids, { id, name: cleanName }, new Map(selected.map(row => [row.id, assignment(row)])), signal)
    },
    rename: async (sectionId: string, name: string, signal?: AbortSignal, confirmed?: readonly GroupMember[]) => {
      const target = targetOf({ id: sectionId, name })!
      const rows = await read(undefined, signal)
      const members = rows.filter(row => row.sectionId === target.id)
      const conflict = changedSelection(rows, confirmed, members, target, '组名或组内 BOT 已变化，请核对后再次确认改名。')
      if (conflict) return conflict
      if (!members.length) throw new DepartmentError('invalid', '这个分组已经没有 BOT，请刷新目录。')
      return mutate(members.map(row => row.id), target, new Map(members.map(row => [row.id, assignment(row)])), signal)
    },
    remove: async (sectionId: string, signal?: AbortSignal, confirmed?: readonly GroupMember[]) => {
      if (!text(sectionId)) throw new DepartmentError('invalid', '请选择明确的分组。')
      const rows = await read(undefined, signal)
      const members = rows.filter(row => row.sectionId === sectionId)
      const conflict = changedSelection(rows, confirmed, members, null, '组名或组内 BOT 已变化，请核对后再次确认解散。')
      if (conflict) return conflict
      if (!members.length) throw new DepartmentError('invalid', '这个分组已经没有 BOT，请刷新目录。')
      return mutate(members.map(row => row.id), null, new Map(members.map(row => [row.id, assignment(row)])), signal)
    },
  }
}

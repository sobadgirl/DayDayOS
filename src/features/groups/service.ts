import { randomUuid } from '@hermes/shared'
import type { BotGroup } from '../../domain/types'

export type GroupRequest = <T>(method: string, params?: Record<string, unknown>) => Promise<T>
export type GroupCapabilities = { available: boolean; profiles: string[]; reason?: string }
export type GroupCreationInput = { profile: string; name: string; members: Array<{ profile: string; displayName: string }> }
type Json = Record<string, unknown>
const object = (value: unknown): Json | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : undefined
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

export class GroupCreationError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message); this.name = 'GroupCreationError' }
}

export async function loadGroupCapabilities(request: GroupRequest, profile: string): Promise<GroupCapabilities> {
  const result = object(await request('groups.capabilities', { profile }))
  if (!result || !Array.isArray(result.methods) || !result.methods.includes('groups.create')) {
    return { available: false, profiles: [], reason: '当前 Hermes 连接不支持原生群聊创建。' }
  }
  if (result.driver !== true) return { available: false, profiles: [], reason: '当前 Hermes 群聊服务未运行，暂时无法创建可用的群聊。' }
  if (!Array.isArray(result.seatable_profiles) || !result.seatable_profiles.every(value => typeof value === 'string')) {
    return { available: false, profiles: [], reason: '当前 Hermes 未提供可加入群聊的 BOT 范围，请更新或检查原生连接。' }
  }
  const profiles = [...new Set(result.seatable_profiles as string[])].filter(profileId => identifier.test(profileId))
  return { available: profiles.length >= 2, profiles, ...(profiles.length < 2 ? { reason: '当前连接可加入群聊的 BOT 不足 2 位。' } : {}) }
}

export type GroupCreationAttempt = ReturnType<typeof createGroupAttempt>
export type GroupCreationRegistry = Map<string, GroupCreationAttempt>
/** Only pending UI intents, never a group database/history. Identity epochs cannot share intents. */
export const groupCreationIntents: GroupCreationRegistry = new Map()
export function clearGroupCreationIntents() { groupCreationIntents.clear() }

/** Native create_room is idempotent only for the identical ID, name and roster. Keep this attempt for retries. */
export function createGroupAttempt(request: GroupRequest, input: GroupCreationInput, capabilities: GroupCapabilities) {
  const name = input.name.trim()
  if (!input.profile || !name || [...name].length > 200) throw new GroupCreationError('请输入 1–200 字符的群名称。')
  if (!capabilities.available) throw new GroupCreationError(capabilities.reason || '当前连接不能创建群聊。')
  if (input.members.length < 2 || input.members.length > 6) throw new GroupCreationError('请选择 2–6 位群成员。')
  const seen = new Set<string>()
  const members = input.members.map((member, index) => {
    const profile = member.profile
    if (!identifier.test(profile) || !capabilities.profiles.includes(profile) || seen.has(profile.toLowerCase())) {
      throw new GroupCreationError('所选 BOT 不在当前连接可用的成员范围内，或存在重复成员。')
    }
    seen.add(profile.toLowerCase())
    // Reserved names cannot be mention handles. The generated alternative is deterministic within this intent.
    const handle = ['all', 'everyone'].includes(profile.toLowerCase()) ? `member-${index + 1}` : profile
    return { member_id: profile, profile, handle, target: { kind: 'local', profile }, display_name: [...member.displayName].slice(0, 200).join('') }
  })
  // A real profile named member-N must not collide with a reserved-name replacement.
  const handles = new Set(['all', 'everyone'])
  for (const [index, member] of members.entries()) {
    let handle = member.handle
    while (handles.has(handle.toLowerCase()) || members.some((other, otherIndex) => otherIndex !== index && other.profile.toLowerCase() === handle.toLowerCase())) handle = `bot-${index + 1}-${randomUuid().slice(0, 8)}`
    member.handle = handle; handles.add(handle.toLowerCase())
  }
  const roomId = randomUuid()
  const frame = { profile: input.profile, room_id: roomId, name, members }
  const frozenInput: GroupCreationInput = { profile: input.profile, name, members: input.members.map(member => ({ ...member })) }
  let phase: 'ready' | 'running' | 'uncertain' | 'complete' | 'refused' = 'ready'
  let error: GroupCreationError | undefined
  let result: BotGroup | undefined
  let pending: Promise<BotGroup> | undefined
  const attempt = {
    input: frozenInput, roomId,
    get phase() { return phase }, get error() { return error }, get result() { return result },
    run(): Promise<BotGroup> {
      if (result) return Promise.resolve(result)
      if (pending) return pending
      if (phase === 'refused') return Promise.reject(error)
      phase = 'running'; error = undefined
      pending = (async () => {
        let value: unknown
        try { value = await request('groups.create', frame) }
        catch (cause) {
          const row = object(cause); const data = object(row?.data); const reason = data?.reason
          const refused = row?.code === -32601 || row?.code === -32602 || typeof reason === 'string' && ['permission_denied', 'profile_mismatch', 'invalid_params', 'runtime_draining'].includes(reason)
          const detail = typeof data?.detail === 'string' ? data.detail : cause instanceof Error ? cause.message : ''
          phase = refused ? 'refused' : 'uncertain'
          error = new GroupCreationError(refused ? `Hermes 拒绝创建群聊${detail ? `：${detail}` : '，请检查权限和成员后重试。'}` : '尚未确认群聊是否创建成功。请重试确认原请求，不要另建同一个群。', !refused)
          throw error
        }
        const room = object(object(value)?.room)
        const roster = Array.isArray(room?.members) ? room.members.map(object) : []
        if (!room || room.room_id !== roomId || room.name !== name || room.disbanded_at != null || roster.length !== members.length ||
            !members.every(member => roster.some(row => row?.profile === member.profile && row?.member_id === member.member_id && row?.handle === member.handle))) {
          phase = 'uncertain'; error = new GroupCreationError('Hermes 返回的群聊信息与创建请求不一致，请重试确认原请求。', true); throw error
        }
        result = { roomId, name, ownerProfile: input.profile, members: roster.map(row => ({ profile: row!.profile as string, memberId: row!.member_id as string, displayName: typeof row!.display_name === 'string' ? row!.display_name : undefined })), updatedAt: typeof room.updated_at === 'number' ? room.updated_at : undefined }
        phase = 'complete'; return result
      })().finally(() => { pending = undefined })
      return pending
    },
  }
  return attempt
}

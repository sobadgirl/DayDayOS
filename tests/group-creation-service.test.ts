import { describe, expect, it, vi } from 'vitest'
import { createGroupAttempt, loadGroupCapabilities, type GroupRequest } from '../src/features/groups/service'

const capabilities = { available: true, profiles: ['default', 'designer', 'all', 'member-1'] }
const input = { profile: 'designer', name: '产品讨论', members: [{ profile: 'default', displayName: '协调' }, { profile: 'designer', displayName: '设计' }] }
const receipt = (frame: Record<string, unknown>) => ({ room: { room_id: frame.room_id, name: frame.name, members: frame.members, updated_at: 123 } })

describe('native group creation', () => {
  it('reads exact owner capabilities and never guesses a seatable roster from all BOTs', async () => {
    const request = vi.fn().mockResolvedValue({ methods: ['groups.create'], driver: true, seatable_profiles: ['default', 'designer', 'designer'] })
    expect(await loadGroupCapabilities(request as GroupRequest, 'designer')).toEqual({ available: true, profiles: ['default', 'designer'] })
    expect(request).toHaveBeenCalledWith('groups.capabilities', { profile: 'designer' })
    request.mockResolvedValue({ methods: ['groups.create'], driver: true })
    expect(await loadGroupCapabilities(request as GroupRequest, 'designer')).toMatchObject({ available: false, profiles: [] })
  })
  it('reports unsupported, stopped driver, and fewer than two seats without trying create', async () => {
    for (const value of [{ methods: [] }, { methods: ['groups.create'], driver: false }, { methods: ['groups.create'], driver: true, seatable_profiles: ['default'] }]) {
      const request = vi.fn().mockResolvedValue(value)
      expect((await loadGroupCapabilities(request as GroupRequest, 'default')).available).toBe(false)
      expect(request).toHaveBeenCalledTimes(1)
    }
  })
  it('creates exactly one native owner-scoped room and projects the real receipt', async () => {
    const request = vi.fn().mockImplementation(async (_method, frame) => receipt(frame))
    const attempt = createGroupAttempt(request as GroupRequest, input, capabilities)
    const result = await attempt.run()
    expect(request.mock.calls[0]).toEqual(['groups.create', { profile: 'designer', room_id: attempt.roomId, name: '产品讨论', members: [
      { member_id: 'default', profile: 'default', handle: 'default', target: { kind: 'local', profile: 'default' }, display_name: '协调' },
      { member_id: 'designer', profile: 'designer', handle: 'designer', target: { kind: 'local', profile: 'designer' }, display_name: '设计' },
    ] }])
    expect(result).toMatchObject({ roomId: attempt.roomId, name: '产品讨论', ownerProfile: 'designer', updatedAt: 123 })
    expect(await attempt.run()).toBe(result)
    expect(request).toHaveBeenCalledTimes(1)
  })
  it('deduplicates in-flight calls and retries an uncertain outcome with the identical room and roster', async () => {
    let reject!: (error: Error) => void
    const request = vi.fn().mockImplementationOnce(() => new Promise((_resolve, rejecter) => { reject = rejecter })).mockImplementationOnce(async (_method, frame) => receipt(frame))
    const attempt = createGroupAttempt(request as GroupRequest, input, capabilities)
    const first = attempt.run(); const duplicate = attempt.run()
    expect(first).toBe(duplicate); expect(request).toHaveBeenCalledTimes(1)
    reject(new Error('socket closed'))
    await expect(first).rejects.toMatchObject({ uncertain: true })
    expect(attempt.phase).toBe('uncertain')
    await attempt.run()
    expect(request.mock.calls[1]).toEqual(request.mock.calls[0])
  })
  it('keeps malformed receipts and storage errors uncertain, but rejects explicit pre-write denials', async () => {
    for (const error of [Object.assign(new Error('denied'), { data: { reason: 'permission_denied' } }), Object.assign(new Error('invalid'), { code: -32602 })]) {
      const request = vi.fn().mockRejectedValue(error); const attempt = createGroupAttempt(request as GroupRequest, input, capabilities)
      await expect(attempt.run()).rejects.toMatchObject({ uncertain: false })
      await expect(attempt.run()).rejects.toMatchObject({ uncertain: false })
      expect(request).toHaveBeenCalledTimes(1)
    }
    const request = vi.fn().mockRejectedValueOnce(Object.assign(new Error('storage unavailable'), { data: { reason: 'storage_unavailable' } })).mockResolvedValueOnce({ room: { room_id: 'other' } })
    const attempt = createGroupAttempt(request as GroupRequest, input, capabilities)
    await expect(attempt.run()).rejects.toMatchObject({ uncertain: true })
    await expect(attempt.run()).rejects.toMatchObject({ uncertain: true })
  })
  it('validates member limits, duplicates, name length, and allowed seats before any write', () => {
    const request = vi.fn()
    for (const change of [{ name: ' ' }, { name: '群'.repeat(201) }, { members: input.members.slice(0, 1) }, { members: Array(7).fill(input.members[0]) }, { members: [input.members[0], input.members[0]] }, { members: [input.members[0], { profile: 'not-seatable', displayName: '' }] }]) {
      expect(() => createGroupAttempt(request as GroupRequest, { ...input, ...change }, capabilities)).toThrow()
    }
    expect(request).not.toHaveBeenCalled()
  })
  it('assigns valid unique mention handles for profiles using reserved names', async () => {
    const request = vi.fn().mockImplementation(async (_method, frame) => receipt(frame))
    await createGroupAttempt(request as GroupRequest, { ...input, members: [{ profile: 'all', displayName: 'All' }, { profile: 'member-1', displayName: 'Member' }] }, capabilities).run()
    const members = request.mock.calls[0][1].members
    expect(new Set(members.map((member: { handle: string }) => member.handle))).toHaveProperty('size', 2)
    expect(members.map((member: { handle: string }) => member.handle)).not.toContain('all')
  })
})

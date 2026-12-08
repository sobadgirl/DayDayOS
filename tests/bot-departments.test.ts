import { describe, expect, it, vi } from 'vitest'
import { createDepartmentService } from '../src/features/bot-directory/department-service'
import type { DepartmentRequest } from '../src/features/bot-directory/types'

type Row = { name: string; display_name?: string; ui_meta?: unknown; ui_meta_revisions?: unknown }
type Params = Record<string, unknown>
const namespace = 'hermes-bots'
const row = (name: string, sectionId: string | null = 'design', sectionName: string | null = '设计部'): Row => ({
  name, display_name: name.toUpperCase(),
  ui_meta: { [namespace]: { sectionId, sectionName, title: `title-${name}`, avatar: { color: 'purple' } }, other: { untouched: true } },
  ui_meta_revisions: { [namespace]: 2 },
})
const meta = (value: Row) => (value.ui_meta as Record<string, Record<string, unknown>>)[namespace]
const clone = <T,>(value: T): T => structuredClone(value)
function fixture(initial: Row[]) {
  const rows = clone(initial)
  const request = vi.fn(async (method: string, params: Params): Promise<unknown> => {
    if (method === 'profiles.list') return { profiles: clone(rows) }
    if (method !== 'profiles.configure') throw new Error(`Unexpected method: ${method}`)
    const target = rows.find(item => item.name === params.name)!
    const revisions = target.ui_meta_revisions as Record<string, number>
    const expected = (params.ui_meta_expected_revisions as Record<string, number>)[namespace]
    if ((revisions[namespace] ?? 0) !== expected) return { applied: { ui_meta: false, ui_meta_conflicts: { [namespace]: revisions[namespace] } } }
    target.ui_meta = { ...(target.ui_meta as object), ...(clone(params.ui_meta) as object) }
    target.ui_meta_revisions = { ...revisions, [namespace]: expected + 1 }
    return { applied: { ui_meta: true } }
  })
  const native = request.getMockImplementation()!
  const service = createDepartmentService(request as DepartmentRequest)
  const writes = () => request.mock.calls.filter(([method]) => method === 'profiles.configure')
  return { rows, request, native, service, writes }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

describe('native BOT departments', () => {
  it('keeps identity, names in disagreement, and unnamed native membership visible without inventing stored departments', async () => {
    const f = fixture([row('a'), row('b', 'other', '设计部'), row('c', 'design', '设计二部'), row('d', 'nameless', null), row('e', null, null)])
    const snapshot = await f.service.snapshot()
    expect(snapshot.departments).toEqual([
      { id: 'design', name: ['设计部', '设计二部'].sort()[0], memberProfileIds: ['a', 'c'], namesConflict: true, observedNames: ['设计部', '设计二部'].sort() },
      { id: 'other', name: '设计部', memberProfileIds: ['b'], namesConflict: false, observedNames: ['设计部'] },
      { id: 'nameless', name: '未命名分组', memberProfileIds: ['d'], namesConflict: false, observedNames: [] },
    ])
    expect(snapshot.profiles.find(item => item.id === 'e')).toMatchObject({ name: 'title-e', sectionId: undefined })
    expect(f.request).toHaveBeenCalledExactlyOnceWith('profiles.list', { include_sessions: false })
    expect(f.writes()).toHaveLength(0)
  })

  it('moves only the selected profile using its revision and preserves every unrelated namespace field', async () => {
    const f = fixture([row('default'), row('designer'), row('existing', 'product', '产品部')])
    const result = await f.service.moveBot('designer', { id: 'product', name: ' 产品部 ' })
    expect(f.writes()).toEqual([['profiles.configure', {
      profile: 'designer', name: 'designer',
      ui_meta: { [namespace]: { sectionId: 'product', sectionName: '产品部', title: 'title-designer', avatar: { color: 'purple' } } },
      ui_meta_expected_revisions: { [namespace]: 2 },
    }]])
    expect(f.request.mock.calls[0]).toEqual(['profiles.list', { include_sessions: false }])
    expect(meta(f.rows[0]).sectionId).toBe('design')
    expect((f.rows[1].ui_meta as Record<string, unknown>).other).toEqual({ untouched: true })
    expect(result).toMatchObject({ complete: true, successProfileIds: ['designer'], failures: [], target: { id: 'product', name: '产品部' } })
    expect(result.snapshot?.departments.find(item => item.id === 'product')?.memberProfileIds).toEqual(['designer', 'existing'])
  })

  it.each(['removed', 'renamed', 'inconsistent'])('refuses a %s destination selected from an earlier roster', async change => {
    const f = fixture([row('source'), row('member', 'target', '目标组'), row('other', 'target', '目标组')])
    const target = (await f.service.snapshot()).departments.find(group => group.id === 'target')!
    if (change === 'removed') f.rows.splice(1)
    else if (change === 'renamed') f.rows.slice(1).forEach(profile => { meta(profile).sectionName = '新名' })
    else meta(f.rows[1]).sectionName = null
    const result = await f.service.moveBot('source', target)
    expect(result).toMatchObject({ complete: false, failures: [{ kind: 'conflict', profile: 'source' }] })
    expect(f.writes()).toHaveLength(0)
    expect(result.snapshot?.profiles.find(bot => bot.id === 'source')?.sectionId).toBe('design')
  })

  it('leaves an externally moved source untouched when a card submitted its original assignment', async () => {
    const f = fixture([row('source'), row('target-member', 'target', '目标组')])
    const { profiles, departments } = await f.service.snapshot()
    Object.assign(meta(f.rows[0]), { sectionId: 'external', sectionName: '另一个组' })
    const result = await f.service.moveBot('source', departments[1], undefined, profiles[0])
    expect(result.failures).toMatchObject([{ profile: 'source', kind: 'conflict' }])
    expect(f.writes()).toHaveLength(0)
    expect(meta(f.rows[0]).sectionId).toBe('external')
  })

  it('keeps an existing unnamed group distinct without persisting its interface label', async () => {
    const f = fixture([row('source', null, null), row('existing', 'unnamed', null)])
    const [target] = (await f.service.snapshot()).departments
    const result = await f.service.moveBot('source', target)
    expect(result.complete).toBe(true)
    expect(meta(f.rows[0])).toMatchObject({ sectionId: 'unnamed', sectionName: null })
  })

  it('re-reads after a CAS conflict and preserves a concurrent unrelated change', async () => {
    const f = fixture([row('designer'), row('existing', 'product', '产品部')])
    let conflicted = false
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure' && !conflicted) {
        conflicted = true
        meta(f.rows[0]).title = 'updated elsewhere'
        f.rows[0].ui_meta_revisions = { [namespace]: 3 }
        return { applied: { ui_meta: false, ui_meta_conflicts: { [namespace]: 3 } } }
      }
      return f.native(method, params)
    })
    const result = await f.service.moveBot('designer', { id: 'product', name: '产品部' })
    expect(result.complete).toBe(true)
    expect(f.writes()).toHaveLength(2)
    expect(f.writes()[1][1].ui_meta_expected_revisions).toEqual({ [namespace]: 3 })
    expect(meta(f.rows[0])).toMatchObject({ sectionId: 'product', title: 'updated elsewhere' })
  })

  it('refuses to overwrite an external move discovered after losing CAS', async () => {
    const f = fixture([row('designer'), row('existing', 'product', '产品部')])
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure') {
        Object.assign(meta(f.rows[0]), { sectionId: 'external', sectionName: '外部调整' })
        f.rows[0].ui_meta_revisions = { [namespace]: 3 }
        return { applied: { ui_meta: false, ui_meta_conflicts: { [namespace]: 3 } } }
      }
      return f.native(method, params)
    })
    const result = await f.service.moveBot('designer', { id: 'product', name: '产品部' })
    expect(result).toMatchObject({ complete: false, successProfileIds: [], failures: [{ profile: 'designer', kind: 'conflict' }] })
    expect(f.writes()).toHaveLength(1)
    expect(result.snapshot?.profiles[0].sectionId).toBe('external')
  })

  it('revalidates the destination after an unrelated source CAS conflict', async () => {
    const f = fixture([row('source'), row('last-member', 'target', '目标组')])
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure') {
        Object.assign(meta(f.rows[1]), { sectionId: null, sectionName: null })
        return { applied: { ui_meta: false, ui_meta_conflicts: { [namespace]: 3 } } }
      }
      return f.native(method, params)
    })
    const result = await f.service.moveBot('source', { id: 'target', name: '目标组' })
    expect(result.failures).toMatchObject([{ profile: 'source', kind: 'conflict', message: expect.stringContaining('目标分组') }])
    expect(f.writes()).toHaveLength(1)
    expect(meta(f.rows[0]).sectionId).toBe('design')
  })

  it('bounds repeated CAS conflicts without treating them as a successful move', async () => {
    const f = fixture([row('designer')])
    f.request.mockImplementation((method, params) => method === 'profiles.configure'
      ? Promise.resolve({ applied: { ui_meta: false, ui_meta_conflicts: { [namespace]: 3 } } }) : f.native(method, params))
    expect(await f.service.moveBot('designer', null)).toMatchObject({ complete: false, failures: [{ kind: 'conflict' }] })
    expect(f.writes()).toHaveLength(3)
    expect(meta(f.rows[0]).sectionId).toBe('design')
  })

  it.each([undefined, { [namespace]: null }, { [namespace]: -1 }])('does not write when the native revision is unusable: %j', async revision => {
    const profile = row('designer'); profile.ui_meta_revisions = revision
    const f = fixture([profile])
    expect(await f.service.moveBot('designer', null)).toMatchObject({ complete: false, failures: [{ kind: 'unsupported' }] })
    expect(f.writes()).toHaveLength(0)
  })

  it('accepts an empty revision map as native revision zero', async () => {
    const profile = row('designer'); profile.ui_meta_revisions = {}
    const f = fixture([profile])
    expect((await f.service.moveBot('designer', null)).complete).toBe(true)
    expect(f.writes()[0][1].ui_meta_expected_revisions).toEqual({ [namespace]: 0 })
  })

  it('does not rewrite a verified existing destination even on a legacy gateway without CAS', async () => {
    const profile = row('designer'); delete profile.ui_meta_revisions
    const f = fixture([profile])
    expect(await f.service.moveBot('designer', { id: 'design', name: '设计部' })).toMatchObject({ complete: true, successProfileIds: ['designer'] })
    expect(f.writes()).toHaveLength(0)
  })

  it('preserves malformed namespace content by rejecting the write', async () => {
    const profile = row('designer'); profile.ui_meta = { [namespace]: 'unexpected native content' }
    const f = fixture([profile])
    expect(await f.service.moveBot('designer', null)).toMatchObject({ complete: false, failures: [{ kind: 'invalid' }] })
    expect(f.writes()).toHaveLength(0)
    expect(f.rows[0].ui_meta).toEqual(profile.ui_meta)
  })

  it('requires a real member, validates names before writes, and creates once per selected profile', async () => {
    const f = fixture([row('a', null, null), row('b')])
    await expect(f.service.create('部门', [])).rejects.toThrow('至少选择一个 BOT')
    await expect(f.service.create('  ', ['a'])).rejects.toThrow('分组名称')
    await expect(f.service.create('部门', ['missing'])).rejects.toThrow('所选 BOT 已变化')
    expect(f.writes()).toHaveLength(0)
    const result = await f.service.create(' 新部门 ', ['a', 'a', 'b'])
    expect(result).toMatchObject({ complete: true, successProfileIds: ['a', 'b'], target: { name: '新部门' } })
    expect(result.target?.id).toMatch(/^sec-/)
    expect(f.writes()).toHaveLength(2)
    expect(result.snapshot?.departments).toEqual([{ ...result.target, memberProfileIds: ['a', 'b'], namesConflict: false, observedNames: ['新部门'] }])
  })

  it('reports a lost rename receipt as partial even if the fresh native roster already shows the change', async () => {
    const f = fixture([row('a'), row('b')])
    f.request.mockImplementation(async (method, params) => {
      const result = await f.native(method, params)
      if (method === 'profiles.configure' && params.profile === 'b') throw new Error('socket closed after write')
      return result
    })
    const result = await f.service.rename('design', '新名字')
    expect(result).toMatchObject({ complete: false, successProfileIds: ['a'], failures: [{ profile: 'b', kind: 'unknown' }] })
    expect(f.writes()).toHaveLength(2)
    expect(result.snapshot?.departments[0]).toMatchObject({ name: '新名字', memberProfileIds: ['a', 'b'] })
  })

  it('requires the user to reselect a BOT whose original group changed before creating a group', async () => {
    const f = fixture([row('a', null, null), row('b')])
    const original = (await f.service.snapshot()).profiles
    Object.assign(meta(f.rows[0]), { sectionId: 'other', sectionName: '别组' })
    const blocked = await f.service.create('新组', ['a', 'b'], undefined, original)
    expect(blocked).toMatchObject({ complete: false, target: null, successProfileIds: [], failures: [{ profile: 'a', kind: 'conflict' }] })
    expect(f.writes()).toHaveLength(0)
    const reviewed = await f.service.create('新组', ['a', 'b'], undefined, blocked.snapshot!.profiles)
    expect(reviewed.complete).toBe(true)
    expect(f.writes()).toHaveLength(2)
  })

  it.each(['rename', 'remove'] as const)('blocks a pending %s if the group gained a member or changed a name', async action => {
    const f = fixture([row('a'), row('unseen', null, null)])
    const original = (await f.service.snapshot()).profiles.filter(profile => profile.sectionId === 'design')
    meta(f.rows[0]).sectionName = '另一端的新名称'
    Object.assign(meta(f.rows[1]), { sectionId: 'design', sectionName: '另一端的新名称' })
    const apply = (members: typeof original) => action === 'remove'
      ? f.service.remove('design', undefined, members)
      : f.service.rename('design', '新组名', undefined, members)
    const blocked = await apply(original)
    expect(blocked).toMatchObject({ complete: false, successProfileIds: [], failures: [{ profile: 'a', kind: 'conflict' }, { profile: 'unseen', kind: 'conflict' }] })
    expect(f.writes()).toHaveLength(0)
    expect((await apply(blocked.snapshot!.profiles)).complete).toBe(true)
    expect(f.writes()).toHaveLength(2)
  })

  it('repairs members missing a section name while preserving an existing name and stable group ID', async () => {
    const f = fixture([row('a'), row('b', 'design', null)])
    const { departments, profiles } = await f.service.snapshot()
    expect(departments[0]).toMatchObject({ id: 'design', name: '设计部', namesConflict: true })
    const result = await f.service.rename('design', departments[0].name, undefined, profiles)
    expect(result.complete).toBe(true)
    expect(result.snapshot?.departments[0]).toMatchObject({ name: '设计部', namesConflict: false, memberProfileIds: ['a', 'b'] })
    expect(f.writes().map(([, params]) => params.profile)).toEqual(['b'])
  })

  it('removes only original members and leaves an externally moved member untouched', async () => {
    const f = fixture([row('a'), row('b'), row('outside', 'other', '其他部门')])
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.list' && params.profile === 'b') Object.assign(meta(f.rows[1]), { sectionId: 'external', sectionName: '外部部门' })
      return f.native(method, params)
    })
    const result = await f.service.remove('design')
    expect(result).toMatchObject({ target: null, complete: false, successProfileIds: ['a'], failures: [{ profile: 'b', kind: 'conflict' }] })
    expect(f.writes().map(([, params]) => params.profile)).toEqual(['a'])
    expect(f.rows).toHaveLength(3)
    expect(meta(f.rows[0])).toMatchObject({ sectionId: null, sectionName: null, title: 'title-a' })
    expect(meta(f.rows[1]).sectionId).toBe('external')
    expect(meta(f.rows[2]).sectionId).toBe('other')
  })

  it.each([{ reply: {}, kind: 'unknown' }, { reply: { applied: { ui_meta: false } }, kind: 'unavailable' }])('does not invent a successful native receipt: $kind', async ({ reply, kind }) => {
    const f = fixture([row('a')])
    f.request.mockImplementation((method, params) => method === 'profiles.configure' ? Promise.resolve(reply) : f.native(method, params))
    expect(await f.service.moveBot('a', null)).toMatchObject({ complete: false, successProfileIds: [], failures: [{ profile: 'a', kind }] })
    expect(f.writes()).toHaveLength(1)
  })

  it('stops before the next profile when cancelled during an already submitted native write', async () => {
    const f = fixture([row('a'), row('b')]), pending = deferred<unknown>(), controller = new AbortController()
    f.request.mockImplementation((method, params) => method === 'profiles.configure' ? pending.promise : f.native(method, params))
    const operation = f.service.rename('design', '新名字', controller.signal)
    const rejection = expect(operation).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(f.writes()).toHaveLength(1))
    controller.abort()
    pending.resolve({ applied: { ui_meta: true } })
    await rejection
    expect(f.writes().map(([, params]) => params.profile)).toEqual(['a'])
  })

  it('keeps an acknowledged mutation separate from a failed final refresh', async () => {
    const f = fixture([row('a')])
    f.request.mockImplementation((method, params) => method === 'profiles.list' && !params.profile
      ? Promise.reject(new Error('refresh unavailable')) : f.native(method, params))
    const result = await f.service.moveBot('a', null)
    expect(result).toMatchObject({ complete: true, successProfileIds: ['a'], failures: [], refreshError: expect.stringContaining('最新列表未能读取') })
    expect(result.snapshot).toBeUndefined()
    expect(f.writes()).toHaveLength(1)
  })

  it('serializes same-profile writes so a second local move reads the first committed revision', async () => {
    const f = fixture([row('a'), row('first-member', 'first', '第一组'), row('second-member', 'second', '第二组')]), pending = deferred<unknown>()
    let first = true
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure' && first) { first = false; await pending.promise }
      return f.native(method, params)
    })
    const one = f.service.moveBot('a', { id: 'first', name: '第一组' })
    const two = f.service.moveBot('a', { id: 'second', name: '第二组' })
    await vi.waitFor(() => expect(f.writes()).toHaveLength(1))
    pending.resolve(undefined)
    const results = await Promise.all([one, two])
    expect(results.every(result => result.complete)).toBe(true)
    expect(f.writes()[1][1].ui_meta_expected_revisions).toEqual({ [namespace]: 3 })
    expect(meta(f.rows[0]).sectionId).toBe('second')
  })
})

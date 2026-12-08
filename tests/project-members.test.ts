// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { LEGACY_PROJECT_MEMBERS_KEY, ProjectMemberStore } from '../src/services/state/project-members'

const member = { id: 'default:project:designer', profileId: 'designer', addedAt: '2026-11-16T00:00:00Z' }

/** A profile roster with Hermes's per-key `ui_meta` compare-and-swap. */
function hermes() {
  const rows: Record<string, { ui_meta: Record<string, any>; revision: number }> = { default: { ui_meta: { 'hermes-bots': { title: 'x' } }, revision: 0 }, other: { ui_meta: {}, revision: 0 } }
  const fake = {
    rows,
    beforeWrite: undefined as (() => void) | undefined,
    refuse: false,
    request: async (method: string, params: any) => {
      const row = rows[params.profile]
      if (method === 'profiles.list') return { profiles: row ? [structuredClone({ name: params.profile, ui_meta: row.ui_meta, ui_meta_revisions: { 'daydayos': row.revision } })] : [] }
      fake.beforeWrite?.(); fake.beforeWrite = undefined
      if (fake.refuse) return { applied: { ui_meta: false } }
      if (params.ui_meta_expected_revisions['daydayos'] !== row.revision) return { applied: { ui_meta: false, ui_meta_conflicts: { 'daydayos': {} } } }
      Object.assign(row.ui_meta, structuredClone(params.ui_meta)); row.revision += 1
      return { applied: { ui_meta: true } }
    },
  }
  return fake
}

beforeEach(() => localStorage.clear())

describe('project member extension', () => {
  it('stores members on the owner profile and keeps owners with equal project IDs separate', async () => {
    const native = hermes()
    await new ProjectMemberStore(native.request).upsert('default:project', member)
    const store = new ProjectMemberStore(native.request)
    expect(await store.load('default', ['project'])).toEqual({ 'default:project': [member] })
    expect(await store.load('other', ['project'])).toEqual({ 'other:project': [] })
    expect(native.rows.default.ui_meta['hermes-bots']).toEqual({ title: 'x' })
    expect(await store.remove('default:project', member.id)).toEqual([])
    expect(native.rows.default.ui_meta['daydayos'].projectMembers).toEqual({})
  })
  it('shares the daydayos namespace with BOT tags without erasing them', async () => {
    const native = hermes(); native.rows.default.ui_meta['daydayos'] = { tags: ['研究'] }
    await new ProjectMemberStore(native.request).upsert('default:project', member)
    expect(native.rows.default.ui_meta['daydayos'].tags).toEqual(['研究'])
  })
  it('keeps a concurrent write from another client', async () => {
    const native = hermes()
    native.beforeWrite = () => { native.rows.default.ui_meta['daydayos'] = { projectMembers: { project: [{ profileId: 'writer', addedAt: member.addedAt }] } }; native.rows.default.revision += 1 }
    const saved = await new ProjectMemberStore(native.request).upsert('default:project', member)
    expect(saved.map(item => item.profileId)).toEqual(['writer', 'designer'])
  })
  it('never reports a refused write as successful', async () => {
    const native = hermes(); native.refuse = true
    await expect(new ProjectMemberStore(native.request).upsert('default:project', member)).rejects.toThrow('未保存')
  })
  it('moves browser-stored members of known projects only after Hermes saved them', async () => {
    const native = hermes()
    const legacy = JSON.stringify({ 'default:project': [member, null], 'default:elsewhere': [member] })
    localStorage.setItem(LEGACY_PROJECT_MEMBERS_KEY, legacy)
    const store = new ProjectMemberStore(native.request)
    native.refuse = true
    await expect(store.load('default', ['project'])).rejects.toThrow()
    expect(localStorage.getItem(LEGACY_PROJECT_MEMBERS_KEY)).toBe(legacy)
    native.refuse = false
    expect(await store.load('default', ['project'])).toEqual({ 'default:project': [member] })
    expect(Object.keys(JSON.parse(localStorage.getItem(LEGACY_PROJECT_MEMBERS_KEY)!))).toEqual(['default:elsewhere'])
  })
})

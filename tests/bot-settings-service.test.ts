import { describe, expect, it, vi } from 'vitest'
import { botSettingsDraft, createBotSettingsAttempt, loadBotSettings } from '../src/features/bot-directory/settings-service'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

const NS = 'hermes-bots'
type Params = Record<string, unknown>
function fixture(profile = 'designer') {
  const row = { name: profile, display_name: '', description: '设计产品', model: 'small', provider: 'native',
    ui_meta: { [NS]: { title: '设计师', sectionId: 'design', sectionName: '设计部', avatar: { color: 'purple' } } },
    ui_meta_revisions: { [NS]: 4 } }
  const request = vi.fn(async (method: string, params: Params): Promise<unknown> => {
    if (method === 'profiles.list') return { profiles: structuredClone([row]) }
    if (method === 'model.options') return { model: row.model, provider: row.provider,
      providers: [{ slug: 'native', name: '原生服务', models: ['small', 'large'], authenticated: true }, { slug: 'other', name: '其他服务', models: ['large'], authenticated: true }] }
    if (method !== 'profiles.configure') throw new Error(`Unexpected: ${method}`)
    expect(params.profile).toBe(profile); expect(params.name).toBe(profile)
    const applied: Record<string, unknown> = {}
    if (params.model) { row.model = String(params.model); row.provider = String(params.provider); applied.model = true }
    if (params.ui_meta) {
      const expected = (params.ui_meta_expected_revisions as Record<string, number>)[NS]
      if (expected !== row.ui_meta_revisions[NS]) return { applied: { ui_meta: false, ui_meta_conflicts: { [NS]: row.ui_meta_revisions[NS] } } }
      row.ui_meta[NS] = structuredClone((params.ui_meta as typeof row.ui_meta)[NS]); row.ui_meta_revisions[NS]++; applied.ui_meta = true
    }
    if (Object.hasOwn(params, 'description')) { row.description = String(params.description); applied.description = true }
    return { ok: true, applied }
  })
  const native = request.getMockImplementation()!, rpc = request as NativeModelRequest
  const writes = () => request.mock.calls.filter(([method]) => method === 'profiles.configure')
  return { row, request, rpc, native, writes }
}

describe('BOT settings native save contract', () => {
  it('reads only the requested identity and exposes no raw namespace/config/credential payload', async () => {
    const f = fixture('default')
    const result = await loadBotSettings(f.rpc, 'default')
    expect(result).toMatchObject({ profile: 'default', displayName: '设计师', description: '设计产品', model: { model: 'small', provider: 'native' } })
    expect(Object.keys(result).sort()).toEqual(['catalog', 'description', 'displayName', 'model', 'modelPin', 'nativeTitle', 'profile'])
    expect(f.request).toHaveBeenCalledWith('profiles.list', { profile: 'default', include_sessions: false })
    expect(f.request).toHaveBeenCalledWith('model.options', { profile: 'default', explicit_only: true })
    expect(f.writes()).toHaveLength(0)
  })

  it('edits default display name without renaming its profile and preserves the entire native namespace', async () => {
    const f = fixture('default'), snapshot = await loadBotSettings(f.rpc, 'default')
    const result = await createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: ' 总经理 ' }).apply()
    expect(result.type).toBe('saved')
    expect(f.writes()).toEqual([['profiles.configure', { profile: 'default', name: 'default',
      ui_meta: { [NS]: { title: '总经理', sectionId: 'design', sectionName: '设计部', avatar: { color: 'purple' } } }, ui_meta_expected_revisions: { [NS]: 4 } }]])
    expect(f.request.mock.calls.some(([method]) => method === 'profiles.rename')).toBe(false)
  })

  it('rebases a namespace CAS conflict only when the title is unchanged and keeps concurrent department metadata', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    let conflict = true
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure' && conflict) {
        conflict = false; f.row.ui_meta[NS].sectionName = '新的设计部'; f.row.ui_meta_revisions[NS]++
        return { applied: { ui_meta: false, ui_meta_conflicts: { [NS]: 5 } } }
      }
      return f.native(method, params)
    })
    await createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '新名称' }).apply()
    expect(f.writes()).toHaveLength(2)
    expect(f.row.ui_meta[NS]).toMatchObject({ title: '新名称', sectionName: '新的设计部' })
    expect(f.writes()[1][1].ui_meta_expected_revisions).toEqual({ [NS]: 5 })
  })

  it('stops after an external title edit rather than rebase-overwriting it', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure') {
        f.row.ui_meta[NS].title = '他人改名'; f.row.ui_meta_revisions[NS]++
        return { applied: { ui_meta: false, ui_meta_conflicts: { [NS]: 5 } } }
      }
      return f.native(method, params)
    })
    await expect(createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '我的改名' }).apply()).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.writes()).toHaveLength(1); expect(f.row.ui_meta[NS].title).toBe('他人改名')
  })

  it.each(['description', 'model'] as const)('detects an external %s edit before any save field is written', async field => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    const draft = { ...botSettingsDraft(snapshot), displayName: '新名称', description: '新简介', model: { model: 'large', provider: 'native' } }
    if (field === 'description') f.row.description = '外部简介'
    else f.row.model = 'external'
    await expect(createBotSettingsAttempt(f.rpc, snapshot, draft).apply()).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.writes()).toHaveLength(0)
  })

  it('saves a cleared description with a narrow native patch and leaves all other fields out of the request', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    await createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), description: '  ' }).apply()
    expect(f.writes()).toEqual([['profiles.configure', { profile: 'designer', name: 'designer', description: '' }]])
    expect(f.row.ui_meta[NS].sectionId).toBe('design'); expect(f.row.model).toBe('small')
  })

  it('does not silently normalize an untouched description while saving a display name', async () => {
    const f = fixture(); f.row.description = '  外部保留的原始说明  '
    const snapshot = await loadBotSettings(f.rpc, 'designer')
    await createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '新名称' }).apply()
    expect(f.writes()).toHaveLength(1)
    expect(f.writes()[0][1]).not.toHaveProperty('description')
    expect(f.row.description).toBe('  外部保留的原始说明  ')
  })

  it('keeps the exact provider/model pair and asks for native confirmation before any other field write', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => method === 'profiles.configure' && params.model && !params.confirm_expensive_model
      ? { ok: true, applied: {}, confirm_required: true, confirm_message: '此模型费用较高。' } : f.native(method, params))
    const intent = createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '新名称', description: '新简介', model: { model: 'large', provider: 'other' } })
    expect(await intent.apply()).toEqual({ type: 'confirmation', message: '此模型费用较高。' })
    expect(f.writes()).toEqual([['profiles.configure', { profile: 'designer', name: 'designer', model: 'large', provider: 'other' }]])
    expect(f.row).toMatchObject({ description: '设计产品', model: 'small' }); expect(f.row.ui_meta[NS].title).toBe('设计师')
    expect((await intent.apply(true)).type).toBe('saved')
    expect(f.writes()[1][1]).toEqual({ profile: 'designer', name: 'designer', model: 'large', provider: 'other', confirm_expensive_model: true })
    expect(f.row).toMatchObject({ model: 'large', provider: 'other', description: '新简介' })
    const count = f.writes().length; await intent.apply(true); expect(f.writes()).toHaveLength(count)
  })

  it('rechecks external edits between model warning and explicit confirmation', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => method === 'profiles.configure' ? { applied: {}, confirm_required: true, confirm_message: '确认' } : f.native(method, params))
    const intent = createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), model: { model: 'large', provider: 'native' } })
    await intent.apply(); f.row.model = 'external'
    await expect(intent.apply(true)).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.writes()).toHaveLength(1)
  })

  it('rejects an unavailable or invented model rather than pass it through to configure', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    await expect(createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), model: { model: 'fake', provider: 'native' } }).apply()).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.writes()).toHaveLength(0)
  })

  it('locks a lost save receipt, hides raw error text, and never repeats that mutation', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => { if (method === 'profiles.configure') throw new Error('secret=do-not-display'); return f.native(method, params) })
    const intent = createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), description: '新简介' })
    await expect(intent.apply()).rejects.toMatchObject({ requiresRefresh: true, uncertain: true, message: expect.not.stringContaining('secret') })
    await expect(intent.apply()).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.writes()).toHaveLength(1)
  })

  it('reports partial success without rollback or an automatic resubmit of completed fields', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => method === 'profiles.configure' && Object.hasOwn(params, 'description')
      ? { ok: false, applied: { description: false } } : f.native(method, params))
    const intent = createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '新名称', description: '新简介' })
    await expect(intent.apply()).rejects.toMatchObject({ requiresRefresh: true, message: expect.stringContaining('部分资料') })
    expect(f.row.ui_meta[NS].title).toBe('新名称'); expect(f.row.description).toBe('设计产品')
    await expect(intent.apply()).rejects.toMatchObject({ requiresRefresh: true }); expect(f.writes()).toHaveLength(2)
  })

  it('allows an explicit retry after a definite rejection with no preceding successful field', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    let fail = true
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure' && fail) { fail = false; return { applied: { description: false } } }
      return f.native(method, params)
    })
    const intent = createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), description: '新简介' })
    await expect(intent.apply()).rejects.toMatchObject({ requiresRefresh: false })
    expect((await intent.apply()).type).toBe('saved'); expect(f.writes()).toHaveLength(2)
  })

  it('requires re-reading if a native success receipt does not match the actual saved field', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => method === 'profiles.configure' ? { applied: { description: true } } : f.native(method, params))
    await expect(createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), description: '新简介' }).apply()).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.row.description).toBe('设计产品')
  })

  it('fails closed on a missing exact profile, malformed namespace, or unavailable native CAS revision', async () => {
    const f = fixture()
    await expect(loadBotSettings(f.rpc, 'other')).rejects.toMatchObject({ requiresRefresh: true })
    const snapshot = await loadBotSettings(f.rpc, 'designer')
    f.request.mockImplementation(async (method, params) => method === 'profiles.list'
      ? { profiles: [{ ...structuredClone(f.row), ui_meta_revisions: undefined }] } : f.native(method, params))
    await expect(createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '新名称', model: { model: 'large', provider: 'native' } }).apply()).rejects.toMatchObject({ requiresRefresh: true })
    expect(f.writes()).toHaveLength(0)
    f.request.mockImplementation(async (method, params) => method === 'profiles.list' ? { profiles: [{ ...f.row, ui_meta: [] }] } : f.native(method, params))
    await expect(loadBotSettings(f.rpc, 'designer')).rejects.toMatchObject({ requiresRefresh: true })
  })

  it('cancels subsequent writes after navigation while an acknowledged first mutation is settling', async () => {
    const f = fixture(), snapshot = await loadBotSettings(f.rpc, 'designer'), controller = new AbortController()
    f.request.mockImplementation(async (method, params) => {
      const result = await f.native(method, params)
      if (method === 'profiles.configure') controller.abort()
      return result
    })
    const intent = createBotSettingsAttempt(f.rpc, snapshot, { ...botSettingsDraft(snapshot), displayName: '新名称', description: '不应写入' })
    await expect(intent.apply(false, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(f.row.description).toBe('设计产品'); expect(f.writes()).toHaveLength(1)
    await expect(intent.apply()).rejects.toMatchObject({ requiresRefresh: true })
  })
})

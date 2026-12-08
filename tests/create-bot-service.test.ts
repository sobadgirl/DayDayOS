import { describe, expect, it, vi } from 'vitest'
import { createBotAttempt, validateBotName } from '../src/features/bot-directory/create-bot-service'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

const selection = { provider: 'openai-codex', model: 'gpt-fixture' }
const draft = { name: 'assistant-work', displayName: '工作助理', description: '帮助整理工作', model: selection }
const catalog = { provider: selection.provider, model: selection.model, providers: [{ slug: selection.provider, name: 'Codex', authenticated: true, models: [selection.model] }] }
function fixture() {
  const rows: Record<string, unknown>[] = [{ name: 'default' }]
  const request = vi.fn(async (method: string, params: Record<string, unknown>): Promise<unknown> => {
    if (method === 'model.options') return catalog
    if (method === 'profiles.list') return { profiles: structuredClone(rows) }
    if (method === 'profiles.create') {
      rows.push({ name: params.name, ui_meta: { 'hermes-bots': { avatar: 'existing' }, other: { preserved: true } }, ui_meta_revisions: { 'hermes-bots': 2 } })
      return { ok: true, name: params.name, path: '/native/profiles/assistant-work', soul_written: true, model_set: true, mirrored: { auth: 'shared' } }
    }
    if (method === 'profiles.configure') {
      const target = rows.find(row => row.name === params.name)!
      target.ui_meta = { ...(target.ui_meta as object), ...(params.ui_meta as object) }
      return { applied: { ui_meta: true } }
    }
    throw new Error(`Unexpected ${method}`)
  })
  const native = request.getMockImplementation()!
  const attempt = createBotAttempt(request as NativeModelRequest, draft)
  const writes = () => request.mock.calls.filter(([method]) => method === 'profiles.create' || method === 'profiles.configure')
  return { request, native, rows, attempt, writes }
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

describe('native BOT creation', () => {
  it('matches native profile ID rules and canonicalizes uppercase before using the returned identity', () => {
    expect(validateBotName(' Work-Bot ')).toBe('work-bot')
    for (const name of ['../x', '部门', '_bad', 'a'.repeat(65), 'default', 'root', 'sudo', 'test', 'tmp', 'hermes']) expect(() => validateBotName(name)).toThrow()
  })
  it('creates only on explicit run, uses default native cloning, and preserves metadata through exact-profile CAS', async () => {
    const f = fixture()
    expect(f.writes()).toHaveLength(0)
    expect(await f.attempt.run()).toEqual({ profileId: draft.name })
    expect(f.request).toHaveBeenCalledWith('profiles.create', {
      profile: 'default', name: draft.name, description: draft.description,
      clone_from: 'default', clone_all: false, clone_channels: false, share_auth: true, mirror_credentials: true,
      model: selection.model, provider: selection.provider, soul: '# 工作助理\n\n帮助整理工作\n',
    })
    expect(f.request).toHaveBeenCalledWith('profiles.configure', {
      profile: draft.name, name: draft.name, ui_meta: { 'hermes-bots': { avatar: 'existing', title: draft.displayName } },
      ui_meta_expected_revisions: { 'hermes-bots': 2 },
    })
    expect(f.request).toHaveBeenCalledWith('model.options', { profile: draft.name, explicit_only: true })
    await f.attempt.run()
    expect(f.request.mock.calls.filter(([method]) => method === 'profiles.create')).toHaveLength(1)
  })
  it('refuses an existing name before writing and never treats that profile as this creation', async () => {
    const f = fixture(); f.rows.push({ name: draft.name })
    await expect(f.attempt.run()).rejects.toThrow('已存在')
    expect(f.writes()).toHaveLength(0)
  })
  it('revalidates model availability at submit time without attempting a backend creation', async () => {
    const f = fixture()
    f.request.mockImplementation((method, params) => method === 'model.options' ? Promise.resolve({ ...catalog, providers: [{ ...catalog.providers[0], authenticated: false }] }) : f.native(method, params))
    await expect(f.attempt.run()).rejects.toThrow('所选模型当前不可用')
    expect(f.writes()).toHaveLength(0)
  })
  it('does not repeat an unknown create and reconciles by reading without configuring a coincidentally present name', async () => {
    const f = fixture()
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.create') { await f.native(method, params); throw new Error('secret API failure payload') }
      return f.native(method, params)
    })
    await expect(f.attempt.run()).rejects.toMatchObject({ uncertain: true, message: expect.not.stringContaining('secret') })
    await expect(f.attempt.run()).rejects.toMatchObject({ uncertain: true })
    expect(await f.attempt.verify()).toEqual({ found: true, profileId: draft.name })
    expect(f.writes().map(([method]) => method)).toEqual(['profiles.create'])
  })
  it('treats wrong create receipt identity as unknown and never writes display metadata to it', async () => {
    const f = fixture()
    f.request.mockImplementation((method, params) => method === 'profiles.create' ? Promise.resolve({ ok: true, name: 'another-profile' }) : f.native(method, params))
    await expect(f.attempt.run()).rejects.toMatchObject({ uncertain: true })
    expect(f.writes()).toHaveLength(1)
  })
  it('retains acknowledged creation when title save fails and never retries the unknown metadata write', async () => {
    const f = fixture()
    f.request.mockImplementation((method, params) => method === 'profiles.configure' ? Promise.reject(new Error('private failure')) : f.native(method, params))
    expect(await f.attempt.run()).toMatchObject({ profileId: draft.name, warning: expect.stringContaining('显示名保存回执未确认') })
    await f.attempt.run()
    expect(f.writes()).toHaveLength(2)
  })
  it('re-bases harmless metadata conflicts but does not override a concurrent title change', async () => {
    const f = fixture()
    f.request.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure') {
        const row = f.rows.find(row => row.name === draft.name)!
        row.ui_meta = { 'hermes-bots': { title: '外部已改名', avatar: 'new-avatar' } }; row.ui_meta_revisions = { 'hermes-bots': 3 }
        return { applied: { ui_meta: false, ui_meta_conflicts: { 'hermes-bots': { actual: 3 } } } }
      }
      return f.native(method, params)
    })
    expect(await f.attempt.run()).toMatchObject({ warning: expect.stringContaining('未覆盖该修改') })
    expect(f.writes()).toHaveLength(2)
  })
  it('reports partial native model or SOUL saving instead of declaring the BOT ready', async () => {
    const f = fixture()
    f.request.mockImplementation(async (method, params) => {
      const reply = await f.native(method, params)
      return method === 'profiles.create' ? { ...(reply as object), model_set: false, soul_written: false } : reply
    })
    const result = await f.attempt.run()
    expect(result.warning).toContain('默认模型尚未确认')
    expect(result.warning).toContain('角色说明尚未确认')
  })
  it('blocks all later metadata writes after identity cancellation during create', async () => {
    const f = fixture(), flight = deferred<unknown>(), controller = new AbortController()
    f.request.mockImplementation((method, params) => method === 'profiles.create' ? flight.promise : f.native(method, params))
    const run = f.attempt.run(controller.signal)
    const rejected = expect(run).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(f.writes()).toHaveLength(1))
    controller.abort(); flight.resolve({ ok: true, name: draft.name, model_set: true, soul_written: true })
    await rejected
    expect(f.writes()).toHaveLength(1)
  })
  it('does not double submit while the first create is pending', async () => {
    const f = fixture(), flight = deferred<unknown>()
    f.request.mockImplementation((method, params) => method === 'profiles.create' ? flight.promise : f.native(method, params))
    const run = f.attempt.run()
    await vi.waitFor(() => expect(f.writes()).toHaveLength(1))
    await expect(f.attempt.run()).rejects.toThrow('正在创建')
    flight.resolve({ ok: true, name: draft.name, model_set: true, soul_written: true })
    await run
    expect(f.writes()).toHaveLength(1)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'
import { createProviderSetup, ProviderSetupError } from '../src/features/setup/provider'

type Data = Record<string, unknown>
const origin = 'http://127.0.0.1:9120'
const account = (id: string, flow = 'device_code', logged_in = false) =>
  ({ id, name: id, flow, status: { logged_in, token_preview: 'never-display', email: 'private@example.org' } })
const apiKey = (provider: string, is_set = false) =>
  ({ provider, category: 'provider', provider_primary: true, is_password: true, is_set, redacted_value: 'never-display' })
const model = (slug: string, authenticated = false, extra: Data = {}) =>
  ({ slug, authenticated, models: authenticated ? ['expensive', 'fast', 'disabled'] : [], unavailable_models: ['disabled'], ...extra })

function harness() {
  let current = true
  let pin = { provider: '', model: '' }
  let active: Data = { ok: false, error: 'never-display' }
  let models: Data[] = [model('openai-codex'), model('gemini', false, { auth_type: 'api_key', key_env: 'GEMINI_API_KEY' })]
  let cards = [account('openai-codex')]
  let env: Data = { GEMINI_API_KEY: apiKey('gemini') }
  let probe: Data = { ok: true, reachable: true }
  let recommend = 'fast'
  let customUrl: unknown
  let start: Data = { session_id: 'test-session', flow: 'device_code', verification_url: 'https://auth.openai.com/codex/device',
    user_code: 'ABCD-1234', poll_interval: 1, expires_in: 300 }
  let poll: Data = { status: 'approved', session_id: 'test-session' }
  let save: (params: Data) => unknown = params => {
    pin = { provider: String(params.provider), model: String(params.model) }
    active = { ok: true, ...pin }
    return { ok: true, applied: { model: true } }
  }
  const events: Array<{ method: string; path: string; body?: Data }> = []
  const request = vi.fn(async (method: string, params: Data) => {
    expect(params.profile).toBe('default')
    switch (method) {
      case 'profiles.list': return { profiles: [{ name: 'other' }, { name: 'default', ...pin }] }
      case 'model.options': return { providers: models }
      case 'setup.runtime_check': return active
      case 'profiles.configure': return save(params)
      default: throw new Error('Unexpected gateway call ' + method)
    }
  })
  const response = vi.fn(async (method: string, path: string, body?: Data): Promise<unknown> => {
    if (path === '/api/env') {
      if (method === 'PUT') {
        const key = String(body?.key)
        env[key] = { ...env[key] as Data, is_set: true }
        return { ok: true, key }
      }
      return env
    }
    if (path === '/api/providers/oauth') return { providers: cards }
    if (path.endsWith('/start')) return start
    if (path.includes('/poll/')) return poll
    if (path.includes('/sessions/')) return { ok: true }
    if (path === '/api/providers/validate') return probe
    if (path === '/api/model/set') {
      save(body!)
      customUrl = body?.base_url
      return { ok: true, ...pin, scope: 'main', base_url: body?.base_url }
    }
    if (path === '/api/providers/custom-endpoints') return { current: { ...pin, base_url: customUrl } }
    if (path === '/api/model/recommended-default') return { provider: events.at(-1)?.path.split('provider=')[1].split('&')[0], model: recommend }
    throw new Error('Unexpected HTTP request')
  })
  const network = vi.fn(async (raw: string, init: RequestInit) => {
    const url = new URL(raw, 'http://127.0.0.1:8090')
    expect(url.origin).toBe('http://127.0.0.1:8090')
    expect(url.searchParams.get('profile')).toBe('default')
    expect(init).toMatchObject({ credentials: 'include', mode: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'x-daydayos-target': origin } })
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    const method = init.method ?? 'GET'
    events.push({ method, path: raw, body })
    const result = await response(method, url.pathname, body)
    return result instanceof Response ? result : Response.json(result)
  })
  vi.stubGlobal('fetch', network)
  const setup = createProviderSetup({ request: request as NativeModelRequest, origin, isCurrent: () => current })
  const choose = async (id = 'oauth:openai-codex') => {
    await setup.list()
    return setup.select(id)
  }
  return { setup, events, request, response, network, choose,
    current: (v: boolean) => { current = v }, pin: (provider: string, model: string) => { pin = { provider, model } },
    active: (v: Data) => { active = v }, cards: (v: typeof cards) => { cards = v }, models: (v: Data[]) => { models = v },
    env: (v: Data) => { env = v }, probe: (v: Data) => { probe = v }, recommend: (v: string) => { recommend = v },
    start: (v: Data) => { start = v }, poll: (v: Data) => { poll = v }, save: (v: typeof save) => { save = v } }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('default BOT service setup', () => {
  it('skips a matching configured runtime, never a fallback, a guest or an incomplete reply', async () => {
    const h = harness()
    h.pin('gemini', 'fast')
    h.models([model('gemini', true)])
    h.active({ ok: true, provider: 'gemini', model: 'fast' })
    expect(await h.setup.inspect()).toEqual({
      kind: 'existing',
      services: [{ provider: 'gemini', label: 'Gemini', current: true, model: 'fast', needsLogin: false }],
    })
    expect(await h.setup.useExisting('gemini')).toMatchObject({ kind: 'ready', provider: 'gemini', model: 'fast', label: 'Gemini' })
    h.models([model('gemini', false)])
    expect(await h.setup.inspect()).toEqual({
      kind: 'existing',
      services: [{ provider: 'gemini', label: 'Gemini', current: true, model: 'fast', needsLogin: true }],
    })
    expect(await h.setup.useExisting('gemini')).toMatchObject({ kind: 'choose', reconnect: 'gemini', canReturn: true })
    h.models([model('gemini', true)])
    for (const active of [{ provider: 'gemini', model: 'wrong' }, { provider: 'other', model: 'fast' }, { provider: 'gemini' }]) {
      h.active({ ok: true, ...active })
      expect(await h.setup.inspect()).toMatchObject({ kind: 'existing' })
      await expect(h.setup.useExisting('gemini')).rejects.toMatchObject({ action: 'choose' })
    }
    h.active({ ok: true, provider: 'nous', model: 'welcome', free_tier_route: true })
    expect(await h.setup.inspect()).toMatchObject({ kind: 'existing' })
    await expect(h.setup.useExisting('gemini')).rejects.toMatchObject({ action: 'choose' })
    h.pin('', '')
    h.active({ ok: true, provider: 'gemini', model: 'fast' })
    expect(await h.setup.inspect()).toEqual({
      kind: 'existing',
      services: [{ provider: 'gemini', label: 'Gemini', current: false, needsLogin: false }],
    })
    h.pin('nous', 'nous/welcome')
    h.models([model('nous', true, { models: ['nous/welcome'] })])
    expect(await h.setup.inspect()).toEqual({ kind: 'choose' })
    h.pin('', '')
    h.models([])
    expect(await h.setup.inspect()).toEqual({ kind: 'choose' })
    expect(h.network).not.toHaveBeenCalled()
    expect(h.request.mock.calls.every(([method]) => ['profiles.list', 'setup.runtime_check', 'model.options'].includes(method))).toBe(true)
  })

  it('lists every method, common services first, without account details or general environment entries', async () => {
    const h = harness()
    h.cards([account('external', 'external'), account('minimax-oauth'), account('openai-codex'), account('other', 'pkce')])
    h.models([model('cloud', false, { auth_type: 'aws_sdk' }), model('new-provider', false, { auth_type: 'api_key', key_env: 'NEW_PROVIDER_API_KEY' })])
    h.env({ GEMINI_API_KEY: apiKey('gemini'), OTHER_KEY: { ...apiKey('never-display'), custom: true },
      SHARED_KEY: { ...apiKey('abc'), provider_profiles: [{ provider: 'abc', primary: true }, { provider: 'def', primary: true }] },
      BAD_KEY: { ...apiKey('never-display'), category: 'tool' } })
    const list = await h.setup.list()
    expect(list.slice(0, 3).map(c => c.label)).toEqual(['ChatGPT / Codex', 'MiniMax', 'Gemini'])
    expect(list.map(c => c.id)).toEqual(['oauth:openai-codex', 'oauth:minimax-oauth', 'apiKey:gemini', 'oauth:external',
      'oauth:other', 'apiKey:abc', 'apiKey:def', 'apiKey:new-provider', 'model:cloud', 'custom'])
    expect(list.filter(c => c.shared).map(c => c.provider)).toEqual(['abc', 'def'])
    expect(JSON.stringify(list)).not.toMatch(/never-display|private@example|API_KEY/)
    await expect(h.setup.select('oauth:external')).rejects.toMatchObject({ action: 'choose' })
    await expect(h.setup.select('apiKey:never-display')).rejects.toBeInstanceOf(ProviderSetupError)
    expect(h.events.every(e => e.method === 'GET')).toBe(true)
  })

  it('does not collect a Gemini key when the provider plugin is unavailable', async () => {
    const h = harness()
    h.models([])
    h.cards([])
    h.env({ GEMINI_API_KEY: apiKey('gemini') })
    const list = await h.setup.list()
    expect(list.slice(0, 3).map(row => [row.provider, row.method])).toEqual([
      ['openai-codex', 'unsupported'], ['minimax-oauth', 'unsupported'], ['gemini', 'unsupported'],
    ])
    expect(list).toContainEqual(expect.objectContaining({ provider: 'gemini', method: 'unsupported' }))
    expect(list).toContainEqual(expect.objectContaining({ method: 'custom' }))
  })

  it('uses the catalog primary Google key for storage and the supported Gemini alias for validation', async () => {
    const h = harness()
    h.env({ GOOGLE_API_KEY: apiKey('gemini'), GEMINI_API_KEY: { ...apiKey('gemini'), provider_primary: false } })
    h.models([model('gemini', false, { auth_type: 'api_key', key_env: 'GOOGLE_API_KEY' })])
    await h.choose('apiKey:gemini')
    h.models([model('gemini', true)])
    expect(await h.setup.start('private-test-field')).toMatchObject({ kind: 'configure', keyVerified: true })
    expect(h.events.find(e => e.method === 'POST')?.body?.key).toBe('GEMINI_API_KEY')
    expect(h.events.find(e => e.method === 'PUT')?.body?.key).toBe('GOOGLE_API_KEY')
  })

  it('uses the approved account, the matching recommendation and explicit native confirmation', async () => {
    const h = harness()
    expect(await h.choose()).toMatchObject({ kind: 'connect', method: 'oauth' })
    expect(await h.setup.start()).toMatchObject({ kind: 'waiting', code: 'ABCD-1234', url: 'https://auth.openai.com/codex/device' })
    h.cards([account('openai-codex', 'device_code', true)])
    h.models([model('openai-codex', true)])
    expect(await h.setup.poll()).toMatchObject({ kind: 'configure', model: 'fast', models: ['expensive', 'fast'] })
    await expect(h.setup.finish(true)).rejects.toBeInstanceOf(ProviderSetupError)
    await expect(h.setup.finish(false, undefined, 'disabled')).rejects.toBeInstanceOf(ProviderSetupError)
    h.save(() => ({ ok: true, applied: {}, confirm_required: true, confirm_message: 'never-display' }))
    const confirmation = await h.setup.finish(false, undefined, 'expensive')
    expect(confirmation).toMatchObject({ kind: 'confirm', model: 'expensive' })
    expect(JSON.stringify(confirmation)).not.toContain('never-display')
    await expect(h.setup.finish(true, undefined, 'fast')).rejects.toBeInstanceOf(ProviderSetupError)
    h.save(() => {
      h.pin('openai-codex', 'expensive')
      h.active({ ok: true, provider: 'openai-codex', model: 'expensive' })
      return { ok: true, applied: { model: true } }
    })
    expect(await h.setup.finish(true)).toMatchObject({ kind: 'ready', provider: 'openai-codex', model: 'expensive' })
    const confirm = { profile: 'default', name: 'default', provider: 'openai-codex', model: 'expensive' }
    expect(h.request.mock.calls.filter(([method]) => method === 'profiles.configure').map(([, p]) => p)).toEqual([confirm, { ...confirm, confirm_expensive_model: true }])
    expect(h.events.filter(e => e.method === 'POST').map(e => e.path)).toEqual(['/api/providers/oauth/openai-codex/start?profile=default'])
  })

  it('reuses the saved model after reauthorization without replacing the pin', async () => {
    const h = harness()
    h.pin('openai-codex', 'expensive')
    await h.choose()
    await h.setup.start()
    h.cards([account('openai-codex', 'device_code', true)])
    h.models([model('openai-codex', true)])
    h.active({ ok: true, provider: 'openai-codex', model: 'expensive' })
    expect(await h.setup.poll()).toMatchObject({ kind: 'ready', model: 'expensive' })
    expect(h.events.some(e => e.path.includes('recommend'))).toBe(false)
    expect(h.request.mock.calls.some(([method]) => method === 'profiles.configure')).toBe(false)
  })

  it('supports automatic PKCE callback and rejects approval without an authenticated account', async () => {
    const h = harness()
    h.cards([account('vendor', 'pkce')])
    h.start({ session_id: 'test-session', flow: 'pkce', auth_url: 'https://id.example.com/authorize', expires_in: 300 })
    await h.choose('oauth:vendor')
    expect(await h.setup.start()).toMatchObject({ kind: 'waiting', url: 'https://id.example.com/authorize' })
    await expect(h.setup.poll()).rejects.toBeInstanceOf(ProviderSetupError)
    expect(h.events.some(e => e.path.includes('/submit'))).toBe(false)
  })

  it('aborts pending polling, deletes only that session, and never authorizes a changed identity', async () => {
    const h = harness()
    await h.choose()
    await h.setup.start()
    h.response.mockImplementationOnce(() => new Promise(() => {}))
    const waiting = h.setup.poll()
    const cancelled = expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    await h.setup.cancel()
    await cancelled
    expect(h.events.filter(e => e.method === 'DELETE').map(e => e.path)).toEqual(['/api/providers/oauth/sessions/test-session?profile=default'])
    await h.choose()
    h.current(false)
    await expect(h.setup.start()).rejects.toMatchObject({ name: 'AbortError' })
    expect(h.events.filter(e => e.method === 'POST')).toHaveLength(1)
  })

  it('limits pending OAuth sessions to their expiry without busy polling', async () => {
    vi.useFakeTimers()
    const h = harness()
    h.start({ session_id: 'test-session', flow: 'device_code', verification_url: 'https://auth.openai.com/codex/device',
      user_code: 'ABC-123', expires_in: 2, poll_interval: 1 })
    await h.choose()
    await h.setup.start()
    h.poll({ session_id: 'test-session', status: 'pending' })
    const waiting = expect(h.setup.poll()).rejects.toThrow('过期')
    await vi.advanceTimersByTimeAsync(2100)
    await waiting
    expect(h.events.filter(e => e.path.includes('/poll/'))).toHaveLength(2)
    expect(h.events.at(-1)?.method).toBe('DELETE')
  })

  it('stops a hung request at expiry and does not let late approval change a different login', async () => {
    vi.useFakeTimers()
    const h = harness()
    h.start({ session_id: 'test-session', flow: 'device_code', verification_url: 'https://auth.openai.com/codex/device',
      user_code: 'ABC-123', expires_in: 2 })
    await h.choose()
    await h.setup.start()
    h.response.mockImplementationOnce(() => new Promise(() => {}))
    const waiting = expect(h.setup.poll()).rejects.toThrow('过期')
    await vi.advanceTimersByTimeAsync(2100)
    await waiting
    expect(h.events.at(-1)?.method).toBe('DELETE')
    await h.choose()
    await h.setup.start()
    h.response.mockImplementationOnce(async () => { h.current(false); return { status: 'approved', session_id: 'test-session' } })
    await expect(h.setup.poll()).rejects.toMatchObject({ name: 'AbortError' })
    expect(h.events.at(-1)?.path).toContain('/poll/')
  })

  it('rejects gateway management denial without echoing error text', async () => {
    const h = harness()
    h.request.mockRejectedValueOnce({ message: 'never-display', data: { reason: 'permission_denied' } })
    await expect(h.setup.inspect()).rejects.toMatchObject({ action: 'help', message: expect.not.stringContaining('never-display') })
    expect(h.network).not.toHaveBeenCalled()
  })

  it('never exposes an untrusted Codex redirect, error body, or secret field', async () => {
    const h = harness()
    await h.choose()
    h.start({ session_id: 'test-session', flow: 'device_code', verification_url: 'https://auth.openai.com.other.invalid/',
      user_code: 'ABC-123', expires_in: 300 })
    await expect(h.setup.start()).rejects.toBeInstanceOf(ProviderSetupError)
    h.response.mockResolvedValueOnce(new Response('never-display', { status: 403 }))
    await expect(h.setup.start()).rejects.toMatchObject({ action: 'help', message: expect.not.stringContaining('never-display') })
    const other = createProviderSetup({ request: h.request as NativeModelRequest, origin: 'https://remote.invalid', isCurrent: () => true })
    await expect(other.inspect()).rejects.toMatchObject({ action: 'help' })
  })

  it.each([true, false])('saves a registered key and distinguishes supported probes (%s)', async reachable => {
    const h = harness()
    await h.choose('apiKey:gemini')
    h.probe({ ok: true, reachable })
    h.models([model('gemini', true)])
    const configured = await h.setup.start('private-test-field')
    expect(configured).toMatchObject({ kind: 'configure', keyVerified: reachable })
    const writes = h.events.filter(e => e.method === 'PUT')
    expect(writes).toEqual([{ method: 'PUT', path: '/api/env?profile=default',
      body: { key: 'GEMINI_API_KEY', value: 'private-test-field', provider_setup: true } }])
    const ready = await h.setup.finish()
    expect(ready).toMatchObject({ kind: 'ready', provider: 'gemini', keyVerified: reachable })
    expect(JSON.stringify([configured, ready, h.request.mock.calls])).not.toContain('private-test-field')
  })

  it('blocks rejected keys and unconfirmed connections without exposing provider messages', async () => {
    const h = harness()
    await h.choose('apiKey:gemini')
    for (const reachable of [true, false]) {
      h.probe({ ok: false, reachable, message: 'private-test-field' })
      await expect(h.setup.start('private-test-field')).rejects.toMatchObject({
        name: 'ProviderSetupError', message: expect.not.stringContaining('private-test-field'),
      })
    }
    expect(h.events.some(e => e.method === 'PUT')).toBe(false)
  })

  it('stops after validation if the account changes and never writes the key', async () => {
    const h = harness()
    await h.choose('apiKey:gemini')
    h.response.mockImplementationOnce(async () => { h.current(false); return { ok: true, reachable: true } })
    await expect(h.setup.start('private-test-field')).rejects.toMatchObject({ name: 'AbortError' })
    expect(h.events.some(e => e.method === 'PUT')).toBe(false)
  })

  it('requires an explicit model when the recommendation is unavailable and preserves concurrent edits', async () => {
    const h = harness()
    h.cards([account('openai-codex', 'device_code', true)])
    h.models([model('openai-codex', true)])
    h.recommend('disabled')
    expect(await h.choose()).toMatchObject({ kind: 'configure', model: '', models: ['expensive', 'fast'] })
    await expect(h.setup.finish()).rejects.toBeInstanceOf(ProviderSetupError)
    h.pin('other', 'external-change')
    await expect(h.setup.finish(false, undefined, 'fast')).rejects.toThrow('变化')
    expect(h.request.mock.calls.some(([method]) => method === 'profiles.configure')).toBe(false)
  })

  it('reconciles an unknown write by rereading only, and rejects a fallback instead of declaring success', async () => {
    const h = harness()
    h.cards([account('openai-codex', 'device_code', true)])
    h.models([model('openai-codex', true)])
    await h.choose()
    h.save(() => { throw new Error('never-display') })
    await expect(h.setup.finish()).rejects.toMatchObject({ message: expect.not.stringContaining('never-display') })
    await expect(h.setup.retry()).rejects.toThrow('上次保存')
    h.pin('openai-codex', 'fast')
    h.active({ ok: true, provider: 'fallback', model: 'fast' })
    await expect(h.setup.retry()).rejects.toThrow('上次保存')
    h.active({ ok: true, provider: 'openai-codex', model: 'fast' })
    expect(await h.setup.retry()).toMatchObject({ kind: 'ready' })
    expect(h.request.mock.calls.filter(([method]) => method === 'profiles.configure')).toHaveLength(1)
  })

  it('recovers a lost key receipt without putting the key a second time', async () => {
    const h = harness()
    await h.choose('apiKey:gemini')
    h.response.mockResolvedValueOnce({ ok: true, reachable: true }).mockRejectedValueOnce(new Error('private-test-field'))
    await expect(h.setup.start('private-test-field')).rejects.toBeInstanceOf(ProviderSetupError)
    await h.setup.cancel()
    await expect(h.setup.retry()).rejects.toThrow('上次保存')
    h.env({ GEMINI_API_KEY: apiKey('gemini', true) })
    h.models([model('gemini', true)])
    expect(await h.setup.retry()).toMatchObject({ kind: 'configure', provider: 'gemini' })
    expect(h.events.filter(e => e.method === 'PUT')).toHaveLength(1)
  })

  it('allows deliberate reselection after an uncertain write, only after rereading the profile and authorization', async () => {
    const h = harness()
    await h.choose('apiKey:gemini')
    h.response.mockResolvedValueOnce({ ok: true, reachable: true }).mockRejectedValueOnce(new Error('never-display'))
    await expect(h.setup.start('private-test-field')).rejects.toBeInstanceOf(ProviderSetupError)
    await h.setup.cancel()
    const choices = await h.setup.list()
    expect(choices.map(c => c.id)).toContain('oauth:openai-codex')
    expect(h.events.slice(-2).map(e => e.method)).toEqual(['GET', 'GET'])
    expect(h.events.filter(e => e.method === 'PUT')).toHaveLength(1)
    expect(await h.setup.select('oauth:openai-codex')).toMatchObject({ kind: 'connect', method: 'oauth' })
  })

  it('uses the endpoint resolved by model discovery without submitting a chat or falling back to a bare profile pin', async () => {
    const h = harness()
    h.save(params => {
      h.pin(String(params.provider), String(params.model))
      h.active({ ok: true, provider: String(params.provider), model: String(params.model), base_url: params.base_url })
      h.models([
        model('openai-codex'),
        model('gemini', false, { auth_type: 'api_key', key_env: 'GEMINI_API_KEY' }),
        { slug: 'custom:local', name: 'Local', authenticated: true, is_current: true, is_user_defined: true,
          api_url: String(params.base_url), models: [String(params.model)] },
      ])
      return { ok: true, applied: { model: true } }
    })
    await h.choose('custom')
    h.probe({ ok: true, reachable: true, models: ['local-small'], resolved_base_url: 'http://localhost:4000/v1' })
    const result = await h.setup.custom({ url: 'http://localhost:4000', apiKey: 'private-test-field' })
    expect(result).toMatchObject({ kind: 'ready', model: 'local-small', provider: 'custom' })
    expect(h.events.filter(e => e.method === 'POST')).toEqual([
      { path: '/api/providers/validate?profile=default', method: 'POST',
        body: { key: 'OPENAI_BASE_URL', value: 'http://localhost:4000', api_key: 'private-test-field' } },
      { path: '/api/model/set?profile=default', method: 'POST',
        body: { scope: 'main', provider: 'custom', model: 'local-small', base_url: 'http://localhost:4000/v1', api_key: 'private-test-field' } },
    ])
    expect(JSON.stringify([result, h.request.mock.calls])).not.toContain('private-test-field')
    expect(h.request.mock.calls.some(([method]) => method === 'profiles.configure')).toBe(false)
  })

  it('never forwards a custom key to a different target returned by discovery', async () => {
    const h = harness()
    await h.choose('custom')
    h.probe({ ok: true, reachable: true, models: ['local-small'], resolved_base_url: 'https://other.invalid/v1' })
    await expect(h.setup.custom({ url: 'https://model.invalid', apiKey: 'private-test-field' })).rejects.toBeInstanceOf(ProviderSetupError)
    expect(h.events.filter(e => e.method === 'POST')).toHaveLength(1)
  })

  it('requires the custom endpoint to match even if provider and model read back correctly', async () => {
    const h = harness()
    await h.choose('custom')
    const url = 'https://chosen.invalid/v1'
    h.response.mockResolvedValueOnce({ ok: true, reachable: true, models: ['fast'], resolved_base_url: url })
      .mockImplementationOnce(async () => {
        h.pin('custom', 'fast')
        h.active({ ok: true, provider: 'custom', model: 'fast' })
        return { ok: true, scope: 'main', provider: 'custom', model: 'fast', base_url: url }
      })
      .mockResolvedValueOnce({ current: { provider: 'custom', model: 'fast', base_url: 'https://wrong.invalid/v1' } })
    await expect(h.setup.custom({ url })).rejects.toThrow('上次保存')
  })
})

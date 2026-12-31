import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'

function setup(handler: (method: string, params: Record<string, unknown>) => unknown = () => ({})) {
  const request = vi.fn(async (method: string, params: Record<string, unknown>) => handler(method, params))
  const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
  return { api, request }
}

afterEach(() => vi.unstubAllGlobals())

describe('native BOT mentions', () => {
  it('keeps the transcript clean and retains queued images with the agent-only note', async () => {
    const { request, api } = setup()
    const attachments = [{ path: '/work/test.png', mime: 'image/png' }]
    await api.submit('dev', 'runtime', '@mini hello', { apiText: '@mini hello plus identity', queued: true, attachments })
    expect(request).toHaveBeenCalledExactlyOnceWith('prompt.submit', {
      profile: 'dev', session_id: 'runtime', submission_id: expect.any(String), text: '@mini hello',
      api_text: '@mini hello plus identity', queued: true, attachments
    })
  })
  it('reuses the submission ID only after explicit api_text rejection, never after an unknown outcome', async () => {
    const { request, api } = setup()
    request.mockRejectedValueOnce(Object.assign(new Error('invalid params for prompt.submit: api_text: Extra inputs are not permitted'), { code: 4000 }))
    await api.submit('dev', 'runtime', '@mini', { apiText: '@mini plus identity' })
    const params = request.mock.calls[0][1]
    expect(request.mock.calls[1][1]).toEqual({ profile: 'dev', session_id: 'runtime', submission_id: params.submission_id, text: '@mini plus identity' })
    request.mockRejectedValueOnce(new Error('disconnected'))
    await expect(api.submit('dev', 'runtime', '@mini', { apiText: '@mini plus identity' })).rejects.toThrow('disconnected')
    expect(request).toHaveBeenCalledTimes(3)
  })
})

describe('native BOT directory names', () => {
  it('shows the shared Bot Mode title for a newly created profile with an empty display name', async () => {
    const profile = {
      name: 'lite-qa-created', display_name: '', description: '验收职责', model: 'native-model', provider: 'native-provider',
      ui_meta: { 'hermes-bots': { title: ' 验收专用 BOT ', sectionId: 'qa', sectionName: '验收', avatar: 'native-avatar' }, other: { preserved: true } }
    }
    const original = structuredClone(profile)
    const { api, request } = setup(() => ({ profiles: [profile] }))
    expect(await api.listBots()).toMatchObject([{
      id: 'lite-qa-created', name: '验收专用 BOT', description: '验收职责', model: 'native-model', provider: 'native-provider',
      group: '验收', sectionId: 'qa', sectionName: '验收'
    }])
    expect(profile).toEqual(original)
    expect(request).toHaveBeenCalledExactlyOnceWith('profiles.list', { include_sessions: true })
  })

  it('reflects a saved title on the next roster read while preserving identity and department metadata', async () => {
    const profile = {
      name: 'designer', display_name: '旧的核心名称',
      ui_meta: { 'hermes-bots': { title: '原显示名', sectionId: 'design', sectionName: '设计', color: '#abcdef' }, other: { preserved: true } }
    }
    const { api, request } = setup(() => ({ profiles: [profile] }))
    expect((await api.listBots())[0].name).toBe('原显示名')
    profile.ui_meta['hermes-bots'].title = '设置中保存的新名称'
    const savedProfile = structuredClone(profile)
    expect((await api.listBots())[0]).toMatchObject({ id: 'designer', name: '设置中保存的新名称', group: '设计', sectionId: 'design', sectionName: '设计' })
    expect(profile).toEqual(savedProfile)
    expect(request.mock.calls).toEqual(Array.from({ length: 2 }, () => ['profiles.list', { include_sessions: true }]))
  })

  it.each([
    { title: '', displayName: ' 原生显示名 ', expected: '原生显示名' },
    { title: '  ', displayName: '', expected: 'designer' },
    { title: 42, displayName: '  ', expected: 'designer' },
    { title: null, displayName: undefined, expected: 'designer' }
  ])('uses only nonempty string names before the profile ID ($expected)', async ({ title, displayName, expected }) => {
    const { api } = setup(() => ({ profiles: [{ name: 'designer', display_name: displayName, ui_meta: { 'hermes-bots': { title } } }] }))
    expect((await api.listBots())[0].name).toBe(expected)
  })

  it('distinguishes unnamed native groups from ungrouped profiles', async () => {
    const { api } = setup(() => ({ profiles: [
      { name: 'grouped', ui_meta: { 'hermes-bots': { sectionId: 'legacy' } } },
      { name: 'ungrouped', ui_meta: { 'hermes-bots': { sectionName: 'stale name' } } },
    ] }))
    expect(await api.listBots()).toMatchObject([
      { id: 'grouped', sectionId: 'legacy', group: '未命名分组' },
      { id: 'ungrouped', group: '未分组' },
    ])
  })
})

describe('native session projections', () => {
  it('pages only native archived rows using the exact owner and server source filter/count', async () => {
    const { api, request } = setup(() => ({ scope: 'live', sessions: [] }))
    const controller = new AbortController()
    const fetcher = vi.fn(async (url: string, options: RequestInit) => {
      const target = new URL(url, 'http://localhost')
      expect(target.pathname).toBe('/api/sessions')
      expect(Object.fromEntries(target.searchParams)).toEqual({ profile: 'designer', limit: '100', offset: '100', min_messages: '0', archived: 'only', order: 'recent', exclude_sources: 'cron' })
      expect(options).toMatchObject({ credentials: 'include', signal: controller.signal })
      return Response.json({ sessions: [{ id: 'archived-old', profile: 'designer', archived: true, source: 'desktop' }], total: 201 })
    })
    vi.stubGlobal('fetch', fetcher)
    expect(await api.listSessionPage('designer', 100, controller.signal, 'only')).toMatchObject({ total: 201, nextOffset: 200, sessions: [{ id: 'archived-old', profile: 'designer', archived: true }] })
    expect(fetcher).toHaveBeenCalledOnce()
    expect(request.mock.calls.every(([, params]) => params.scope === 'live' && params.profile === 'designer')).toBe(true)
  })
  it.each([404, 405])('rejects unavailable archived REST HTTP %i instead of substituting ordinary stored RPC rows', async status => {
    const { api, request } = setup(() => ({ sessions: [{ id: 'ordinary', archived: false }] }))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status })))
    await expect(api.listSessionPage('designer', 0, undefined, 'only')).rejects.toThrow('不支持读取已归档记录')
    expect(request).not.toHaveBeenCalled()
  })
  it('starts a canonical group discussion with an event and matching thread identity', async () => {
    const { api, request } = setup()
    await api.sendGroupMessage('default', 'room-one', 'hello team')
    await api.sendGroupMessage('default', 'room-one', 'hello again')
    const first = request.mock.calls[0][1]
    expect(first.event_id).toEqual(expect.any(String))
    expect(first.event_id).not.toBe(request.mock.calls[1][1].event_id)
    expect(request.mock.calls[0]).toEqual(['groups.send', { profile: 'default', room_id: 'room-one', event_id: first.event_id, payload: { text: 'hello team', thread_id: first.event_id } }])
  })
  it('gives each new chat a distinct native request identity without resolving a shared title', async () => {
    const { api, request } = setup((_method, params) => ({ session_id: params.request_id, stored_session_id: params.request_id }))
    const first = await api.createSession('dev', { cwd: '/work/first' })
    const second = await api.createSession('dev', { cwd: '/work/second' })
    expect(first.sessionId).toBeTruthy()
    expect(second.sessionId).not.toBe(first.sessionId)
    expect(request.mock.calls[0]).toEqual(['session.create', { profile: 'dev', source: 'gui', request_id: first.sessionId, cwd: '/work/first', cwd_explicit: true }])
    expect(request.mock.calls[1][1]).not.toHaveProperty('title')
  })
  it('identifies every explicit prompt intent for canonical native admission', async () => {
    const identities = new Set<unknown>()
    const { api } = setup((_method, params) => {
      if (typeof params.submission_id !== 'string' || !params.submission_id) throw new Error('invalid_params')
      identities.add(params.submission_id)
      return { status: 'queued' }
    })
    await api.submit('dev', 'one', 'hello')
    await api.submit('dev', 'one', 'hello')
    expect(identities.size).toBe(2)
  })
  it('passes per-conversation model and reasoning overrides to canonical creation without global config writes', async () => {
    const { api, request } = setup(() => ({ session_id: 'runtime-new', stored_session_id: 'new' }))
    await api.createSession('designer', { cwd: '/project', model: 'native-model', provider: 'native-provider', reasoning: 'ultra' })
    expect(request).toHaveBeenCalledExactlyOnceWith('session.create', {
      request_id: expect.any(String), profile: 'designer', source: 'gui', cwd: '/project', cwd_explicit: true,
      model: 'native-model', provider: 'native-provider', reasoning: 'ultra'
    })
  })
  it('uses the native project candidate window instead of clipping it to forty recent sessions', async () => {
    const { api, request } = setup(() => ({ project: null }))
    await api.getProjectBoard('designer', 'project')
    expect(request).toHaveBeenCalledExactlyOnceWith('projects.project_sessions', { profile: 'designer', project_id: 'project', session_limit: 5000 })
  })
  it('reads every page using the requested limit, deduplicating native pinned backfills', async () => {
    const { api, request } = setup(() => ({ scope: 'live', sessions: [{ id: 's-200', running: true }] }))
    const sessions = Array.from({ length: 201 }, (_, index) => ({ id: `s-${index}`, title: String(index) }))
    const offsets: number[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const query = new URL(url, 'http://localhost').searchParams
      const offset = Number(query.get('offset'))
      offsets.push(offset)
      expect(query.get('profile')).toBe('designer')
      expect(query.get('exclude_sources')).toBe('cron')
      return Response.json({ sessions: [...sessions.slice(offset, offset + 100), { id: 'pin', pinned: 1 }], total: 201 })
    }))
    const rows = await api.listSessions('designer')
    expect(offsets).toEqual([0, 100, 200])
    expect(rows).toHaveLength(202)
    expect(rows.find(row => row.id === 's-200')).toMatchObject({ profile: 'designer', running: true })
    expect(rows.filter(row => row.id === 'pin')).toHaveLength(1)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it.each([401, 403, 500])('does not disguise REST HTTP %i as a successful RPC fallback', async status => {
    const { api, request } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ detail: 'native failure' }, { status })))
    await expect(api.listSessions('dev')).rejects.toThrow('native failure')
    await expect(api.listAllSessions()).rejects.toThrow('native failure')
    expect(request).not.toHaveBeenCalled()
  })

  it('detects repeated pages when a noncanonical response omits total', async () => {
    const { api } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sessions: Array.from({ length: 100 }, (_, index) => ({ id: String(index) })) })))
    await expect(api.listSessions('dev')).rejects.toThrow('分页没有推进')
  })

  it('uses the native stored compatibility window when the REST route is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    const { api, request } = setup((_method, params) => params.scope === 'live'
      ? { scope: 'live', sessions: [] }
      : { sessions: Array.from({ length: 101 }, (_, index) => ({ session_id: String(index), running: true })) })
    const rows = await api.listSessions('dev')
    expect(rows).toHaveLength(101)
    expect(request.mock.calls.filter(([, params]) => params.scope === 'stored').map(([, params]) => params.limit)).toEqual([200])
    expect(rows[0].running).toBeUndefined()
  })

  it('excludes cron from the aggregated server query while preserving other sources and owner-specific live states', async () => {
    const { api } = setup((_method, params) => ({ scope: 'live', sessions: [
      { id: 'ordinary', running: params.profile === 'designer' }, { id: 'scheduled', source: 'cron', running: true }
    ] }))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const target = new URL(url, 'http://localhost')
      expect(target.pathname).toBe('/api/profiles/sessions')
      expect(Object.fromEntries(target.searchParams)).toMatchObject({ profile: 'all', exclude_sources: 'cron', limit: '50' })
      const rows = [
        { id: 'scheduled', profile: 'default', source: 'cron' },
        { id: 'ordinary', profile: 'default', source: 'telegram' },
        { id: 'ordinary', profile: 'designer', source: 'automation' }
      ].filter(row => row.source !== target.searchParams.get('exclude_sources'))
      return Response.json({ sessions: rows, total: rows.length })
    }))
    const rows = await api.listAllSessions(50)
    expect(rows.map(row => [row.id, row.profile, row.source, row.running])).toEqual([
      ['ordinary', 'default', 'telegram', false], ['ordinary', 'designer', 'automation', true]
    ])
  })

  it('also source-scopes each profile when the aggregated route is missing', async () => {
    const { api } = setup((method) => method === 'profiles.list'
      ? { profiles: [{ name: 'default' }, { name: 'designer' }] }
      : { scope: 'live', sessions: [] })
    const owners: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const target = new URL(url, 'http://localhost')
      if (target.pathname === '/api/profiles/sessions') return new Response(null, { status: 404 })
      expect(target.pathname).toBe('/api/sessions')
      expect(target.searchParams.get('exclude_sources')).toBe('cron')
      const owner = target.searchParams.get('profile')!; owners.push(owner)
      return Response.json({ sessions: [{ id: owner, source: 'desktop' }], total: 1 })
    }))
    expect((await api.listAllSessions()).map(row => row.profile).sort()).toEqual(['default', 'designer'])
    expect(owners.sort()).toEqual(['default', 'designer'])
  })

  it('filters cron from a complete RPC fallback and still rejects a full cron-only compatibility window', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    let fullWindow = false
    const { api } = setup((_method, params) => params.scope === 'live' ? { scope: 'live', sessions: [] }
      : { sessions: fullWindow ? Array.from({ length: 200 }, (_, i) => ({ id: String(i), source: 'cron' }))
        : [{ id: 'task', source: 'cron' }, { id: 'cron-title', source: 'desktop' }, { id: 'custom', source: 'automation' }] })
    expect((await api.listSessions('dev')).map(row => row.id)).toEqual(['cron-title', 'custom'])
    fullWindow = true
    await expect(api.listSessions('dev')).rejects.toThrow('完整清单需要')
  })

  it('reports the canonical fallback ceiling instead of sending an invalid limit or hiding old sessions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    const { api, request } = setup(() => ({ sessions: Array.from({ length: 200 }, (_, index) => ({ id: String(index) })) }))
    await expect(api.listSessions('dev')).rejects.toThrow('完整清单需要')
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][1].limit).toBe(200)
  })

  it('retains canonical prompts from the actual top-level prompts field', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ profile: 'dev', messages: [] })))
    const prompts = [{ kind: 'approval', prompt_id: 'approval-1', execution_generation: 9, choices: ['allow', 'deny'], command: 'write example' }]
    const { api } = setup(() => ({ session_id: 'runtime', stored_session_id: 'stored', prompts, running: true, execution_generation: 9, messages: [] }))
    expect(await api.resumeSession('dev', 'stored')).toMatchObject({ sessionId: 'runtime', pendingPrompts: prompts, executionGeneration: 9 })
    expect(await api.getSessionStatus('dev', 'stored')).toMatchObject({ pendingPrompts: prompts })
  })

  it('keeps the supplied generation fence when stopping instead of targeting a later turn', async () => {
    const { api, request } = setup(() => ({ status: 'accepted', interrupted: true, execution_state: 'waiting', execution_generation: 8 }))
    expect(await api.interrupt('dev', 'runtime', 8)).toEqual({ status: 'accepted', interrupted: true, executionState: 'waiting', executionGeneration: 8 })
    expect(request).toHaveBeenCalledExactlyOnceWith('session.interrupt', { profile: 'dev', session_id: 'runtime', execution_generation: 8 })
  })

  it('uses the runtime selected by slash interrupt for session-scoped process.stop and validates counts', async () => {
    const { api, request } = setup(method => {
      if (method === 'session.resume') return { session_id: 'runtime', execution_generation: 8 }
      if (method === 'session.interrupt') return { execution_state: 'running' }
      return { killed: 2, delegations: 1 }
    })
    const receipt = await api.interrupt('dev', 'stored', undefined, 'slash')
    expect(receipt.runtimeId).toBe('runtime')
    expect(await api.stopProcesses('dev', receipt.runtimeId!)).toEqual({ killed: 2, delegations: 1 })
    expect(request).toHaveBeenLastCalledWith('process.stop', { profile: 'dev', session_id: 'runtime' })
    request.mockResolvedValueOnce({ killed: -1 })
    await expect(api.stopProcesses('dev', 'runtime')).rejects.toThrow(/数量/)
  })

  it('resolves the runtime and generation from a native snapshot when no fence is available', async () => {
    const { api, request } = setup(method => method === 'session.resume'
      ? { session_id: 'runtime', stored_session_id: 'stored', execution_generation: 12 }
      : { status: 'idle', interrupted: false })
    await api.interrupt('dev', 'stored')
    expect(request).toHaveBeenLastCalledWith('session.interrupt', { profile: 'dev', session_id: 'runtime', execution_generation: 12 })
  })

  it('returns canonical admission status and generation without equating acknowledgement with completion', async () => {
    const { api, request } = setup(() => ({ admission_id: 'a', status: 'queued', outcome: null, execution_generation: 4 }))
    expect(await api.submit('dev', 'runtime', 'hello')).toMatchObject({ admissionId: 'a', status: 'queued', outcome: null, executionGeneration: 4 })
    expect(request).toHaveBeenCalledExactlyOnceWith('prompt.submit', { profile: 'dev', session_id: 'runtime', text: 'hello', submission_id: expect.any(String) })
  })

  it('preserves legacy voice-stop and persisted user-row receipts', async () => {
    const { api } = setup(() => ({ status: 'streaming', voice_stopped: true, user_row_id: 23 }))
    expect(await api.submit('dev', 'runtime', 'hello')).toMatchObject({ status: 'streaming', voiceStopped: true, userRowId: 23 })
  })
})

describe('native group pagination', () => {
  it('reads group inventory using next_offset and deduplicates overlap', async () => {
    const { api, request } = setup((_method, params) => params.offset === 0
      ? { rooms: [{ room_id: 'a', name: 'First' }], next_offset: 100 }
      : { rooms: [{ room_id: 'a', name: 'First renamed' }, { room_id: 'b', name: 'Second' }], next_offset: null })
    expect(await api.listGroups('dev')).toMatchObject([{ roomId: 'a', name: 'First renamed', ownerProfile: 'dev' }, { roomId: 'b', name: 'Second', ownerProfile: 'dev' }])
    expect(request.mock.calls.map(([, params]) => params.offset)).toEqual([0, 100])
  })

  it('rejects nonadvancing native group-list cursors', async () => {
    const { api } = setup(() => ({ rooms: [], next_offset: 0 }))
    await expect(api.listGroups()).rejects.toThrow('分页没有推进')
  })

  it('replays all messages beyond the original 200-event page', async () => {
    const events = Array.from({ length: 201 }, (_, index) => ({ event_id: `e-${index + 1}`, kind: 'message.member', payload: { text: `message-${index + 1}` }, actor: { profile: 'designer' } }))
    const { api, request } = setup((_method, params) => {
      const since = Number(params.since_seq)
      const page = events.slice(since, since + Number(params.limit))
      return { events: page, cursor: since + page.length, latest_seq: 201, has_more: since + page.length < 201 }
    })
    const messages = await api.groupLog('dev', 'room')
    expect(messages).toHaveLength(201)
    expect(messages.at(-1)).toMatchObject({ id: 'e-201', text: 'message-201', author: 'designer', role: 'assistant' })
    expect(request.mock.calls.map(([, params]) => params.since_seq)).toEqual([0, 200])
    expect(request.mock.calls.every(([, params]) => params.profile === 'dev' && params.room_id === 'room')).toBe(true)
  })

  it('uses has_more for short byte-bounded pages including non-message events', async () => {
    const { api, request } = setup((_method, params) => params.since_seq === 0
      ? { events: [{ event_id: 'state', kind: 'room.context' }], cursor: 3, latest_seq: 5, has_more: true }
      : { events: [{ event_id: 'reply', kind: 'message.member', payload: { text: 'latest' } }], cursor: 5, latest_seq: 5, has_more: false })
    expect(await api.groupLog(undefined, 'room')).toMatchObject([{ id: 'reply', text: 'latest' }])
    expect(request.mock.calls.map(([, params]) => params.since_seq)).toEqual([0, 3])
  })

  it('stops at the first snapshot boundary even while a room receives more events', async () => {
    const { api, request } = setup((_method, params) => ({ events: [], cursor: Number(params.since_seq) + 1, latest_seq: params.since_seq === 0 ? 2 : 100, has_more: true }))
    await api.groupLog('dev', 'room')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([undefined, 0, -1, NaN])('rejects nonadvancing replay cursor %s without looping forever', async cursor => {
    const { api, request } = setup(() => ({ events: [], cursor, latest_seq: 3, has_more: true }))
    await expect(api.groupLog('dev', 'room')).rejects.toThrow('分页没有推进')
    expect(request).toHaveBeenCalledTimes(1)
  })
})

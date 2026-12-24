// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cronService } from '../src/features/bot-automation/service'
import { nativeHttp } from '../src/services/native-http'
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())
describe('native profile cron protocol', () => {
  it('names the owner for every read, mutation and history request and escapes opaque job IDs', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(response({ runs: [], targets: [] }))); vi.stubGlobal('fetch', fetch)
    await cronService.list('design & product'); await cronService.get('design & product', 'same/id'); await cronService.targets('design & product')
    await cronService.create('design & product', { name: 'task', prompt: 'work', schedule: 'every 2h', deliver: 'local', workdir: '/work', paused: true })
    await cronService.update('design & product', 'same/id', { name: 'changed' }); await cronService.action('design & product', 'same/id', 'pause')
    await cronService.action('design & product', 'same/id', 'resume'); await cronService.action('design & product', 'same/id', 'trigger'); await cronService.action('design & product', 'same/id', 'cancel')
    await cronService.runs('design & product', 'same/id'); await cronService.remove('design & product', 'same/id')
    for (const [url, init] of fetch.mock.calls) { expect(new URL(url, window.location.origin).searchParams.get('profile')).toBe('design & product'); expect(init.credentials).toBe('include') }
    expect(fetch.mock.calls[4][0]).toContain('/api/cron/jobs/same%2Fid?')
    expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({ updates: { name: 'changed' } })
    expect(fetch.mock.calls[10][1].method).toBe('DELETE')
    expect(new URL(fetch.mock.calls[9][0], window.location.origin).searchParams.get('limit')).toBe('20')
  })
  it('does not downgrade authentication errors or manufacture an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'private detail' }, 401)))
    await expect(cronService.list('owner')).rejects.toThrow('登录已失效')
  })
  it('preserves a native validation error for non-secret task fields', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'Invalid cron expression' }, 400)))
    await expect(cronService.update('owner', 'task', { schedule: 'bad' })).rejects.toThrow('Invalid cron expression')
  })
  it('refuses an empty profile instead of falling back to default', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    await expect(cronService.list('')).rejects.toThrow('明确的 BOT'); expect(fetch).not.toHaveBeenCalled()
  })
  it('reports malformed JSON and network failures without claiming success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('html')).mockRejectedValueOnce(new Error('network internal')))
    await expect(nativeHttp('/api/cron/jobs', 'owner')).rejects.toThrow('格式无效')
    await expect(cronService.list('owner')).rejects.toThrow('无法连接 Hermes')
  })
  it('distinguishes persisted scheduler failure from a rejected create', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: { job_saved: true, job_id: 'saved-id', scheduler_registered: false, retry_create: false } }, 424)))
    const result = await cronService.create('owner', { name: 'task', prompt: 'work', schedule: 'every 2h', deliver: 'local', workdir: '' }).catch(e => e)
    expect(result.name).toBe('CronSavedError'); expect(result.jobId).toBe('saved-id'); expect(result.message).toContain('不要重复创建')
  })
  it('marks a lost create response as unknown rather than inviting an automatic retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connection lost')))
    const result = await cronService.create('owner', { name: 'task', prompt: 'work', schedule: 'every 2h', deliver: 'local', workdir: '' }).catch(e => e)
    expect(result.name).toBe('CronCreateUncertainError'); expect(result.message).toContain('不要立即重复创建')
  })
  it('queries plugin cron endpoint by workdir with optional profile and match mode', async () => {
    const fetch = vi.fn().mockResolvedValue(response([{ id: 'j1', name: 'build', enabled: true, workdir: '/repo/a' }]))
    vi.stubGlobal('fetch', fetch)
    const jobs = await cronService.listByWorkdir('/repo/a', { profiles: ['default', 'dev'], match: 'prefix' })
    expect(jobs).toHaveLength(1)
    const [url, init] = fetch.mock.calls[0]
    const parsed = new URL(url, window.location.origin)
    expect(parsed.pathname).toBe('/api/plugins/daydayos/cron/jobs')
    expect(parsed.searchParams.get('workdir')).toBe('/repo/a')
    expect(parsed.searchParams.get('profiles')).toBe('default,dev')
    expect(parsed.searchParams.get('match')).toBe('prefix')
    expect(init.credentials).toBe('include')
  })
})

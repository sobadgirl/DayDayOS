// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mcpService, parseEnvironment, sameConfig } from '../src/features/connections/mcp-service'
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
afterEach(() => vi.unstubAllGlobals())
describe('native MCP adapter', () => {
  it('uses explicit profile for list/create/toggle/test/remove and escapes names', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(response({ servers: [], ok: true }))); vi.stubGlobal('fetch', fetch)
    await mcpService.list('worker a'); await mcpService.create('worker a', { name: 'tool/x', url: 'https://tools.example/mcp', auth: 'header', bearer_token: 'secret-input' })
    await mcpService.enabled('worker a', 'tool/x', false); await mcpService.test('worker a', 'tool/x'); await mcpService.remove('worker a', 'tool/x')
    for (const [url, init] of fetch.mock.calls) { expect(new URL(url, window.location.origin).searchParams.get('profile')).toBe('worker a'); expect(init.credentials).toBe('include') }
    expect(fetch.mock.calls[2][0]).toContain('tool%2Fx/enabled'); expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ enabled: false })
    expect(JSON.parse(fetch.mock.calls[1][1].body).bearer_token).toBe('secret-input')
  })
  it('hides backend rejected input for credential-bearing requests', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'Rejected token secret-input' }, 400)))
    const error = await mcpService.create('owner', { name: 'x', url: 'https://x.example', bearer_token: 'secret-input' }).catch(e => e)
    expect(error.message).toContain('HTTP 400'); expect(error.message).not.toContain('secret-input')
  })
  it('rereads current config, preserves other servers and hidden credentials, and scopes the replacement', async () => {
    const baseline = { command: 'old', env: { SECRET: '${SECRET}' }, tools: ['read'] }
    const fetch = vi.fn().mockResolvedValueOnce(response({ mcp_servers: { target: baseline, addedElsewhere: { url: 'https://other.example' } } })).mockResolvedValueOnce(response({ ok: true })); vi.stubGlobal('fetch', fetch)
    await mcpService.updateEntry('owner', 'target', baseline, { ...baseline, command: 'new' })
    const body = JSON.parse(fetch.mock.calls[1][1].body)
    expect(body.servers).toEqual({ target: { ...baseline, command: 'new' }, addedElsewhere: { url: 'https://other.example' } })
    expect(fetch.mock.calls[1][0]).toBe('/api/mcp/servers?profile=owner')
  })
  it('refuses to overwrite a changed or deleted target', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ mcp_servers: { target: { command: 'other-window' } } })); vi.stubGlobal('fetch', fetch)
    await expect(mcpService.updateEntry('owner', 'target', { command: 'old' }, { command: 'new' })).rejects.toThrow('其他窗口修改')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('refuses an absent saved entry instead of constructing a new one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ mcp_servers: {} })))
    await expect(mcpService.readEntry('owner', 'missing')).rejects.toThrow('已不存在')
  })
  it('compares object key order independently and preserves string distinctions', () => {
    expect(sameConfig({ a: 1, b: ['x'] }, { b: ['x'], a: 1 })).toBe(true)
    expect(sameConfig({ env: { TOKEN: 'x' } }, { env: { TOKEN: 'y' } })).toBe(false)
    expect(sameConfig(['a', 'b'], ['b', 'a'])).toBe(false)
  })
  it('parses env without splitting equals in values and rejects malformed keys without exposing values', () => {
    expect(parseEnvironment('TOKEN=abc==\nNAME=value\n')).toEqual({ TOKEN: 'abc==', NAME: 'value' })
    expect(() => parseEnvironment('bad key=secret-value')).toThrow('KEY=VALUE')
    expect(() => parseEnvironment('bad key=secret-value')).not.toThrow('secret-value')
  })
})

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { McpCatalogInstallError, mcpCatalogService } from '../src/features/connections/catalog-service'
import { nativeHttp } from '../src/services/native-http'

vi.mock('../src/services/native-http', () => ({ nativeHttp: vi.fn() }))

const entry = {
  name: 'calendar', description: 'Calendar tools', connector_slug: 'calendar', source: 'official',
  transport: 'stdio', auth_type: 'api_key', required_env: [{ name: 'CALENDAR_TOKEN', prompt: '访问密钥', required: true }],
  command: 'npx', args: ['calendar-mcp'], url: null, install_url: null, install_ref: null,
  bootstrap: [], default_enabled: null, post_install: '', needs_install: false, installed: false, enabled: false,
}
const env = { CALENDAR_TOKEN: 'private-input-secret' }
const http = vi.mocked(nativeHttp)
const posts = () => http.mock.calls.filter(([, , options]) => options?.method === 'POST')

beforeEach(() => {
  vi.resetAllMocks()
  let submitted = false
  http.mockImplementation(async path => {
    if (path === '/api/mcp/catalog') return { entries: [{ ...entry, installed: submitted, enabled: submitted }], diagnostics: [] }
    if (path === '/api/mcp/servers') return { servers: submitted ? [{ name: entry.name }] : [] }
    if (path === '/api/mcp/catalog/install') { submitted = true; return { ok: true, background: false, name: entry.name } }
    throw new Error(`Unexpected test path: ${path}`)
  })
})
afterEach(() => vi.useRealTimers())

describe('official MCP catalog HTTP contract', () => {
  it('reads the profile-scoped HTTP directory without an account-hosted availability gate', async () => {
    const signal = new AbortController().signal
    expect(await mcpCatalogService.list('designer', signal)).toEqual({ entries: [entry], diagnostics: [] })
    expect(http).toHaveBeenCalledWith('/api/mcp/catalog', 'designer', expect.objectContaining({ signal }))
    expect(posts()).toHaveLength(0)
  })

  it('submits only an explicit native install after fresh catalog and server checks', async () => {
    await mcpCatalogService.install('worker a', entry, env)
    expect(http).toHaveBeenCalledWith('/api/mcp/servers', 'worker a', expect.objectContaining({ sensitive: true }))
    expect(posts()).toHaveLength(1)
    expect(posts()[0]).toEqual(['/api/mcp/catalog/install', 'worker a', expect.objectContaining({ method: 'POST', sensitive: true, body: { name: 'calendar', env, enable: true } })])
    expect(http.mock.calls.every(([, profile]) => profile === 'worker a')).toBe(true)
  })

  it.each(['catalog', 'config', 'plugin'])('refuses a concurrently configured %s entry without writing', async source => {
    http.mockImplementation(async path => path === '/api/mcp/catalog'
      ? { entries: [{ ...entry, installed: source === 'catalog' }], diagnostics: [] }
      : { servers: source === 'catalog' ? [] : [{ name: entry.name, source }] })
    await expect(mcpCatalogService.install('owner', entry, env)).rejects.toThrow()
    expect(posts()).toHaveLength(0)
  })

  it.each([{ CALENDAR_TOKEN: '' }, { ...env, UNDECLARED_SECRET: 'extra-secret' }])('rejects invalid environment fields before any install', async invalidEnv => {
    await expect(mcpCatalogService.install('owner', entry, invalidEnv)).rejects.toThrow()
    expect(posts()).toHaveLength(0)
  })

  it('checks the freshly read declaration instead of trusting the earlier displayed form', async () => {
    http.mockImplementation(async path => path === '/api/mcp/catalog'
      ? { entries: [{ ...entry, required_env: [{ name: 'NEW_REQUIRED_TOKEN', prompt: '新密钥', required: true }] }], diagnostics: [] }
      : { servers: [] })
    await expect(mcpCatalogService.install('owner', entry, env)).rejects.toThrow()
    expect(posts()).toHaveLength(0)
  })

  it('does not resolve a background install until the same native action exits successfully', async () => {
    vi.useFakeTimers()
    let polls = 0, finished = false, submitted = false
    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [{ ...entry, installed: submitted, enabled: submitted }], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: submitted ? [{ name: entry.name }] : [] }
      if (path === '/api/mcp/catalog/install') { submitted = true; return { ok: true, background: true, action: 'mcp/install calendar' } }
      if (path.startsWith('/api/actions/')) return ++polls === 1 ? { running: true, exit_code: null, log: 'private-log' } : { running: false, exit_code: 0, log: 'private-log' }
      throw new Error('unexpected request')
    })
    const background = vi.fn()
    const install = mcpCatalogService.install('designer', entry, env, undefined, background).then(() => { finished = true })
    await vi.advanceTimersByTimeAsync(0)
    expect(background).toHaveBeenCalledExactlyOnceWith('mcp/install calendar')
    expect(finished).toBe(false)
    await vi.advanceTimersByTimeAsync(2000)
    await install
    expect(finished).toBe(true)
    expect(http).toHaveBeenCalledWith('/api/actions/mcp%2Finstall%20calendar/status?lines=1', 'designer', expect.objectContaining({ sensitive: true }))
    expect(posts()).toHaveLength(1)
  })

  it('rejects a failed background action without exposing its raw log or automatically reinstalling', async () => {
    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [entry], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: [] }
      if (path === '/api/mcp/catalog/install') return { ok: true, background: true, action: 'install-calendar' }
      return { running: false, exit_code: 1, log: 'private-output-secret', error: 'private-output-secret' }
    })
    const error = await mcpCatalogService.install('owner', entry, env).catch(cause => cause)
    expect(error).toBeInstanceOf(Error)
    expect(error.uncertain).toBe(false)
    expect(error.message).not.toContain('private-output-secret')
    expect(posts()).toHaveLength(1)
  })

  it.each([{ ok: false, background: false }, { ok: true, background: true }])('rejects an unsuccessful or incomplete native install receipt', async receipt => {
    http.mockImplementation(async path => path === '/api/mcp/catalog'
      ? { entries: [entry], diagnostics: [] }
      : path === '/api/mcp/servers' ? { servers: [] } : receipt)
    await expect(mcpCatalogService.install('owner', entry, env)).rejects.toMatchObject({ uncertain: true })
    expect(posts()).toHaveLength(1)
  })

  it('never posts an install after its requesting view has already been cancelled', async () => {
    const abort = new AbortController(); abort.abort()
    await expect(mcpCatalogService.install('owner', entry, env, abort.signal)).rejects.toThrow()
    expect(posts()).toHaveLength(0)
  })

  it('stops observing on cancellation without issuing a new install or native action cancellation', async () => {
    vi.useFakeTimers()
    const abort = new AbortController()
    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [entry], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: [] }
      if (path === '/api/mcp/catalog/install') return { ok: true, background: true, action: 'install-calendar' }
      return { running: true, exit_code: null }
    })
    const install = mcpCatalogService.install('owner', entry, env, abort.signal).catch(cause => cause)
    await vi.advanceTimersByTimeAsync(0)
    abort.abort()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await install).toMatchObject({ name: 'AbortError' })
    expect(posts()).toHaveLength(1)
    expect(http.mock.calls.some(([path]) => /cancel|stop/.test(path))).toBe(false)
  })

  it('does not silently treat a malformed directory as an empty successful result', async () => {
    http.mockResolvedValue({ servers: [] })
    await expect(mcpCatalogService.list('owner')).rejects.toThrow()
  })

  it.each([false, true])('requires configuration in the exact profile even after a successful native receipt (background=%s)', async background => {
    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [entry], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: [] }
      if (path === '/api/mcp/catalog/install') return { ok: true, background, action: 'shared-native-action-name' }
      return { running: false, exit_code: 0 }
    })
    await expect(mcpCatalogService.install('designer', entry, env)).rejects.toMatchObject({ uncertain: true })
    expect(http.mock.calls.filter(([path]) => path === '/api/mcp/catalog').length).toBeGreaterThan(1)
    expect(http.mock.calls.every(([, profile]) => profile === 'designer')).toBe(true)
    expect(posts()).toHaveLength(1)
  })

  it('classifies a missing native exit status as unknown rather than a confirmed failure', async () => {
    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [entry], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: [] }
      if (path === '/api/mcp/catalog/install') return { ok: true, background: true, action: 'install-calendar' }
      return { running: false, exit_code: null }
    })
    await expect(mcpCatalogService.install('owner', entry, env)).rejects.toMatchObject({ uncertain: true })
    expect(posts()).toHaveLength(1)
  })

  it('times out observation as an unknown result and never automatically resubmits', async () => {
    vi.useFakeTimers()
    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [entry], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: [] }
      if (path === '/api/mcp/catalog/install') return { ok: true, background: true, action: 'install-calendar' }
      return { running: true, exit_code: null }
    })
    const install = mcpCatalogService.install('owner', entry, env).catch(cause => cause)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(await install).toMatchObject({ uncertain: true })
    expect(posts()).toHaveLength(1)
  })

  it('maps Hermes v1.0 HTTP 410 on removed catalog list and install endpoints to non-uncertain errors', async () => {
    const gone = Object.assign(new Error('HTTP 410 Gone'), { status: 410 })
    http.mockImplementation(async path => {
      if (path === '/api/mcp/servers') return { servers: [] }
      throw gone
    })
    const listError = await mcpCatalogService.list('owner').catch(cause => cause)
    expect(listError).toBeInstanceOf(McpCatalogInstallError)
    expect(listError.uncertain).toBe(false)
    expect(listError.message).toContain('v1.0')
    expect(listError.message).toContain('自定义 MCP')

    const installPreflightError = await mcpCatalogService.install('owner', entry, env).catch(cause => cause)
    expect(installPreflightError).toBeInstanceOf(McpCatalogInstallError)
    expect(installPreflightError.uncertain).toBe(false)
    expect(installPreflightError.message).toContain('v1.0')
    expect(posts()).toHaveLength(0)

    http.mockImplementation(async path => {
      if (path === '/api/mcp/catalog') return { entries: [entry], diagnostics: [] }
      if (path === '/api/mcp/servers') return { servers: [] }
      if (path === '/api/mcp/catalog/install') throw gone
      throw new Error(`Unexpected test path: ${path}`)
    })
    const installPostError = await mcpCatalogService.install('owner', entry, env).catch(cause => cause)
    expect(installPostError).toBeInstanceOf(McpCatalogInstallError)
    expect(installPostError.uncertain).toBe(false)
    expect(installPostError.message).toContain('v1.0')
    expect(posts()).toHaveLength(1)
  })
})

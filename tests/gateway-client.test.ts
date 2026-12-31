import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HermesAuthError } from '../src/services/auth'

const shared = vi.hoisted(() => ({ connect: vi.fn(), buildUrl: vi.fn(() => 'ws://fixture.local/api/ws'), request: vi.fn() }))
vi.mock('@hermes/shared', () => ({
  buildHermesWebSocketUrl: shared.buildUrl,
  JsonRpcGatewayClient: class {
    connect = shared.connect
    request = shared.request
  }
}))
import { HermesLiteGateway } from '../src/services/gateway/client'

beforeEach(() => { vi.clearAllMocks(); shared.connect.mockResolvedValue(undefined) })
afterEach(() => vi.unstubAllGlobals())

describe('native gateway connection tickets', () => {
  it.each([401, 403])('classifies HTTP %i as expired authentication without disclosing the response body', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ detail: 'private diagnostic fixture' }, { status })))
    await expect(new HermesLiteGateway().connect()).rejects.toMatchObject({ name: 'HermesAuthError', status })
    expect(shared.connect).not.toHaveBeenCalled()
  })

  it.each([404, 429, 503])('keeps HTTP %i service failures distinct from logout', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ detail: 'private diagnostic fixture' }, { status })))
    const error = await new HermesLiteGateway().connect().catch(error => error)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(HermesAuthError)
    expect(error.message).toContain(`HTTP ${status}`)
    expect(error.message).not.toContain('private diagnostic fixture')
    expect(shared.connect).not.toHaveBeenCalled()
  })

  it('does not mistake a network outage for invalid authentication or echo network diagnostics', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('private network diagnostic fixture') }))
    const error = await new HermesLiteGateway().connect().catch(error => error)
    expect(error).not.toBeInstanceOf(HermesAuthError)
    expect(error.message).toContain('无法连接 Hermes 服务')
    expect(error.message).not.toContain('private network diagnostic fixture')
  })

  it.each([{}, { ticket: 123 }, { ticket: '   ' }])('rejects a malformed success payload without reporting authentication expiry', async payload => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(payload)))
    const error = await new HermesLiteGateway().connect().catch(error => error)
    expect(error).not.toBeInstanceOf(HermesAuthError)
    expect(error.message).toContain('有效的连接票据')
    expect(shared.connect).not.toHaveBeenCalled()
  })

  it('uses an authenticated ticket only to construct the native websocket connection', async () => {
    const fetch = vi.fn(async () => Response.json({ ticket: 'isolated-ticket-fixture' }))
    vi.stubGlobal('fetch', fetch)
    await new HermesLiteGateway().connect()
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/webapp/socket-ticket?socket=gateway', expect.objectContaining({ method: 'POST', credentials: 'include' }))
    expect(shared.buildUrl).toHaveBeenCalledExactlyOnceWith({ path: '/api/ws', authParam: ['ticket', 'isolated-ticket-fixture'] })
    expect(shared.connect).toHaveBeenCalledExactlyOnceWith('ws://fixture.local/api/ws')
  })
})

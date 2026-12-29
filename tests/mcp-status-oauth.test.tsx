// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { canAuthenticate, healthOf, shouldNotify, statusOf } from '../src/features/connections/mcp-status'
import { McpPanel } from '../src/features/connections/McpPanel'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear() })

describe('MCP status & health alignment with official Desktop', () => {
  it('classifies needs-auth separately from timeouts and errors', () => {
    const server = { enabled: true, url: 'https://mcp.example.com', auth: 'oauth' }
    expect(statusOf(server, { ok: false, error: 'MCP OAuth for scys-mcp: no cached tokens found', tools: [] })).toBe('needs-auth')
    expect(statusOf(server, { ok: false, error: "Connecting to MCP server 'scys-mcp' timed out after 30s (oauth.timeout)", tools: [] })).toBe('error')
    expect(statusOf(server, undefined, { name: 'scys-mcp', status: 'failed', needs_auth: true })).toBe('needs-auth')
    expect(canAuthenticate(server, 'needs-auth')).toBe(true)
    expect(canAuthenticate(server, 'error')).toBe(true)
    expect(canAuthenticate({ url: 'https://mcp.example.com', headers: { Authorization: 'Bearer x' } }, 'needs-auth')).toBe(false)
  })

  it('ignores local stdio/loopback failures and applies 24h snooze', () => {
    expect(healthOf({ name: 'local-cmd', status: 'failed' }, { url: null })).toBe('offline')
    expect(healthOf({ name: 'local-http', status: 'failed' }, { url: 'http://127.0.0.1:3000/mcp' })).toBe('offline')
    expect(healthOf({ name: 'remote', status: 'failed' }, { url: 'https://mcp.example.com' })).toBe('error')
    expect(healthOf({ name: 'remote-auth', status: 'failed', needs_auth: true }, { url: 'https://mcp.example.com' })).toBe('needs-auth')

    const now = 1_000_000
    expect(shouldNotify(null, 'needs-auth', 0, now)).toBe(true)
    expect(shouldNotify(null, 'needs-auth', now + 5000, now)).toBe(false)
    expect(shouldNotify('needs-auth', 'needs-auth', now + 5000, now)).toBe(false)
    expect(shouldNotify('ok', 'needs-auth', now + 5000, now)).toBe(true)
  })

  it('surfaces needs-auth from runtime status and completes REST OAuth flow without WS RPC', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/mcp/servers/scys-mcp/auth') && init?.method === 'POST') {
        return new Response(JSON.stringify({
          flow_id: 'flow-1',
          server_name: 'scys-mcp',
          status: 'authorization_required',
          authorization_url: 'https://auth.example.com/oauth?state=1',
          error: null,
        }), { status: 200 })
      }
      if (url.includes('/api/mcp/oauth/flows/flow-1')) {
        return new Response(JSON.stringify({
          flow_id: 'flow-1',
          server_name: 'scys-mcp',
          status: 'approved',
          authorization_url: null,
          error: null,
        }), { status: 200 })
      }
      if (url.includes('/api/mcp/servers/scys-mcp/test') && init?.method === 'POST') {
        return new Response(JSON.stringify({ ok: true, tools: [{ name: 'search', description: 'Search docs' }] }), { status: 200 })
      }
      if (url.includes('/api/mcp/servers')) {
        return new Response(JSON.stringify({
          servers: [{
            name: 'scys-mcp',
            transport: 'http',
            url: 'https://scys.example.com/mcp',
            auth: 'oauth',
            enabled: true,
            source: 'config',
          }],
        }), { status: 200 })
      }
      return new Response('{}', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const request = vi.fn(async (method: string) => {
      if (method === 'mcp.servers.status') {
        return { servers: [{ name: 'scys-mcp', status: 'failed', needs_auth: true, error: 'no cached tokens found' }] }
      }
      return { ok: true }
    })

    render(<McpPanel profile="default" request={request} />)
    expect(await screen.findByText('待认证')).toBeTruthy()
    expect(screen.getByText('需要处理')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /查看 scys-mcp/ }))
    expect(await screen.findByText(/需要完成 OAuth 授权/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '去授权' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/mcp/servers/scys-mcp/auth'), expect.objectContaining({ method: 'POST' })))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/mcp/oauth/flows/flow-1'), expect.anything()))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/mcp/servers/scys-mcp/test'), expect.objectContaining({ method: 'POST' })))
    expect(request).not.toHaveBeenCalledWith('mcp.servers.oauth.start', expect.anything())
  })
})

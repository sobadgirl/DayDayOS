import {
  buildHermesWebSocketUrl,
  JsonRpcGatewayClient,
  type ConnectionState,
  type GatewayEvent,
  type ServerRequestHandler
} from '@hermes/shared'
import { HermesAuthError } from '../auth'
import { connectionTimeout } from '../hermes-health'

export type GatewayConfig = {
  wsUrl?: string
  authParam?: string
  authValue?: string
  /** Relative browser endpoint used by the Webapp surface. */
  ticketPath?: string
}

export class HermesLiteGateway {
  private readonly client: JsonRpcGatewayClient

  constructor(private readonly config: GatewayConfig = {}) {
    this.client = new JsonRpcGatewayClient({
      requestIdPrefix: 'lite',
      closedErrorMessage: 'Hermes Gateway 已断开',
      connectErrorMessage: '无法连接 Hermes Gateway',
      notConnectedErrorMessage: 'Hermes Gateway 尚未连接'
    })
  }

  get state(): ConnectionState {
    return this.client.connectionState
  }

  async connect(): Promise<void> {
    const explicitAuth = this.config.authParam && this.config.authValue
      ? [this.config.authParam, this.config.authValue] as const
      : undefined
    let url: string

    if (this.config.wsUrl) {
      // Keep an explicit native/remote endpoint working, while still allowing
      // a configured token or ticket to be appended without leaking it into
      // the rest of the application.
      if (this.config.wsUrl.startsWith('/')) {
        url = buildHermesWebSocketUrl({ path: this.config.wsUrl, authParam: explicitAuth })
      } else try {
        const parsed = new URL(this.config.wsUrl, window.location.href)
        if (explicitAuth) parsed.searchParams.set(explicitAuth[0], explicitAuth[1])
        url = parsed.toString()
      } catch {
        url = this.config.wsUrl
      }
    } else {
      const ticketPath = this.config.ticketPath ?? '/api/webapp/socket-ticket?socket=gateway'
      let response: Response
      try {
        response = await fetch(ticketPath, { method: 'POST', credentials: 'include', signal: connectionTimeout() })
      } catch {
        throw new Error('无法连接 Hermes 服务，请检查服务是否运行后重试。')
      }
      if (response.status === 401 || response.status === 403) {
        throw new HermesAuthError('Hermes 登录状态已失效，请重新登录。', response.status)
      }
      if (!response.ok) throw new Error(`Hermes 暂时无法建立连接（HTTP ${response.status}），请稍后重试。`)
      let payload: unknown
      try { payload = await response.json() }
      catch { throw new Error('Hermes 返回了无效的连接票据，请重试。') }
      const ticket = payload && typeof payload === 'object' && 'ticket' in payload ? payload.ticket : undefined
      if (typeof ticket !== 'string' || !ticket.trim()) {
        throw new Error('Hermes 没有返回有效的连接票据，请重试。')
      }

      url = buildHermesWebSocketUrl({ path: '/api/ws', authParam: ['ticket', ticket] })
    }
    await this.client.connect(url)
  }

  request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    // Compression summarizes with the model before it answers.
    const timeout = method === 'prompt.submit' ? 1_800_000 : method === 'session.mutate' && params.operation === 'compress' ? 600_000
      : method === 'approval.respond' ? 300_000 : undefined
    return this.client.request<T>(method, params, timeout)
  }

  onRequest(handler: ServerRequestHandler): () => void {
    return this.client.onRequest(handler)
  }

  onEvent(handler: (event: GatewayEvent) => void): () => void {
    return this.client.onEvent(handler)
  }

  onState(handler: (state: ConnectionState) => void): () => void {
    return this.client.onState(handler)
  }

  close(): void {
    this.client.close()
  }
}

export function gatewayConfigFromEnv(): GatewayConfig {
  const env = import.meta.env as Record<string, string | undefined>
  return {
    wsUrl: env.VITE_HERMES_WS_URL,
    authParam: env.VITE_HERMES_AUTH_PARAM,
    authValue: env.VITE_HERMES_AUTH_VALUE,
    ticketPath: env.VITE_HERMES_TICKET_PATH
  }
}


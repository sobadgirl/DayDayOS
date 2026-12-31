import { randomUUID } from 'node:crypto'
import { managedRuntimeId, privateWebappLink } from './hermes.mjs'

const proofHeader = 'x-daydayos-request'
const sessionHeader = 'x-hermes-session-token'
const failed = { native: true, ok: false, error: '未能连接本机 Hermes，请检查 Webapp 状态后重新连接。' }

export function isPrivateOrigin(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      && url.origin === value && !url.username && !url.password
  } catch { return false }
}

function ticketFrom(link, target) {
  if (!link) return
  const url = new URL(link)
  if (url.origin !== target || url.username || url.password || url.pathname !== '/webapp/launch' || url.search) return
  const tickets = new URLSearchParams(url.hash.slice(1)).getAll('ticket')
  if (tickets.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(tickets[0])) return tickets[0]
}

/**
 * A private Webapp still requires a valid session. Its launch link and token
 * never leave the main process. The loopback proxy is reachable outside the
 * app, so only a single request from the owning window can use each proof.
 */
export function registerWebappAuth({ ipcMain, assertAppSender, origin, getTarget, isLocalBackend, webRequest,
  launch = privateWebappLink, request = fetch }) {
  let generation = 0, active, pending
  const proofs = new Map()
  const current = entry => entry && generation === entry.generation && getTarget() === entry.target &&
    !entry.frame.isDestroyed() && entry.sender.mainFrame === entry.frame
  const close = () => {
    generation++
    active = pending = undefined
    proofs.clear()
  }

  async function authenticate(entry) {
    const valid = () => current(entry) && isLocalBackend()
    const timeout = managedRuntimeId(entry.target) ? 20000 : 8000
    const call = async (path, options) => {
      if (!valid()) throw new Error()
      const response = await request(entry.target + path, {
        redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeout), ...options,
      })
      if (!valid()) throw new Error()
      return response
    }
    const health = await call('/api/health')
    if (!health.ok) return failed
    const info = await health.json()
    if (info?.ok !== true || info.auth_required !== false) return { native: false }

    const me = token => call('/api/auth/me', token ? { headers: { [sessionHeader]: token } } : {})
    const previous = current(active) && active.frame === entry.frame ? active.token : undefined
    const identity = await me(previous)
    if (identity.ok) return { native: true, ok: true }
    if (identity.status !== 401 || !valid()) return failed
    active = undefined
    proofs.clear()

    const ticket = ticketFrom(await launch(entry.target, valid), entry.target)
    if (!ticket || !valid()) return failed
    const exchange = await call('/webapp/window-session', {
      method: 'POST', headers: { Origin: entry.target, 'X-Hermes-Window-Ticket': ticket },
    })
    if (!exchange.ok) return failed
    const token = (await exchange.json())?.token
    if (typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) return failed
    const verified = await me(token)
    if (!verified.ok || (await verified.json())?.provider !== 'loopback' || !valid()) return failed
    active = { ...entry, token }
    return { native: true, ok: true }
  }

  ipcMain.handle('desktop:authenticate-local', (event) => {
    assertAppSender(event)
    return connect(event.sender, event.senderFrame)
  })

  function connect(sender, frame) {
    const target = getTarget()
    if (!isLocalBackend() || !isPrivateOrigin(target)) return { native: false }
    if (pending && current(pending) && pending.frame === frame) return pending.task
    const entry = { generation, target, frame, sender }
    if (!current(entry)) return failed
    const task = authenticate(entry).catch(() => failed).finally(() => {
      if (pending?.task === task) pending = undefined
    })
    pending = { ...entry, task }
    return task
  }

  function proofFor(sender, url, method) {
    if (!current(active) || sender !== active.sender) return
    const parsed = new URL(url)
    if (parsed.origin !== origin || !parsed.pathname.startsWith('/api/')) return
    // No child-window handoff is needed by DayDayOS.
    const path = decodeURIComponent(parsed.pathname).replace(/\/+$/, '')
    if (path === '/api/webapp/window-ticket' || path === '/api/health') return
    const proof = randomUUID()
    if (proofs.size >= 1024) proofs.delete(proofs.keys().next().value)
    proofs.set(proof, { url: parsed.pathname + parsed.search, method, expires: Date.now() + 30000 })
    return proof
  }

  webRequest.onBeforeSendHeaders({ urls: ['http://127.0.0.1/*'] }, (details, done) => {
    const { requestHeaders, frame, initiatorOrigin } = details
    if (active && frame === active.frame && details.webContentsId === active.sender.id &&
        (!initiatorOrigin || initiatorOrigin === origin) && details.resourceType !== 'subFrame') {
      try {
        const proof = proofFor(active.sender, details.url, details.method)
        if (proof) requestHeaders[proofHeader] = proof
      } catch { return done({ cancel: true }) }
    }
    done({ requestHeaders })
  })

  // session.fetch from file and presentation IPC has no renderer frame.
  async function fetchForWindow(sender, url, options) {
    const method = options.method ?? 'GET'
    const waiting = pending
    if (waiting?.sender === sender && current(waiting)) {
      await waiting.task
      if (!current(waiting)) return new Response(null, { status: 409 })
    }
    options.signal?.throwIfAborted()
    const session = active
    const send = proof => sender.session.fetch(url, proof
      ? { ...options, headers: { ...options.headers, [proofHeader]: proof } } : options)
    const proof = proofFor(sender, url, method)
    const response = await send(proof)
    // 仅刷新已认证窗口过期的本机会话。每次状态检查最多重试一次，写入和权限拒绝不重放。
    if (response.status !== 401 || !proof || method !== 'GET' || new URL(url).pathname !== '/api/fs/stat' ||
        !current(session) || options.signal?.aborted) return response
    if (active === session || pending?.frame === session.frame) {
      await connect(sender, session.frame)
    }
    if (!current(session) || active?.frame !== session.frame || active.token === session.token || options.signal?.aborted) return response
    const retry = proofFor(sender, url, method)
    if (!retry) return response
    void response.body?.cancel().catch(() => {})
    return send(retry)
  }

  function authorize(req, target) {
    const proof = req.headers[proofHeader]
    delete req.headers[proofHeader]
    if (proof === undefined) return true
    const grant = proofs.get(proof)
    proofs.delete(proof)
    if (!grant || !current(active) || target !== active.target || grant.expires < Date.now() ||
        grant.method !== req.method || grant.url !== req.url) return false
    req.headers[sessionHeader] = active.token
    return true
  }
  return { authorize, fetchForWindow, close }
}

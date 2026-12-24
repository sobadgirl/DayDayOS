import { createServer } from 'node:http'
import httpProxy from 'http-proxy-3'
import sirv from 'sirv'

const FORWARDED = /^\/(api|auth|login)(\/|\?|$)/

/**
 * Serves the built web client and forwards its same-origin calls (HTTP and WebSocket) to the Hermes
 * backend, doing what the Vite proxy does in development (see vite.config.ts). `api` returns the backend
 * currently chosen, so switching connection needs no new local server.
 */
export async function startServer({ root, port, api }) {
  let host = `127.0.0.1:${port}`
  let origin = `http://${host}`
  const proxy = httpProxy.createProxyServer({ changeOrigin: true, ws: true, cookieDomainRewrite: '' })
  const dropBrowserOrigin = request => {
    for (const header of ['origin', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest']) request.removeHeader(header)
  }
  proxy.on('proxyReq', dropBrowserOrigin)
  proxy.on('proxyReqWs', dropBrowserOrigin)
  proxy.on('error', (_error, _request, target) => {
    if (!target || !('writeHead' in target)) { target?.destroy(); return }
    if (!target.headersSent) target.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
    target.end('无法连接 Hermes 后端')
  })
  // Forwarding removes Origin, so check it here first: only this app's own pages may use the proxy.
  const trusted = request => request.headers.host === host && (!request.headers.origin || request.headers.origin === origin)
  const files = sirv(root, { etag: true })
  const server = createServer((request, response) => {
    if (!trusted(request)) { response.writeHead(403); response.end(); return }
    if (FORWARDED.test(request.url)) proxy.web(request, response, { target: api() })
    else files(request, response, () => { response.writeHead(404); response.end('Not found') })
  })
  server.on('upgrade', (request, socket, head) => {
    if (!trusted(request) || !FORWARDED.test(request.url)) { socket.destroy(); return }
    proxy.ws(request, socket, head, { target: api() })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const actualPort = server.address()?.port ?? port
  host = `127.0.0.1:${actualPort}`
  origin = `http://${host}`
  return { origin, port: actualPort, server }
}

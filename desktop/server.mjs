import { createServer } from 'node:http'
import httpProxy from 'http-proxy-3'
import sirv from 'sirv'

const FORWARDED = /^\/(api|auth|login)(\/|\?|$)/

/**
 * Serves the built web client and forwards its same-origin calls (HTTP and WebSocket) to the Hermes
 * backend, doing what the Vite proxy does in development (see vite.config.ts). `api` returns the backend
 * currently chosen, so switching connection needs no new local server.
 */
export async function startServer({ root, port, api, media, authorize }) {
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
  const files = sirv(root, {
    etag: true,
    setHeaders(response, pathname) {
      // Never let Electron heuristically cache the app shell across upgrades on a fixed localhost port.
      if (pathname === '/' || pathname.endsWith('.html')) {
        response.setHeader('Cache-Control', 'no-store')
      } else {
        response.setHeader('Cache-Control', 'no-cache')
      }
    },
  })
  const sockets = new Set()
  const server = createServer((request, response) => {
    if (!trusted(request)) { response.writeHead(403); response.end(); return }
    const clip = /^\/__daydayos_media\/([a-f0-9-]{36})$/.exec(request.url)
    if (clip && media) { void media(clip[1], request, response); return }
    if (FORWARDED.test(request.url)) {
      const target = api()
      // 本机演示文稿发出后若恰逢后端切换，不能将正文转给新的连接。
      const expected = request.headers['x-daydayos-target']
      if (expected && expected !== new URL(target).origin) { response.writeHead(409); response.end(); return }
      delete request.headers['x-daydayos-target']
      if (authorize && !authorize(request, target)) { response.writeHead(409); response.end(); return }
      proxy.web(request, response, { target })
    }
    else files(request, response, () => { response.writeHead(404); response.end('Not found') })
  })
  server.on('upgrade', (request, socket, head) => {
    if (!trusted(request) || !FORWARDED.test(request.url)) { socket.destroy(); return }
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    proxy.ws(request, socket, head, { target: api() })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const actualPort = server.address()?.port ?? port
  host = `127.0.0.1:${actualPort}`
  origin = `http://${host}`
  return { origin, port: actualPort, server, closeSockets: () => { for (const socket of sockets) socket.destroy() } }
}

import { cpSync, existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { pptFrame } from './scripts/ppt-frame.ts'

const TARGET_COOKIE = 'daydayos_target'

function parseTargetCookie(cookieHeader: string | undefined, fallback: string): string {
  if (!cookieHeader) return fallback
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() !== TARGET_COOKIE) continue
    try {
      const url = new URL(decodeURIComponent(part.slice(index + 1).trim()))
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash) {
        return url.href.replace(/\/$/, '')
      }
    } catch { /* ignore invalid cookie value */ }
  }
  return fallback
}

function stripTargetCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined
  const kept = cookieHeader.split(';').map(part => part.trim()).filter(part => part && !part.startsWith(`${TARGET_COOKIE}=`))
  return kept.length ? kept.join('; ') : undefined
}

const hermesApiProxy = (defaultTarget: string) => {
  let proxyInstance: { web: (req: IncomingMessage, res: ServerResponse, options: { target: string; changeOrigin: boolean }, callback?: (err: Error) => void) => void } | null = null
  return {
    target: defaultTarget,
    changeOrigin: true,
    ws: true,
    async bypass(req: IncomingMessage, res: ServerResponse | undefined) {
      const target = parseTargetCookie(req.headers.cookie, defaultTarget)
      if (target === defaultTarget || !res || !proxyInstance) return undefined
      return await new Promise<string>(resolve => {
        const done = () => resolve(req.url || '/')
        res.once('finish', done)
        res.once('close', done)
        proxyInstance!.web(req, res, { target, changeOrigin: true }, err => {
          if (!res.headersSent) {
            res.statusCode = 502
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ detail: `无法连接到目标 Hermes（${target}）：${err.message}` }))
          }
          done()
        })
      })
    },
    configure(proxy: { web: (req: IncomingMessage, res: ServerResponse, options: { target: string; changeOrigin: boolean }, callback?: (err: Error) => void) => void; on: (event: string, listener: (request: { removeHeader: (name: string) => void; setHeader: (name: string, value: string) => void }, req?: IncomingMessage) => void) => void }) {
      proxyInstance = proxy
      const sanitize = (request: { removeHeader: (name: string) => void; setHeader: (name: string, value: string) => void }, req?: IncomingMessage) => {
        // The local development proxy is the trusted same-origin boundary. Hermes'
        // Webapp listener checks these Fetch Metadata headers when it accepts a
        // cookie-authenticated write, so forwarding the browser's 5180 values would
        // make a request proxied to the 9120 listener look cross-origin.
        for (const header of ['origin', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest']) request.removeHeader(header)
        const cleanedCookie = stripTargetCookie(req?.headers.cookie)
        if (cleanedCookie) request.setHeader('cookie', cleanedCookie)
        else request.removeHeader('cookie')
      }
      proxy.on('proxyReq', sanitize)
      proxy.on('proxyReqWs', sanitize)
    }
  }
}

/** Excalidraw 字体和 PDF.js 的字符映射、字体、解码器复制到 public，由本应用提供，不向外部请求。 */
const bundledAssets = () => ({
  name: 'bundled-viewer-assets',
  writeBundle({ dir }: { dir?: string }) {
    if (!dir) return
    for (const pkg of ['pptx-react-viewer', 'ooxml-core', 'ooxml-ui']) {
      const source = fileURLToPath(new URL(`./node_modules/${pkg}/`, import.meta.url))
      for (const name of ['LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES']) {
        if (existsSync(source + name)) cpSync(source + name, `${dir}/licenses/${pkg}/${name}`)
      }
    }
  },
  buildStart() {
    for (const [from, to] of [
      ['@excalidraw/excalidraw/dist/prod/fonts', 'excalidraw-assets/fonts'],
      ['pdfjs-dist/cmaps', 'pdfjs-assets/cmaps'],
      ['pdfjs-dist/standard_fonts', 'pdfjs-assets/standard_fonts'],
      ['pdfjs-dist/wasm', 'pdfjs-assets/wasm'],
    ]) {
      const target = fileURLToPath(new URL(`./public/${to}`, import.meta.url))
      if (!existsSync(target)) cpSync(fileURLToPath(new URL(`./node_modules/${from}`, import.meta.url)), target, { recursive: true })
    }
  }
})

/** Validates remote Hermes backend URLs for the browser-stored target without mutating global server state. */
const remoteTargetSwitch = (initialOrigin: string, proxyMaps: Record<string, { target: string }>[]) : Plugin => {
  const attach = (middlewares: { use: (path: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void }) => {
    middlewares.use('/__hermes/target', (req, res) => {
      if (req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ url: parseTargetCookie(req.headers.cookie, initialOrigin) }))
        return
      }
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.end()
        return
      }
      let raw = ''
      req.on('data', chunk => { raw += String(chunk); if (raw.length > 8192) req.destroy() })
      req.on('end', () => {
        void (async () => {
          try {
            const parsed = JSON.parse(raw || '{}') as { url?: unknown }
            const text = typeof parsed.url === 'string' ? parsed.url.trim() : ''
            let url: URL
            try { url = new URL(text) } catch { res.statusCode = 400; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ detail: '请填写 http:// 或 https:// 开头的 Hermes 地址。' })); return }
            if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ detail: '请填写 http:// 或 https:// 开头的 Hermes 地址。' }))
              return
            }
            const normalized = url.href.replace(/\/$/, '')
            try {
              const probe = await fetch(`${normalized}/api/auth/providers`, { signal: AbortSignal.timeout(4000) })
              if (probe.status >= 500) {
                res.statusCode = 502
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ detail: '连接不上这个地址。请确认远程 Hermes 已启动、开启了 Web 访问，并且网络可达。' }))
                return
              }
            } catch {
              res.statusCode = 502
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ detail: '连接不上这个地址。请确认远程 Hermes 已启动、开启了 Web 访问，并且网络可达。' }))
              return
            }
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: true, url: normalized }))
          } catch {
            res.statusCode = 400
            res.end()
          }
        })()
      })
    })
  }
  const attachWsTarget = (httpServer: { prependListener: (event: string, listener: (req: IncomingMessage) => void) => void } | null | undefined) => {
    httpServer?.prependListener('upgrade', (req: IncomingMessage) => {
      const target = parseTargetCookie(req.headers.cookie, initialOrigin)
      for (const map of proxyMaps) {
        for (const entry of Object.values(map)) entry.target = target
      }
    })
  }
  return {
    name: 'remote-target-switch',
    configureServer(server) { attach(server.middlewares); attachWsTarget(server.httpServer) },
    configurePreviewServer(server) { attach(server.middlewares); attachWsTarget(server.httpServer) },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_HERMES_')
  const apiOrigin = process.env.VITE_HERMES_API_ORIGIN ?? env.VITE_HERMES_API_ORIGIN ?? 'http://127.0.0.1:9120'
  const devProxy = {
    // Keep the app's browser origin stable while routing all Hermes API
    // and WebSocket traffic through the authenticated Webapp listener.
    // Hermes rejects cookie-authenticated writes from a foreign Origin, so
    // the proxy removes the browser Origin as well. Hermes treats a missing
    // Origin as a same-origin local request; forwarding 5180 would be
    // rejected when the configured Webapp public URL is a tunnel hostname.
    '/api': hermesApiProxy(apiOrigin),
    '/auth': hermesApiProxy(apiOrigin),
    '/login': hermesApiProxy(apiOrigin)
  }
  const previewProxy = {
    '/api': hermesApiProxy(apiOrigin),
    '/auth': hermesApiProxy(apiOrigin),
    '/login': hermesApiProxy(apiOrigin)
  }
  return {
  plugins: [react(), bundledAssets(), pptFrame(), remoteTargetSwitch(apiOrigin, [devProxy, previewProxy])],
  // 上游批注插件（整仓依赖 document-comments）从 `obsidian` 取用的少量接口由本应用的适配器提供。
  resolve: { alias: { obsidian: fileURLToPath(new URL('./src/features/doc-comments/obsidian/index.ts', import.meta.url)) } },
  // 它以 TypeScript 源码发布：不做预打包，测试时一起转译。上游自带测试单独运行：npm run test:comments-upstream。
  optimizeDeps: { exclude: ['document-comments'] },
  test: {
    exclude: [...configDefaults.exclude, '.runtime/**', 'desktop/release/**'],
    server: { deps: { inline: [/document-comments/] } },
  },
  server: {
    host: '127.0.0.1',
    port: 5180,
    proxy: devProxy
  },
  preview: {
    host: '127.0.0.1',
    port: 5180,
    proxy: previewProxy
  },
  build: {
    target: 'es2022'
  }
  }
})

import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import type { Plugin } from 'vite'

const entry = fileURLToPath(new URL('../src/features/viewers/ppt-frame.tsx', import.meta.url))
const devPath = '/__daydayos/ppt-frame.js'

// 不透明来源的沙箱不能直接导入站点的 ESM。将引擎、样式、中文词典一起编译为独立脚本。
async function bundle() {
  const output = await build({
    entryPoints: [entry], bundle: true, write: false, minify: true,
    platform: 'browser', format: 'iife', target: 'es2022', jsx: 'automatic',
    loader: { '.css': 'text' },
    // AI 面板是可选的延迟导入。这里禁用联网协作和 AI，不随演示文件加载这些 SDK。
    external: ['@ai-sdk/react', 'ai'],
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': 'document.baseURI' },
  })
  return output.outputFiles[0].text
}

export function pptFrame(): Plugin {
  let dev = false
  let pending: Promise<string> | undefined
  return {
    name: 'daydayos-ppt-frame',
    configResolved(config) { dev = config.command === 'serve' },
    resolveId(id) { if (id === 'virtual:ppt-frame-url') return '\0' + id },
    async load(id) {
      if (id !== '\0virtual:ppt-frame-url') return
      if (dev) return `export default '${devPath}'`
      const ref = this.emitFile({ type: 'asset', name: 'ppt-frame.js', source: await bundle() })
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`
    },
    configureServer(server) {
      server.middlewares.use(devPath, async (_req, res, next) => {
        try {
          const code = await (pending ??= bundle())
          res.setHeader('Content-Type', 'text/javascript')
          res.setHeader('Cache-Control', 'no-cache')
          res.end(code)
        } catch (error) { pending = undefined; next(error) }
      })
    },
    handleHotUpdate({ file, server }) {
      if (!/\/viewers\/ppt-(frame|download)[.]/.test(file)) return
      pending = undefined
      server.ws.send({ type: 'full-reload' })
    },
  }
}

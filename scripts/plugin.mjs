#!/usr/bin/env node
/**
 * Assembles the Hermes plugin in plugin-dist/daydayos. The web client goes to dashboard/app with
 * relative asset paths, so the gateway can serve it under /dashboard-plugins/daydayos/app/:
 *
 *   npm run plugin                 type-check, build the web client and assemble
 *   npm run plugin -- --install    also copy it to <HERMES_HOME>/plugins/daydayos
 *
 * Installing does not enable it; run `hermes plugins enable daydayos` once.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SKIP_COPY_NAMES = new Set([
  '__pycache__',
  '.files.jsonl',
  '.files.index.jsonl',
  '.index.jsonl',
  '.trash.jsonl',
  '.trash.index.jsonl',
  'dbase.sqlite',
  'dbase.sqlite-wal',
  'dbase.sqlite-shm',
  'refs.sqlite',
  'refs.sqlite-wal',
  'refs.sqlite-shm',
  'query.sqlite',
  'query.sqlite-wal',
  'query.sqlite-shm',
  '.DS_Store',
])
const FRONT_RE = /^(\uFEFF?)(---[ \t]*(\r?\n))(?:([\s\S]*?)(\r?\n))?((?:---|\.\.\.)[ \t]*)(?=\r?\n|$)/
const ID_LINE_RE = /^_id:[ \t]*/

/** Skip bytecode and doc-store index/cache files when assembling the plugin bundle. */
export function shouldCopyPluginFile(source) {
  const name = basename(source)
  return !SKIP_COPY_NAMES.has(name) && !name.endsWith('.pyc')
}

/** Remove top-level `_id` from a Markdown file's leading YAML frontmatter without touching the body. */
export function stripFrontmatterId(text) {
  const match = FRONT_RE.exec(text)
  if (!match || match[4] === undefined) return text
  const [full, bom, openLine, , body, bodyTrail, closingLine] = match
  const block = body + bodyTrail
  const segments = block.match(/[^\r\n]*(?:\r?\n)/g) ?? []
  const kept = segments.filter(line => !ID_LINE_RE.test(line))
  if (kept.length === segments.length) return text
  const after = text.slice(full.length)
  // Guard against a horizontal rule followed by prose that happens to contain a column-0 `_id:` line.
  if (kept.some(line => /^[^\s#-][^\r\n:]*$/.test(line.replace(/\r?\n$/, '')))) return text
  if (kept.every(line => line.trim() === '')) {
    const trimmedAfter = after.startsWith('\r\n') ? after.slice(2) : after.startsWith('\n') ? after.slice(1) : after
    return bom + trimmedAfter
  }
  return bom + openLine + kept.join('') + closingLine + after
}

/** Recursively strip frontmatter `_id` from `.md`/`.markdown` files under `dir`. */
export function stripIdsInDir(dir) {
  if (!existsSync(dir)) return 0
  let updated = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      updated += stripIdsInDir(fullPath)
    } else if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) {
      const before = readFileSync(fullPath, 'utf8')
      const after = stripFrontmatterId(before)
      if (after !== before) {
        writeFileSync(fullPath, after, 'utf8')
        updated += 1
      }
    }
  }
  return updated
}

function buildPlugin() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const out = join(root, 'plugin-dist/daydayos')
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

  function run(args) {
    if (spawnSync(npm, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) process.exit(1)
  }

  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, 'desktop'), { recursive: true })
  run(['run', 'typecheck'])
  run(['exec', '--', 'vite', 'build', '--base=./', '--outDir', join(out, 'dashboard/app'), '--emptyOutDir'])
  for (const file of ['plugin.yaml', '__init__.py', 'dashboard/manifest.json', 'dashboard/noop.js', 'dashboard/plugin_api.py', 'dashboard/hub_client.py', 'dashboard/sessions_api.py']) cpSync(join(root, 'plugin', file), join(out, file))
  cpSync(join(root, 'plugin/skills'), join(out, 'skills'), { recursive: true, filter: shouldCopyPluginFile })
  const stripped = stripIdsInDir(join(out, 'skills'))
  if (stripped > 0) console.log(`已移除 ${stripped} 篇构建产物 Markdown 的 _id。`)
  // 文档存储层（编号、索引、同名跟随、引用、复制）是 plugin_api.py 旁边的 Python 包；不带上缓存字节码或索引缓存。
  cpSync(join(root, 'plugin/dashboard/doc_store'), join(out, 'dashboard/doc_store'), { recursive: true, filter: shouldCopyPluginFile })
  for (const file of ['main.mjs', 'server.mjs', 'hermes.mjs', 'preload.cjs', 'connect.html', 'connect.js', 'icon.png', 'THIRD-PARTY-NOTICES.txt', 'package.json', 'package-lock.json']) {
    cpSync(join(root, 'desktop', file), join(out, 'desktop', file))
  }
  cpSync(join(root, 'desktop/build'), join(out, 'desktop/build'), { recursive: true })
  console.log(`\n插件已生成：${out}`)

  if (process.argv.includes('--install')) {
    const hermesHome = process.env.HERMES_HOME || join(homedir(), '.hermes')
    const target = join(hermesHome, 'plugins/daydayos')
    rmSync(target, { recursive: true, force: true })
    cpSync(out, target, { recursive: true })
    console.log(`已复制到 ${target}。首次使用请执行：hermes plugins enable daydayos`)

    // 同步替换所有已存在 plugins/daydayos 的 profile 副本（含同名 skill，跳过软链及用户已删除的 profile）。
    const profilesDir = join(hermesHome, 'profiles')
    if (existsSync(profilesDir)) {
      let synced = 0
      for (const entry of readdirSync(profilesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const profileTarget = join(profilesDir, entry.name, 'plugins/daydayos')
        if (!existsSync(profileTarget)) continue
        try {
          if (lstatSync(profileTarget).isSymbolicLink()) continue
        } catch {
          continue
        }
        rmSync(profileTarget, { recursive: true, force: true })
        cpSync(out, profileTarget, { recursive: true })
        synced += 1
      }
      if (synced > 0) console.log(`已同步替换 ${synced} 个已有 profile 的 daydayos 副本（含同名 skill）。`)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  buildPlugin()
}

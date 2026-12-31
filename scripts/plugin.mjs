#!/usr/bin/env node
/**
 * Assembles the Hermes plugin in plugin-dist/daydayos. The web client goes to dashboard/app with
 * relative asset paths, so the gateway can serve it under /dashboard-plugins/daydayos/app/:
 *
 *   npm run plugin                 type-check, build the web client and assemble
 *   npm run plugin -- --install    also copy it to <HERMES_HOME>/plugins/daydayos and add missing skills to ~/.agents/skills
 *
 * Installing does not enable it; run `hermes plugins enable daydayos` once.
 */
import { installMainPlugin } from '../desktop/plugin-install.mjs'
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
  'index.sqlite',
  'index.sqlite-wal',
  'index.sqlite-shm',
  'logs.sqlite',
  'logs.sqlite-wal',
  'logs.sqlite-shm',
  'vectors.sqlite',
  'vectors.sqlite-wal',
  'vectors.sqlite-shm',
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
  return !SKIP_COPY_NAMES.has(name) && !name.endsWith('.pyc') && !name.endsWith('.lock')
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

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }

/** Install missing skills only. All existing names, files and junctions belong to the user. */
export function syncSkillsToAgentsDir(skillsSourceDir, agentsSkillsDir = join(homedir(), '.agents', 'skills')) {
  if (!existsSync(skillsSourceDir)) return { synced: 0, skipped: [], targetDir: agentsSkillsDir }
  mkdirSync(agentsSkillsDir, { recursive: true })
  let synced = 0
  const skipped = []
  for (const entry of readdirSync(skillsSourceDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const sourceSkillDir = join(skillsSourceDir, entry.name)
    const destSkillDir = join(agentsSkillsDir, entry.name)
    if (lstatSync(destSkillDir, { throwIfNoEntry: false })) {
      skipped.push(entry.name)
      continue
    }
    // Exclusive mkdirSync guarantees destSkillDir is brand-new and empty; Node 24 cpSync
    // rejects an already-created destination directory when errorOnExist is true.
    mkdirSync(destSkillDir, { mode: 0o700 })
    cpSync(sourceSkillDir, destSkillDir, { recursive: true, force: true, filter: shouldCopyPluginFile })
    stripIdsInDir(destSkillDir)
    synced += 1
  }
  return { synced, skipped, targetDir: agentsSkillsDir }
}

function isMainModule() {
  if (!process.argv[1]) return false
  const entryUrl = pathToFileURL(resolve(process.argv[1])).href
  return process.platform === 'win32'
    ? import.meta.url.toLowerCase() === entryUrl.toLowerCase()
    : import.meta.url === entryUrl
}

async function buildPlugin() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const out = join(root, 'plugin-dist', 'daydayos')
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

  function run(args) {
    if (spawnSync(npm, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) process.exit(1)
  }

  rmSync(out, RM_OPTIONS)
  mkdirSync(join(out, 'desktop'), { recursive: true })
  run(['run', 'typecheck'])
  // Use a cwd-relative outDir so cmd.exe (shell: true on Windows) does not split paths containing spaces.
  run(['exec', '--', 'vite', 'build', '--base=./', '--outDir', join('plugin-dist', 'daydayos', 'dashboard', 'app'), '--emptyOutDir'])
  for (const file of ['plugin.yaml', '__init__.py', 'dashboard/manifest.json', 'dashboard/noop.js', 'dashboard/plugin_api.py', 'dashboard/hub_client.py', 'dashboard/sessions_api.py', 'dashboard/references_api.py', 'dashboard/provider_import.py']) cpSync(join(root, 'plugin', file), join(out, file))
  cpSync(join(root, 'plugin', 'skills'), join(out, 'skills'), { recursive: true, filter: shouldCopyPluginFile })
  const stripped = stripIdsInDir(join(out, 'skills'))
  if (stripped > 0) console.log(`已移除 ${stripped} 篇构建产物 Markdown 的 _id。`)
  // 文档存储层（编号、索引、同名跟随、引用、复制）是 plugin_api.py 旁边的 Python 包；不带上缓存字节码或索引缓存。
  cpSync(join(root, 'plugin', 'dashboard', 'doc_store'), join(out, 'dashboard', 'doc_store'), { recursive: true, filter: shouldCopyPluginFile })
  for (const file of ['main.mjs', 'server.mjs', 'hermes.mjs', 'hermes-runtime.lock.json', 'bundled-runtime.mjs', 'bundled-fingerprint.mjs', 'plugin-install.mjs', 'setup.mjs', 'webapp-auth.mjs', 'local-file.mjs', 'file-read-error.mjs', 'local-file-ipc.mjs', 'ppt-file.mjs', 'ppt-ipc.mjs', 'preload.cjs', 'icon.png', 'THIRD-PARTY-NOTICES.txt', 'package.json', 'package-lock.json']) {
    cpSync(join(root, 'desktop', file), join(out, 'desktop', file))
  }
  // The optional "hermes daydayos" command already runs inside the user's Hermes.
  // Its cache has the web assets but no source tree or second copy of Hermes.
  const file = join(out, 'desktop', 'package.json')
  const client = JSON.parse(readFileSync(file, 'utf8'))
  client.daydayosStandaloneClient = true
  client.scripts = { pack: client.scripts.pack }
  delete client.build.afterPack
  writeFileSync(file, JSON.stringify(client, null, 2) + '\n')
  cpSync(join(root, 'desktop', 'build'), join(out, 'desktop', 'build'), { recursive: true })
  console.log(`\n插件已生成：${out}`)

  if (process.argv.includes('--install')) {
    const hermesHome = process.env.HERMES_HOME || (process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'hermes')
      : join(homedir(), '.hermes'))
    const backup = await installMainPlugin(hermesHome, out)
    console.log('已安装 DayDayOS 主插件。其他助手的插件保持不变。')
    if (backup) console.log('旧插件已保存在', backup)
    else console.log('首次使用请执行 hermes plugins enable daydayos')
    const { synced: skillsSynced, skipped: skillsSkipped, targetDir: agentsSkillsDir } = syncSkillsToAgentsDir(join(out, 'skills'))
    if (skillsSynced > 0) console.log(`已同步 ${skillsSynced} 个 skill 到 ${agentsSkillsDir}。`)
    if (skillsSkipped.length > 0) console.log(`已保留已有 skill：${skillsSkipped.join('、')}（位于 ${agentsSkillsDir}）。`)
  }
}

if (isMainModule()) {
  await buildPlugin()
}

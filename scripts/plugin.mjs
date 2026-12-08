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
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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
for (const file of ['plugin.yaml', '__init__.py', 'dashboard/manifest.json', 'dashboard/noop.js', 'dashboard/plugin_api.py']) cpSync(join(root, 'plugin', file), join(out, file))
for (const file of ['main.mjs', 'server.mjs', 'hermes.mjs', 'preload.cjs', 'connect.html', 'connect.js', 'package.json', 'package-lock.json']) {
  cpSync(join(root, 'desktop', file), join(out, 'desktop', file))
}
console.log(`\n插件已生成：${out}`)

if (process.argv.includes('--install')) {
  const target = join(process.env.HERMES_HOME || join(homedir(), '.hermes'), 'plugins/daydayos')
  rmSync(target, { recursive: true, force: true })
  cpSync(out, target, { recursive: true })
  console.log(`已复制到 ${target}。首次使用请执行：hermes plugins enable daydayos`)
}

#!/usr/bin/env node
/**
 * One command from a fresh copy of the source to a running desktop app, like `hermes desktop`:
 *
 *   npm run desktop                   install what is missing, build, package, open
 *   npm run desktop -- --build-only   stop after packaging
 *
 * The app is built for this machine only: no developer certificate, notarisation or auto update.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const desktop = join(root, 'desktop')
const windows = process.platform === 'win32', mac = process.platform === 'darwin'
const npm = windows ? 'npm.cmd' : 'npm'
const fail = message => { console.error(`\n${message}`); process.exit(1) }
const target = process.argv.slice(2).find(arg => arg.startsWith('--dist='))?.slice(7)
const host = mac ? 'mac' : windows ? 'win' : 'linux'
if (target && target !== host) fail(`内置运行环境需要在目标平台上打包。当前环境可执行 npm run dist:${host}。`)

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || major === 22 && minor < 12) fail(`需要 Node 22.12 或更高版本，当前是 ${process.versions.node}。`)

function run(label, command, args, cwd, env) {
  console.log(`\n==> ${label}`)
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env }, shell: windows && command === npm })
  if (result.status !== 0) fail(`${label}失败。`)
}

/** Reinstalls only when the lockfile changed since the last install. */
function install(label, directory) {
  const marker = join(directory, 'node_modules/.package-lock.json')
  if (existsSync(marker) && statSync(marker).mtimeMs >= statSync(join(directory, 'package-lock.json')).mtimeMs) return
  run(label, npm, ['ci'], directory)
}

install('安装网页依赖', root)
install('安装桌面依赖（首次会下载 Electron）', desktop)
// All entry points run the same desktop build:assets lifecycle before packaging.
const extra = process.argv.includes('--isolated-output') ? ['--', '--config.directories.output=release/bundled'] : []
run('打包应用', npm, ['run', target ? `dist:${target}` : 'pack', ...extra], desktop, { CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
if (target) process.exit(0)

const arch = process.arch === 'arm64' ? '-arm64' : ''
const built = join(desktop, 'release', extra.length ? 'bundled' : '', mac ? `mac${arch}/DayDayOS.app` : windows ? `win${arch}-unpacked/DayDayOS.exe` : `linux${arch}-unpacked/daydayos`)
if (!existsSync(built)) fail(`打包结束但没有找到应用：${built}`)
// As Hermes does for local rebuilds, an ad-hoc signature lets macOS run the freshly assembled bundle.
if (mac) run('本机临时签名', 'codesign', ['--force', '--deep', '--sign', '-', built], root)
console.log(`\n应用已生成：${built}`)

if (!process.argv.includes('--build-only')) {
  if (mac) spawnSync('open', [built], { stdio: 'inherit' })
  else spawn(built, [], { detached: true, stdio: 'ignore' }).unref()
}

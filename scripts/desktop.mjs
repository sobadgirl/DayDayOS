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
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const desktop = join(root, 'desktop')
const windows = process.platform === 'win32', mac = process.platform === 'darwin'
const npm = windows ? 'npm.cmd' : 'npm'
const fail = message => { console.error(`\n${message}`); process.exit(1) }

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
run('构建网页', npm, ['run', 'build'], root)
run('构建插件产物', npm, ['run', 'plugin'], root)
// electron-builder v27 rejects `-c.extraResources[0]...` dot-path array flags; pass a temp config file instead
// so desktop/package.json stays valid when copied into plugin-dist/daydayos/desktop/.
const tempConfigDir = mkdtempSync(join(tmpdir(), 'daydayos-pack-'))
try {
  const pkg = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'))
  const packConfig = join(tempConfigDir, 'electron-builder.json')
  writeFileSync(packConfig, JSON.stringify({
    ...pkg.build,
    extraResources: [
      { from: '../dist', to: 'web' },
      { from: '../plugin-dist/daydayos', to: 'plugin' },
    ],
  }, null, 2))
  run('打包应用', npm, ['run', 'pack', '--', '--config', packConfig], desktop, { CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
} finally {
  rmSync(tempConfigDir, { recursive: true, force: true })
}

const arch = process.arch === 'arm64' ? '-arm64' : ''
const built = join(desktop, 'release', mac ? `mac${arch}/DayDayOS.app` : windows ? `win${arch}-unpacked/DayDayOS.exe` : `linux${arch}-unpacked/daydayos`)
if (!existsSync(built)) fail(`打包结束但没有找到应用：${built}`)
// As Hermes does for local rebuilds, an ad-hoc signature lets macOS run the freshly assembled bundle.
if (mac) run('本机临时签名', 'codesign', ['--force', '--deep', '--sign', '-', built], root)
console.log(`\n应用已生成：${built}`)

if (!process.argv.includes('--build-only')) {
  if (mac) spawnSync('open', [built], { stdio: 'inherit' })
  else spawn(built, [], { detached: true, stdio: 'ignore' }).unref()
}

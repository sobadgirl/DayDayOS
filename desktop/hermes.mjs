/**
 * Finding, installing and starting the Hermes on this computer, following official Desktop
 * (apps/desktop/electron: main.ts resolveHermesBackend, bootstrap-runner.ts, local-gateway.ts).
 * Nothing here stops Hermes: the gateway it starts is detached and keeps running after the app quits.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const windows = process.platform === 'win32'
const INSTALL_SCRIPT = 'https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh'
const DEFAULT_PORT = 9120

export const hermesHome = () => process.env.HERMES_HOME
  || (windows ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'hermes') : join(homedir(), '.hermes'))
const installRoot = () => join(hermesHome(), 'hermes-agent')

/** A double-clicked app gets a bare PATH; Hermes and the gateway it starts need the user's own. */
let pathPromise
function userPath() {
  pathPromise ??= new Promise(resolve => {
    const fallback = [process.env.PATH, join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(delimiter)
    if (windows) return resolve(process.env.PATH ?? '')
    execFile(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n__PATH__%s" "$PATH"'], { timeout: 8000 }, (_error, stdout) => {
      const found = String(stdout).split('\n__PATH__')[1]?.trim()
      resolve(found ? `${found}${delimiter}${fallback}` : fallback)
    })
  })
  return pathPromise
}

async function environment() {
  return { ...process.env, PATH: await userPath(), HERMES_HOME: hermesHome() }
}

/** Runs one bounded CLI call. The result keeps the tail of both streams. */
async function run(command, args, { timeout = 30000, onLine } = {}) {
  const env = await environment()
  return new Promise(resolve => {
    const child = spawn(command, args, { env, cwd: homedir(), windowsHide: true, shell: windows && /\.(cmd|bat)$/i.test(command), stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    const collect = (chunk, error) => {
      const text = chunk.toString()
      if (error) stderr = (stderr + text).slice(-8000)
      else stdout = (stdout + text).slice(-65536)
      for (const line of text.split(/\r?\n/)) if (line.trim()) onLine?.(clean(line))
    }
    child.stdout.on('data', chunk => collect(chunk, false))
    child.stderr.on('data', chunk => collect(chunk, true))
    const timer = setTimeout(() => child.kill(), timeout)
    child.on('error', error => { clearTimeout(timer); resolve({ code: 1, stdout, stderr: String(error.message) }) })
    child.on('close', code => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr }) })
  })
}

/** Strips terminal colours and anything that signs a browser in (one-use launch links). */
const clean = text => String(text).replace(/\u001b\[[0-9;]*m/g, '').replace(/https?:\/\/\S*(ticket|token)=\S*/gi, '<登录链接已隐藏>')

/** The first candidate that answers `--version`, or null when Hermes is not installed. */
export async function findHermes() {
  const names = windows ? ['hermes.exe', 'hermes.cmd'] : ['hermes']
  const directories = [join(installRoot(), '.hermes/bin'), join(homedir(), '.local/bin'), ...(await userPath()).split(delimiter)]
  const candidates = [process.env.HERMES_DESKTOP_HERMES, ...directories.flatMap(directory => names.map(name => join(directory, name)))]
  for (const command of new Set(candidates.filter(Boolean))) {
    if (!existsSync(command)) continue
    if ((await run(command, ['--version'], { timeout: 30000 })).code === 0) return command
  }
  return null
}

async function config(command, key) {
  const result = await run(command, ['config', 'get', key])
  return result.code === 0 ? result.stdout.trim().split(/\r?\n/).pop() : ''
}

/** Whether a Hermes answers at this address; any non-5xx answer to the sign-in listing counts. */
export async function reachable(origin) {
  try {
    const response = await fetch(`${origin.replace(/\/$/, '')}/api/auth/providers`, { signal: AbortSignal.timeout(4000) })
    return response.status < 500
  } catch { return false }
}

export async function localStatus() {
  const command = await findHermes()
  if (!command) return { installed: false, running: false, webapp: false, origin: `http://127.0.0.1:${DEFAULT_PORT}`, home: installRoot(), canInstall: !windows }
  const [enabled, port] = await Promise.all([config(command, 'webapp.enabled'), config(command, 'webapp.port')])
  const origin = `http://127.0.0.1:${Number(port) || DEFAULT_PORT}`
  return { installed: true, running: await reachable(origin), webapp: enabled.toLowerCase() === 'true', origin, home: installRoot(), canInstall: !windows, command }
}

/**
 * Starts the installed Hermes if it is not already serving. `hermes webapp` builds the page bundle when
 * stale and ensures the gateway as a detached process, so it outlives this app.
 */
export async function startLocal(report) {
  let status = await localStatus()
  if (!status.installed) throw new Error('本机没有安装 Hermes。')
  if (status.running) return status.origin
  if (!status.webapp) {
    report('开启 Hermes 的 Web 访问（webapp.enabled）')
    const result = await run(status.command, ['config', 'set', 'webapp.enabled', 'true'])
    if (result.code !== 0) throw new Error(clean(result.stderr || result.stdout).trim() || '无法开启 webapp.enabled。')
  }
  report('在后台启动 Hermes（首次可能需要构建，要几分钟）')
  const result = await run(status.command, ['webapp', '--no-open'], { timeout: 600000, onLine: report })
  report('等待 Hermes 就绪')
  for (let attempt = 0; attempt < 60; attempt += 1) {
    status = { ...status, running: await reachable(status.origin) }
    if (status.running) return status.origin
    if (result.code !== 0) break
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  const detail = clean(`${result.stdout}\n${result.stderr}`).trim().split(/\r?\n/).slice(-6).join('\n')
  throw new Error(`Hermes 没有启动成功。可以在终端运行 hermes gateway restart 后重试。\n${detail}`)
}

/** Official Desktop's first-launch bootstrap: download the installer and drive it stage by stage. */
export async function installHermes(report) {
  if (windows) throw new Error('Windows 暂不支持在应用内安装，请按 Hermes 官方文档安装后重试。')
  report('下载官方安装脚本')
  const response = await fetch(INSTALL_SCRIPT, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error(`下载安装脚本失败（HTTP ${response.status}）。`)
  const directory = await mkdtemp(join(tmpdir(), 'hermes-install-'))
  const script = join(directory, 'install.sh')
  try {
    await writeFile(script, await response.text(), { mode: 0o700 })
    const pin = ['--dir', installRoot(), '--hermes-home', hermesHome()]
    const lastJson = (text, accept) => {
      for (const line of text.split(/\r?\n/).reverse()) {
        try { const value = JSON.parse(line); if (value && accept(value)) return value } catch { /* not the frame */ }
      }
      return null
    }
    const listing = await run('/bin/bash', [script, '--manifest', ...pin], { timeout: 60000 })
    const manifest = lastJson(listing.stdout, value => Array.isArray(value.stages))
    if (listing.code !== 0 || !manifest) throw new Error(`读取安装步骤失败。\n${clean(listing.stderr).trim()}`)
    for (const [index, stage] of manifest.stages.entries()) {
      const label = `安装 ${index + 1}/${manifest.stages.length}：${stage.title ?? stage.name}`
      report(label)
      const result = await run('/bin/bash', [script, '--stage', stage.name, '--non-interactive', '--json', ...pin],
        { timeout: 1800000, onLine: line => { if (!line.startsWith('{')) report(`${label}\n${line}`) } })
      const frame = lastJson(result.stdout, value => typeof value.ok === 'boolean' && typeof value.stage === 'string')
      if (!frame?.ok) throw new Error(`${label} 失败。\n${clean(frame?.reason ?? frame?.error ?? result.stderr).trim().slice(-600)}`)
    }
  } finally { await rm(directory, { recursive: true, force: true }) }
}

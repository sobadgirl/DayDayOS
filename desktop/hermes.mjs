/**
 * Finding, installing and starting the Hermes on this computer, following official Desktop
 * (apps/desktop/electron: main.ts resolveHermesBackend, bootstrap-runner.ts, local-gateway.ts).
 * Nothing here stops Hermes: the gateway it starts is detached and keeps running after the app quits.
 */
import { execFile, spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const windows = process.platform === 'win32'
const INSTALL_SCRIPT_SH = 'https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh'
const INSTALL_SCRIPT_PS1 = 'https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.ps1'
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

async function resolveSystemProxy() {
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy) {
    return {}
  }
  try {
    const { app, session } = await import('electron')
    if (!app?.isReady?.()) return {}
    const resolved = await session.defaultSession.resolveProxy('https://github.com')
    // Electron returns e.g. "PROXY 127.0.0.1:1082; DIRECT" or "SOCKS5 127.0.0.1:1082"
    const first = String(resolved || '').split(';').map(s => s.trim()).find(s => /^(PROXY|HTTPS|SOCKS5?)\s+/i.test(s))
    if (!first) return {}
    const [kind, hostPort] = first.split(/\s+/, 2)
    if (!hostPort) return {}
    const scheme = /^SOCKS5/i.test(kind) ? 'socks5' : /^SOCKS/i.test(kind) ? 'socks4' : /^HTTPS/i.test(kind) ? 'https' : 'http'
    const url = `${scheme}://${hostPort}`
    if (scheme.startsWith('socks')) return { ALL_PROXY: url, all_proxy: url }
    return { HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url }
  } catch { return {} }
}

let proxyPromise
async function environment() {
  proxyPromise ??= resolveSystemProxy()
  const [pathValue, proxyEnv] = await Promise.all([userPath(), proxyPromise])
  return {
    GIT_HTTP_LOW_SPEED_LIMIT: '1000',
    GIT_HTTP_LOW_SPEED_TIME: '60',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.version',
    GIT_CONFIG_VALUE_0: 'HTTP/1.1',
    UV_CONCURRENT_DOWNLOADS: '4',
    UV_HTTP_TIMEOUT: '120',
    ...process.env,
    ...proxyEnv,
    PATH: pathValue,
    HERMES_HOME: hermesHome(),
  }
}

/** Runs one bounded CLI call. The result keeps the tail of both streams. */
async function run(command, args, { timeout = 30000, onLine } = {}) {
  const env = await environment()
  return new Promise(resolve => {
    const child = spawn(command, args, {
      env,
      cwd: homedir(),
      detached: !windows,
      windowsHide: true,
      shell: windows && /\.(cmd|bat)$/i.test(command),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = '', stderr = '', outBuf = '', errBuf = ''
    let timedOut = false
    const emitLine = raw => {
      const line = clean(raw).trim()
      if (line) onLine?.(line)
    }
    const collect = (chunk, error) => {
      const text = chunk.toString()
      if (error) {
        stderr = (stderr + text).slice(-8000)
        errBuf += text
        const parts = errBuf.split(/[\r\n]+/)
        errBuf = parts.pop() ?? ''
        for (const p of parts) emitLine(p)
      } else {
        stdout = (stdout + text).slice(-65536)
        outBuf += text
        const parts = outBuf.split(/[\r\n]+/)
        outBuf = parts.pop() ?? ''
        for (const p of parts) emitLine(p)
      }
    }
    child.stdout.on('data', chunk => collect(chunk, false))
    child.stderr.on('data', chunk => collect(chunk, true))
    const killTree = () => {
      timedOut = true
      if (!child.pid) return
      if (windows) {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      } else {
        try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* exited */ } }
      }
    }
    const timer = setTimeout(killTree, timeout)
    child.on('error', error => { clearTimeout(timer); resolve({ code: 1, stdout, stderr: String(error.message) }) })
    child.on('close', code => {
      clearTimeout(timer)
      if (outBuf) emitLine(outBuf)
      if (errBuf) emitLine(errBuf)
      const timeoutNote = timedOut ? `\n执行超时（超过 ${Math.round(timeout / 1000)} 秒未完成）。` : ''
      resolve({ code: timedOut ? 1 : (code ?? 1), stdout, stderr: stderr + timeoutNote })
    })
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
  if (!command) return { installed: false, running: false, webapp: false, origin: `http://127.0.0.1:${DEFAULT_PORT}`, home: installRoot(), canInstall: true }
  const [enabled, port] = await Promise.all([config(command, 'webapp.enabled'), config(command, 'webapp.port')])
  const origin = `http://127.0.0.1:${Number(port) || DEFAULT_PORT}`
  return { installed: true, running: await reachable(origin), webapp: enabled.toLowerCase() === 'true', origin, home: installRoot(), canInstall: true, command }
}

function bundledPluginSource() {
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'plugin') : null,
    join(import.meta.dirname, '../plugin-dist/daydayos'),
  ].filter(Boolean)
  return candidates.find(dir => existsSync(join(dir, 'plugin.yaml'))) ?? null
}

function readPluginVersion(dir) {
  try {
    const match = readFileSync(join(dir, 'plugin.yaml'), 'utf8').match(/^version:\s*(.+)$/m)
    return match ? match[1].trim().replace(/^["']|["']$/g, '') : ''
  } catch { return '' }
}

async function isDayDayOSPluginEnabled(command, profileName) {
  const prefix = profileName ? ['-p', profileName] : []
  const [enabledRes, disabledRes] = await Promise.all([
    run(command, [...prefix, 'config', 'get', 'plugins.enabled', '--json'], { timeout: 180000 }),
    run(command, [...prefix, 'config', 'get', 'plugins.disabled', '--json'], { timeout: 180000 }),
  ])
  const parseList = res => {
    if (res.code !== 0) return []
    try {
      const value = JSON.parse(res.stdout)
      return Array.isArray(value) ? value : []
    } catch { return [] }
  }
  const enabled = parseList(enabledRes)
  const disabled = parseList(disabledRes)
  return enabled.includes('daydayos') && !disabled.includes('daydayos')
}

const SEEDED_CONFIG_KEY = 'plugins.entries.daydayos.settings.seeded'

async function isDayDayOSPluginSeeded(command, profileName) {
  const prefix = profileName ? ['-p', profileName] : []
  const res = await run(command, [...prefix, 'config', 'get', SEEDED_CONFIG_KEY, '--json'], { timeout: 180000 })
  if (res.code !== 0) return false
  try {
    return JSON.parse(res.stdout) === true
  } catch { return false }
}

async function ensurePluginForHome(command, profileName, homeDir, source, sourceVersion, report) {
  let changed = false
  const pluginsDir = join(homeDir, 'plugins')
  const target = join(pluginsDir, 'daydayos')
  const alreadySeeded = await isDayDayOSPluginSeeded(command, profileName)

  if (source) {
    const targetExists = existsSync(join(target, 'plugin.yaml'))
    const targetVersion = readPluginVersion(target)
    const hasWeb = existsSync(join(target, 'dashboard/app/index.html'))
    // Only install fresh if never seeded before; if already seeded, only upgrade an existing install.
    const shouldCopy = (!alreadySeeded && (!hasWeb || !targetVersion))
      || (targetExists && (!hasWeb || (sourceVersion && sourceVersion !== targetVersion)))
    if (shouldCopy) {
      report(profileName ? `为 ${profileName} 同步 DayDayOS 插件` : '安装 DayDayOS 插件')
      await mkdir(pluginsDir, { recursive: true })
      await rm(target, { recursive: true, force: true })
      await cp(source, target, { recursive: true })
      changed = true
    }
  }

  if (!alreadySeeded) {
    const prefix = profileName ? ['-p', profileName] : []
    if (existsSync(join(target, 'plugin.yaml')) && !(await isDayDayOSPluginEnabled(command, profileName))) {
      report(profileName ? `为 ${profileName} 启用 DayDayOS 插件` : '启用 DayDayOS 插件')
      const result = await run(command, [...prefix, 'plugins', 'enable', 'daydayos'], { timeout: 600000, onLine: report })
      if (result.code !== 0) {
        throw new Error(clean(result.stderr || result.stdout).trim() || '启用 DayDayOS 插件失败。')
      }
      changed = true
    }
    await run(command, [...prefix, 'config', 'set', SEEDED_CONFIG_KEY, 'true'], { timeout: 180000 })
  }
  return changed
}

/**
 * Ensures the DayDayOS Hermes plugin is installed and enabled once per profile
 * (persisted in `<profile>/config.yaml` under `plugins.entries.daydayos.settings.seeded`
 * so profile export/backup/cloning preserve it and manual removal/disabling is respected).
 * Returns true when the default profile's plugin was newly installed or updated so a running gateway can restart.
 */
export async function ensureDayDayOSPlugin(command, report) {
  const source = bundledPluginSource()
  const sourceVersion = source ? readPluginVersion(source) : ''
  const defaultChanged = await ensurePluginForHome(command, null, hermesHome(), source, sourceVersion, report)

  const profilesDir = join(hermesHome(), 'profiles')
  if (existsSync(profilesDir)) {
    for (const entry of readdirSync(profilesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      await ensurePluginForHome(command, entry.name, join(profilesDir, entry.name), source, sourceVersion, report)
    }
  }
  return defaultChanged
}

/**
 * Starts the installed Hermes if it is not already serving. `hermes webapp` builds the page bundle when
 * stale and ensures the gateway as a detached process, so it outlives this app.
 */
function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

export async function startLocal(report) {
  let status = await localStatus()
  if (!status.installed) throw new Error('本机没有安装 Hermes。')
  const pluginChanged = await ensureDayDayOSPlugin(status.command, report)
  if (status.running) {
    if (pluginChanged) {
      report('重启 Hermes Gateway 以加载 DayDayOS 插件')
      await run(status.command, ['gateway', 'restart'], { timeout: 60000, onLine: report })
    }
    return status.origin
  }
  if (!status.webapp) {
    report('开启 Hermes 的 Web 访问（webapp.enabled）')
    const result = await run(status.command, ['config', 'set', 'webapp.enabled', 'true'])
    if (result.code !== 0) throw new Error(clean(result.stderr || result.stdout).trim() || '无法开启 webapp.enabled。')
  }
  report('在后台启动 Hermes（首次可能需要构建，要几分钟）')
  let result = await run(status.command, ['webapp', '--no-open'], { timeout: 600000, onLine: report })
  if (result.code !== 0 && /EADDRINUSE|address already in use|端口.*占用|already in use/i.test(`${result.stdout}\n${result.stderr}`)) {
    const nextPort = await findFreePort()
    if (nextPort > 0) {
      report(`端口被占用，改用新端口 ${nextPort} 并重试`)
      await run(status.command, ['config', 'set', 'webapp.port', String(nextPort)])
      status = { ...status, origin: `http://127.0.0.1:${nextPort}` }
      result = await run(status.command, ['webapp', '--no-open'], { timeout: 600000, onLine: report })
    }
  }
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

async function getFetch() {
  try {
    const { net } = await import('electron')
    if (net?.fetch) return net.fetch.bind(net)
  } catch { /* non-electron test context */ }
  return fetch
}

/**
 * Downloads the latest Hermes release tarball instead of cloning 659k git objects.
 * Returns true if `installRoot()` was populated and `install.sh --stage repository` can be skipped.
 */
async function fastDownloadRepository(emit, log) {
  if (existsSync(join(installRoot(), 'pyproject.toml'))) {
    log('检测到已有 Hermes 代码目录，跳过重复下载。')
    return true
  }
  const fetchImpl = await getFetch()
  log('正在查询 Hermes 最新稳定版本…')
  const latestRes = await fetchImpl('https://github.com/NousResearch/hermes-agent/releases/latest', {
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
  })
  const tagMatch = String(latestRes.url || '').match(/\/releases\/tag\/([^/?#]+)$/)
  const tag = tagMatch?.[1]
  if (!tag) return false

  const tarballUrl = `https://github.com/NousResearch/hermes-agent/archive/refs/tags/${encodeURIComponent(tag)}.tar.gz`
  log(`正在下载 Hermes ${tag} 源码包（跳过完整 Git 历史以加速安装）…`)
  const res = await fetchImpl(tarballUrl, { signal: AbortSignal.timeout(600000) })
  if (!res.ok || !res.body) return false

  const total = Number(res.headers.get('content-length') || 0)
  const tmpDir = await mkdtemp(join(tmpdir(), 'hermes-tar-'))
  const archive = join(tmpDir, `${tag}.tar.gz`)
  try {
    const writer = createWriteStream(archive)
    const reader = res.body.getReader()
    let received = 0
    let lastEmit = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        received += value.byteLength
        if (!writer.write(value)) await new Promise(r => writer.once('drain', r))
        const now = Date.now()
        if (now - lastEmit >= 350) {
          lastEmit = now
          const mb = (received / 1048576).toFixed(1)
          if (total > 0) {
            const pct = Math.min(100, Math.round((received / total) * 100))
            const totalMb = (total / 1048576).toFixed(1)
            emit({ type: 'live', line: `正在下载 Hermes ${tag}：${pct}%（${mb} / ${totalMb} MB）` })
          } else {
            emit({ type: 'live', line: `正在下载 Hermes ${tag}：已下载 ${mb} MB` })
          }
        }
      }
    }
    await new Promise((resolve, reject) => {
      writer.on('finish', resolve)
      writer.on('error', reject)
      writer.end()
    })
    emit({ type: 'live', line: `正在解压 Hermes ${tag}…` })
    log(`下载完成（${(received / 1048576).toFixed(1)} MB），正在解压到 ${installRoot()}…`)
    await mkdir(installRoot(), { recursive: true })
    const extract = await run('tar', ['-xzf', archive, '--strip-components=1', '-C', installRoot()], { timeout: 180000 })
    if (extract.code !== 0 || !existsSync(join(installRoot(), 'pyproject.toml'))) {
      await rm(installRoot(), { recursive: true, force: true })
      return false
    }
    log(`✓ Hermes ${tag} 已就绪`)
    return true
  } catch (error) {
    log(`源码包快速下载未成功，将回退到官方 git 方式：${clean(error?.message ?? error)}`)
    await rm(installRoot(), { recursive: true, force: true })
    return false
  } finally {
    await rm(tmpDir, { recursive: true, force: true })
  }
}

/** Official Desktop's first-launch bootstrap: download the installer and drive it stage by stage. */
export async function installHermes(report) {
  const emit = payload => report?.(payload)
  const log = line => { if (line) emit({ type: 'log', line: clean(line) }) }
  emit({
    type: 'stages',
    stages: [
      { id: 'fetch-manifest', title: '获取官方安装清单', status: 'running' },
      { id: 'hermes-runtime', title: '安装 Hermes 运行环境', status: 'pending' },
      { id: 'daydayos-plugin', title: '安装并启用 DayDayOS 插件', status: 'pending' },
    ],
  })
  log('正在下载官方安装脚本…')
  const scriptUrl = windows ? INSTALL_SCRIPT_PS1 : INSTALL_SCRIPT_SH
  const fetchImpl = await getFetch()
  const response = await fetchImpl(scriptUrl, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) {
    const msg = `下载安装脚本失败（HTTP ${response.status}）。`
    emit({ type: 'stage', id: 'fetch-manifest', status: 'error', error: msg })
    throw new Error(msg)
  }
  const directory = await mkdtemp(join(tmpdir(), 'hermes-install-'))
  const script = join(directory, windows ? 'install.ps1' : 'install.sh')
  try {
    await writeFile(script, await response.text(), windows ? undefined : { mode: 0o700 })
    const pinArgs = windows
      ? ['-InstallDir', installRoot(), '-HermesHome', hermesHome()]
      : ['--dir', installRoot(), '--hermes-home', hermesHome()]
    const runScript = (args, options) => windows
      ? run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], options)
      : run('/bin/bash', [script, ...args], options)
    const lastJson = (text, accept) => {
      for (const line of text.split(/\r?\n/).reverse()) {
        try { const value = JSON.parse(line); if (value && accept(value)) return value } catch { /* not the frame */ }
      }
      return null
    }
    const listing = await runScript([windows ? '-Manifest' : '--manifest', ...pinArgs], {
      timeout: 60000,
      onLine: line => { if (!line.startsWith('{')) log(line) },
    })
    const manifest = lastJson(listing.stdout, value => Array.isArray(value.stages))
    if (listing.code !== 0 || !manifest) {
      const msg = `读取安装步骤失败。\n${clean(listing.stderr).trim()}`.trim()
      emit({ type: 'stage', id: 'fetch-manifest', status: 'error', error: msg })
      throw new Error(msg)
    }

    const stages = [
      { id: 'fetch-manifest', title: '获取官方安装清单', status: 'done' },
      ...manifest.stages.map(s => ({ id: s.name, title: s.title ?? s.name, status: 'pending' })),
      { id: 'daydayos-plugin', title: '安装并启用 DayDayOS 插件', status: 'pending' },
    ]
    emit({ type: 'stages', stages })

    for (const stage of manifest.stages) {
      emit({ type: 'stage', id: stage.name, status: 'running' })
      if (stage.name === 'repository') {
        const fastOk = await fastDownloadRepository(emit, log)
        if (fastOk) {
          emit({ type: 'stage', id: stage.name, status: 'done' })
          continue
        }
      }
      const stageArgs = windows
        ? ['-Stage', stage.name, '-NonInteractive', '-Json', ...pinArgs]
        : ['--stage', stage.name, '--non-interactive', '--json', ...pinArgs]
      // install.sh writes detailed git/pip progress to $HERMES_HOME/logs/install.log rather than stdout.
      const installLog = join(hermesHome(), 'logs', 'install.log')
      let logOffset = existsSync(installLog) ? statSync(installLog).size : 0
      let lastTail = ''
      const tailTimer = setInterval(() => {
        try {
          if (!existsSync(installLog)) return
          const size = statSync(installLog).size
          if (size <= logOffset) return
          const start = Math.max(logOffset, size - 4096)
          logOffset = size
          const stream = createReadStream(installLog, { start, end: size - 1, encoding: 'utf8' })
          let chunk = ''
          stream.on('data', d => { chunk += d })
          stream.on('end', () => {
            const lines = chunk.split(/[\r\n]+/).map(s => clean(s).trim()).filter(Boolean)
            const latest = lines[lines.length - 1]
            if (latest && latest !== lastTail) {
              lastTail = latest
              emit({ type: 'live', line: latest })
            }
          })
        } catch { /* ignore transient log read errors */ }
      }, 600)
      let result
      try {
        result = await runScript(stageArgs, {
          timeout: 3600000,
          onLine: line => { if (!line.startsWith('{')) log(line) },
        })
      } finally {
        clearInterval(tailTimer)
      }
      const frame = lastJson(result.stdout, value => typeof value.ok === 'boolean' && typeof value.stage === 'string')
      if (!frame?.ok) {
        const msg = `${stage.title ?? stage.name} 失败。\n${clean(frame?.reason ?? frame?.error ?? result.stderr).trim().slice(-600)}`.trim()
        emit({ type: 'stage', id: stage.name, status: 'error', error: msg })
        throw new Error(msg)
      }
      emit({ type: 'stage', id: stage.name, status: 'done' })
    }
  } finally { await rm(directory, { recursive: true, force: true }) }

  emit({ type: 'stage', id: 'daydayos-plugin', status: 'running' })
  try {
    const command = await findHermes()
    if (!command) throw new Error('Hermes 安装完成但未找到可执行文件，请检查安装目录。')
    await ensureDayDayOSPlugin(command, msg => log(msg))
    emit({ type: 'stage', id: 'daydayos-plugin', status: 'done' })
  } catch (error) {
    const msg = String(error?.message ?? error)
    emit({ type: 'stage', id: 'daydayos-plugin', status: 'error', error: msg })
    throw error
  }
  emit({ type: 'done' })
}

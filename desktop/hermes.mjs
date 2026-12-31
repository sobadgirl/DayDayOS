/**
 * Finding, installing and starting the Hermes on this computer, following official Desktop
 * (apps/desktop/electron: main.ts resolveHermesBackend, bootstrap-runner.ts, local-gateway.ts).
 * Nothing here stops Hermes: the gateway it starts is detached and keeps running after the app quits.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join, win32 } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createBundledRuntime } from './bundled-runtime.mjs'
import { installMainPlugin, legacySkillSync } from './plugin-install.mjs'

const windows = process.platform === 'win32'
const DEFAULT_PORT = 9120
let bundledRuntime, localSetup

// Even a pre-existing Hermes starts a fresh interpreter on each Windows
// invocation. The first config read on Windows ARM with x64 Python took 86s.
// Bound each call without retrying writes or delaying a user's cancellation.
function localCliTimeout(command, fallback) {
  if (windows) return 120_000
  return bundledRuntime?.uses(command) ? 60_000 : fallback
}

export function hermesHome() {
  if (bundledRuntime) return bundledRuntime.home
  if (process.env.HERMES_HOME) return process.env.HERMES_HOME
  const suffix = process.env.HERMES_DATA_DIR_SUFFIX ?? ''
  const legacy = join(homedir(), '.hermes' + suffix)
  if (!windows) return legacy
  const native = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'hermes' + suffix)
  // Older Windows installers used the profile root. Never move files or
  // merge two installations. Keep a configured native home authoritative.
  if (!suffix && !existsSync(native) && existsSync(join(legacy, 'config.yaml'))) return legacy
  return native
}
const installRoot = () => join(hermesHome(), 'hermes-agent')

// The main process selects the runtime once. In particular, a broken release
// must not silently turn into a network installation or search PATH for a CLI.
export function configureBundledHermes(resources, lockFile = join(import.meta.dirname, 'hermes-runtime.lock.json'), appImageCache) {
  if (bundledRuntime || localSetup) throw new Error('Hermes runtime already selected')
  bundledRuntime = createBundledRuntime(resources, hermesHome(), lockFile, appImageCache)
}

export function managedRuntimeId(origin) {
  try {
    const owner = bundledRuntime?.owner()
    if (owner && origin === `http://127.0.0.1:${owner.port}`) return owner.id
  } catch { /* Unrecognized data must not qualify for automatic startup. */ }
}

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
async function run(command, args, { timeout = 30000, killOnlyCaller = false, installer = false, configStage = false, signal } = {}) {
  signal?.throwIfAborted()
  const bundled = configStage || bundledRuntime?.uses(command)
  const env = bundled ? bundledRuntime.environment() : await environment()
  signal?.throwIfAborted()
  // A normal CLI query can otherwise complete a pending dependency update
  // before the user has agreed to install anything.
  if (!installer) env.HERMES_DISABLE_LAZY_INSTALLS = '1'
  return new Promise(resolve => {
    const batch = windows && /\.(cmd|bat)$/i.test(command)
    const child = spawn(batch ? `"${command}"` : command, args, {
      env,
      cwd: bundled ? hermesHome() : homedir(),
      detached: !windows,
      windowsHide: true,
      shell: batch,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = '', stderr = '', terminating = false
    child.stdout.on('data', chunk => { stdout = (stdout + chunk.toString()).slice(-65536) })
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-8000) })
    const killTree = () => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
      // An ensure timeout must never take a detached gateway down with the CLI.
      if (killOnlyCaller) { child.kill(); return }
      if (windows) {
        const taskkill = win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32/taskkill.exe')
        // Wait for Windows to finish stopping this installation tree before
        // accepting a retry. Never leave a taskkill racing a new CLI process.
        return new Promise(done => {
          execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, error => {
            if (error) child.kill()
            done()
          })
        })
      } else {
        try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* exited */ } }
      }
    }
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }
    const terminate = async timedOut => {
      terminating = true
      cleanup()
      const stopped = killTree()
      // A detached descendant can keep inherited pipes open long after its
      // parent has exited. The user still needs a bounded, retryable result.
      child.stdout.destroy()
      child.stderr.destroy()
      await stopped
      resolve({ code: 1, timedOut, stdout: '', stderr: timedOut ? '执行超时' : '已停止' })
    }
    const cancel = () => terminate(false)
    const timer = setTimeout(() => terminate(true), timeout)
    signal?.addEventListener('abort', cancel, { once: true })
    child.on('error', error => {
      if (terminating) return
      cleanup()
      resolve({ code: 1, stdout, stderr: String(error.message) })
    })
    child.on('close', code => {
      if (terminating) return
      cleanup()
      resolve({ code: code ?? 1, stdout, stderr })
    })
  })
}

/** A just-installed Agent may not yet be on this process's PATH. Avoid launching Hermes.exe (the GUI). */
export function windowsHermesCandidates(home, override, pathValue) {
  const directories = [win32.join(home, 'bin'), ...pathValue.split(';').map(part => part.trim().replace(/^"|"$/g, ''))]
  const commands = directories.flatMap(directory => ['hermes.exe', 'hermes.cmd'].map(name => win32.join(directory, name)))
  return [override, ...commands].filter(command => command && /^[a-z]:[\\/]/i.test(command)
    && !/["%\r\n]/.test(command) && /[\\/](bin|Scripts)[\\/]hermes\.(exe|cmd)$/i.test(command))
}

async function hermesCandidates() {
  // A pre-existing source installation keeps its own CLI. Do not execute
  // unrelated launchers discovered on PATH in a packaged desktop build.
  const pathValue = bundledRuntime ? '' : await userPath()
  const override = process.env.HERMES_DESKTOP_HERMES
  const environments = [join(installRoot(), '.venv'), join(installRoot(), 'venv'), join(hermesHome(), 'venv')]
  const candidates = windows
    ? windowsHermesCandidates(hermesHome(), override, [join(installRoot(), '.hermes/bin'),
      ...environments.map(dir => join(dir, 'Scripts')), pathValue].join(';'))
    : [override, join(installRoot(), '.hermes/bin/hermes'), join(hermesHome(), 'bin/hermes'),
      ...environments.map(dir => join(dir, 'bin/hermes')), join(homedir(), '.local/bin/hermes'),
      ...pathValue.split(delimiter).filter(Boolean).map(directory => join(directory, 'hermes'))]
  return new Set(candidates.filter(command => command && isAbsolute(command)))
}

/** The first Agent that answers `--version`, or null when Hermes is not installed. */
export async function findHermes(signal) {
  if (bundledRuntime) {
    signal?.throwIfAborted()
    // A fresh home is only claimed by explicit setup, never by a connection
    // probe or a request to authenticate a different loopback listener.
    if (!(await statIfPresent(hermesHome()))?.isDirectory() ||
        !(await statIfPresent(join(hermesHome(), 'config.yaml')))?.isFile()) return null
    if (bundledRuntime.owner()) return (await bundledRuntime.ready(signal)).command
  }
  for (const command of await hermesCandidates()) {
    signal?.throwIfAborted()
    if (!existsSync(command)) continue
    const version = await run(command, ['--version'], { timeout: localCliTimeout(command, 30000), signal })
    if (version.code === 0 && /^Hermes Agent v\d/m.test(version.stdout)) return command
  }
  return null
}

/** Whether a Hermes answers at this address; any non-5xx answer to the sign-in listing counts. */
export async function reachable(origin, request = fetch) {
  try {
    const response = await request(`${origin.replace(/\/$/, '')}/api/auth/providers`, { signal: AbortSignal.timeout(4000) })
    return response.status < 500
  } catch { return false }
}

async function localHealth(origin, request, requireAuth = false, timeout = 4000) {
  try {
    const response = await request(`${origin}/api/health`, {
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeout),
    })
    if (response.status === 503) return 'starting'
    const health = response.ok && await response.json()
    if (health?.ok === true && (!requireAuth || health.auth_required === true)) return 'running'
  } catch (error) {
    // Timeouts, redirects and an occupied port are not evidence of a stopped service.
    if (error?.cause?.code === 'ECONNREFUSED') return 'refused'
  }
  return 'unavailable'
}

function loopbackWebapp(settings) {
  if (settings.code !== 0) return
  const { enabled, host, port: configured, public_url: publicUrl, isolate_listener: isolated } = JSON.parse(settings.stdout)
  const port = typeof configured === 'string' && /^\d+$/.test(configured) ? Number(configured) : configured
  if (typeof enabled !== 'boolean' || !['127.0.0.1', 'localhost'].includes(host) ||
      ![false, undefined].includes(isolated) ||
      !Number.isInteger(port) || port < 1 || port > 65535) return
  const requireAuth = publicUrl !== undefined && publicUrl !== ''
  if (requireAuth) {
    if (typeof publicUrl !== 'string' || !URL.canParse(publicUrl)) return
    const url = new URL(publicUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return
  }
  return { enabled, origin: `http://127.0.0.1:${port}`, requireAuth }
}

function privateWebapp(settings) {
  const web = loopbackWebapp(settings)
  return web?.requireAuth ? undefined : web
}

function serving(result, origin) {
  if (result.code !== 0) return false
  // Hermes may append its plain-HTTP browser warning. Never ignore a binding
  // change, a pending disable or a different serving address.
  const [line, note, ...extra] = result.stdout.trim().split(/\r?\n/)
  return line === `Serving at ${origin}` && !extra.length &&
    (!note || note.startsWith('This address is plain HTTP, so the browser turns off '))
}
const gatewayOff = 'The gateway is not running. Run hermes webapp to start it.'

async function ownerAbsent(cli) {
  // --status also reports a failed control socket as stopped. With stdin closed,
  // --serve only reports the owner state and never receives a ticket request.
  const owner = await cli(['gateway', 'tickets', '--serve', '--json'])
  return owner.code === 5 && JSON.parse(owner.stdout)?.error?.code === 'absent'
}

/** Check and, only on request, start the selected local installation. No renderer-supplied addresses or commands. */
export function registerLocalConnection({ ipcMain, assertAppSender, getTarget, isLocalBackend,
  canRediscover = () => false, onDiscovered, canResume = () => false, execute = run, find = findHermes, request = fetch }) {
  let generation = 0, pending, discovery, resumeFrame
  const supported = origin => /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin) &&
    basename(dirname(hermesHome())).toLowerCase() !== 'profiles'

  function selection(event) {
    const frame = event.senderFrame, epoch = generation, selected = getTarget()
    return () => epoch === generation && getTarget() === selected &&
      !frame.isDestroyed() && frame === event.sender.mainFrame
  }

  async function inspect(origin, current, start, signal) {
    const command = await find(signal)
    if (!command || !current()) return 'unavailable'
    // Pin the root used by the Webapp. A sticky CLI profile must not redirect the start.
    const coldStart = windows || bundledRuntime?.uses(command)
    const cli = (args, timeout = localCliTimeout(command, 12000)) => execute(command, ['-p', 'default', ...args],
      { timeout, killOnlyCaller: true, ...(signal && { signal }) })
    const settings = await cli(['config', 'get', 'webapp', '--json'])
    const web = privateWebapp(settings)
    if (!current() || !web?.enabled || web.origin !== origin) return 'unavailable'

    const [status, health] = await Promise.all([cli(['webapp', '--status']), localHealth(origin, request)])
    if (!current()) return 'unavailable'
    if (serving(status, origin) && health === 'running') return 'running'
    async function waitForListener() {
      // On a cold machine the control socket may be up while HTTP still
      // answers 503. Poll health, then re-check ownership before connecting.
      const deadline = Date.now() + 120000
      while (current() && Date.now() < deadline) {
        const state = await localHealth(origin, request, false, 20000)
        if (!current() || state === 'unavailable') break
        if (state === 'running') {
          const verified = await cli(['webapp', '--status'])
          return current() && serving(verified, origin) ? 'running' : 'unavailable'
        }
        await delay(1000, undefined, { signal })
      }
      return 'unavailable'
    }
    if (coldStart && serving(status, origin) && health === 'starting') return waitForListener()
    if (health !== 'refused' || status.code !== 1 || status.stdout.trim() !== gatewayOff ||
        !await ownerAbsent(cli) || !current()) return 'unavailable'
    if (!start) return 'stopped'
    if (bundledRuntime && await legacySkillSync(join(hermesHome(), 'plugins', 'daydayos'))) return 'unavailable'

    // Unlike "webapp --no-open", ensure never enables Web access. --no-replace
    // protects an owner that appeared between the checks and this invocation.
    const result = await cli(['gateway', 'ensure', '--no-replace', '--json', ...(coldStart ? ['--timeout', '360'] : [])],
      coldStart ? 390000 : 75000)
    if (!current() || result.code !== 0 || JSON.parse(result.stdout)?.state !== 'ready') return 'unavailable'
    if (coldStart) return waitForListener()
    const verified = await cli(['webapp', '--status'])
    return current() && serving(verified, origin) && await localHealth(origin, request) === 'running' &&
      current() ? 'running' : 'unavailable'
  }

  function check(event, start) {
    assertAppSender(event)
    const origin = getTarget()
    const frame = event.senderFrame
    const epoch = generation
    if (!isLocalBackend() || !supported(origin)) return 'unavailable'
    const selected = selection(event)
    const current = () => selected() && isLocalBackend()
    if (pending) return pending.frame === frame && pending.generation === epoch && pending.origin === origin ? pending.task : 'unavailable'
    // Only a previously completed, app-owned workspace can resume on launch.
    // A switch, a manual stop or an ambiguous start must not trigger a loop.
    if (!start && epoch === 0 && resumeFrame !== frame && canResume(origin)) {
      resumeFrame = frame
      start = true
    }
    const controller = start ? new AbortController() : undefined
    const task = inspect(origin, current, start, controller?.signal).catch(() => 'unavailable')
    if (start) {
      pending = { generation: epoch, frame, origin, task, controller }
      void task.finally(() => { if (pending?.task === task) pending = undefined })
    }
    return task
  }

  // A newly installed Agent can appear after the first window opened. Verify the
  // unchanged default target only on an explicit origin check, never in the proxy.
  ipcMain.handle('desktop:api-origin', async event => {
    assertAppSender(event)
    const origin = getTarget()
    if (origin === `http://127.0.0.1:${DEFAULT_PORT}` && supported(origin) &&
        !isLocalBackend() && canRediscover()) {
      const frame = event.senderFrame
      if (discovery?.frame !== frame || discovery.epoch !== generation) {
        const current = selection(event)
        const task = inspect(origin, current, false).then(state => {
          if (state !== 'unavailable' && current() && canRediscover()) onDiscovered(origin)
        }).catch(() => {}).finally(() => {
          if (discovery?.task === task) discovery = undefined
        })
        discovery = { frame, epoch: generation, task }
      }
      await discovery.task
    }
    return getTarget()
  })

  // Only an explicit switch may select a different address. The one exception
  // to the reachability check is a confirmed, stopped installation on this PC.
  async function canSelect(event, origin) {
    assertAppSender(event)
    const current = selection(event)
    if (await reachable(origin, request)) return current()
    if (!current() || !supported(origin) || pending) return false
    const state = await inspect(origin, current, false).catch(() => 'unavailable')
    return state === 'stopped' && current()
  }

  ipcMain.handle('desktop:local-connection', event => check(event, false))
  ipcMain.handle('desktop:start-local-connection', async event => ({ ok: await check(event, true) === 'running' }))
  return { canSelect, invalidate: () => { generation++; pending?.controller.abort(); pending = undefined } }
}

/**
 * Only request a link from the already-serving Webapp selected by Desktop.
 * The CLI may also print a public sign-in page. Never log either output stream
 * or send the launch URL to a window, even on failure.
 */
export async function privateWebappLink(origin, current, execute = run, find = findHermes) {
  const command = await find()
  if (!command || !current()) return
  // Both commands have to start the interpreter. Use the same cold
  // start allowance as inspect(), without replaying a window-ticket request.
  const status = await execute(command, ['-p', 'default', 'webapp', '--status'], { timeout: localCliTimeout(command, 12000) })
  if (!current() || status.code !== 0 ||
      !status.stdout.split(/\r?\n/).some(line => line.trim() === `Serving at ${origin}`) ||
      status.stdout.includes('no longer turns the Webapp on')) return
  const launch = await execute(command, ['-p', 'default', 'webapp', '--no-open', '--skip-build'], { timeout: localCliTimeout(command, 20000) })
  if (launch.code !== 0 || !current()) return
  return launch.stdout.split(/\r?\n/).map(line => line.trim()).find(line => line.startsWith(`${origin}/webapp/launch#`))
}

function bundledPluginSource() {
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'plugin') : null,
    join(import.meta.dirname, '../plugin-dist/daydayos'),
  ].filter(Boolean)
  return candidates.find(dir => existsSync(join(dir, 'plugin.yaml'))) ?? null
}

// Official v1.1.2 installer blobs and checkout. Pin BOTH: a release installer
// otherwise resolves a moving branch, and its repository stage can update an
// existing checkout. It must never be used for repair or for an unknown home.
const release = 'd8778557d325ba4ad5c7da02ec9717c7e7b72e66'
const setupFailed = '暂时无法读取这台电脑上的 Hermes 设置。请点「重新检查」。'
const existingHome = '发现已有的 Hermes 文件，无法安全安装。请联系安装人员检查，原文件已保留。'
const restartRequired = '本机服务尚未加载新设置。请先保存工作，等任务结束后重新启动 Hermes，再点「重新检查」。'
const pluginConflict = '已有的 DayDayOS 插件不完整或已被停用。请联系安装人员检查插件，原文件已保留。'
const bundleMissing = '安装包缺少 DayDayOS 插件，请重新下载完整的桌面安装包。'
const runtimeMissing = '安装文件不完整，请重新下载并安装 DayDayOS。已有文件会保留。'
const connectionFailed = '暂时连不上这台电脑上的工作台。请稍后点「重新检查」。'
const blocked = (error = setupFailed, step = 'inspect') => ({ state: 'blocked', step, error })
const installSteps = {
  prerequisites: '正在检查安装条件…',
  repository: '正在下载 Hermes…',
  venv: '正在安装 Hermes…',
  'python-deps': '正在下载并安装所需文件，请保持网络连接…',
  config: '正在保存初始设置…',
  products: '正在安装工作台，可能需要几分钟…',
  complete: '正在检查安装结果…',
}

async function statIfPresent(path) {
  try { return await lstat(path) }
  catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function cleanMachine(home) {
  // An unrecognised CLI (including a broken symlink) is not a clean install.
  // A custom root could be an existing installation outside this directory.
  if (['HERMES_DESKTOP_HERMES', 'HERMES_DATA_DIR_SUFFIX', 'HERMES_INSTALL_DIR', 'HERMES_INSTALL_CHANNEL',
    'HERMES_REPO_URL', 'HERMES_HOME', 'GIT_DIR', 'GIT_WORK_TREE'].some(key => process.env[key])) return false
  if (windows && await statIfPresent(join(homedir(), '.hermes'))) return false
  if (!windows) {
    for (const name of ['hermes-agent', 'hermes-acp']) if (await statIfPresent(join(homedir(), '.local/bin', name))) return false
  }
  for (const command of await hermesCandidates()) if (await statIfPresent(command)) return false
  return home === hermesHome()
}

export async function downloadInstaller(win, request, signal) {
  const filename = win ? 'install.ps1' : 'install.sh'
  const digest = win ? '7fb084a41f4cae4cbe215204815178b5ebac12482643c7105d1bc43c1439bcec'
    : '3ed57075cda8a8301b3f39347852db0dbaad6fdd9c2f3c92c8719fd7b93cb084'
  if (!request) {
    const { net } = await import('electron')
    request = net.fetch.bind(net)
  }
  const url = `https://raw.githubusercontent.com/NousResearch/hermes-agent/${release}/scripts/${filename}`
  const deadline = AbortSignal.timeout(60000)
  const response = await request(url, { credentials: 'omit', redirect: 'error', signal: signal ? AbortSignal.any([deadline, signal]) : deadline })
  if (!response.ok) throw new Error()
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error()
  return bytes
}

async function installFresh({ home, win, execute, download, fresh, log, signal }) {
  signal?.throwIfAborted()
  log('正在下载并验证官方安装程序…')
  const bytes = await download(win, undefined, signal)
  signal?.throwIfAborted()
  const scratch = await mkdtemp(join(tmpdir(), 'daydayos-setup-'))
  const script = join(scratch, win ? 'install.ps1' : 'install.sh')
  const root = join(home, 'hermes-agent')
  const interpreter = win
    ? win32.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
    : '/bin/bash'
  try {
    await writeFile(script, bytes, { mode: 0o600, flag: 'wx' })
    if (!await fresh()) return blocked(existingHome)
    // Run the fixed, non-interactive stages of the audited release only.
    // No API key setup, optional browsers, desktop product or login service.
    let checkout
    for (const [stage, line] of Object.entries(installSteps)) {
      signal?.throwIfAborted()
      log(!win && stage === 'prerequisites' ? '正在检查安装条件。如系统提示安装开发者工具，请点「安装」。' : line)
      const dir = await statIfPresent(home)
      const tree = await statIfPresent(root)
      if ((dir && !dir.isDirectory()) || (checkout
        ? !tree?.isDirectory() || tree.dev !== checkout.dev || tree.ino !== checkout.ino
        : tree)) return blocked(existingHome)
      const args = win
        ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', script,
          '-Stage', stage, '-NonInteractive', '-Json', '-SkipBrowser', '-SkipComputerUse',
          '-Commit', release, '-InstallDir', root, '-HermesHome', home]
        : [script, '--stage', stage, '--non-interactive', '--json', '--skip-browser', '--skip-computer-use',
          '--commit', release, '--dir', root, '--hermes-home', home]
      const result = await execute(interpreter, args, { timeout: 1200000, installer: true, signal })
      if (result.code !== 0) throw new Error()
      const lineWithResult = result.stdout.split(/\r?\n/).reverse().find(line => {
        try { return typeof JSON.parse(line)?.ok === 'boolean' } catch { return false }
      })
      const frame = JSON.parse(lineWithResult)
      if (!frame.ok || frame.stage !== stage || frame.skipped !== false) throw new Error()
      if (stage === 'repository') {
        checkout = await statIfPresent(root)
        if (!checkout?.isDirectory()) return blocked(existingHome)
      }
    }
  } finally {
    // Only the unique temporary script directory is disposable.
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

async function validPlugin(dir) {
  if (!dir || !(await statIfPresent(dir))?.isDirectory()) return false
  for (const folder of ['dashboard', 'dashboard/app']) {
    if (!(await statIfPresent(join(dir, folder)))?.isDirectory()) return false
  }
  for (const file of ['plugin.yaml', '__init__.py', 'dashboard/manifest.json', 'dashboard/plugin_api.py', 'dashboard/app/index.html']) {
    if (!(await statIfPresent(join(dir, file)))?.isFile()) return false
  }
  return /^name:[ \t]*daydayos[ \t]*\r?$/m.test(await readFile(join(dir, 'plugin.yaml'), 'utf8'))
}

async function installPlugin(source, plugins, target, signal) {
  signal?.throwIfAborted()
  if (!await statIfPresent(plugins)) await mkdir(plugins, { mode: 0o700 })
  if (!(await lstat(plugins)).isDirectory() || await statIfPresent(target)) throw new Error()
  // Stage under a unique hidden name so discovery cannot load a partial copy.
  const scratch = await mkdtemp(join(plugins, '.daydayos-'))
  const staged = join(scratch, 'daydayos')
  try {
    await cp(source, staged, { recursive: true, force: false, errorOnExist: true, filter: async path => {
      signal?.throwIfAborted()
      const stat = await lstat(path)
      if (!stat.isFile() && !stat.isDirectory()) throw new Error()
      return true
    } })
    if (!await validPlugin(staged) || await statIfPresent(target)) throw new Error()
    signal?.throwIfAborted()
    await rename(staged, target)
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

async function pluginSetting(cli, key, fallback) {
  const result = await cli(['config', 'get', key, '--json'])
  // The default config doesn't define either allow-list. Never turn a timeout,
  // invalid config, or an arbitrary CLI failure into permission to enable.
  if (result.code === 1 && result.stderr?.trim() === `Config key not set: ${key}`) return fallback
  if (result.code !== 0) throw new Error()
  const value = JSON.parse(result.stdout)
  if (Array.isArray(fallback) ? !Array.isArray(value) || value.some(entry => typeof entry !== 'string')
    : typeof value !== 'boolean') throw new Error()
  return value
}

async function pluginLoaded(origin, request) {
  const response = await request(`${origin}/api/plugins/daydayos/health`, {
    credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(4000),
  })
  // Private Webapps gate even unknown routes. The signed-in renderer checks
  // again after authentication, before allowing setup to complete.
  if (response.status === 401 || response.status === 403) return true
  if (response.status === 404) return false
  if (!response.ok) throw new Error()
  const data = await response.json()
  return data?.ok === true && data.plugin === 'daydayos'
}

/** Main-process dependencies are fixed for the lifetime of a setup. No IPC
 * payload can select an install path, script, command, profile or server. */
export function createLocalSetup({ home = hermesHome(), platform = process.platform, source = bundledPluginSource,
  find = findHermes, execute = run, request = fetch, canInstall = cleanMachine, download = downloadInstaller } = {}) {
  const plugins = join(home, 'plugins'), target = join(plugins, 'daydayos')
  const defaultOrigin = `http://127.0.0.1:${DEFAULT_PORT}`
  const fresh = async () => {
    const dir = await statIfPresent(home)
    return (!dir || (dir.isDirectory() && !(await readdir(home)).length)) && await canInstall(home)
  }
  let checked, pending

  async function check(signal) {
    signal?.throwIfAborted()
    // Python expands environment variables in HERMES_HOME. A differently
    // resolved path must never separate the CLI from the checked plugin home.
    if (bundledRuntime && (home !== bundledRuntime.home || /\$(?:\w+|\{[^}]+\})/.test(home) ||
        (windows && /%[^%]+%/.test(home)))) return blocked(existingHome)
    if (!isAbsolute(home) || basename(dirname(home)).toLowerCase() === 'profiles' ||
        /(^|[\\/])hermes-agent([\\/]|$)/i.test(home)) return blocked(existingHome)
    const dir = await statIfPresent(home)
    if (dir && !dir.isDirectory()) return blocked(existingHome)
    const config = await statIfPresent(join(home, 'config.yaml'))
    const pluginDir = await statIfPresent(plugins)
    if ((config && !config.isFile()) || (pluginDir && !pluginDir.isDirectory())) return blocked(existingHome)
    let owner
    if (bundledRuntime) {
      try { owner = bundledRuntime.owner() } catch { return blocked(existingHome) }
      if (!config) {
        if (owner ? !await bundledRuntime.canResumeInitialization() : (dir && (await readdir(home)).length) ||
            (windows && !process.env.HERMES_HOME && await statIfPresent(join(homedir(), '.hermes')))) return blocked(existingHome)
      }
      if (owner || !config) {
        try { bundledRuntime.payload() } catch { return blocked(runtimeMissing, 'runtime') }
      }
      if (!config) {
        const port = owner?.port ?? Number(process.env.DAYDAYOS_WEBAPP_PORT ?? DEFAULT_PORT)
        if (!Number.isInteger(port) || port < 1 || port > 65535) return blocked(connectionFailed)
        const origin = `http://127.0.0.1:${port}`
        if (await localHealth(origin, request) !== 'refused') return blocked('本机连接正被占用。请关闭占用连接的程序后重新检查。')
        if (!await validPlugin(source()) || await legacySkillSync(source())) return blocked(bundleMissing, 'plugin')
        return { state: 'missing', origin, port, ownerId: owner?.id }
      }
    }
    const command = await find(signal)
    signal?.throwIfAborted()
    if (!command) {
      if (bundledRuntime || !['darwin', 'win32'].includes(platform) || !await fresh()) return blocked(existingHome)
      if (await localHealth(defaultOrigin, request) !== 'refused') return blocked('其他程序正在使用 Hermes 的本机连接。请关闭占用连接的程序后重新检查。')
      if (!await validPlugin(source())) return blocked(bundleMissing)
      return { state: 'missing', origin: defaultOrigin }
    }
    // These are setup-owned CLI trees (including the package installer).
    // The detached gateway is started separately by registerLocalConnection.
    const cli = (args, timeout = localCliTimeout(command, 15000)) => {
      signal?.throwIfAborted()
      return execute(command, ['-p', 'default', ...args], { timeout, signal })
    }
    const settings = await cli(['config', 'get', 'webapp', '--json'])
    if (settings.timedOut) return blocked('这台电脑上的 Hermes 响应较慢。请点「重新检查」继续。')
    if (settings.code !== 0) return blocked()
    const web = loopbackWebapp(settings)
    if (!web) return blocked('没有找到可用的本机地址。若 Hermes 在另一台电脑上，请返回首页选择「连接远程工作台」。')
    const { enabled, origin, requireAuth } = web
    const [status, health] = await Promise.all([cli(['webapp', '--status']), localHealth(origin, request, requireAuth)])
    signal?.throwIfAborted()
    const message = status.stdout.trim()
    const running = enabled && serving(status, origin) && health === 'running'
    // A public callback is never a Desktop target. Reuse only an already
    // authenticated-mode listener on the exact loopback port. Never enable,
    // install into, or start a publicly exposed configuration.
    if (requireAuth && !running) {
      return blocked(health === 'refused' || !enabled
        ? '这台电脑上的 Hermes 尚未提供登录服务。请启动 Hermes 后重新检查。'
        : '无法确认本机 Hermes 的登录地址，请重新检查。')
    }
    if (!running) {
      if (health !== 'refused') return blocked(connectionFailed)
      if (status.code === 0 && message.startsWith('The gateway started before the Webapp was turned on.')) return blocked(restartRequired, 'connect')
      const webOff = !enabled && message.startsWith('The Webapp is off. Set webapp.enabled: true in ')
      const gatewayRunning = webOff && status.code === 0 && message.endsWith(', then run hermes gateway restart.')
      if (!gatewayRunning && (status.code !== 1 || !(enabled ? message === gatewayOff
        : webOff && message.endsWith(', then run hermes webapp.')) || !await ownerAbsent(cli))) return blocked(connectionFailed)
    }
    const installed = Boolean(await statIfPresent(target))
    if (installed && !await validPlugin(target)) return blocked(pluginConflict, 'plugin')
    const [allowed, denied] = await Promise.all([
      pluginSetting(cli, 'plugins.enabled', []), pluginSetting(cli, 'plugins.disabled', []),
    ]).catch(() => [])
    if (!allowed || !denied) return blocked('无法读取 Hermes 已启用的插件列表，请重新检查。', 'plugin')
    const active = allowed.includes('daydayos')
    if (denied.includes('daydayos')) return blocked(pluginConflict, 'plugin')
    if (!installed || !active) {
      if (requireAuth) return blocked('这台电脑的 Hermes 允许外部访问。请让管理员启用 DayDayOS 插件后重新检查。', 'plugin')
      if (await pluginSetting(cli, 'plugins.entries.daydayos.settings.seeded', false)) return blocked(pluginConflict, 'plugin')
      if (!await validPlugin(source())) return blocked(bundleMissing, 'plugin')
      // Don't implicitly activate an unfamiliar local plugin with the same name.
      if (installed) {
        for (const file of ['plugin.yaml', '__init__.py', 'dashboard/plugin_api.py']) {
          if (!(await readFile(join(target, file))).equals(await readFile(join(source(), file)))) return blocked(pluginConflict, 'plugin')
        }
      }
    }
    // Old DayDayOS plugins started a cross-profile sync on import. Reuse a
    // running gateway as-is. Cold start must wait for an approved, backed-up
    // update of the default plugin, never edit another assistant's copy.
    const upgrade = Boolean(bundledRuntime && installed && active && !running && await legacySkillSync(target))
    if (upgrade && (!await validPlugin(source()) || !await ownerAbsent(cli))) return blocked(restartRequired, 'plugin')
    if (enabled && installed && active && !upgrade) {
      if (running && !await pluginLoaded(origin, request).catch(() => false)) return blocked(restartRequired, 'plugin')
      return { state: running ? 'running' : 'stopped', origin }
    }
    return { state: 'needsSetup', origin, command, cli, installed, active, enabled, upgrade, ownerId: owner?.id }
  }

  async function inspect(signal) {
    if (pending) return blocked()
    checked = undefined
    const result = await check(signal).catch(() => blocked())
    if (signal?.aborted) return blocked()
    const { state, origin, error } = result
    if (state === 'missing' || state === 'needsSetup') checked = result
    return error ? blocked(error, result.step) : { state, origin, ...(result.upgrade ? { upgrade: true } : {}) }
  }

  async function prepare(report, signal) {
    if (pending) return pending
    const previous = checked
    checked = undefined
    if (!previous) return blocked()
    const log = line => report?.({ type: 'log', line })
    let step = 'inspect'
    const stage = (id, status) => {
      signal?.throwIfAborted()
      step = id
      report?.({ type: 'stage', id, status })
    }
    pending = (async () => {
      let plan = await check(signal)
      if (plan.state === 'blocked') return plan
      if (['state', 'origin', 'command', 'installed', 'active', 'enabled', 'ownerId', 'upgrade'].some(key => previous[key] !== plan[key])) return blocked()
      stage('inspect', 'done')
      if (plan.state === 'missing') {
        stage('runtime', 'running')
        try {
          if (bundledRuntime) {
            log('正在准备这台电脑上的工作台…')
            await bundledRuntime.initialize(plan.port, plan.ownerId, execute, signal)
          } else {
            const failure = await installFresh({ home, win: platform === 'win32', execute, download, fresh, log, signal })
            if (failure) return blocked(failure.error, 'runtime')
          }
        } catch (error) {
          if (error?.code === 'ENOSPC') return blocked('这台电脑的可用空间不足。请腾出空间后点「重新检查」。', 'runtime')
          if (bundledRuntime) return blocked('未能完成本机设置。请点「重新检查」继续，已有文件会保留。', 'runtime')
          return blocked('未能完成 Hermes 安装。请检查网络连接后重新检查，已有文件会保留。', 'runtime')
        }
        plan = await check(signal)
        if (plan.state === 'blocked') return plan
        if (plan.origin !== previous.origin || plan.state === 'missing') return blocked('安装后没有找到 Hermes，请重新检查。', 'runtime')
      }
      stage('runtime', 'done')
      stage('plugin', 'running')
      if (plan.state === 'needsSetup') {
        const { cli, installed, active, enabled, origin } = plan
        if (plan.upgrade) {
          if (!previous.upgrade) return blocked(pluginConflict, 'plugin')
          log('正在备份并更新工作台插件…')
          await installMainPlugin(home, source(), { signal, legacyOnly: true,
            canSwitch: async () => await ownerAbsent(cli) && await localHealth(origin, request) === 'refused' })
        }
        if (!installed) {
          log('正在安装 DayDayOS 插件…')
          await installPlugin(source(), plugins, target, signal)
        }
        if (!active) {
          log('正在启用 DayDayOS 插件，首次启用可能需要几分钟…')
          const result = await cli(['plugins', 'enable', 'daydayos'], 600000)
          if (result.timedOut) return blocked('启用 DayDayOS 插件超时。请点「重新检查」。', 'plugin')
          if (result.code !== 0) return blocked('未能启用 DayDayOS 插件，请重新检查。', 'plugin')
        }
        stage('plugin', 'done')
        stage('connect', 'running')
        if (!enabled) {
          log('正在开启仅限这台电脑的连接…')
          const web = privateWebapp(await cli(['config', 'get', 'webapp', '--json']))
          if (!web || web.origin !== origin || web.enabled) return blocked(connectionFailed, 'connect')
          if ((await cli(['config', 'set', 'webapp.enabled', 'true'], 60000)).code !== 0) return blocked('未能开启 Hermes 的本机连接，请重新检查。', 'connect')
        }
      }
      const ready = await check(signal)
      if (ready.state === 'blocked') return ready
      return ready.origin === plan.origin && ['running', 'stopped'].includes(ready.state) ? ready : blocked(connectionFailed, 'connect')
    })().catch(() => blocked(step === 'plugin' ? '未能安装 DayDayOS 插件，请重新检查。' : step === 'connect' ? connectionFailed : setupFailed, step))
      .finally(() => { pending = undefined })
    return pending
  }

  return { inspect, prepare }
}

// Resolve the home only after the desktop or isolated harness selects its
// runtime, and use the very same instance for inspection and preparation.
export const inspectLocalSetup = signal => (localSetup ??= createLocalSetup()).inspect(signal)
export const prepareLocalSetup = (report, signal) => (localSetup ??= createLocalSetup()).prepare(report, signal)

/** Starts or restarts the local detached Hermes gateway via the official CLI. */
export async function runLocalGatewayAction(action, { find = findHermes, execute = run } = {}) {
  if (action !== 'start' && action !== 'restart') {
    return { ok: false, native: true, error: '无效的 Gateway 操作。' }
  }
  if (bundledRuntime && await legacySkillSync(join(hermesHome(), 'plugins', 'daydayos'))) {
    return { ok: false, native: true, error: '为了保留已有助手的技能，请先更新 DayDayOS 插件。' }
  }
  const command = await find()
  if (!command) {
    return { ok: false, native: true, error: '没有找到本机 Hermes 命令，请先确认安装完成。' }
  }
  const args = [...(bundledRuntime?.uses(command) ? ['-p', 'default'] : []), 'gateway', action]
  const result = await execute(command, args, { timeout: 45000, killOnlyCaller: true })
  if (result.timedOut) {
    return { ok: false, native: true, error: action === 'restart' ? '重启 Gateway 超时，请稍候点击「立即重连」或查看日志。' : '启动 Gateway 超时，请稍候查看日志。' }
  }
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop()
    return {
      ok: false,
      native: true,
      error: detail || (action === 'restart' ? '重启 Gateway 失败。' : '启动 Gateway 失败。'),
    }
  }
  return { ok: true, native: true }
}

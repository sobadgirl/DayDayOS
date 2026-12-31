import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron'
import { execFile } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import {
  configureBundledHermes, hermesHome, inspectLocalSetup, managedRuntimeId, prepareLocalSetup,
  registerLocalConnection, runLocalGatewayAction,
} from './hermes.mjs'
import { registerSetup } from './setup.mjs'
import { startServer } from './server.mjs'
import { registerPptIpc } from './ppt-ipc.mjs'
import { registerLocalFileIpc } from './local-file-ipc.mjs'
import { registerWebappAuth } from './webapp-auth.mjs'

const webRoot = app.isPackaged ? join(process.resourcesPath, 'web') : join(import.meta.dirname, '../dist')

// The standalone shell built by an existing plugin already has a host Hermes.
// Lightweight local builds (DAYDAYOS_SKIP_BUNDLED_RUNTIME=1) write
// daydayos-external-runtime.json in runtime-after-pack.mjs so they fall back to
// local ~/.hermes while a broken full release still fails loudly.
// Only development runs may override the location of the release resources.
if (app.isPackaged) {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8'))
  const externalRuntime = pkg.daydayosStandaloneClient === true ||
    existsSync(join(process.resourcesPath, 'daydayos-external-runtime.json'))
  if (!externalRuntime) {
    const cache = process.platform === 'linux' && process.env.APPIMAGE
      ? join(app.getPath('userData'), 'runtimes') : undefined
    configureBundledHermes(process.resourcesPath, join(import.meta.dirname, 'hermes-runtime.lock.json'), cache)
  }
} else if (process.env.DAYDAYOS_BUNDLE_RESOURCES) {
  configureBundledHermes(process.env.DAYDAYOS_BUNDLE_RESOURCES)
}

const iconPath = process.platform === 'win32'
  ? join(app.isPackaged ? process.resourcesPath : join(import.meta.dirname, 'build'), 'icon.ico')
  : join(import.meta.dirname, 'icon.png')
const configFile = () => join(app.getPath('userData'), 'config.json')

/** Local UI preferences only. Never store authentication material here. */
function saved() {
  try {
    const state = JSON.parse(readFileSync(configFile(), 'utf8'))
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('Invalid desktop settings')
    return state
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}
function save(values) {
  mkdirSync(app.getPath('userData'), { recursive: true })
  const file = configFile()
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify({ ...saved(), ...values }, null, 2)}\n`, { mode: 0o600 })
  renameSync(temp, file)
}

let target = 'http://127.0.0.1:9120'
let discoveredLocalOrigin
let origin = ''
let closeConnection = () => {}
let webappAuth
let setup
let appContents
let localFiles = { serveMedia: (_id, _req, res) => { res.writeHead(404); res.end() } }

/** `https://host[:port][/prefix]` without credentials, query or fragment. */
function remoteAddress(input) {
  const text = String(input ?? '').trim()
  let url
  try { url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`) } catch { url = null }
  if (!text || !url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请填写 http:// 或 https:// 开头的 Hermes 地址。')
  return url.href.replace(/\/$/, '')
}

/** The system folder dialog and local file actions see this computer, so they only serve a Hermes running here. */
const assertAppSender = event => {
  const frame = event.senderFrame
  if (!frame || event.sender !== appContents || frame !== event.sender.mainFrame || frame.parent ||
      originOf(frame.url) !== origin || !['/', '/index.html'].includes(new URL(frame.url).pathname)) throw new Error('forbidden')
}
const loopback = value => {
  try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname) }
  catch { return false }
}
const isLocalBackend = () => loopback(target) &&
  (Boolean(process.env.HERMES_API_ORIGIN) || target === discoveredLocalOrigin || saved().mode === 'local')
const validateLocalPath = filePath => {
  if (typeof filePath !== 'string' || !filePath || !isAbsolute(filePath)) return '文件路径无效。'
  if (!existsSync(filePath)) return '本机找不到该文件，可能已被移动或删除。'
  return ''
}
const openWithMacApp = (appPath, filePath) => new Promise((resolve, reject) => {
  execFile('open', ['-a', appPath, filePath], error => {
    if (error) reject(error)
    else resolve()
  })
})

const DIAGNOSTIC_LOGS = [
  { id: 'gateway', label: 'Gateway', file: 'gateway.log' },
  { id: 'gateway-error', label: 'Gateway 错误', file: 'gateway.error.log' },
  { id: 'exit-diag', label: '退出诊断', file: 'gateway-exit-diag.log' },
  { id: 'shutdown-diag', label: '关闭诊断', file: 'gateway-shutdown-diag.log' },
  { id: 'dashboard-restart', label: 'Dashboard 重启', file: 'dashboard-restart.log' },
  { id: 'agent', label: 'Agent', file: 'agent.log' },
]

function readJsonSafe(filePath) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch { return null }
}

/** Reads only the last chunk of a log file so huge logs never stall the main process. */
function readLogTail(filePath, maxLines = 40, maxBytes = 16 * 1024) {
  if (!existsSync(filePath)) return null
  let fd
  try {
    const size = statSync(filePath).size
    const start = Math.max(0, size - maxBytes)
    const length = size - start
    if (length <= 0) return ''
    fd = openSync(filePath, 'r')
    const buffer = Buffer.alloc(length)
    const bytesRead = readSync(fd, buffer, 0, length, start)
    const text = buffer.subarray(0, bytesRead).toString('utf8')
    const lines = text.split(/\r?\n/)
    if (start > 0 && lines.length > 1) lines.shift()
    return lines.slice(-maxLines).join('\n').trimEnd()
  } catch {
    return null
  } finally {
    if (fd !== undefined) { try { closeSync(fd) } catch { /* ignore */ } }
  }
}

function execText(command, args, timeout = 3000) {
  return new Promise(resolve => {
    execFile(command, args, { timeout }, (error, stdout) => {
      resolve(error ? '' : String(stdout ?? '').trim())
    })
  })
}

function targetPortOf(url) {
  try {
    const parsed = new URL(url)
    return Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)) || 9120
  } catch { return 9120 }
}

function isPidAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

async function readLocalDiagnostics() {
  const home = hermesHome()
  const port = targetPortOf(target)
  const state = readJsonSafe(join(home, 'gateway_state.json'))
  const pidInfo = readJsonSafe(join(home, 'gateway.pid'))
  const pid = typeof state?.pid === 'number' ? state.pid : (typeof pidInfo?.pid === 'number' ? pidInfo.pid : null)
  const pidAlive = isPidAlive(pid)
  const rawStartTime = typeof state?.start_time === 'number' ? state.start_time : (typeof pidInfo?.start_time === 'number' ? pidInfo.start_time : null)
  const startTime = rawStartTime !== null && rawStartTime > 0
    ? (rawStartTime > 1e12 ? rawStartTime : rawStartTime > 1e10 ? Math.round(rawStartTime * 10) : rawStartTime * 1000)
    : null

  const portChecked = process.platform !== 'win32'
  let listenerPid = null
  if (portChecked) {
    const out = await execText('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])
    const first = out.split(/\s+/).find(token => /^\d+$/.test(token))
    if (first) listenerPid = Number(first)
  }

  let launchdStatus = null
  if (process.platform === 'darwin') {
    const out = await execText('launchctl', ['list'])
    const line = out.split(/\r?\n/).find(row => row.endsWith('\tai.hermes.gateway') || row.endsWith(' ai.hermes.gateway'))
    if (line) {
      const [lpid, exitCode, label] = line.trim().split(/\s+/)
      launchdStatus = lpid && lpid !== '-' ? `${label} (PID ${lpid})` : `${label} (未运行, 退出码 ${exitCode ?? '?'})`
    }
  }

  const logsDir = join(home, 'logs')
  const logs = []
  for (const spec of DIAGNOSTIC_LOGS) {
    const fullPath = join(logsDir, spec.file)
    const tail = readLogTail(fullPath)
    if (tail !== null) {
      logs.push({ id: spec.id, label: spec.label, file: spec.file, path: fullPath, tail })
    }
  }

  return {
    available: true,
    checkedAt: Date.now(),
    home,
    port,
    portChecked,
    pid,
    pidAlive,
    listenerPid,
    gatewayState: typeof state?.gateway_state === 'string' ? state.gateway_state : null,
    startTime,
    updatedAt: typeof state?.updated_at === 'string' ? state.updated_at : null,
    activeAgents: typeof state?.active_agents === 'number' ? state.active_agents : null,
    restartRequested: typeof state?.restart_requested === 'boolean' ? state.restart_requested : null,
    exitReason: typeof state?.exit_reason === 'string' ? state.exit_reason : null,
    launchdStatus,
    logs,
  }
}

function registerFolderPicker() {
  let selecting = false
  const localConnection = registerLocalConnection({
    ipcMain, assertAppSender, getTarget: () => target, isLocalBackend,
    canResume: origin => {
      if (selecting || process.env.HERMES_API_ORIGIN || setup.active()) return false
      const state = saved()
      return state.mode === 'local' && state.lastApi === origin && Boolean(state.localRuntimeId) &&
        state.localRuntimeId === managedRuntimeId(origin)
    },
    canRediscover: () => {
      if (selecting || setup.active() || process.env.HERMES_API_ORIGIN || discoveredLocalOrigin) return false
      const state = saved()
      return !state.lastApi && !state.mode
    },
    onDiscovered: origin => { discoveredLocalOrigin = origin },
  })
  setup = registerSetup({
    ipcMain, assertAppSender, saved, override: process.env.HERMES_API_ORIGIN,
    save: values => save({ ...values, localRuntimeId: managedRuntimeId(values.lastApi) }),
    inspect: inspectLocalSetup, prepare: prepareLocalSetup, getTarget: () => target,
    cancelConnection: () => { localConnection.invalidate(); closeConnection() },
    selectTarget: value => {
      if (target !== value) {
        localConnection.invalidate()
        closeConnection()
      }
      target = discoveredLocalOrigin = value
    },
  })
  ipcMain.handle('desktop:setup-managed-runtime', event => {
    assertAppSender(event)
    return !process.env.HERMES_API_ORIGIN && isLocalBackend() && Boolean(managedRuntimeId(target))
  })
  ipcMain.handle('desktop:pick-folder', async (event, initial) => {
    assertAppSender(event)
    if (!isLocalBackend()) return { native: false }
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: '选择项目主目录', buttonLabel: '选择', properties: ['openDirectory'],
      ...(typeof initial === 'string' && initial ? { defaultPath: initial } : {}),
    })
    return { native: true, path: result.canceled ? undefined : result.filePaths[0] }
  })
  ipcMain.handle('desktop:reveal-in-folder', (event, filePath) => {
    assertAppSender(event)
    if (!isLocalBackend()) return { ok: false, native: false, error: '当前连接的是远程 Hermes，无法在本机打开所在文件夹。' }
    const invalid = validateLocalPath(filePath)
    if (invalid) return { ok: false, native: true, error: invalid }
    shell.showItemInFolder(filePath)
    return { ok: true, native: true }
  })
  ipcMain.handle('desktop:open-path', async (event, filePath) => {
    assertAppSender(event)
    if (!isLocalBackend()) return { ok: false, native: false, error: '当前连接的是远程 Hermes，无法用本机应用打开该文件。' }
    const invalid = validateLocalPath(filePath)
    if (invalid) return { ok: false, native: true, error: invalid }
    const message = await shell.openPath(filePath)
    return message ? { ok: false, native: true, error: message } : { ok: true, native: true }
  })
  ipcMain.handle('desktop:open-with', async (event, filePath) => {
    assertAppSender(event)
    if (!isLocalBackend()) return { ok: false, native: false, error: '当前连接的是远程 Hermes，无法用本机应用打开该文件。' }
    const invalid = validateLocalPath(filePath)
    if (invalid) return { ok: false, native: true, error: invalid }
    if (process.platform !== 'darwin') {
      return { ok: false, native: true, error: '当前系统暂不支持选择应用打开，请使用“系统默认应用”或“打开所在文件夹”。' }
    }
    const picked = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: '选择打开方式', buttonLabel: '打开', defaultPath: '/Applications',
      properties: ['openFile'], filters: [{ name: '应用程序', extensions: ['app'] }],
    })
    if (picked.canceled || !picked.filePaths[0]) return { ok: true, native: true, canceled: true }
    const appPath = picked.filePaths[0]
    if (!appPath.endsWith('.app') || !existsSync(appPath)) return { ok: false, native: true, error: '所选应用无效或不存在。' }
    try {
      await openWithMacApp(appPath, filePath)
      return { ok: true, native: true }
    } catch (error) {
      return { ok: false, native: true, error: error instanceof Error ? error.message : '无法用所选应用打开该文件。' }
    }
  })
  ipcMain.handle('desktop:local-diagnostics', async event => {
    assertAppSender(event)
    if (!isLocalBackend()) {
      return { available: false, reason: '当前连接的是远程 Hermes，无法读取本机进程与日志。' }
    }
    return readLocalDiagnostics()
  })
  ipcMain.handle('desktop:open-logs-folder', async event => {
    assertAppSender(event)
    if (!isLocalBackend()) {
      return { ok: false, native: false, error: '当前连接的是远程 Hermes，无法打开本机日志目录。' }
    }
    const logsDir = join(hermesHome(), 'logs')
    if (!existsSync(logsDir)) return { ok: false, native: true, error: '本机尚未生成 Hermes 日志目录。' }
    const message = await shell.openPath(logsDir)
    return message ? { ok: false, native: true, error: message } : { ok: true, native: true }
  })
  ipcMain.handle('desktop:gateway-action', async (event, action) => {
    assertAppSender(event)
    if (!isLocalBackend()) {
      return { ok: false, native: false, error: '当前连接的是远程 Hermes，无法控制本机 Gateway。' }
    }
    return runLocalGatewayAction(action)
  })
  ipcMain.handle('desktop:connect-api', async (event, input) => {
    assertAppSender(event)
    if (setup.busy()) return { error: '请先停止安装，再切换工作台。' }
    if (selecting) return { error: '正在切换连接，请稍后重试。' }
    selecting = true
    try {
      const url = remoteAddress(input)
      if (setup.active() && loopback(url)) return { error: '请输入远程服务地址，或返回本机安装。' }
      if (target !== url) localConnection.invalidate()
      if (!await localConnection.canSelect(event, url)) {
        return { error: '连接失败，请核对工作台地址后重试。' }
      }
      if (target !== url) {
        closeConnection()
        await session.defaultSession.clearStorageData({ storages: ['cookies'] })
        assertAppSender(event)
      }
      target = url
      const isLocal = loopback(url)
      save({ mode: isLocal ? 'local' : 'remote', ...(isLocal ? {} : { remoteUrl: url }), lastApi: url })
      return { ok: true, url }
    } catch {
      return { error: '未能切换工作台，请稍后重试。' }
    } finally {
      selecting = false
    }
  })
}

function applicationMenu() {
  const switchConnection = () => {
    if (setup.active()) return
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    if (win && !win.isDestroyed()) win.webContents.send('desktop:open-backend-switch')
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: '连接', submenu: [{ label: '切换连接…', accelerator: 'CmdOrCtrl+Shift+K', click: switchConnection }] },
    { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
}

const originOf = url => { try { return new URL(url).origin } catch { return '' } }
const openInBrowser = url => { if (/^https?:/i.test(url)) void shell.openExternal(url) }

function createWindow() {
  const isMac = process.platform === 'darwin'
  const isWin = process.platform === 'win32'
  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 480, minHeight: 480, title: 'DayDayOS',
    backgroundColor: '#eeeae4',
    ...(isMac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 6, y: 12 } } : {}),
    ...(isWin ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#eeeae4', symbolColor: '#2d2621', height: 32 },
    } : {}),
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: join(import.meta.dirname, 'preload.cjs') },
  })
  appContents = window.webContents
  window.webContents.on('did-navigate', closeConnection)
  window.webContents.on('destroyed', closeConnection)
  window.webContents.setWindowOpenHandler(({ url }) => { openInBrowser(url); return { action: 'deny' } })
  // A link that leaves the app opens in the system browser. Sign-in redirects, and pages already
  // on an identity provider, are left alone.
  window.webContents.on('will-navigate', (event, url) => {
    if (originOf(window.webContents.getURL()) !== origin || originOf(url) === origin) return
    event.preventDefault()
    openInBrowser(url)
  })
  // Setup and the workspace share this window and the same authenticated proxy.
  // The renderer checks the local completion marker before mounting the workspace.
  const state = saved()
  if (!process.env.HERMES_API_ORIGIN && state.lastApi) target = state.lastApi
  window.on('close', event => {
    if (!setup.installing()) return
    event.preventDefault()
    dialog.showMessageBox(window, { type: 'info', message: '请先点「停止安装」，再关闭窗口。' })
  })
  void window.loadURL(origin)
}

async function listenWithFallback(preferredPort, allowFallback) {
  const candidates = allowFallback
    ? [preferredPort, ...Array.from({ length: 20 }, (_, i) => preferredPort + i + 1), 0]
    : [preferredPort]
  let lastError
  for (const candidate of candidates) {
    try {
      return await startServer({
        root: webRoot, port: candidate, api: () => target,
        authorize: (req, url) => webappAuth.authorize(req, url),
        media: (...args) => localFiles.serveMedia(...args),
      })
    }
    catch (error) {
      if (error.code !== 'EADDRINUSE' || !allowFallback) throw error
      lastError = error
    }
  }
  throw lastError
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  // Opening daydayos://open only activates the app. Never import paths, targets or credentials from a URI.
  const activate = () => {
    const [window] = BrowserWindow.getAllWindows()
    if (!window && origin && webappAuth) return createWindow()
    if (window?.isMinimized()) window.restore()
    window?.focus()
  }
  app.on('second-instance', activate)
  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (url === 'daydayos://open' || url === 'daydayos://open/') activate()
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  void app.whenReady().then(async () => {
    if (app.isPackaged && process.platform === 'win32') {
      const executable = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
      if (!app.isDefaultProtocolClient('daydayos', executable)) app.setAsDefaultProtocolClient('daydayos', executable)
    }
    if (process.platform === 'darwin' && existsSync(iconPath)) app.dock?.setIcon(iconPath)
    // A fixed port keeps the page's origin, and with it everything the app stores in localStorage.
    const fail = message => { dialog.showErrorBox('DayDayOS 无法启动', message); app.quit() }
    let previous
    try { previous = saved() } catch {
      return fail('暂时无法读取上次的工作台设置。请检查文件访问权限后重新打开 DayDayOS。原设置已保留。')
    }
    const explicitPort = process.env.HERMES_LITE_PORT
    const preferredPort = Number(explicitPort ?? previous.port ?? 5181)
    if (!existsSync(join(webRoot, 'index.html'))) return fail('DayDayOS 安装文件不完整，请联系安装人员重新安装。')
    target = process.env.HERMES_API_ORIGIN?.replace(/\/$/, '') ?? target
    let actualPort, closeSockets
    try { ({ origin, port: actualPort, closeSockets } = await listenWithFallback(preferredPort, !explicitPort)) }
    catch (error) { return fail(error.code === 'EADDRINUSE' ? '请关闭其他 DayDayOS 窗口，再重新打开。' : '请重新打开 DayDayOS。') }
    if (!explicitPort && saved().port !== actualPort) save({ port: actualPort })
    registerFolderPicker()
    const context = { ipcMain, assertAppSender, origin, getTarget: () => target, isLocalBackend }
    webappAuth = registerWebappAuth({ ...context, webRequest: session.defaultSession.webRequest })
    const fileContext = { ...context, fetchForWindow: webappAuth.fetchForWindow }
    const closePptFiles = registerPptIpc(fileContext)
    localFiles = registerLocalFileIpc(fileContext)
    closeConnection = () => { webappAuth.close(); closeSockets(); closePptFiles(); localFiles.close() }
    applicationMenu()
    createWindow()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
  })
}

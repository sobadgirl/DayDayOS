import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron'
import { execFile } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { hermesHome, localStatus, reachable } from './hermes.mjs'
import { startServer } from './server.mjs'
import { registerPptIpc } from './ppt-ipc.mjs'
import { registerLocalFileIpc } from './local-file-ipc.mjs'

const webRoot = app.isPackaged ? join(process.resourcesPath, 'web') : join(import.meta.dirname, '../dist')

const iconPath = join(import.meta.dirname, 'icon.png')
const configFile = () => join(app.getPath('userData'), 'config.json')

/** config.json in the app's data folder: the port, and the last connection chosen. */
function saved() {
  try { return JSON.parse(readFileSync(configFile(), 'utf8')) } catch { return {} }
}
function save(values) {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(configFile(), `${JSON.stringify({ ...saved(), ...values }, null, 2)}\n`)
}

let target = 'http://127.0.0.1:9120'
let origin = ''
let closeOpenFiles = () => {}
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
  if (!frame || frame.parent || originOf(frame.url) !== origin) throw new Error('forbidden')
}
const isLocalBackend = () => (process.env.HERMES_API_ORIGIN
  ? /\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/.test(target)
  : saved().mode === 'local')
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

async function readLocalDiagnostics() {
  const home = hermesHome()
  const port = targetPortOf(target)
  const state = readJsonSafe(join(home, 'gateway_state.json'))
  const pidInfo = readJsonSafe(join(home, 'gateway.pid'))
  const pid = typeof state?.pid === 'number' ? state.pid : (typeof pidInfo?.pid === 'number' ? pidInfo.pid : null)
  const rawStartTime = typeof state?.start_time === 'number' ? state.start_time : (typeof pidInfo?.start_time === 'number' ? pidInfo.start_time : null)
  const startTime = rawStartTime !== null && rawStartTime > 0
    ? (rawStartTime > 1e12 ? rawStartTime : rawStartTime > 1e10 ? Math.round(rawStartTime * 10) : rawStartTime * 1000)
    : null

  let listenerPid = null
  if (process.platform !== 'win32') {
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
    pid,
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
  ipcMain.handle('desktop:api-origin', event => {
    assertAppSender(event)
    return target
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
  ipcMain.handle('desktop:connect-api', async (event, input) => {
    assertAppSender(event)
    try {
      const url = remoteAddress(input)
      if (!await reachable(url)) {
        return { error: '连接不上这个地址。请确认远程 Hermes 已启动、开启了 Web 访问，并且网络可达。' }
      }
      if (target !== url) {
        closeOpenFiles()
        await session.defaultSession.clearStorageData({ storages: ['cookies'] })
      }
      target = url
      const isLocal = /\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/.test(url)
      save({ mode: isLocal ? 'local' : 'remote', ...(isLocal ? {} : { remoteUrl: url }), lastApi: url })
      return { ok: true, url }
    } catch (error) {
      return { error: error.message }
    }
  })
}

function applicationMenu() {
  const switchConnection = () => {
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
  window.webContents.on('did-navigate', closeOpenFiles)
  window.webContents.on('destroyed', closeOpenFiles)
  window.webContents.setWindowOpenHandler(({ url }) => { openInBrowser(url); return { action: 'deny' } })
  // A link that leaves the app opens in the system browser. Sign-in redirects, and pages already
  // on an identity provider, are left alone.
  window.webContents.on('will-navigate', (event, url) => {
    if (originOf(window.webContents.getURL()) !== origin || originOf(url) === origin) return
    event.preventDefault()
    openInBrowser(url)
  })
  // Always open straight into the main UI (no separate connect.html page).
  // Users switch backends via the bottom-left Hermes status popover or CmdOrCtrl+Shift+K.
  const state = saved()
  if (process.env.HERMES_API_ORIGIN) {
    void window.loadURL(origin)
  } else if (state.lastApi) {
    target = state.lastApi
    void window.loadURL(origin)
  } else {
    void localStatus().then(local => {
      if (window.isDestroyed()) return
      if (local.installed && local.running) {
        target = local.origin
        save({ mode: 'local', lastApi: local.origin })
      }
      void window.loadURL(origin)
    }).catch(() => {
      if (!window.isDestroyed()) void window.loadURL(origin)
    })
  }
}

async function listenWithFallback(preferredPort, allowFallback) {
  const candidates = allowFallback
    ? [preferredPort, ...Array.from({ length: 20 }, (_, i) => preferredPort + i + 1), 0]
    : [preferredPort]
  let lastError
  for (const candidate of candidates) {
    try { return await startServer({ root: webRoot, port: candidate, api: () => target, media: (...args) => localFiles.serveMedia(...args) }) }
    catch (error) {
      if (error.code !== 'EADDRINUSE' || !allowFallback) throw error
      lastError = error
    }
  }
  throw lastError
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  void app.whenReady().then(async () => {
    if (process.platform === 'darwin' && existsSync(iconPath)) app.dock?.setIcon(iconPath)
    const explicitPort = process.env.HERMES_LITE_PORT
    const preferredPort = Number(explicitPort ?? saved().port ?? 5181)
    // A fixed port keeps the page's origin, and with it everything the app stores in localStorage.
    const fail = message => { dialog.showErrorBox('DayDayOS 无法启动', message); app.quit() }
    if (!existsSync(join(webRoot, 'index.html'))) return fail('缺少网页构建产物，请重新运行 npm run desktop。')
    target = process.env.HERMES_API_ORIGIN ?? target
    let actualPort
    try { ({ origin, port: actualPort } = await listenWithFallback(preferredPort, !explicitPort)) }
    catch (error) { return fail(error.code === 'EADDRINUSE' ? `端口 ${preferredPort} 已被其它程序占用。` : String(error)) }
    if (!explicitPort && saved().port !== actualPort) save({ port: actualPort })
    registerFolderPicker()
    const fileContext = { ipcMain, assertAppSender, origin, getTarget: () => target, isLocalBackend }
    const closePptFiles = registerPptIpc(fileContext)
    localFiles = registerLocalFileIpc(fileContext)
    closeOpenFiles = () => { closePptFiles(); localFiles.close() }
    applicationMenu()
    createWindow()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
  })
}

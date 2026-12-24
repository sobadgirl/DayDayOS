import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { installHermes, localStatus, reachable, startLocal } from './hermes.mjs'
import { startServer } from './server.mjs'

const webRoot = app.isPackaged ? join(process.resourcesPath, 'web') : join(import.meta.dirname, '../dist')

const chooser = join(import.meta.dirname, 'connect.html')
const chooserUrl = pathToFileURL(chooser).href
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
let busy = false

/** Points the local server at a backend. Cookies belong to one backend, so another one starts signed out. */
async function connect(window, api, values) {
  if (saved().lastApi !== api) await session.defaultSession.clearStorageData({ storages: ['cookies'] })
  target = api
  save({ ...values, lastApi: api })
  await window.loadURL(origin)
}

/** `https://host[:port][/prefix]` without credentials, query or fragment. */
function remoteAddress(input) {
  const text = String(input ?? '').trim()
  let url
  try { url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`) } catch { url = null }
  if (!text || !url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请填写 http:// 或 https:// 开头的 Hermes 地址。')
  return url.href.replace(/\/$/, '')
}

function handle(channel, action) {
  ipcMain.handle(channel, async (event, argument) => {
    if (!event.senderFrame?.url.startsWith(chooserUrl)) throw new Error('forbidden')
    const window = BrowserWindow.fromWebContents(event.sender)
    const report = text => { if (!event.sender.isDestroyed()) event.sender.send('connection:progress', text) }
    if (channel === 'connection:state') return action()
    if (busy) return { error: '正在处理上一个操作，请稍候。' }
    busy = true
    try { await action({ window, report, argument }); return {} }
    catch (error) { return { error: error.message } }
    finally { busy = false }
  })
}

function registerConnection() {
  handle('connection:state', async () => {
    const { mode, remoteUrl } = saved()
    const { command: _command, ...local } = await localStatus()
    return { mode, remoteUrl: remoteUrl ?? saved().apiOrigin, local }
  })
  handle('connection:local', async ({ window, report }) => {
    await connect(window, await startLocal(report), { mode: 'local' })
  })
  handle('connection:install', async ({ report }) => { await installHermes(report) })
  handle('connection:remote', async ({ window, report, argument }) => {
    const url = remoteAddress(argument)
    report('正在连接…')
    if (!await reachable(url)) throw new Error('连接不上这个地址。请确认远程 Hermes 已启动、开启了 Web 访问，并且网络可达。')
    await connect(window, url, { mode: 'remote', remoteUrl: url })
  })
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
  ipcMain.handle('desktop:open-connection-chooser', event => {
    assertAppSender(event)
    void BrowserWindow.fromWebContents(event.sender)?.loadFile(chooser)
  })
  ipcMain.handle('desktop:connect-api', async (event, input) => {
    assertAppSender(event)
    try {
      const url = remoteAddress(input)
      if (!await reachable(url)) {
        return { error: '连接不上这个地址。请确认远程 Hermes 已启动、开启了 Web 访问，并且网络可达。' }
      }
      if (target !== url) {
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
  const switchConnection = () => { void (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0])?.loadFile(chooser) }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: '连接', submenu: [{ label: '切换连接…', accelerator: 'CmdOrCtrl+Shift+K', click: switchConnection }] },
    { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
}

const originOf = url => { try { return new URL(url).origin } catch { return '' } }
const openInBrowser = url => { if (/^https?:/i.test(url)) void shell.openExternal(url) }

function createWindow() {
  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 480, minHeight: 480, title: 'DayDayOS',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: join(import.meta.dirname, 'preload.cjs') },
  })
  window.webContents.setWindowOpenHandler(({ url }) => { openInBrowser(url); return { action: 'deny' } })
  // A link that leaves the app opens in the system browser. Sign-in redirects, and pages already
  // on an identity provider, are left alone.
  window.webContents.on('will-navigate', (event, url) => {
    if (originOf(window.webContents.getURL()) !== origin || originOf(url) === origin) return
    event.preventDefault()
    openInBrowser(url)
  })
  // HERMES_API_ORIGIN names the backend outright; otherwise every launch starts by choosing one.
  if (process.env.HERMES_API_ORIGIN) void window.loadURL(origin)
  else void window.loadFile(chooser)
}

async function listenWithFallback(preferredPort, allowFallback) {
  const candidates = allowFallback
    ? [preferredPort, ...Array.from({ length: 20 }, (_, i) => preferredPort + i + 1), 0]
    : [preferredPort]
  let lastError
  for (const candidate of candidates) {
    try { return await startServer({ root: webRoot, port: candidate, api: () => target }) }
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
    registerConnection()
    registerFolderPicker()
    applicationMenu()
    createWindow()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
  })
}

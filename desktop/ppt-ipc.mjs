import { randomUUID } from 'node:crypto'
import { inspectPptFile, savePptFile } from './ppt-file.mjs'
import { fileReadMessage } from './file-read-error.mjs'

// 仅宿主在确认当前 Hermes 身份能读取同一份本地原件后签发编辑凭据。
// 沙箱看不到路径和凭据，保存调用也不接受渲染进程指定的新路径。
export function registerPptIpc({ ipcMain, assertAppSender, origin, getTarget, isLocalBackend,
  fetchForWindow = (sender, url, options) => sender.session.fetch(url, options) }) {
  const opened = new Map()
  let generation = 0
  const isLocal = () => isLocalBackend() && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(getTarget()).hostname)
  const current = entry => entry.generation === generation && !entry.frame.isDestroyed() && entry.frame === entry.sender.mainFrame &&
    entry.target === getTarget() && isLocal()
  const stat = async entry => {
    if (!current(entry)) throw new Error('文件或连接已改变，请重新打开文件。')
    const url = new URL('/api/fs/stat', origin)
    url.search = new URLSearchParams({ path: entry.path, profile: entry.profile }).toString()
    const response = await fetchForWindow(entry.sender, url.href, {
      method: 'GET', credentials: 'include', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error(fileReadMessage(response.status, '检查文件状态'))
    const info = await response.json()
    if (!current(entry) || !Number.isFinite(info?.mtimeMs)) throw new Error('无法确认这是当前连接的本机文件。')
    return info
  }

  ipcMain.handle('desktop:ppt-open', async (event, request) => {
    assertAppSender(event)
    if (!isLocal() || typeof request?.profile !== 'string' || !request.profile ||
      typeof request.path !== 'string' || !/\.pptx$/i.test(request.path) || !/^[0-9a-f]{64}$/.test(request.sha256)) return { ok: false }
    const entry = { path: request.path, profile: request.profile, sender: event.sender, frame: event.senderFrame, target: getTarget(), generation }
    try {
      entry.revision = await inspectPptFile(entry.path, request.sha256, await stat(entry))
      if (!current(entry)) return { ok: false }
      const token = randomUUID()
      opened.set(token, entry)
      return { ok: true, token }
    } catch { return { ok: false } }
  })
  ipcMain.handle('desktop:ppt-close', (event, token) => {
    assertAppSender(event)
    if (opened.get(token)?.frame === event.senderFrame) opened.delete(token)
  })
  ipcMain.handle('desktop:ppt-save', async (event, token, bytes) => {
    assertAppSender(event)
    const entry = opened.get(token)
    const valid = () => opened.get(token) === entry && entry.frame === event.senderFrame && current(entry)
    if (!entry || !valid()) return { ok: false, error: '文件或连接已改变，请重新打开文件。' }
    if (entry.saving) return { ok: false, error: '正在保存，请等待当前操作完成。' }
    entry.saving = true
    try {
      entry.revision = await savePptFile(entry.path, entry.revision, bytes, {
        stat: () => stat(entry),
        stillCurrent: valid,
        upload: body => fetchForWindow(entry.sender, new URL('/api/files/upload-stream', origin).href, {
          method: 'POST', credentials: 'include', redirect: 'error', cache: 'no-store',
          headers: { 'X-DayDayOS-Target': new URL(entry.target).origin },
          body, signal: AbortSignal.timeout(120000),
        }),
      })
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error?.code || !(error instanceof Error) ? '无法保存，请检查文件状态和写入权限。' : error.message }
    } finally { entry.saving = false }
  })
  return () => {
    generation++
    opened.clear()
  }
}

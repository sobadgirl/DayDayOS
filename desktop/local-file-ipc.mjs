import { randomUUID } from 'node:crypto'
import { extname, isAbsolute } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { openLocalMedia, readLocalBytes, readLocalFile } from './local-file.mjs'
import { fileReadMessage } from './file-read-error.mjs'

const chunkLength = 4 * 1024 ** 2
const changed = () => Object.assign(new Error('文件或连接已变化，请重新打开。'), { status: 409 })
const failure = error => ({
  native: true, ok: false, status: error?.status ?? 500,
  error: error?.status ? error.message : '桌面端未能完成文件读取，请重新打开文件。',
})
const mediaTypes = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg', '.flac': 'audio/flac', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
}

// 主进程以当前窗口的会话向 Hermes 核对身份及元数据。本机文件接口只读。
export function registerLocalFileIpc({ ipcMain, assertAppSender, origin, getTarget, isLocalBackend,
  fetchForWindow = (sender, url, options) => sender.session.fetch(url, options) }) {
  let connection = randomUUID()
  const chunks = new Map(), media = new Map()
  const local = () => isLocalBackend() && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(getTarget()).hostname)
  const current = entry => entry.connection === connection && entry.target === getTarget() && local()
    && !entry.frame.isDestroyed() && entry.sender.mainFrame === entry.frame
  const owns = (event, entry) => entry && entry.frame === event.senderFrame && entry.sender === event.sender
  async function stat(entry) {
    if (!current(entry)) throw changed()
    const url = new URL('/api/fs/stat', origin)
    url.search = new URLSearchParams({ path: entry.path, profile: entry.profile }).toString()
    const signal = AbortSignal.timeout(15000)
    let response
    try {
      response = await fetchForWindow(entry.sender, url.href, {
        credentials: 'include', redirect: 'error', cache: 'no-store', signal,
      })
    } catch (error) {
      if (!current(entry)) throw changed()
      if (signal.aborted || error?.name === 'TimeoutError') {
        throw Object.assign(new Error('查询文件状态超时，请检查 Hermes 连接后重试。'), { status: 504 })
      }
      throw Object.assign(new Error('无法连接 Hermes 文件服务，请检查连接后重试。'), { status: 503 })
    }
    if (!current(entry)) throw changed()
    if ([405, 501].includes(response.status)) return null
    if (!response.ok) {
      const { status } = response
      throw Object.assign(new Error(fileReadMessage(status, '检查文件状态')), { status })
    }
    const info = await response.json().catch(() => {
      throw Object.assign(new Error('Hermes 返回的文件状态格式异常，请检查服务连接。'), { status: 502 })
    })
    if (!current(entry)) throw changed()
    return Number.isFinite(info?.mtimeMs) ? info : null // SSH 文件不带本机时间戳。
  }

  function register(channel, read) {
    ipcMain.handle(channel, async (event, request) => {
      assertAppSender(event)
      const { path, profile } = request ?? {}
      if (!local() || typeof profile !== 'string' || !profile.trim() ||
        typeof path !== 'string' || !isAbsolute(path)) return { native: false }
      const entry = { path, profile, connection, target: getTarget(), sender: event.sender, frame: event.senderFrame }
      try {
        const info = await stat(entry)
        if (!info) return { native: false }
        return await read(entry, info, request)
      } catch (error) { return failure(error) }
    })
  }

  // 大文件按顺序分段传给 preload。使用副本，避免一个分段携带整个底层缓冲区。
  function next(entry) {
    const { content, offset, id } = entry
    const end = Math.min(offset + chunkLength, content.length)
    const part = offset === 0 && end === content.length ? content : content.slice(offset, end)
    entry.offset = end
    const more = end < content.length
    if (more) entry.timer.refresh()
    else if (id) { clearTimeout(entry.timer); chunks.delete(id) }
    return { ok: true, [typeof content === 'string' ? 'text' : 'bytes']: part, more: more ? id : undefined }
  }
  register('desktop:file-read', async (entry, info, request) => {
    const data = request.binary ? { bytes: await readLocalBytes(entry.path, info) } : await readLocalFile(entry.path, info)
    if (!current(entry)) throw changed()
    const content = data.bytes ?? data.text
    const stream = { ...entry, content, offset: 0 }
    if (content.length > chunkLength) {
      const id = randomUUID()
      stream.id = id
      stream.timer = setTimeout(() => chunks.delete(id), 60_000)
      stream.timer.unref?.()
      chunks.set(id, stream)
    }
    return { native: true, ...next(stream), byteSize: info.size, binary: !!data.binary, connection }
  })
  ipcMain.handle('desktop:file-next', (event, id) => {
    assertAppSender(event)
    const entry = chunks.get(id)
    if (!owns(event, entry) || !current(entry)) return failure(changed())
    return next(entry)
  })

  // 播放器使用本机同源的一次打开标识。URL 不含文件路径，每次拖动进度都重新核对权限。
  register('desktop:media-open', async (entry, info) => {
    const { file } = await openLocalMedia(entry.path, info)
    await file.close()
    if (!current(entry)) throw changed()
    const id = randomUUID()
    media.set(id, { ...entry, type: mediaTypes[extname(entry.path).toLowerCase()], streams: new Set() })
    return { native: true, ok: true, id }
  })
  function releaseMedia(id, entry) {
    media.delete(id)
    for (const stream of entry.streams) stream.destroy()
  }
  ipcMain.handle('desktop:media-close', (event, id) => {
    assertAppSender(event)
    const entry = media.get(id)
    if (owns(event, entry)) releaseMedia(id, entry)
  })
  async function serveMedia(id, req, res) {
    const entry = media.get(id)
    const fail = status => { if (!res.headersSent) res.writeHead(status); res.end() }
    if (!entry?.type || !current(entry) || !['GET', 'HEAD'].includes(req.method) ||
      req.headers['sec-fetch-site'] !== 'same-origin' || !['video', 'audio'].includes(req.headers['sec-fetch-dest'])) return fail(403)
    let file, stream
    try {
      const info = await stat(entry)
      if (!info || media.get(id) !== entry) return fail(403)
      const opened = await openLocalMedia(entry.path, info)
      file = opened.file
      if (!current(entry) || media.get(id) !== entry || res.destroyed) return fail(403)
      const { size } = opened
      const range = req.headers.range
      let start = 0, end = size - 1
      res.setHeader('Accept-Ranges', 'bytes')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (match?.[1]) {
          start = Number(match[1])
          if (match[2]) end = Math.min(end, Number(match[2]))
        } else if (match?.[2]) start = Math.max(0, size - Number(match[2]))
        if ((!match?.[1] && !match?.[2]) || !Number.isSafeInteger(start) || start > end) {
          res.setHeader('Content-Range', 'bytes */' + size)
          return fail(416)
        }
        res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
      }
      res.writeHead(range ? 206 : 200, { 'Content-Type': entry.type, 'Content-Length': end - start + 1 })
      if (req.method === 'HEAD' || !size) return res.end()
      stream = file.createReadStream({ start, end })
      entry.streams.add(stream)
      await pipeline(stream, res)
    } catch (error) {
      if (!res.headersSent) fail(error?.status ?? 500)
      else res.destroy()
    } finally {
      if (stream) entry.streams.delete(stream)
      await file?.close().catch(() => {})
    }
  }
  function close() {
    connection = randomUUID()
    for (const entry of chunks.values()) clearTimeout(entry.timer)
    chunks.clear()
    for (const [id, entry] of media) releaseMedia(id, entry)
  }
  return { close, serveMedia }
}

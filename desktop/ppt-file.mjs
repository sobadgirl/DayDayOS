import { createHash } from 'node:crypto'
import { constants, lstatSync, realpathSync } from 'node:fs'
import { access, lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { isSharedArrayBuffer, isUint8Array } from 'node:util/types'

const maxBytes = 100 * 1024 ** 2
const pending = new Set()
const tooLarge = '演示文稿超过 Hermes 的 100 MiB 写入上限，无法保存。'
const unknown = '无法确认 Hermes 的保存结果，请先核对原文件。'
const conflict = '原文件已经变化，请重新打开后再编辑。'
const invalid = '仅支持保存有效的无宏 PPTX 文件。'
class PptError extends Error {}

function check(condition, message = conflict) {
  if (!condition) throw new PptError(message)
}

function displayError(error) {
  if (error instanceof PptError) return error
  if (error?.code === 'ENOENT') return new PptError('原文件已移动或删除，请重新打开。')
  if (error?.code === 'ENOSPC') return new PptError('磁盘空间不足，无法保存演示文稿。')
  return new PptError('无法读写本机演示文稿，请检查文件权限和占用情况。')
}

function localPath(path) {
  return typeof path === 'string' && isAbsolute(path) && /\.pptx$/i.test(path)
    && !path.includes('\0') && !/^[\\/]{2}/.test(path)
    && (process.platform !== 'win32' || /^[a-z]:[\\/][^:]+$/i.test(path))
}

function identity(info) {
  return {
    dev: String(info.dev), ino: String(info.ino), size: Number(info.size),
    mtimeNs: String(info.mtimeNs), ctimeNs: String(info.ctimeNs),
  }
}

function sameVersion(info, revision) {
  return Object.entries(identity(info)).every(([key, value]) => value === revision[key])
}

/** 目录别名（如 macOS 的 /tmp）可以解引用，文件本身必须是独立的普通文件。 */
async function localSource(path, remoteStat) {
  check(localPath(path) && localPath(remoteStat?.path) && Number.isFinite(remoteStat.mtimeMs),
    '只有当前本机 Hermes 的 PPTX 原件可以编辑。')
  const info = await lstat(path, { bigint: true })
  check(info.isFile() && info.nlink === 1n, '不能编辑目录、符号链接或硬链接。')
  check(info.size > 0n, invalid)
  check(info.size <= maxBytes, tooLarge)
  check((info.mode & 0o222n) !== 0n, '原文件为只读，无法保存。')
  const resolved = await realpath(path)
  check(resolved === await realpath(remoteStat.path) && !(await lstat(remoteStat.path)).isSymbolicLink(),
    'Hermes 返回的文件与本机原件不一致。')
  // 部分后端仅返回整毫秒。纳秒、inode 和摘要在本机版本之间另行逐项比对。
  check(remoteStat.size === Number(info.size) && Math.abs(remoteStat.mtimeMs - Number(info.mtimeNs) / 1e6) < 1)
  await access(resolved, constants.R_OK | constants.W_OK)
  return { resolved, info }
}

async function readPart(file, position, length) {
  if (isUint8Array(file)) {
    check(position >= 0 && position + length <= file.byteLength, invalid)
    return Buffer.from(file.buffer, file.byteOffset + position, length)
  }
  const data = Buffer.alloc(length)
  for (let offset = 0; offset < length;) {
    const { bytesRead } = await file.read(data, offset, length - offset, position + offset)
    check(bytesRead > 0, invalid)
    offset += bytesRead
  }
  return data
}

/** 主进程独立检查 ZIP 目录与文件类型，不加载演示引擎，不展开媒体数据。 */
async function checkPptx(file, size) {
  check(size >= 22 && (await readPart(file, 0, 4)).readUInt32LE(0) === 0x04034b50, invalid)
  const endLength = Math.min(size, 65535 + 22)
  const tail = await readPart(file, size - endLength, endLength)
  const end = tail.lastIndexOf('PK\x05\x06')
  check(end >= 0 && end + 22 <= tail.length && end + 22 + tail.readUInt16LE(end + 20) === tail.length, invalid)
  const offset = tail.readUInt32LE(end + 16)
  const length = tail.readUInt32LE(end + 12)
  check(length <= 16 * 1024 ** 2 && offset + length === size - endLength + end, invalid)
  const directory = await readPart(file, offset, length)
  const required = new Set(['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml'])
  let cursor = 0
  for (let count = tail.readUInt16LE(end + 10); count > 0; count--) {
    check(cursor + 46 <= length && directory.readUInt32LE(cursor) === 0x02014b50, invalid)
    const nameEnd = cursor + 46 + directory.readUInt16LE(cursor + 28)
    const name = directory.toString('utf8', cursor + 46, nameEnd)
    check(!/^_xmlsignatures\//i.test(name), '不支持修改已签名的演示文稿。')
    check(!/(^|[\\/])vba(?:Project(?:Signature)?|Data)\.(?:bin|xml)$/i.test(name), invalid)
    if (required.has(name)) {
      check(directory.readUInt32LE(cursor + 24) > 0, invalid)
      required.delete(name)
    }
    cursor = nameEnd + directory.readUInt16LE(cursor + 30) + directory.readUInt16LE(cursor + 32)
  }
  check(cursor === length && !required.size, invalid)
}

async function fingerprint(file, info) {
  const size = Number(info.size)
  await checkPptx(file, size)
  const hash = createHash('sha256')
  const chunk = Buffer.allocUnsafe(Math.min(size, 1024 ** 2))
  for (let position = 0; position < size;) {
    const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, size - position), position)
    check(bytesRead > 0)
    hash.update(chunk.subarray(0, bytesRead))
    position += bytesRead
  }
  check(sameVersion(await file.stat({ bigint: true }), identity(info)))
  return hash.digest('hex')
}

/** expectedSha256 来自已核对的本机原件。返回值由主进程按窗口、连接和文件保管。 */
export async function inspectPptFile(path, expectedSha256, remoteStat) {
  try {
    check(typeof expectedSha256 === 'string' && /^[a-f0-9]{64}$/.test(expectedSha256), '缺少原件校验信息。')
    const { resolved, info } = await localSource(path, remoteStat)
    const file = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const version = identity(info)
      check(sameVersion(await file.stat({ bigint: true }), version))
      const sha256 = await fingerprint(file, info)
      check(sha256 === expectedSha256 && sameVersion(await lstat(path, { bigint: true }), version))
      return { path: resolved, ...version, sha256 }
    } finally { await file.close() }
  } catch (error) { throw displayError(error) }
}

/** 只提交到 Hermes。重读防止普通冲突，检查与服务器提交之间仍有竞争窗口。 */
export async function savePptFile(path, revision, bytes, { stat, upload, stillCurrent }) {
  const target = revision?.path
  check(localPath(target) && typeof stillCurrent === 'function', '原件编辑授权已失效，请重新打开。')
  check(isUint8Array(bytes) && !isSharedArrayBuffer(bytes.buffer), invalid)
  check(bytes.byteLength <= maxBytes, tooLarge)
  check(!pending.has(target), '原件正在保存，请稍后再试。')
  pending.add(target)
  try {
    await checkPptx(bytes, bytes.byteLength)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const form = new FormData()
    form.set('path', target)
    form.set('overwrite', 'true')
    form.set('file', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'document.pptx')
    const current = await inspectPptFile(path, revision.sha256, await stat())
    check(current.path === target && Object.keys(current).every(key => current[key] === revision[key]))
    check(stillCurrent() === true, '原件编辑授权已失效，请重新打开。')
    check(realpathSync(path) === target && sameVersion(lstatSync(path, { bigint: true }), revision))

    // 未收到回执时只复核原件，不再次提交。无论成功与否都不在 Desktop 写盘。
    let response
    try { response = await upload(form) } catch { /* 下方按摘要核对结果 */ }
    if (response && !response.ok && response.status < 500) {
      if (response.status === 413) throw new PptError(tooLarge)
      if ([401, 403].includes(response.status)) throw new PptError('Hermes 拒绝保存，请检查登录状态和写入权限。')
      if ([404, 405].includes(response.status)) throw new PptError('当前 Hermes 不支持保存此演示文稿。')
      throw new PptError('Hermes 拒绝保存，请核对文件和连接。')
    }
    try {
      if (response?.ok) {
        const receipt = await response.json()
        check(receipt.ok === true && receipt.path === target)
      }
      check(stillCurrent())
      const saved = await inspectPptFile(path, sha256, await stat())
      check(stillCurrent() && saved.path === target)
      return saved
    } catch { throw new PptError(unknown) }
  } catch (error) { throw displayError(error) }
  finally { pending.delete(target) }
}

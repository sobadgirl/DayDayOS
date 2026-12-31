import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, normalize } from 'node:path'
import { TextDecoder } from 'node:util'

const chunkSize = 1024 ** 2
const denied = '桌面端已限制对这个位置的直接访问，请选择项目中的普通文件。'
class LocalFileError extends Error {}
function fail(status, message, details) {
  throw Object.assign(new LocalFileError(message), { status }, details)
}
function verify(condition) {
  if (!condition) fail(409, '文件在读取期间发生变化，请重新读取。')
}
function report(error) {
  if (error instanceof LocalFileError) throw error
  if (['ENOENT', 'ENOTDIR'].includes(error?.code)) fail(404, '在原位置找不到文件，请刷新目录后重新打开。')
  if (['EPERM', 'EACCES'].includes(error?.code)) fail(403, '系统拒绝了读取请求，请检查文件和所在目录的读取权限。')
  if (error?.code === 'ELOOP') fail(403, '文件链接无法解析，请打开原文件。')
  if (error?.code === 'EBUSY') fail(423, '文件正忙，请稍后重试。')
  if (error instanceof RangeError) fail(507, '当前设备没有足够的资源读取此文件。')
  fail(500, '本机读取失败，请在系统中打开文件，确认可以正常读取。')
}

const mediaName = /\.(?:mp3|wav|m4a|ogg|opus|flac|mp4|webm|mov|mkv)$/i
// 与文档层 rules.py 的凭据保护一致，并额外保护本机系统、应用身份及 Hermes 上游安装目录。
const privateParts = new Set(['.ssh', '.aws', '.gnupg', '.kube', '.docker', '.azure', '.git', 'mcp-tokens', 'hermes-agent'])
const privateNames = new Set(['auth.json', 'credentials.json', '.netrc', '.npmrc', '.pypirc', '.git-credentials', '.gitconfig',
  '.bash_history', '.zsh_history', '.python_history', 'cookies', 'login data', 'key4.db', 'logins.json'])
const privateLocations = [
  /^\/(?:proc|sys|dev|boot|bin|sbin|etc|lib(?:32|64)?|system|library|applications|usr|run|private\/etc|(?:private\/)?var\/(?:db|run|lib))(?:\/|$)/,
  /^[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata)(?:\/|$)/,
  /\/(?:\.config\/(?:gh|gcloud|google-chrome|chromium|microsoft-edge)|\.local\/share\/keyrings|\.mozilla\/firefox|\.daydayos\/db)(?:\/|$)/,
  /\/library\/(?:keychains|cookies|safari|launchagents|application support\/(?:google\/chrome|microsoft edge|bravesoftware|firefox))(?:\/|$)/,
  /\/appdata\/(?:local|roaming)\/(?:google\/chrome|microsoft\/(?:edge|protect|credentials)|mozilla\/firefox)(?:\/|$)/,
  /\/\.hermes\/(?:profiles\/[^/]+\/)?(?:config\.yaml|state\.db.*|response_store\.db|gateway_state\.json)$/,
]
const binaryName = /\.(?:exe|com|dll|dylib|so(?:\.\d+)*|msi|scr|sys|ocx|pyd|node|wasm|class|bin|sqlite\d*|db|zip|gz|7z|rar|pdf|docx?|xls[mx]?|pptx?|png|jpe?g|gif|webp|bmp|avif|ico)$/i
function checkPath(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || /^[\\/]{2}/.test(path) || path.includes('\0')
    || (process.platform === 'win32' && !/^[a-z]:[\\/][^:]+$/i.test(path))) fail(400, '仅支持本机文件的绝对路径。')
  const key = normalize(path).replaceAll('\\', '/').toLowerCase()
  const parts = key.split('/')
  const name = parts.at(-1)
  if (process.platform === 'win32' && parts.some(part => /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)|[. ]$/.test(part))) fail(403, denied)
  if (parts.some(part => privateParts.has(part)) || privateNames.has(name) || privateLocations.some(rule => rule.test(key))
    || /^(?:\.env|id_(?:rsa|ed25519|dsa|ecdsa)(?:\.|$))|\.(?:pem|key|p12|pfx)$/.test(name)) fail(403, denied)
}

function sameFile(info, original) {
  return info.isFile() && info.nlink === 1n && info.dev === original.dev && info.ino === original.ino
    && info.size === original.size && info.mtimeNs === original.mtimeNs && info.ctimeNs === original.ctimeNs
}

async function verifyOpen(path, { target, file, info }) {
  const [current, resolved, entry] = await Promise.all([file.stat({ bigint: true }), realpath(path), lstat(path, { bigint: true })])
  verify(resolved === target && sameFile(current, info) && sameFile(entry, info))
}

// 仅取当前 profile 刚核对的文件。允许目录别名，但文件本身必须是独立的普通文件。
async function openChecked(path, remote, mediaOnly = false) {
  checkPath(path)
  if (!Number.isFinite(remote?.mtimeMs)) fail(403, '无法确认这是当前连接的本机文件。', { fallback: true })
  checkPath(remote.path)
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n) fail(403, '不能直接访问目录、设备、符号链接或硬链接。')
  if (!(info.mode & 0o444n)) fail(403, '文件没有开启读取权限，请检查文件属性。')
  const target = await realpath(path)
  checkPath(target)
  if (target !== await realpath(remote.path) || (await lstat(remote.path)).isSymbolicLink()) fail(403, '本机文件与当前连接指定的文件不一致。')
  if (mediaOnly && !(mediaName.test(path) && mediaName.test(target))) fail(415, '只能按媒体流读取受支持的音频或视频。')
  verify(remote.size === Number(info.size) && Math.abs(remote.mtimeMs - Number(info.mtimeNs) / 1e6) < 1)
  const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  const source = { target, file, info, size: Number(info.size) }
  try {
    await verifyOpen(path, source)
    return source
  } catch (error) {
    await file.close()
    throw error
  }
}

// 直接填入返回的字节数组。文本则分块严格解码，保留 UTF-8 BOM、换行和跨块字符。
async function readContent({ file, size, target }, asBytes) {
  const binary = { text: '', byteSize: size, binary: true }
  if (!asBytes && (binaryName.test(target) || mediaName.test(target))) return binary
  const bytes = asBytes ? new Uint8Array(size) : undefined
  const buffer = bytes ?? Buffer.allocUnsafe(Math.min(size, chunkSize))
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  let text = ''
  for (let position = 0; position < size;) {
    const { bytesRead } = await file.read(buffer, asBytes ? position : 0, Math.min(chunkSize, size - position), position)
    verify(bytesRead > 0)
    position += bytesRead
    if (asBytes) continue
    const chunk = buffer.subarray(0, bytesRead)
    if (chunk.includes(0) || (position === bytesRead && chunk.toString('latin1', 0, 4) === '\x7fELF')) return binary
    try { text += decoder.decode(chunk, { stream: position < size }) }
    catch (error) {
      if (error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') return binary
      throw error
    }
  }
  return bytes ?? { text, byteSize: size, binary: false }
}

async function readChecked(path, remoteStat, asBytes) {
  try {
    const source = await openChecked(path, remoteStat)
    try {
      const result = await readContent(source, asBytes)
      await verifyOpen(path, source)
      return result
    } finally { await source.file.close() }
  } catch (error) { report(error) }
}

export async function readLocalFile(path, remoteStat) {
  return readChecked(path, remoteStat, false)
}

export async function readLocalBytes(path, remoteStat) {
  return readChecked(path, remoteStat, true)
}

/** 返回已验证的只读句柄，调用方从该句柄按 Range 取流，并在结束、取消或失败时关闭它。 */
export async function openLocalMedia(path, remoteStat) {
  try {
    const { file, size } = await openChecked(path, remoteStat, true)
    return { file, size }
  } catch (error) { report(error) }
}

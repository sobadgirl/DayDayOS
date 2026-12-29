import type { FileContent } from '../domain/types'
import { desktopBridge } from './desktop'

/** 仅“非本机”回退到 Hermes。拒绝访问、连接变化及文件不匹配都应停止读取。 */
async function readDesktop(path: string, profile: string | undefined, binary: boolean, signal?: AbortSignal) {
  const bridge = desktopBridge()
  if (!profile || !bridge?.readLocalFile) return
  signal?.throwIfAborted()
  const result = await bridge.readLocalFile({ path, profile, ...(binary ? { binary: true } : {}) })
  signal?.throwIfAborted()
  if (!result.native) return
  if (!result.ok) throw Object.assign(new Error(result.error || '无法读取本机文件。'), { status: result.status ?? 500 })
  return result
}

export async function readDesktopText(path: string, profile?: string, signal?: AbortSignal): Promise<FileContent | undefined> {
  const result = await readDesktop(path, profile, false, signal)
  if (!result) return
  if (typeof result.text !== 'string' || !result.connection) throw new Error('本机没有返回完整的文本信息。')
  return {
    path, text: result.text, byteSize: result.byteSize, binary: !!result.binary, truncated: false,
    localScope: JSON.stringify([result.connection, profile, path]),
  }
}

export async function readDesktopBytes(path: string, profile: string, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
  const result = await readDesktop(path, profile, true, signal)
  if (!result) return
  const { bytes, byteSize } = result
  if (!bytes || (byteSize !== undefined && bytes.byteLength !== byteSize)) throw new Error('本机文件读取不完整。')
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
}

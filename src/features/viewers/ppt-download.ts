import { fetchFile, readFailure } from '../../services/file-read'

const MiB = 1024 ** 2
const AUTO_BYTES = 100 * MiB
export const PPT_MAX_BYTES = 500 * MiB

export type PptNotice = { stage: 'confirm'; size?: number } | { stage: 'error'; message: string }

const inaccessible = (status: number): PptNotice => ({ stage: 'error', message: readFailure(status).message })
const tooLarge: PptNotice = { stage: 'error', message: '演示文稿预览上限为 500 MiB。文件过大，无法预览，请在文件所在电脑上打开。' }

/** HEAD 只探测大小。仍需检查 GET 和实际字节数，以防文件变化或 SSH 流没有长度。 */
export async function downloadPpt(url: string, confirmed: boolean, signal: AbortSignal): Promise<PptNotice | ArrayBuffer> {
  const check = (size: number, exact = true): PptNotice | undefined => {
    if (size > PPT_MAX_BYTES) return tooLarge
    if (!confirmed && size > AUTO_BYTES) return { stage: 'confirm', size: exact ? size : undefined }
  }
  if (!confirmed) {
    const head = await fetchFile(url, signal, 'HEAD')
    if (head.status === 413) return tooLarge
    if (head.ok) {
      const notice = check(Number(head.headers.get('content-length')))
      if (notice) return notice
    } else if (head.status !== 405 && head.status !== 501) return inaccessible(head.status)
  }
  signal.throwIfAborted()
  const response = await fetchFile(url, signal)
  const size = Number(response.headers.get('content-length'))
  const notice = response.ok ? check(size) : response.status === 413 ? tooLarge : inaccessible(response.status)
  if (notice) {
    void response.body?.cancel()
    return notice
  }

  // 普通定长响应交给浏览器直接分配。无长度或压缩传输时按解码后的大小及时截断。
  if (!response.body || (size > 0 && !response.headers.has('content-encoding'))) {
    const bytes = await response.arrayBuffer()
    return check(bytes.byteLength) ?? bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    const limit = check(total, false)
    if (limit) {
      void reader.cancel()
      return limit
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes.buffer
}

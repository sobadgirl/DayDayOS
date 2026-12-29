/** 与 Hermes 的文本写入限制一致，大小按 UTF-8 编码后的字节数计算。 */
const TEXT_WRITE_LIMIT = 8 * 1024 ** 2
export const previewTooLarge = '文件过大，无法预览。请在文件所在电脑上打开。'
export const textWriteTooLarge = '文件超过 Hermes 的 8 MiB 文本写入上限，无法保存。'

export function textExceedsWriteLimit(file: { text: string; byteSize?: number }): boolean {
  if (typeof file.byteSize === 'number' && Number.isFinite(file.byteSize) && file.byteSize >= 0) {
    return file.byteSize > TEXT_WRITE_LIMIT
  }
  // 旧响应可能没有 byteSize。每个 UTF-16 码元最多占 3 个 UTF-8 字节。
  if (file.text.length * 3 <= TEXT_WRITE_LIMIT) return false
  return file.text.length > TEXT_WRITE_LIMIT || new TextEncoder().encode(file.text).byteLength > TEXT_WRITE_LIMIT
}

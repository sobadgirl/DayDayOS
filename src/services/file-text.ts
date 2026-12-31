/* 按 profile 读写一个文本文件（Hermes 原生接口）。 */
import type { FileContent } from '../domain/types'
import { isHtmlFile } from '../domain/html-file'
import { previewTooLarge } from '../domain/file-limits'
import { readDesktopText } from './local-file'
import { fetchFile, FileReadError, readFailure } from './file-read'
import { postWriteText, writeTextError } from './write-text'

export type FileStat = { path?: string; size?: number; mtimeMs?: number; stamp?: string }

/** 轻量检查文件是否变化（不读取正文）；404 返回 null，不支持该接口时返回 undefined 以便回退。 */
export async function statTextFile(path: string, profile?: string): Promise<FileStat | null | undefined> {
  const query = `?path=${encodeURIComponent(path)}${profile ? `&profile=${encodeURIComponent(profile)}` : ''}`
  const response = await fetchFile(`/api/fs/stat${query}`)
  if (response.status === 404) return null
  if (response.status === 405 || response.status === 501) return undefined
  if (!response.ok) throw readFailure(response.status, '检查文件状态')
  const result = await response.json() as Partial<FileStat>
  const stamp = typeof result.stamp === 'string' && result.stamp
    ? result.stamp
    : (typeof result.mtimeMs === 'number' && typeof result.size === 'number' ? `${result.mtimeMs}:${result.size}` : undefined)
  if (!stamp) return undefined
  return { path: result.path ?? path, size: result.size, mtimeMs: result.mtimeMs, stamp }
}

/** HTML 的脚本和内嵌图片必须完整读取。其余文本沿用默认预览上限。 */
export function readTextUrl(path: string, profile?: string) {
  const query = new URLSearchParams({ path })
  if (profile) query.set('profile', profile)
  if (isHtmlFile(path)) query.set('full_html', 'true')
  return `/api/fs/read-text?${query}`
}

export async function readTextContent(path: string, profile?: string, signal?: AbortSignal): Promise<FileContent> {
  const local = await readDesktopText(path, profile, signal)
  if (local) return local
  const response = await fetchFile(readTextUrl(path, profile), signal)
  // 带上 HTTP 状态：实时编辑据此区分“文件被删除”(404) 与临时故障。
  if (response.status === 413) {
    throw new FileReadError(previewTooLarge, 413)
  }
  if (!response.ok) throw readFailure(response.status)
  const result = await response.json().catch(() => undefined) as Partial<FileContent> | undefined
  signal?.throwIfAborted()
  if (typeof result?.text !== 'string' && result?.binary !== true) {
    throw new FileReadError('Hermes 未返回完整的文件内容，请重新打开。')
  }
  return {
    path: result.path ?? path,
    text: result.text ?? '',
    truncated: Boolean(result.truncated),
    binary: Boolean(result.binary),
    byteSize: result.byteSize,
    language: result.language,
    mimeType: result.mimeType
  }
}

export async function writeTextContent(path: string, content: string, profile?: string, sessionId?: string): Promise<{ path: string; byteSize?: number }> {
  const response = await postWriteText(path, content, profile, sessionId).catch(error => {
    if (error?.status === 413) throw error
    throw new Error('保存时连接中断，结果未知。请恢复连接后先核对文件内容。')
  })
  if (!response.ok) throw await writeTextError(response)
  // 回执无法解析时，保持无 status，让实时编辑先重读原件再决定是否重试。
  const result = await response.json().catch(() => null) as { path?: string; byteSize?: number; ok?: boolean } | null
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.ok === false ||
      (result.path !== undefined && typeof result.path !== 'string') ||
      (result.byteSize !== undefined && !Number.isFinite(result.byteSize))) {
    throw new Error('未收到有效的保存结果。请先核对文件内容，再决定是否重试。')
  }
  return { path: result.path ?? path, byteSize: result.byteSize }
}

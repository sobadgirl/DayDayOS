/* 按 profile 读写一个文本文件（Hermes 原生接口）。 */
import type { FileContent } from '../domain/types'
import { isHtmlFile } from '../domain/html-file'
import { previewTooLarge, textWriteTooLarge } from '../domain/file-limits'
import { readDesktopText } from './local-file'
import { postWriteText } from './write-text'

export type FileStat = { path?: string; size?: number; mtimeMs?: number; stamp?: string }

/** 轻量检查文件是否变化（不读取正文）；404 返回 null，不支持该接口时返回 undefined 以便回退。 */
export async function statTextFile(path: string, profile?: string): Promise<FileStat | null | undefined> {
  const query = `?path=${encodeURIComponent(path)}${profile ? `&profile=${encodeURIComponent(profile)}` : ''}`
  const response = await fetch(`/api/fs/stat${query}`, { credentials: 'include' })
  if (response.status === 404) return null
  if (response.status === 405 || response.status === 501) return undefined
  if (!response.ok) throw Object.assign(new Error('无法检查文件状态'), { status: response.status })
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
  const response = await fetch(readTextUrl(path, profile), { credentials: 'include', ...(signal ? { signal } : {}) })
  // 带上 HTTP 状态：实时编辑据此区分“文件被删除”(404) 与临时故障。
  if (response.status === 413) {
    throw Object.assign(new Error(previewTooLarge), { status: 413 })
  }
  if (!response.ok) throw Object.assign(new Error(response.status === 404 ? '文件不存在或已被移动' : '无法读取这个文件'), { status: response.status })
  const result = await response.json() as Partial<FileContent>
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
  const response = await postWriteText(path, content, profile, sessionId)
  if (!response.ok) {
    const detail = response.status === 413 ? textWriteTooLarge : await response.text().catch(() => '')
    // 带 HTTP 状态表示服务端明确拒绝；网络中断时 fetch 本身抛错、没有状态，写入结果未知。
    throw Object.assign(new Error(detail || '无法写入这个文件'), { status: response.status })
  }
  const result = await response.json() as { path?: string; byteSize?: number }
  return { path: result.path ?? path, byteSize: result.byteSize }
}

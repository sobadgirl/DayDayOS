/*
 * 标准 Markdown 相对链接：生成写法、判断目标是否还在、按文件名找回移动过的文件、读取本地图片。
 * 全部走 Hermes 现有接口。
 */
import type { WikiScopeValue } from '../wiki-links/wiki-links'

const IMAGE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i
export const isImagePath = (path: string) => IMAGE.test(path)
export const baseName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

/** `to` 相对于 `fromFile` 所在目录的写法；两者都是绝对路径。 */
export function relativePath(fromFile: string, to: string) {
  const from = fromFile.split('/').slice(0, -1)
  const target = to.split('/')
  let same = 0
  while (same < from.length && same < target.length - 1 && from[same] === target[same]) same++
  return [...from.slice(same).map(() => '..'), ...target.slice(same)].join('/')
}

/** 解码百分号编码的 UTF-8 片段（例如中文路径），遇到非法 `%` 序列时保留原样。 */
export function decodePercent(value: string) {
  return value.replace(/(?:%[0-9A-Fa-f]{2})+/g, sequence => {
    try { return decodeURIComponent(sequence) } catch { return sequence }
  })
}

/** 链接地址保留原始中文和空格，只对语法冲突字符做最小转义；含空白或括号时用 `<...>` 包裹（锚点放在尖括号内）。 */
export function linkDestination(path: string, fragment = '') {
  const safe = path.replace(/[<>#]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
    .replace(/%(?=[0-9A-Fa-f]{2})/g, '%25')
  const full = `${safe}${fragment}`
  return /[\s()]/.test(full) ? `<${full}>` : full
}

/** 把本地文件引用地址规范化为可读中文路径（含空白或括号时包在 `<...>` 中）；不改动非文件地址。 */
export function normalizeLocalDestination(url: string) {
  const trimmed = url.trim().replace(/^<|>$/g, '')
  const hash = trimmed.indexOf('#')
  const rawPath = hash < 0 ? trimmed : trimmed.slice(0, hash)
  const rawFragment = hash < 0 ? '' : trimmed.slice(hash)
  const decodedPath = rawPath.split('/').map(decodePercent).join('/')
  const decodedFragment = decodePercent(rawFragment)
  return linkDestination(decodedPath, decodedFragment)
}

/** 默认显示完整文件名（含后缀）；引用的图片也按文件处理，写成普通链接，只有 `![…](…)` 才直接显示图片。 */
export function markdownFileLink(fromFile: string, to: string) {
  const label = baseName(to).replace(/[\\[\]]/g, '\\$&')
  return `[${label}](${linkDestination(relativePath(fromFile, to))})`
}

/** `complete.path` 的结果里取出文件，路径相对于搜索根目录。 */
export async function searchFiles(scope: WikiScopeValue, query: string) {
  const items = await scope.search(`@file:${query}`)
  const root = scope.root.replace(/\/+$/, '')
  return items.flatMap(item => {
    if (!item.text.startsWith('@file:') || item.text.endsWith('/')) return []
    const relative = item.text.slice('@file:'.length)
    return relative ? [{ relative, path: relative.startsWith('/') ? relative : `${root}/${relative}` }] : []
  })
}

/**
 * `@` 补全里要列出的文件夹。后端在输入不足两个字或路径以 `/` 结尾时只看这一层，
 * 文件和文件夹要分开问；更长的名字会跨子目录搜文件，不需要文件夹。
 */
export async function searchFolders(scope: WikiScopeValue, query: string) {
  const name = query.slice(query.lastIndexOf('/') + 1)
  if (name.length >= 2) return []
  const items = await scope.search(`@folder:${query}`)
  return items.flatMap(item => item.text.startsWith('@folder:') ? [item.text.slice('@folder:'.length).replace(/\/+$/, '')] : []).filter(Boolean)
}

/** 只有后端明确说不存在才算断链；查不了时按存在处理，交给打开流程报错。 */
export async function fileMissing(scope: WikiScopeValue, path: string) {
  try {
    const response = await fetch(`/api/fs/download?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(scope.profile)}`, { method: 'HEAD', credentials: 'include' })
    return response.status === 404
  } catch { return false }
}

export async function findMoved(scope: WikiScopeValue, missing: string) {
  const name = baseName(missing).toLowerCase()
  const found = await searchFiles(scope, baseName(missing))
  return found.map(item => item.path).filter(path => path !== missing && baseName(path).toLowerCase() === name)
}

export const insideRoot = (scope: WikiScopeValue, path: string) => path.startsWith(`${scope.root.replace(/\/+$/, '')}/`)

/** 读取工作目录内的本地图片；目录外的路径不读。 */
export async function readLocalImage(scope: WikiScopeValue, path: string, signal?: AbortSignal): Promise<string> {
  if (!insideRoot(scope, path)) throw new Error('outside')
  const response = await fetch(`/api/fs/read-data-url?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(scope.profile)}`, { credentials: 'include', signal })
  if (!response.ok) throw new Error('unreadable')
  const { dataUrl } = await response.json() as { dataUrl?: string }
  if (!dataUrl?.startsWith('data:image/')) throw new Error('unreadable')
  return dataUrl
}

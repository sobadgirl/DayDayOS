/*
 * 标准 Markdown 图片语法解析与本地路径解析（用于属性查看）。
 * 明确只匹配标准 `![alt](url)` 写法（含 `<带空格路径>` 与可选标题）；
 * 不匹配 Obsidian `![[...]]`、无地址的 `![alt]`、普通链接 `[label](url)` 或 `.dbase` 嵌入。
 */
import { markdownLinkTarget } from './markdown-link-target'
import { insideRoot } from '../features/file-links/file-links'
import type { WikiScopeValue } from '../features/wiki-links/wiki-links'

export type MarkdownImageRef = {
  alt: string
  src: string
  title?: string
  /** 磁盘上的原始片段，删除单张时原样保留其余项。 */
  raw: string
}

export type ResolvedMarkdownImage =
  | { kind: 'data'; url: string }
  | { kind: 'local'; scope: WikiScopeValue; path: string }
  | { kind: 'remote' | 'outside' | 'unresolved' }

const DBASE_TARGET = /\.dbase(?:#[^>]*)?$/i
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i

function findClosingBracket(text: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) { i++; continue }
    if (ch === '\n' || ch === '\r') return -1
    if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function unescapeAlt(raw: string): string {
  return raw.replace(/\\([\\[\]()*"'])/g, '$1')
}

function parseDestinationAndTitle(
  text: string,
  openParen: number,
): { src: string; title?: string; end: number } | null {
  let i = openParen + 1
  const skipSpace = () => { while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++ }
  skipSpace()

  let src = ''
  if (text[i] === '<') {
    i++
    const start = i
    while (i < text.length && text[i] !== '>' && text[i] !== '\n' && text[i] !== '\r') {
      if (text[i] === '\\' && i + 1 < text.length) { i += 2; continue }
      i++
    }
    if (text[i] !== '>') return null
    src = text.slice(start, i)
    i++
  } else {
    const start = i
    let depth = 0
    while (i < text.length) {
      const ch = text[i]
      if (ch === '\\' && i + 1 < text.length) { i += 2; continue }
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') break
      if (ch === '(') depth++
      else if (ch === ')') {
        if (depth === 0) break
        depth--
      }
      i++
    }
    if (i === start) return null
    src = text.slice(start, i)
  }

  src = src.trim()
  if (!src || DBASE_TARGET.test(src)) return null

  skipSpace()
  let title: string | undefined
  if (text[i] === '"' || text[i] === "'" || text[i] === '(') {
    const closeChar = text[i] === '(' ? ')' : text[i]
    i++
    const start = i
    while (i < text.length && text[i] !== closeChar && text[i] !== '\n' && text[i] !== '\r') {
      if (text[i] === '\\' && i + 1 < text.length) { i += 2; continue }
      i++
    }
    if (text[i] !== closeChar) return null
    title = text.slice(start, i)
    i++
    skipSpace()
  }

  if (text[i] !== ')') return null
  return { src, title, end: i + 1 }
}

function parseImageAt(text: string, start: number): { image: MarkdownImageRef; end: number } | null {
  if (text[start] !== '!' || text[start + 1] !== '[') return null
  const labelEnd = findClosingBracket(text, start + 1)
  if (labelEnd < 0 || text[labelEnd + 1] !== '(') return null
  const dest = parseDestinationAndTitle(text, labelEnd + 1)
  if (!dest) return null
  return {
    image: {
      alt: unescapeAlt(text.slice(start + 2, labelEnd)),
      src: dest.src,
      title: dest.title,
      raw: text.slice(start, dest.end),
    },
    end: dest.end,
  }
}

/** 仅当整段文字恰好是一条标准 Markdown 图片语法时返回解析结果；拒绝 `![[...]]`、无地址写法与 `.dbase`。 */
export function parseMarkdownImage(value: unknown): MarkdownImageRef | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('![')) return null
  const parsed = parseImageAt(trimmed, 0)
  if (!parsed || parsed.end !== trimmed.length) return null
  return parsed.image
}

/** 当整段文字只由 1 条或多条标准 Markdown 图片（及空白分隔）组成时返回数组，否则返回 null。 */
export function parseMarkdownImageList(value: unknown): MarkdownImageRef[] | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('![')) return null
  const images: MarkdownImageRef[] = []
  let i = 0
  while (i < trimmed.length) {
    while (i < trimmed.length && /\s/.test(trimmed[i])) i++
    if (i >= trimmed.length) break
    const parsed = parseImageAt(trimmed, i)
    if (!parsed) return null
    images.push(parsed.image)
    i = parsed.end
  }
  return images.length > 0 ? images : null
}

/** 仅提取可用于展示的图片显示名（优先 alt，其次路径文件名）。 */
export function markdownImageLabel(image: MarkdownImageRef): string {
  if (image.alt.trim()) return image.alt.trim()
  const clean = image.src.split(/[?#]/, 1)[0]
  const name = clean.split('/').filter(Boolean).at(-1) ?? clean
  try { return decodeURIComponent(name) } catch { return name || '图片' }
}

/** 把标准 Markdown 图片地址解析为可安全展示的来源：仅允许 `data:image/` 与当前工作目录内文件。 */
export function resolveMarkdownImageSource(
  src: string,
  fromFile?: string,
  root?: string,
  profile?: string,
): ResolvedMarkdownImage {
  const trimmed = src.trim()
  if (!trimmed) return { kind: 'unresolved' }
  if (trimmed.startsWith('data:image/')) return { kind: 'data', url: trimmed }
  if (/^https?:\/\//i.test(trimmed)) return { kind: 'remote' }
  if (trimmed.startsWith('//') || (SCHEME_RE.test(trimmed) && !/^file:/i.test(trimmed) && !/^[A-Za-z]:[\\/]/.test(trimmed))) {
    return { kind: 'unresolved' }
  }
  if (!fromFile || !root || !profile) return { kind: 'unresolved' }
  const target = markdownLinkTarget(trimmed, fromFile)
  if (!target || target.kind !== 'file') return { kind: 'unresolved' }
  const scope: WikiScopeValue = { profile, root, search: async () => [] }
  if (!insideRoot(scope, target.path)) return { kind: 'outside' }
  return { kind: 'local', scope, path: target.path }
}

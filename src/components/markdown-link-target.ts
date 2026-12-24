import type { Ref } from '../features/bases/model/refs'
import { isPreviewFileHref, noteDirectory } from '../vendor/hermes-desktop/lib/preview-markdown-links'

/** The platform URL resolver turns a document-relative target into the local file it names. */
export function linkedFile(target: string, from: string) {
  try {
    const base = `file://${(noteDirectory(from) ?? '/').replace(/\/?$/, '/').split('/').map(encodeURIComponent).join('/')}`
    return decodeURIComponent(new URL(target, base).pathname)
  } catch { return undefined }
}

/** 编辑器里打开 Markdown 链接：网页链接在新窗口打开，文件链接解析为本机路径，其余不处理。 */
export function markdownLinkTarget(href: string, from: string): { kind: 'web'; url: string } | { kind: 'file'; path: string } | null {
  const raw = href.trim()
  if (/^https?:\/\//i.test(raw)) return { kind: 'web', url: raw }
  if (!isPreviewFileHref(raw)) return null
  const path = linkedFile(raw, from)
  return path ? { kind: 'file', path } : null
}

/** 解析 frontmatter 关联属性（markdown 相对路径或 wiki 名称）为本机绝对路径。 */
export function resolvePropertyRefPath(ref: Ref, fromFile: string, root?: string): string | undefined {
  const raw = ref.path.trim()
  if (!raw) return undefined
  if (ref.kind === 'markdown') {
    const encoded = raw.split('/').map(segment => segment === '.' || segment === '..' ? segment : encodeURIComponent(segment)).join('/')
    return linkedFile(encoded, fromFile)
  }
  const withExt = /\.[^/]+$/.test(raw) ? raw : `${raw}.md`
  if (root && !/^\.\.?\//.test(withExt)) {
    return `${root.replace(/\/+$/, '')}/${withExt.replace(/^\/+/, '')}`
  }
  const encoded = withExt.split('/').map(segment => segment === '.' || segment === '..' ? segment : encodeURIComponent(segment)).join('/')
  return linkedFile(encoded, fromFile)
}

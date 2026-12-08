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

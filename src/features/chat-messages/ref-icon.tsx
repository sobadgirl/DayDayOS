import { referenceStyle } from '../../vendor/hermes-desktop/components/assistant-ui/reference-kinds'
import { isImagePath } from '../file-links/file-links'
import './refs.css'

/*
 * 对话和文档编辑器共用的引用外观：类型图标加名称（样式见 refs.css）。
 */

export type RefKind = 'file' | 'folder' | 'image' | 'url'

/** 文档里的链接地址属于哪类引用；页内锚点等不算。 */
export function linkRefKind(href: string): RefKind | null {
  const raw = href.trim()
  if (/^https?:\/\//i.test(raw)) return 'url'
  const path = raw.split('#')[0]
  if (!path || /^[a-z][a-z0-9+.-]+:/i.test(path) && !/^file:/i.test(path)) return null
  return path.endsWith('/') ? 'folder' : isImagePath(path) ? 'image' : 'file'
}

export const refIconPaths = (kind: string) => referenceStyle(kind).paths

export function RefIcon({ kind }: { kind: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{refIconPaths(kind).map(path => <path key={path} d={path} />)}</svg>
}

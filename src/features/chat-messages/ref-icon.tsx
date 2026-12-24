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

const SVG_NS = 'http://www.w3.org/2000/svg'

/** 生成与对话和正文一致的引用类型图标 SVG。 */
export function createRefIcon(kind: RefKind, attributes: Record<string, string> = {}) {
  const icon = document.createElementNS(SVG_NS, 'svg')
  for (const [name, value] of Object.entries({ class: 'cm-md-ref-icon', width: '16', height: '16', 'aria-hidden': 'true', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) {
    icon.setAttribute(name, value)
  }
  for (const shape of refIconPaths(kind)) {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', shape)
    icon.append(path)
  }
  for (const [name, value] of Object.entries(attributes)) icon.setAttribute(name, value)
  return icon
}

export function RefIcon({ kind }: { kind: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{refIconPaths(kind).map(path => <path key={path} d={path} />)}</svg>
}

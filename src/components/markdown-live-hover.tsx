import { syntaxTree } from '@codemirror/language'
import { hoverTooltip, type EditorView } from '@codemirror/view'
import { createRoot } from 'react-dom/client'
import { HOVER_MS, LinkPreview, type PreviewTarget } from '../features/file-links/LinkPreview'
import { isEditingLink, openLinkEditor } from './markdown-live-editing'
import { type WikiHost } from './markdown-live-wiki'
import { markdownLinkTarget } from './markdown-link-target'

function linkAt(view: EditorView, pos: number, side: -1 | 1, document: string | undefined): { from: number; to: number; target: PreviewTarget; editable: boolean } | null {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(view.state).resolveInner(pos, side); node; node = node.parent) {
    const url = node.name === 'Link' ? node.getChild('URL') : node.name === 'URL' && node.parent?.name !== 'Link' && node.parent?.name !== 'Image' ? node : null
    if (!url) continue
    const href = view.state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '')
    const found = markdownLinkTarget(href, document ?? '')
    if (!found || found.kind === 'file' && !document) return null
    return { from: node.from, to: node.to, target: found.kind === 'web' ? { url: found.url } : { path: found.path }, editable: node.name === 'Link' }
  }
  return null
}

/** 实时预览里悬停链接时弹出内容预览。 */
export const linkHover = (wiki: WikiHost, document: string | undefined) => hoverTooltip((view, pos, side) => {
  if (isEditingLink(view.state)) return null
  const link = linkAt(view, pos, side, document)
  if (!link) return null
  const onEdit = !view.state.readOnly && link.editable
    ? () => openLinkEditor(view, { from: link.from, to: link.to })
    : undefined
  return {
    pos: link.from,
    end: link.to,
    create: () => {
      const dom = window.document.createElement('div')
      dom.className = 'cm-link-preview'
      const root = createRoot(dom)
      root.render(<LinkPreview scope={wiki.scope()} target={link.target} onEdit={onEdit} />)
      // 浮层销毁可能发生在 React 渲染期间，延后卸载。
      return { dom, destroy: () => { setTimeout(() => root.unmount()) } }
    },
  }
}, { hoverTime: HOVER_MS })

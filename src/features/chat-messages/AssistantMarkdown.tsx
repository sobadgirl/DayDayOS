import { renderMediaTags } from '../../vendor/hermes-desktop/lib/chat-messages/parts'
import { parseMarkdownIntoBlocksCached } from '../../vendor/hermes-desktop/lib/markdown-blocks'
import { preprocessMarkdown } from '../../vendor/hermes-desktop/lib/markdown-preprocess'
import { filePathFromMediaPath, isFileMediaPath, mediaPathFromMarkdownHref } from '../../vendor/hermes-desktop/lib/media'
import { previewTargetFromMarkdownHref } from '../../vendor/hermes-desktop/lib/preview-targets'
import { remarkSoftBreaks } from '../../vendor/hermes-desktop/lib/remark-soft-breaks'
import { remarkTranscriptDirectives, segmentTranscriptDirectives } from '../../vendor/hermes-desktop/lib/transcript-directives'
import { tailBoundedRemend } from '@assistant-ui/react-streamdown'
import { Children, createContext, isValidElement, memo, useContext, useMemo, type ComponentProps, type ReactNode } from 'react'
import { Streamdown, type Components } from 'streamdown'
import { HtmlPreview, MediaDelivery, type ChatFileAccess } from './DeliveryBlocks'
import { baseComponents, mathPlugins, documentRemarkPlugins } from './markdown-base'

/*
 * Mirrors Desktop's assistant text pipeline (markdown-text.tsx): MEDIA tags become `#media:` links,
 * the official preprocessing and tail repair run, then the same remark plugins. Only the elements
 * those links and directives turn into are this app's own.
 */
const Files = createContext<ChatFileAccess | undefined>(undefined)

const remarkPlugins = [...documentRemarkPlugins, remarkTranscriptDirectives, remarkSoftBreaks]

export function prepareAssistantText(text: string): string {
  try { return tailBoundedRemend(preprocessMarkdown(renderMediaTags(text))) } catch { return text }
}

/** A file named by a delivery tag, preview target or filesystem link. */
function Delivery({ target }: { target: string }) {
  const files = useContext(Files)
  const path = filePathFromMediaPath(target)
  if (/^https?:\/\//i.test(path)) return <a href={path} target="_blank" rel="noopener noreferrer">{path}</a>
  return /\.html?$/i.test(path) ? <HtmlPreview path={path} files={files} /> : <MediaDelivery path={path} files={files} />
}

const deliveryTarget = (href?: string) => mediaPathFromMarkdownHref(href) ?? previewTargetFromMarkdownHref(href)
  ?? (href && !href.startsWith('#') && isFileMediaPath(href) ? href : null)

// Delivery blocks are not phrasing content, so their paragraph becomes a div.
const holdsDelivery = (children: ReactNode): boolean => Children.toArray(children).some(child =>
  isValidElement<{ href?: string; children?: ReactNode }>(child) && (Boolean(deliveryTarget(child.props.href)) || holdsDelivery(child.props.children)))

function Paragraph({ node: _node, children, ...props }: ComponentProps<'p'> & { node?: unknown }) {
  const plain = typeof children === 'string' ? children
    : Array.isArray(children) && children.length && children.every(child => typeof child === 'string') ? children.join('') : null
  const segments = plain === null ? null : segmentTranscriptDirectives(plain)
  // `::preview` is the one directive this client claims; others stay prose, as unclaimed ones do on Desktop.
  const claimed = (segment: NonNullable<typeof segments>[number]) => segment.kind === 'directive' && segment.directive.name === 'preview' && Boolean(segment.directive.attrs.file)
  if (segments?.some(claimed)) {
    const blocks: ReactNode[] = []
    let prose = ''
    const flush = () => { if (prose.trim()) blocks.push(<p key={blocks.length}>{prose.trim()}</p>); prose = '' }
    for (const segment of segments) {
      if (segment.kind === 'directive' && claimed(segment)) { flush(); blocks.push(<Delivery key={blocks.length} target={segment.directive.attrs.file} />) }
      else prose += segment.kind === 'prose' ? segment.text : segment.directive.source
    }
    flush()
    return <>{blocks}</>
  }
  return holdsDelivery(children) ? <div className="message-delivery-paragraph">{children}</div> : <p {...props}>{children}</p>
}

const components = {
  ...baseComponents,
  p: Paragraph,
  a: ({ node: _node, children, href }: ComponentProps<'a'> & { node?: unknown }) => {
    const target = deliveryTarget(href)
    return target ? <Delivery target={target} /> : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
  },
} as unknown as Components

export const AssistantMarkdown = memo(function AssistantMarkdown({ text, streaming = false, files }: { text: string; streaming?: boolean; files?: ChatFileAccess }) {
  const prepared = useMemo(() => prepareAssistantText(text), [text])
  return <Files.Provider value={files}>
    <div className="message-markdown">
      <Streamdown mode={streaming ? 'streaming' : 'static'} controls={false} lineNumbers={false} parseIncompleteMarkdown={false}
        parseMarkdownIntoBlocksFn={parseMarkdownIntoBlocksCached} plugins={mathPlugins} remarkPlugins={remarkPlugins}
        components={components}>{prepared}</Streamdown>
    </div>
  </Files.Provider>
})

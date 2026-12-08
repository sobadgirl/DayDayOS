import { normalizeFilePreviewMath } from '../../vendor/hermes-desktop/lib/markdown-preprocess'
import { memo } from 'react'
import { Streamdown } from 'streamdown'
import { remarkSoftBreaks } from '../../vendor/hermes-desktop/lib/remark-soft-breaks'
import { baseComponents, mathPlugins, documentRemarkPlugins } from './markdown-base'

// Desktop renders reasoning through the chat pipeline, where single newlines are line breaks.
const remarkPlugins = [...documentRemarkPlugins, remarkSoftBreaks]

/** Plain Markdown (reasoning, quoted material): Desktop's renderer without chat delivery handling. */
export const MarkdownContent = memo(function MarkdownContent({ text }: { text: string }) {
  return <div className="message-markdown">
    <Streamdown mode="static" controls={false} lineNumbers={false} plugins={mathPlugins} remarkPlugins={remarkPlugins} components={baseComponents}>{normalizeFilePreviewMath(text)}</Streamdown>
  </div>
})

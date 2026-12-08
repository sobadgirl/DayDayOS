import { defaultRemarkPlugins } from 'streamdown'
import { createMemoizedMathPlugin } from '../../vendor/hermes-desktop/lib/katex-memo'
import type { ComponentProps } from 'react'
import type { Components } from 'streamdown'
import 'katex/dist/katex.min.css'
import { MarkdownCode } from './HighlightedCode'
import { remarkAvoidAccidentalBlocks } from './remark-avoid-accidental-blocks'

/** The same math plugin and options Desktop uses for chat and file previews. */
export const mathPlugins = { math: createMemoizedMathPlugin({ singleDollarTextMath: true }) }

type Props<Tag extends 'a' | 'img' | 'code' | 'table'> = ComponentProps<Tag> & { node?: unknown }

/**
 * Element rendering shared by every Markdown surface. Streamdown's own widgets are Tailwind-styled,
 * so the app supplies plain elements and keeps its own look.
 */
export const baseComponents = {
  inlineCode: ({ node: _node, ...props }: Props<'code'>) => <code {...props} />,
  code: ({ className, children }: Props<'code'>) => <pre><MarkdownCode className={className}>{children}</MarkdownCode></pre>,
  table: ({ node: _node, children }: Props<'table'>) => <table>{children}</table>,
  a: ({ node: _node, children, href }: Props<'a'>) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  // Remote image URLs may carry tokens. Opening a link is explicit, never an automatic request.
  img: ({ src, alt }: Props<'img'>) => typeof src === 'string' ? <a href={src} target="_blank" rel="noopener noreferrer">{alt || '查看图片'}</a> : null,
} as unknown as Components

/**
 * Streamdown 默认的 remark 插件，改两处：
 * 单个 `~` 不算删除线（要写 `~~`），否则正文里两个 `~/路径` 之间会整段划掉；
 * 段落下单独一行 `-`、四个空格缩进不算标题或代码块，与编辑器保持一致。
 */
type RemarkPlugin = (typeof defaultRemarkPlugins)[string]
export const documentRemarkPlugins: RemarkPlugin[] = [
  ...Object.entries(defaultRemarkPlugins).map(([name, plugin]) =>
    name === 'gfm' && Array.isArray(plugin) ? [plugin[0], { ...plugin[1] as object, singleTilde: false }] as RemarkPlugin : plugin),
  remarkAvoidAccidentalBlocks as RemarkPlugin,
]

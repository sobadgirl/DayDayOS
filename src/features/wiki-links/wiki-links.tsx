import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { NativeCompletion } from '../chat-composer/types'
import { RefIcon } from '../chat-messages/ref-icon'
import { HoverPreview } from '../file-links/LinkPreview'

/*
 * Obsidian `[[links]]` and `![[image]]` embeds. This is an addition on top of Desktop's file preview,
 * which has neither: a remark plugin parses the syntax inside the same pipeline, and file names are
 * looked up by the host's `search` (a directory-listing search, see file-links/listing-search).
 */

/** Where names are searched. Provided by the host for each file view; absent means no lookup. */
export type WikiScopeValue = { profile: string; root: string; search: (word: string) => Promise<NativeCompletion[]> }
export const WikiScope = createContext<WikiScopeValue | undefined>(undefined)

type Node = { type: string; value?: string; url?: string; data?: { alias?: string; hProperties?: Record<string, unknown> }; children?: Node[] }
const IMAGE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i
export const isWikiImage = (target: string) => IMAGE.test(target.trim())

/** Turns the parser's nodes into hash links, which survive Streamdown's sanitiser like Desktop's `#preview/` ones. */
export const wikiNodesAsLinks = () => (tree: Node) => {
  const visit = (node: Node) => {
    if (node.type !== 'wikiLink' && node.type !== 'embed') { node.children?.forEach(visit); return }
    const [, target = '', heading = ''] = /^([^#]*)(?:#(.*))?$/s.exec(node.value ?? '') ?? []
    const image = node.type === 'embed' && isWikiImage(target)
    const width = String(node.data?.hProperties?.['data-fs-width'] ?? '')
    const label = node.data?.alias ?? (image ? target : node.value ?? '')
    const database = node.type === 'embed' && /\.base$/i.test(target.trim())
    node.url = database ? `#wiki-base/${encodeURIComponent(heading)}/${encodeURIComponent(target.trim())}` : !target.trim() ? `#${heading}` : image ? `#wiki-image/${width}/${encodeURIComponent(target.trim())}` : `#wiki/${encodeURIComponent(target.trim())}`
    node.type = 'link'
    node.children = [{ type: 'text', value: label }]
    delete node.value
    delete node.data
  }
  visit(tree)
}

/** Obsidian's rule: a whole name or trailing path matches, and the shortest path wins. */
export async function findWikiTarget(scope: WikiScopeValue, target: string): Promise<string | undefined> {
  const wanted = target.replace(/^\/+/, '').toLowerCase()
  const results = await scope.search(`@file:${target.split('/').filter(Boolean).at(-1) ?? target}`)
  const matches = results.flatMap(item => item.text.startsWith('@file:') ? [item.text.slice('@file:'.length)] : []).filter(file => {
    const full = file.toLowerCase()
    return [full, full.replace(/\.(md|mdx|markdown)$/, '')].some(path => path === wanted || path.endsWith(`/${wanted}`))
  })
  const match = matches.sort((a, b) => a.length - b.length)[0]
  return match === undefined ? undefined : `${scope.root.replace(/\/+$/, '')}/${match}`
}

/** The embedded image as a data URL, read through the same endpoint as file preview. */
export async function readWikiImage(scope: WikiScopeValue, target: string, signal?: AbortSignal): Promise<string> {
  const path = await findWikiTarget(scope, target)
  if (!path) throw new Error('missing')
  const response = await fetch(`/api/fs/read-data-url?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(scope.profile)}`, { credentials: 'include', signal })
  if (!response.ok) throw new Error('unreadable')
  const { dataUrl } = await response.json() as { dataUrl?: string }
  if (!dataUrl) throw new Error('unreadable')
  return dataUrl
}

export function WikiLink({ target, onOpen, children }: { target: string; onOpen?: (path: string) => void; children: ReactNode }) {
  const scope = useContext(WikiScope)
  const [status, setStatus] = useState<'' | 'searching' | 'missing' | 'failed'>('')
  // Only the latest click on a still-shown document may navigate.
  const attempt = useRef(0)
  useEffect(() => () => { attempt.current = -1 }, [])
  if (!scope || !onOpen) return <span className="file-document-reference" title="这里暂不支持打开双链">{children}</span>
  const open = async () => {
    const current = ++attempt.current
    setStatus('searching')
    try {
      const path = await findWikiTarget(scope, target)
      if (attempt.current !== current) return
      setStatus(path ? '' : 'missing')
      if (path) onOpen(path)
    } catch {
      if (attempt.current === current) setStatus('failed')
    }
  }
  return <HoverPreview target={{ wiki: target }}><button type="button" className="file-document-link ref" data-ref="file" onClick={() => void open()}>
    <RefIcon kind="file" />{children}
    {status && <small role="status">（{status === 'searching' ? '查找中…' : status === 'missing' ? '没找到' : '查找失败'}）</small>}
  </button></HoverPreview>
}

export function WikiImage({ target, width }: { target: string; width?: number }) {
  const scope = useContext(WikiScope)
  const key = JSON.stringify([scope?.profile, scope?.root, target])
  const [state, setState] = useState<{ key: string; source?: string }>()
  useEffect(() => {
    if (!scope) return
    const controller = new AbortController()
    void readWikiImage(scope, target, controller.signal)
      .then(source => { if (!controller.signal.aborted) setState({ key, source }) })
      .catch(() => { if (!controller.signal.aborted) setState({ key }) })
    return () => controller.abort()
  }, [key])
  const current = state?.key === key ? state : undefined
  if (current?.source) return <img className="file-wiki-image" src={current.source} alt={target} width={width} />
  return <span className="file-image-reference">{target}<span className="file-reference-note"> · {!scope ? '图片暂不预览' : current ? '没找到或无法读取' : '正在读取图片…'}</span></span>
}

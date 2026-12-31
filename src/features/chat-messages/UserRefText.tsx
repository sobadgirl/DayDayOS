import { Fragment, useContext, useEffect, useState, type ReactNode } from 'react'
import { readImageUrl } from '../../services/file-image'
import { refChipLabel } from '../../vendor/hermes-desktop/components/assistant-ui/directive-text'
import { referenceRe, unwrapReferenceValue } from '../../vendor/hermes-desktop/components/assistant-ui/reference-kinds'
import { MarkdownContent } from './MarkdownContent'
import { refAction, RefAccess } from './ref-actions'
import { RefIcon } from './ref-icon'
import { resolveDeliveryPath } from './deliveries'
import './refs.css'

const FENCE_RE = /(?<=^|\n)(`{3,})[^\n`]*\r?\n([\s\S]*?\r?\n|)\1(?=[ \t]*(?:\r?\n|$))/g
const INLINE_CODE_RE = /(`+)([^`\n][\s\S]*?)\1/g
const IMAGE_HINT_RE = /^\[Image attached(?: at)?: ([^\n\]]+)\]$/gm

/**
 * Hermes stores an attached image as `[Image attached…]` lines plus `[screenshot]` stand-ins; Desktop
 * turns them back into `@image:` references. A `[screenshot]` without such a line is left alone.
 */
export function imageHintsToRefs(text: string): string {
  if (!new RegExp(IMAGE_HINT_RE.source, 'm').test(text)) return text
  return text.replace(IMAGE_HINT_RE, (_, path: string) => `@image:\`${path}\``).replace(/(\n\[screenshot\])+\s*$/, '')
}

export const hasReferences = (text: string) => referenceRe().test(imageHintsToRefs(text))

/** A sent picture shows as a thumbnail (as in Desktop); click opens it large. Falls back to a chip. */
function ImageRef({ id, label, body }: { id: string; label: string; body: ReactNode }) {
  const access = useContext(RefAccess)
  const direct = /^(https?|data|blob):/i.test(id)
  const [source, setSource] = useState<string | undefined>(direct ? id : undefined)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (direct || !access) return
    const controller = new AbortController()
    void readImageUrl(resolveDeliveryPath(id, access.cwd), access.profile, controller.signal)
      .then(url => { if (!controller.signal.aborted) setSource(url) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [id, direct, access?.profile, access?.cwd])
  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open])
  if (failed || (!source && !access && !direct)) return <span className="ref" data-ref="image" title={id}>{body}</span>
  if (!source) return <span className="user-ref-thumb-loading" role="status" aria-label="正在加载图片" />
  return <>
    <button type="button" className="user-ref-thumb" title={label} aria-label={`查看图片 ${label}`} onClick={() => setOpen(true)} onError={() => setFailed(true)}><img src={source} alt={label} onError={() => setFailed(true)} /></button>
    {open && <div className="user-ref-lightbox" role="dialog" aria-modal="true" aria-label={label} onClick={() => setOpen(false)}>
      <img src={source} alt={label} onClick={event => event.stopPropagation()} />
      <button type="button" aria-label="关闭预览" onClick={() => setOpen(false)}>×</button>
    </div>}
  </>
}

function Chip({ type, raw }: { type: string; raw: string }) {
  const id = unwrapReferenceValue(raw)
  const access = useContext(RefAccess)
  // An image is named by its file: the stored cache path says nothing useful.
  const label = type === 'image' ? id.split(/[?#]/)[0].split('/').filter(Boolean).at(-1) ?? id : refChipLabel(type, id)
  const body = <><RefIcon kind={type} />{label}</>
  if (type === 'image') return <ImageRef id={id} label={label} body={body} />
  const action = refAction(type, id, access)
  if (!action) return <span className="ref" data-ref={type} title={id}>{body}</span>
  return 'href' in action
    ? <a className="ref" data-ref={type} href={action.href} title={id} {...(action.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{body}</a>
    : <button type="button" className="ref" data-ref={type} title={type === 'file' ? `打开 ${id}（按住 Shift 或 Alt 在新标签打开）` : `打开 ${id}`} onClick={event => event.altKey || event.shiftKey ? action.open({ newTab: true }) : action.open()}>{body}</button>
}

/** `pattern` matches become nodes; everything between them goes to `rest`. */
function split(text: string, matches: RegExpMatchArray[], node: (match: RegExpMatchArray, key: string) => ReactNode, rest: (text: string, key: string) => ReactNode) {
  const out: ReactNode[] = []
  let cursor = 0
  for (const match of matches) {
    const start = match.index ?? 0
    if (start > cursor) out.push(rest(text.slice(cursor, start), `t${cursor}`))
    out.push(node(match, `m${start}`))
    cursor = start + match[0].length
  }
  if (cursor < text.length) out.push(rest(text.slice(cursor), `t${cursor}`))
  return out
}

const withChips = (text: string, key: string) => <Fragment key={key}>{split(text, Array.from(text.matchAll(referenceRe())),
  (match, id) => <Chip key={id} type={match[1]} raw={match[2]} />, (plain, id) => <Fragment key={id}>{plain}</Fragment>)}</Fragment>

/** Inline code that does not overlap a reference: a quoted reference value owns its backticks. */
function inline(text: string, key: string) {
  const refs = Array.from(text.matchAll(referenceRe()))
  const code = Array.from(text.matchAll(INLINE_CODE_RE)).filter(match => {
    const start = match.index ?? 0
    return !refs.some(ref => start < (ref.index ?? 0) + ref[0].length && start + match[0].length > (ref.index ?? 0))
  })
  return <Fragment key={key}>{split(text, code, (match, id) => <code key={id}>{match[2]}</code>, withChips)}</Fragment>
}

/** A user message that carries references, rendered as Desktop does: fences, inline code and chips. */
export function UserRefText({ text }: { text: string }) {
  const source = imageHintsToRefs(text)
  return <div className="user-ref-text">{split(source, Array.from(source.matchAll(FENCE_RE)), (match, id) => <pre key={id}><code>{match[2]}</code></pre>, inline)}</div>
}

/** User prose keeps its Markdown rendering unless it carries references. */
export function UserText({ text }: { text: string }) {
  const goal = /^\/goal(?=\s|$)/i.exec(text)
  if (goal) return <div className="user-ref-text">
    <span className="ref" data-ref="command" title={goal[0]}><RefIcon kind="command" />{goal[0].slice(1)}</span>
    {inline(text.slice(goal[0].length), 'goal-argument')}
  </div>
  return hasReferences(text) ? <UserRefText text={text} /> : <MarkdownContent text={text} />
}

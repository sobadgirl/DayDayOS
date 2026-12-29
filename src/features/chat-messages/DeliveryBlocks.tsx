import { mediaKind } from '../../vendor/hermes-desktop/lib/media'
import { Download, Eye, EyeOff, FileText, PanelRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { resolveDeliveryPath } from './deliveries'
import { isHtmlFile } from '../../domain/html-file'
import { readTextContent } from '../../services/file-text'
import { previewTooLarge } from '../../domain/file-limits'
import { useMediaSource } from '../viewers/useMediaSource'

export type FileOpenOptions = { newTab?: boolean }
export type ChatFileAccess = {
  /** Exact native profile that owns the files. */
  profile: string
  cwd?: string
  /** Absent where the host has no side file view. */
  onOpen?: (path: string, options?: FileOpenOptions) => void
  /** Absent where the host cannot browse to a folder. */
  onOpenFolder?: (path: string) => void
}

const query = (path: string, profile: string) => `?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`
const fileName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

function usePreviewText(path?: string, profile?: string) {
  const key = JSON.stringify([path, profile])
  const [state, setState] = useState<{ key: string; text?: string; error?: string }>()
  useEffect(() => {
    if (!path || !profile) { setState(undefined); return }
    const controller = new AbortController()
    void readTextContent(path, profile, controller.signal).then(file => {
      if (controller.signal.aborted) return
      if (file.truncated) setState({ key, error: previewTooLarge })
      else if (file.binary || !file.text) setState({ key, error: '无法在此预览' })
      else setState({ key, text: file.text })
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error: error?.status === 413 ? previewTooLarge : '无法在此预览' })
    })
    return () => controller.abort()
  }, [key, path, profile])
  return state?.key === key ? state : undefined
}

function FileCard({ path, files, note, children }: { path: string; files?: ChatFileAccess; note?: string; children?: ReactNode }) {
  const full = resolveDeliveryPath(path, files?.cwd)
  return <div className="chat-file-card" title={full}>
    <FileText size={18} aria-hidden="true" />
    <span><strong>{fileName(path)}</strong>{note && <small>{note}</small>}</span>
    {children}
    {files?.onOpen && <button type="button" title="打开（按住 Shift 或 Alt 在新标签打开）" onClick={event => event.altKey || event.shiftKey ? files.onOpen!(full, { newTab: true }) : files.onOpen!(full)}><PanelRight size={14} />打开</button>}
    {files && <a href={`/api/fs/download${query(full, files.profile)}`} download={fileName(path)}><Download size={14} />下载</a>}
  </div>
}

export function MediaDelivery({ path, files }: { path: string; files?: ChatFileAccess }) {
  const remote = /^https?:\/\//i.test(path)
  const kind = mediaKind(path)
  const read = useMediaSource(files && !remote && kind !== 'file' ? resolveDeliveryPath(path, files.cwd) : undefined, files?.profile, kind === 'image')
  // Remote URLs may carry tokens; opening one stays an explicit click.
  if (remote) return <p><a href={path} target="_blank" rel="noopener noreferrer">{fileName(path)}</a></p>
  const source = read?.url
  if (!source) return <FileCard path={path} files={files} note={read?.error} />
  return <figure className="chat-media">
    {kind === 'image' ? <img src={source} alt={fileName(path)} /> : kind === 'audio' ? <audio controls src={source} /> : <video controls src={source} />}
    <FileCard path={path} files={files} />
  </figure>
}

const MIN_HEIGHT = 120, MAX_HEIGHT = 1200

export type PreviewDocumentOptions = {
  /** Forward unhandled Escape key presses inside the sandboxed iframe to the parent via postMessage. */
  forwardEscape?: boolean
}

/** Theme variables the native desktop prompt promises to widgets, plus a size report. */
export function previewDocument(html: string, token: string, options?: PreviewDocumentOptions): string {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string) => style.getPropertyValue(name).trim()
  const theme = [['--foreground', '--ink'], ['--muted-foreground', '--mute'], ['--accent', '--accent'], ['--border', '--line'], ['--card', '--panel']]
    .map(([name, source]) => `${name}:${value(source)}`).join(';')
  const escapeScript = options?.forwardEscape
    ? `<script>addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented)parent.postMessage({token:${JSON.stringify(token)},type:'escape'},'*')})</script>`
    : ''
  // The frame has an opaque origin; the policy also keeps it from calling this app's plain-HTTP origin.
  const prelude = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src data: blob: https: 'unsafe-inline'; connect-src https:; form-action 'none'">`
    + `<style>:root{${theme};color-scheme:${style.colorScheme || 'light'}}html,body{margin:0;padding:0;background:transparent;color:var(--foreground);font-family:${getComputedStyle(document.body).fontFamily}}</style>`
    // Events inside the frame never reach the app's window, so the frame blocks its own context menu.
    + `<script>addEventListener('contextmenu',e=>e.preventDefault())</script>`
    + escapeScript
    + `<script>addEventListener('load',()=>{const send=()=>parent.postMessage({token:${JSON.stringify(token)},height:Math.ceil(document.body.getBoundingClientRect().height)},'*');new ResizeObserver(send).observe(document.body);send()})</script>`
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '<!doctype html>'
  return doctype + prelude + html.replace(/^\s*<!doctype[^>]*>/i, '')
}

export function HtmlPreview({ path, files }: { path: string; files?: ChatFileAccess }) {
  const html = isHtmlFile(path)
  // Collapsed until asked: nothing is read or executed before the click.
  const [open, setOpen] = useState(false)
  const read = usePreviewText(open && files && html ? resolveDeliveryPath(path, files.cwd) : undefined, files?.profile)
  const frame = useRef<HTMLIFrameElement>(null)
  const [token] = useState(() => Math.random().toString(36).slice(2))
  const [height, setHeight] = useState(280)
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.token !== token || !Number.isFinite(event.data.height)) return
      const next = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, event.data.height))
      setHeight(current => Math.abs(current - next) > 4 ? next : current)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [token])
  const ready = Boolean(read?.text)
  const note = !open || ready ? undefined : !read && files && html ? '正在读取预览…' : read?.error ?? '无法在此预览'
  return <div className={open && ready ? 'chat-preview' : undefined}>
    {/* Never add allow-same-origin: this HTML is model output and must not reach the app's session. */}
    {open && ready && <iframe ref={frame} title={`预览 ${fileName(path)}`} sandbox="allow-scripts" srcDoc={previewDocument(read!.text!, token)} style={{ height }} />}
    <FileCard path={path} files={files} note={note}>
      {files && html && <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? <EyeOff size={14} /> : <Eye size={14} />}{open ? '收起预览' : '预览'}</button>}
    </FileCard>
  </div>
}

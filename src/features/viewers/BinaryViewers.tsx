import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useMediaSource } from './useMediaSource'
import type { BinaryKind } from './kinds'
import { MAX_COLUMNS, MAX_ROWS, type Grid } from './xlsx'
import { readDesktopBytes } from '../../services/local-file'
import { fetchFile, readFailure } from '../../services/file-read'
import PptViewer from './PptViewer'
import './viewers.css'

/** 仅适用于经 Hermes 下载的 Word、Excel 和压缩包。 */
const MAX_BYTES = 30 * 1024 * 1024
const query = (path: string, profile: string) => `?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`

function Media({ path, profile, kind }: { path: string; profile: string; kind: 'audio' | 'video' }) {
  const [failed, setFailed] = useState(false)
  const result = useMediaSource(path, profile)
  const source = result?.url
  if (!source) return <Status error={result?.error} />
  if (failed) return <div className="file-editor-empty" role="alert">播放失败，请重新打开文件，或用系统播放器播放。</div>
  return <div className="media-viewer">{kind === 'video'
    ? <video controls preload="metadata" src={source} onError={() => setFailed(true)} />
    : <audio controls preload="metadata" src={source} onError={() => setFailed(true)} />}</div>
}

async function download(path: string, profile: string, signal: AbortSignal, limit = MAX_BYTES) {
  const tooLarge = () => new Error(`预览上限为 ${limit / 1024 ** 2} MiB。文件过大，无法预览，请在文件所在电脑上打开。`)
  const response = await fetchFile(`/api/fs/download${query(path, profile)}`, signal)
  if (response.status === 413) { void response.body?.cancel(); throw tooLarge() }
  if (!response.ok) throw readFailure(response.status)
  if (Number(response.headers.get('content-length')) > limit) { void response.body?.cancel(); throw tooLarge() }
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength > limit) throw tooLarge()
  return buffer
}

function useFileBytes(path: string, profile: string, pdf: boolean) {
  const [state, setState] = useState<{ bytes?: ArrayBuffer; downloadUrl?: string; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let objectUrl: string | undefined
    void (async () => {
      const local = await readDesktopBytes(path, profile, signal)
      if (signal.aborted) return
      const bytes = local ?? await download(path, profile, signal, pdf ? PDF_MAX_BYTES : MAX_BYTES)
      if (signal.aborted) return
      if (pdf && local) objectUrl = URL.createObjectURL(new Blob([local], { type: 'application/pdf' }))
      setState({ bytes, downloadUrl: objectUrl })
    })().catch(cause => { if (!signal.aborted) setState({ error: cause instanceof Error ? cause.message : '无法预览。' }) })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path, profile, pdf])
  return state
}

const Status = ({ error }: { error?: string }) => <div className="file-editor-empty" role={error ? 'alert' : 'status'}>{error ?? '正在读取预览…'}</div>

/** 文档内容渲染进禁止脚本的 iframe，打开别人发来的文件也不会执行里面的代码。 */
function Word({ bytes }: { bytes: ArrayBuffer }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const body = frame.current?.contentDocument?.body
    if (!ready || !body) return
    void (async () => {
      const { renderAsync } = await import('docx-preview')
      body.replaceChildren()
      await renderAsync(bytes.slice(0), body, body, { inWrapper: true, ignoreLastRenderedPageBreak: true, renderAltChunks: false })
      for (const link of body.querySelectorAll('a[href]')) {
        if (!/^(https?:|mailto:|#)/i.test(link.getAttribute('href') ?? '')) link.removeAttribute('href')
        else { link.setAttribute('target', '_blank'); link.setAttribute('rel', 'noopener noreferrer') }
      }
    })().catch(() => setError('这个 Word 文件无法预览。'))
  }, [ready, bytes])
  if (error) return <Status error={error} />
  return <iframe ref={frame} className="file-visual-frame" title="Word 预览" sandbox="allow-same-origin allow-popups" srcDoc="<!doctype html><body></body>" onLoad={() => setReady(true)} />
}

function Excel({ bytes }: { bytes: ArrayBuffer }) {
  const [sheets, setSheets] = useState<Grid[]>()
  const [active, setActive] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let canceled = false
    void (async () => {
      const { readXlsx } = await import('./xlsx')
      const grids = readXlsx(bytes)
      if (!canceled) setSheets(grids)
    })().catch(() => { if (!canceled) setError('这个 Excel 文件无法预览。') })
    return () => { canceled = true }
  }, [bytes])
  if (!sheets) return <Status error={error || undefined} />
  const sheet = sheets[active]
  return <div className="viewer-surface">
    {sheets.length > 1 && <div className="viewer-bar">{sheets.map((item, index) => <button type="button" key={item.name} aria-pressed={index === active} onClick={() => setActive(index)}>{item.name}</button>)}</div>}
    <p className="viewer-note">只显示单元格内容，样式和图表不显示{sheet?.more ? `；超过 ${MAX_ROWS} 行或 ${MAX_COLUMNS} 列的部分未显示` : ''}。</p>
    <div className="viewer-scroll"><table className="viewer-table"><tbody>{sheet?.rows.map((row, index) => <tr key={index}><th>{index + 1}</th>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>
  </div>
}

function Zip({ bytes }: { bytes: ArrayBuffer }) {
  const [entries, setEntries] = useState<{ name: string; size: number }[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let canceled = false
    void (async () => {
      const { unzipSync } = await import('fflate')
      const list: { name: string; size: number }[] = []
      // 过滤器返回 false：只读目录，不解压内容。
      unzipSync(new Uint8Array(bytes), { filter: file => { list.push({ name: file.name, size: file.originalSize }); return false } })
      if (!canceled) setEntries(list)
    })().catch(() => { if (!canceled) setError('这个压缩包无法读取。') })
    return () => { canceled = true }
  }, [bytes])
  if (!entries) return <Status error={error || undefined} />
  return <div className="viewer-surface">
    <p className="viewer-note">共 {entries.length} 项，只列目录，不解压。</p>
    <div className="viewer-scroll"><table className="viewer-table"><tbody>{entries.slice(0, MAX_ROWS).map(entry => <tr key={entry.name}><td>{entry.name}</td><td>{entry.name.endsWith('/') ? '' : `${Math.ceil(entry.size / 1024)} KB`}</td></tr>)}</tbody></table></div>
  </div>
}

const PdfViewer = lazy(() => import('./PdfViewer'))
/** PDF 按页绘制，可以放宽大小。 */
const PDF_MAX_BYTES = 100 * 1024 * 1024

function Bytes({ path, profile, kind }: { path: string; profile: string; kind: 'pdf' | 'docx' | 'xlsx' | 'zip' }) {
  const state = useFileBytes(path, profile, kind === 'pdf')
  if (!state?.bytes) return <Status error={state?.error} />
  if (kind === 'pdf') return <Suspense fallback={<Status />}><PdfViewer bytes={state.bytes} name={path.split(/[\\/]/).at(-1)!} downloadUrl={state.downloadUrl ?? `/api/fs/download${query(path, profile)}`} /></Suspense>
  const View = { docx: Word, xlsx: Excel, zip: Zip }[kind]
  return <View bytes={state.bytes} />
}

export default function BinaryViewer({ path, profile, kind, onDirtyChange, onEscape }: { path: string; profile: string; kind: Exclude<BinaryKind, 'image'>; onDirtyChange?: (dirty: boolean) => void; onEscape?: () => void }) {
  if (kind === 'pptx') {
    const url = `/api/fs/download${query(path, profile)}`
    return <PptViewer key={url} url={url} path={path} profile={profile} onDirtyChange={onDirtyChange} onEscape={onEscape} />
  }
  return kind === 'audio' || kind === 'video'
    ? <Media key={JSON.stringify([profile, path])} path={path} profile={profile} kind={kind} />
    : <Bytes key={JSON.stringify([profile, path, kind])} path={path} profile={profile} kind={kind} />
}

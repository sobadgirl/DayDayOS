import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { BinaryKind } from './kinds'
import { MAX_COLUMNS, MAX_ROWS, type Grid } from './xlsx'
import './viewers.css'

/** Office 和压缩包要整个读进浏览器内存，超过这个大小不预览。 */
const MAX_BYTES = 30 * 1024 * 1024
const query = (path: string, profile: string) => `?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`

/**
 * 音视频直接让播放器指向 Hermes 的流接口：分段传输、没有大小上限、可拖动进度，
 * 靠登录 Cookie 鉴权（与官方 Desktop 在网页登录模式下的做法一致）。
 */
function Media({ path, profile, kind }: { path: string; profile: string; kind: 'audio' | 'video' }) {
  const [failed, setFailed] = useState(false)
  const source = `/api/files/stream${query(path, profile)}`
  if (failed) return <div className="file-editor-empty" role="alert">浏览器无法播放这个文件（格式不支持或没有读取权限）。</div>
  return <div className="media-viewer">{kind === 'video'
    ? <video controls preload="metadata" src={source} onError={() => setFailed(true)} />
    : <audio controls preload="metadata" src={source} onError={() => setFailed(true)} />}</div>
}

async function download(path: string, profile: string, signal: AbortSignal, limit = MAX_BYTES) {
  const tooLarge = () => new Error(`文件超过 ${limit / 1024 / 1024}MB，请用本机软件打开。`)
  const response = await fetch(`/api/fs/download${query(path, profile)}`, { credentials: 'include', signal })
  if (!response.ok) throw new Error('Hermes 无法读取这个文件。')
  if (Number(response.headers.get('content-length')) > limit) { void response.body?.cancel(); throw tooLarge() }
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength > limit) throw tooLarge()
  return buffer
}

function useFileBytes(path: string, profile: string, limit?: number) {
  const key = JSON.stringify([profile, path])
  const [state, setState] = useState<{ key: string; bytes?: ArrayBuffer; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    void download(path, profile, controller.signal, limit)
      .then(bytes => { if (!controller.signal.aborted) setState({ key, bytes }) })
      .catch(cause => { if (!controller.signal.aborted) setState({ key, error: cause instanceof Error ? cause.message : '无法预览。' }) })
    return () => controller.abort()
  }, [key])
  return state?.key === key ? state : undefined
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

/** PPT 只提取每页的文字：现成的版式渲染库会把文档里的文字当 HTML 插入页面，不安全。 */
function Slides({ bytes }: { bytes: ArrayBuffer }) {
  const [slides, setSlides] = useState<string[][]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let canceled = false
    void (async () => {
      const { unzipSync, strFromU8 } = await import('fflate')
      const pattern = /^ppt\/slides\/slide(\d+)\.xml$/
      const files = unzipSync(new Uint8Array(bytes), { filter: file => pattern.test(file.name) })
      const pages = Object.keys(files).sort((left, right) => Number(pattern.exec(left)![1]) - Number(pattern.exec(right)![1])).map(name => {
        const xml = new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml')
        return Array.from(xml.getElementsByTagName('a:p'), paragraph => Array.from(paragraph.getElementsByTagName('a:t'), run => run.textContent).join('')).filter(Boolean)
      })
      if (!canceled) setSlides(pages)
    })().catch(() => { if (!canceled) setError('这个 PPT 文件无法预览。') })
    return () => { canceled = true }
  }, [bytes])
  if (!slides) return <Status error={error || undefined} />
  return <div className="viewer-surface">
    <p className="viewer-note">只显示每页文字，版式和图片请用本机软件查看。</p>
    <div className="viewer-scroll">{slides.map((lines, index) => <section key={index} className="slide-outline"><h3>第 {index + 1} 页</h3>{lines.length ? lines.map((line, position) => <p key={position}>{line}</p>) : <p className="viewer-note">这一页没有文字。</p>}</section>)}</div>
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

function Bytes({ path, profile, kind }: { path: string; profile: string; kind: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'zip' }) {
  const state = useFileBytes(path, profile, kind === 'pdf' ? PDF_MAX_BYTES : undefined)
  if (!state?.bytes) return <Status error={state?.error} />
  if (kind === 'pdf') return <Suspense fallback={<Status />}><PdfViewer bytes={state.bytes} name={path.split('/').at(-1)!} downloadUrl={`/api/fs/download${query(path, profile)}`} /></Suspense>
  const View = { docx: Word, xlsx: Excel, pptx: Slides, zip: Zip }[kind]
  return <View bytes={state.bytes} />
}

export default function BinaryViewer({ path, profile, kind }: { path: string; profile: string; kind: Exclude<BinaryKind, 'image'> }) {
  return kind === 'audio' || kind === 'video'
    ? <Media key={path} path={path} profile={profile} kind={kind} />
    : <Bytes key={path} path={path} profile={profile} kind={kind} />
}

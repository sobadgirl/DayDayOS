import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { ChevronLeft, ChevronRight, Download, Minus, MoveHorizontal, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import './viewers.css'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
// 中文字符映射、内置字体和解码器由本应用提供（构建时复制，见 vite.config.ts）。
const asset = (name: string) => new URL(`pdfjs-assets/${name}/`, document.baseURI).href

type Document = pdfjs.PDFDocumentProxy
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3]

/** 只在接近可视区时画页面，长文档不会一次占满内存。 */
function Page({ doc, number, scale, size }: { doc: Document; number: number; scale: number; size: { width: number; height: number } }) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [own, setOwn] = useState(size)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '800px' })
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let canceled = false
    let task: pdfjs.RenderTask | undefined
    let layer: pdfjs.TextLayer | undefined
    void (async () => {
      const page = await doc.getPage(number)
      const base = page.getViewport({ scale: 1 })
      if (canceled || !canvas.current || !text.current) return
      setOwn(current => current.width === base.width && current.height === base.height ? current : { width: base.width, height: base.height })
      const viewport = page.getViewport({ scale })
      const ratio = window.devicePixelRatio || 1
      canvas.current.width = Math.floor(viewport.width * ratio)
      canvas.current.height = Math.floor(viewport.height * ratio)
      task = page.render({ canvas: canvas.current, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] })
      await task.promise
      if (canceled) return
      text.current.replaceChildren()
      // 透明文字层：可以选中、复制。
      layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text.current, viewport })
      await layer.render()
    })().catch(() => undefined)
    return () => { canceled = true; task?.cancel(); layer?.cancel() }
  }, [doc, number, scale, near])
  const style = { width: own.width * scale, height: own.height * scale, '--scale-factor': scale, '--total-scale-factor': scale } as CSSProperties
  return <div ref={host} className="pdf-page" data-page={number} style={style}>
    {near && <><canvas ref={canvas} /><div ref={text} className="textLayer" /></>}
  </div>
}

export default function PdfViewer({ bytes, name, downloadUrl }: { bytes: ArrayBuffer; name: string; downloadUrl: string }) {
  const [state, setState] = useState<{ doc?: Document; size?: { width: number; height: number }; error?: string }>({})
  const [zoom, setZoom] = useState<number>()
  const [width, setWidth] = useState(0)
  const [current, setCurrent] = useState(1)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let canceled = false
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm') })
    void task.promise.then(async doc => {
      const first = (await doc.getPage(1)).getViewport({ scale: 1 })
      if (!canceled) setState({ doc, size: { width: first.width, height: first.height } })
    }).catch(cause => { if (!canceled) setState({ error: cause?.name === 'PasswordException' ? '这个 PDF 有密码，请用本机软件打开。' : '这个 PDF 无法打开。' }) })
    return () => { canceled = true; void task.destroy() }
  }, [bytes])
  useEffect(() => {
    const node = scroller.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [state.doc])

  const { doc, size } = state
  if (!doc || !size) return <div className="file-editor-empty" role={state.error ? 'alert' : 'status'}>{state.error ?? '正在打开 PDF…'}</div>
  // 默认适合宽度，但不超过原始大小的 1.6 倍。
  const fit = width ? Math.min(1.6, Math.max(0.2, (width - 40) / size.width)) : 1
  const scale = zoom ?? fit
  const step = (direction: 1 | -1) => setZoom(direction > 0
    ? ZOOMS.find(value => value > scale + 0.01) ?? scale
    : [...ZOOMS].reverse().find(value => value < scale - 0.01) ?? scale)
  const jump = (page: number) => {
    const next = Math.min(doc.numPages, Math.max(1, page))
    scroller.current?.querySelector(`[data-page="${next}"]`)?.scrollIntoView({ block: 'start' })
    setCurrent(next)
  }
  const track = () => {
    const node = scroller.current!
    const middle = node.getBoundingClientRect().top + node.clientHeight / 3
    const found = Array.from(node.querySelectorAll<HTMLElement>("[data-page]")).filter(page => page.getBoundingClientRect().top <= middle).pop()
    setCurrent(Number(found?.dataset.page ?? 1))
  }

  return <div className="viewer-surface pdf-viewer">
    <div className="viewer-bar">
      <button type="button" aria-label="上一页" disabled={current <= 1} onClick={() => jump(current - 1)}><ChevronLeft size={14} /></button>
      <span>{current} / {doc.numPages}</span>
      <button type="button" aria-label="下一页" disabled={current >= doc.numPages} onClick={() => jump(current + 1)}><ChevronRight size={14} /></button>
      <span className="pdf-gap" />
      <button type="button" aria-label="缩小" onClick={() => step(-1)}><Minus size={14} /></button>
      <span>{Math.round(scale * 100)}%</span>
      <button type="button" aria-label="放大" onClick={() => step(1)}><Plus size={14} /></button>
      <button type="button" aria-pressed={zoom === undefined} onClick={() => setZoom(undefined)}><MoveHorizontal size={14} />适合宽度</button>
      <span className="pdf-gap" />
      <a className="pdf-download" href={downloadUrl} download={name}><Download size={14} />下载</a>
    </div>
    <div ref={scroller} className="pdf-pages" onScroll={track}>
      {Array.from({ length: doc.numPages }, (_, index) => <Page key={index} doc={doc} number={index + 1} scale={scale} size={size} />)}
    </div>
  </div>
}

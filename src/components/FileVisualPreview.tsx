import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { binaryVisualKind, type BinaryKind } from '../features/viewers/kinds'
import { previewDocument } from '../features/chat-messages/DeliveryBlocks'

export { binaryVisualKind }
const BinaryViewer = lazy(() => import('../features/viewers/BinaryViewers'))

/** 按类型选预览：图片和 PDF 走下面的读取，音视频、Office、压缩包走专门的查看器。 */
export function BinaryFilePreview({ path, profile, kind }: { path: string; profile: string; kind: BinaryKind }) {
  if (kind === 'image') return <ImagePreview path={path} profile={profile} />
  return <Suspense fallback={<div className="file-editor-empty" role="status">正在读取预览…</div>}><BinaryViewer path={path} profile={profile} kind={kind} /></Suspense>
}

/** Image bytes come from the native data-URL read; the text read cannot carry them. */
function ImagePreview({ path, profile }: { path: string; profile: string }) {
  const [state, setState] = useState<{ key: string; source?: string; failed?: boolean }>()
  const key = JSON.stringify([profile, path])
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      const response = await fetch(`/api/fs/read-data-url?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`, { credentials: 'include', signal: controller.signal })
      if (!response.ok) throw new Error()
      const { dataUrl } = await response.json() as { dataUrl?: string }
      if (!dataUrl) throw new Error()
      if (!controller.signal.aborted) setState({ key, source: dataUrl })
    })().catch(() => { if (!controller.signal.aborted) setState({ key, failed: true }) })
    return () => controller.abort()
  }, [key])
  const current = state?.key === key ? state : undefined
  if (current?.failed) return <div className="file-editor-empty" role="alert">无法预览这个文件，可能超过了大小上限。</div>
  if (!current?.source) return <div className="file-editor-empty" role="status">正在读取预览…</div>
  return <div className="file-visual-image"><img src={current.source} alt={path.split('/').at(-1)} /></div>
}

/** SVG renders as an image (no scripts); HTML runs in the same opaque-origin sandbox as chat previews. */
export function MarkupFilePreview({ text, kind, title }: { text: string; kind: 'html' | 'svg'; title: string }) {
  const [token] = useState(() => Math.random().toString(36).slice(2))
  const document = useMemo(() => kind === 'html' ? previewDocument(text, token) : '', [kind, text, token])
  return kind === 'svg'
    ? <div className="file-visual-image"><img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`} alt={title} /></div>
    : <iframe className="file-visual-frame" sandbox="allow-scripts" srcDoc={document} title={`预览 ${title}`} />
}

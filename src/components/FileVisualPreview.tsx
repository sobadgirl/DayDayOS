import { lazy, Suspense, useEffect, useState } from 'react'
import { binaryVisualKind, type BinaryKind } from '../features/viewers/kinds'
import { HtmlFilePreview, type HtmlPreviewDevice } from '../features/viewers/HtmlPreview'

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

export type MarkupFilePreviewProps = {
  text: string
  kind: 'html' | 'svg'
  title: string
  path?: string
  device?: HtmlPreviewDevice
  fullscreen?: boolean
  reloadKey?: number
  onFullscreenChange?: (fullscreen: boolean) => void
  onReload?: () => void
  hideControls?: boolean
}

/** SVG renders as an image (no scripts); HTML runs in the same opaque-origin sandbox as chat previews. */
export function MarkupFilePreview({ text, kind, title, path, device, fullscreen, reloadKey, onFullscreenChange, onReload, hideControls }: MarkupFilePreviewProps) {
  return kind === 'svg'
    ? <div className="file-visual-image"><img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`} alt={title} /></div>
    : <HtmlFilePreview text={text} title={title} path={path} device={device} fullscreen={fullscreen} reloadKey={reloadKey} onFullscreenChange={onFullscreenChange} onReload={onReload} hideControls={hideControls} />
}

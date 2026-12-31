import { lazy, Suspense, useEffect, useState } from 'react'
import { binaryVisualKind, type BinaryKind } from '../features/viewers/kinds'
import { HtmlFilePreview, type HtmlPreviewDevice } from '../features/viewers/HtmlPreview'
import { readDesktopBytes } from '../services/local-file'
import { fetchFile, readFailure } from '../services/file-read'

export { binaryVisualKind }
const BinaryViewer = lazy(() => import('../features/viewers/BinaryViewers'))

/** 图片在这里显示，其他格式按需加载专门的查看器。 */
export function BinaryFilePreview({ path, profile, kind, onDirtyChange, onEscape }: { path: string; profile: string; kind: BinaryKind; onDirtyChange?: (dirty: boolean) => void; onEscape?: () => void }) {
  if (kind === 'image') return <ImagePreview key={JSON.stringify([profile, path])} path={path} profile={profile} />
  return <Suspense fallback={<div className="file-editor-empty" role="status">正在读取预览…</div>}><BinaryViewer path={path} profile={profile} kind={kind} onDirtyChange={onDirtyChange} onEscape={onEscape} /></Suspense>
}

/** 本机图片使用临时 Blob URL，避免大文件再转成 Base64。 */
function ImagePreview({ path, profile }: { path: string; profile: string }) {
  const [source, setSource] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let objectUrl: string | undefined
    void (async () => {
      const bytes = await readDesktopBytes(path, profile, signal)
      if (signal.aborted) return
      if (bytes) {
        objectUrl = URL.createObjectURL(new Blob([bytes]))
        setSource(objectUrl)
        return
      }
      const response = await fetchFile(`/api/fs/read-data-url?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`, signal)
      if (response.status === 413) throw new Error('图片预览上限为 16 MiB。文件过大，无法预览，请在文件所在电脑上打开。')
      if (!response.ok) throw readFailure(response.status)
      const { dataUrl } = await response.json().catch(() => ({})) as { dataUrl?: string }
      if (!dataUrl) throw new Error('无法预览这张图片。')
      if (!signal.aborted) setSource(dataUrl)
    })().catch(cause => { if (!signal.aborted) setError(cause instanceof Error ? cause.message : '无法预览这张图片。') })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path, profile])
  if (error) return <div className="file-editor-empty" role="alert">{error}</div>
  if (!source) return <div className="file-editor-empty" role="status">正在读取预览…</div>
  return <div className="file-visual-image"><img src={source} alt={path.split(/[\\/]/).at(-1)} onError={() => setError('无法预览这张图片。')} /></div>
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

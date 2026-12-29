import { useEffect, useState } from 'react'
import { desktopBridge } from '../../services/desktop'
import { readImageUrl } from '../../services/file-image'

/** 本机音视频只打开流，Web 与远程保留 Hermes 的 Range 接口。释放后不复用上一文件的地址。 */
export function useMediaSource(path?: string, profile?: string, image = false) {
  const key = JSON.stringify([path, profile, image])
  const [result, setResult] = useState<{ key: string; url?: string; error?: string }>()
  useEffect(() => {
    if (!path || !profile) return
    const controller = new AbortController()
    const { signal } = controller
    const bridge = desktopBridge()
    let id: string | undefined
    const close = () => { if (id) void bridge?.closeLocalMedia?.(id).catch(() => {}) }
    void (async () => {
      if (image) return readImageUrl(path, profile, signal)
      const local = await bridge?.openLocalMedia?.({ path, profile })
      if (!local?.native) return `/api/files/stream?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`
      if (!local.ok || !local.id) throw new Error(local.error || '无法读取本机媒体文件。')
      id = local.id
      if (signal.aborted) close()
      return '/__daydayos_media/' + id
    })().then(url => {
      if (!signal.aborted) setResult({ key, url })
    }, error => {
      if (!signal.aborted) setResult({ key, error: error instanceof Error ? error.message : '无法在此预览' })
    })
    return () => { controller.abort(); close() }
  }, [key, path, profile, image])
  return result?.key === key ? result : undefined
}

import { previewTooLarge } from '../domain/file-limits'
import { readDesktopBytes } from './local-file'
import { fetchFile, readFailure } from './file-read'

const imageTypes: Record<string, string> = {
  png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', avif: 'avif', bmp: 'bmp', svg: 'svg+xml', ico: 'x-icon',
}

/** Markdown、表格和聊天缩略图沿用 data URL，避免把本机路径交给页面。 */
export async function readImageUrl(path: string, profile: string, signal?: AbortSignal): Promise<string> {
  const type = imageTypes[path.split('.').pop()?.toLowerCase() ?? '']
  const bytes = type && await readDesktopBytes(path, profile, signal ?? new AbortController().signal)
  if (bytes) {
    const reader = new FileReader()
    return new Promise<string>((resolve, reject) => {
      const cancel = () => reader.abort()
      reader.onloadend = () => {
        signal?.removeEventListener('abort', cancel)
        if (typeof reader.result === 'string') resolve(reader.result)
        else reject(new Error('无法读取图片。'))
      }
      signal?.addEventListener('abort', cancel, { once: true })
      reader.readAsDataURL(new Blob([bytes], { type: 'image/' + type }))
    })
  }
  const response = await fetchFile(`/api/fs/read-data-url?path=${encodeURIComponent(path)}&profile=${encodeURIComponent(profile)}`, signal)
  if (response.status === 413) throw new Error(previewTooLarge)
  if (!response.ok) throw readFailure(response.status)
  const { dataUrl } = await response.json() as { dataUrl?: string }
  if (!dataUrl?.startsWith('data:image/')) throw new Error('无法在此预览')
  return dataUrl
}

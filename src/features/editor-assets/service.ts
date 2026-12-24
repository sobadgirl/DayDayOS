import { createContext } from 'react'
import { readDataUrl } from '../chat-composer/attachments'
import { isImagePath, linkDestination } from '../file-links/file-links'

export type EditorAssetTarget = {
  owner: string
  projectId?: string
}

export type UploadedEditorAsset = {
  path: string
  relativePath: string
  filename: string
  isImage: boolean
  timestamp: string
}

export const EditorAssetContext = createContext<EditorAssetTarget | null>(null)

const IMAGE_LIMIT = 25 * 1024 * 1024
const ASSET_LIMIT = 16 * 1024 * 1024
const IMAGE_MIME_PREFIX = 'image/'
const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
}

export function isImageFile(file: Pick<File, 'name' | 'type'>): boolean {
  return file.type.startsWith(IMAGE_MIME_PREFIX) || isImagePath(file.name)
}

export function normalizeUploadFilename(file: Pick<File, 'name' | 'type'>): string {
  const trimmed = file.name.trim()
  if (trimmed) return trimmed
  const ext = MIME_EXTENSIONS[file.type]
  return ext ? `image${ext}` : 'attachment'
}

export function validateEditorAssetFile(file: Pick<File, 'name' | 'size' | 'type'>): string | null {
  const name = normalizeUploadFilename(file)
  if (!file.size) return `${name}：内容为空，不能上传（不支持直接上传文件夹）。`
  const image = isImageFile(file)
  const limit = image ? IMAGE_LIMIT : ASSET_LIMIT
  if (file.size > limit) return `${name}：超过 ${limit / 1024 / 1024} MB 限制。`
  return null
}

/** 生成标准 Markdown 相对路径链接（兼容 Obsidian、GitHub 与实时预览）。 */
export function formatAssetMarkdown(relativePath: string, filename: string, isImage: boolean): string {
  const label = filename.replace(/[\\[\]]/g, '\\$&')
  const destination = linkDestination(relativePath)
  return isImage ? `![${label}](${destination})` : `[${label}](${destination})`
}

export async function uploadEditorAsset(
  target: EditorAssetTarget,
  documentPath: string,
  file: File,
): Promise<UploadedEditorAsset> {
  const validationError = validateEditorAssetFile(file)
  if (validationError) throw new Error(validationError)

  const filename = normalizeUploadFilename(file)
  const dataUrl = await readDataUrl(file)
  const contentBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const endpoint = target.projectId
    ? `/api/plugins/daydayos/projects/${encodeURIComponent(target.projectId)}/assets/upload`
    : '/api/plugins/daydayos/files/assets/upload'

  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        owner: target.owner,
        document_path: documentPath,
        filename,
        content_base64: contentBase64,
      }),
    })
  } catch {
    throw new Error(`上传“${filename}”失败：无法连接 Hermes，请检查连接后重试。`)
  }

  const data = await response.json().catch(() => null) as (Partial<UploadedEditorAsset> & { detail?: unknown }) | null
  if (response.ok && data?.path && data.relativePath && data.filename) {
    return {
      path: data.path,
      relativePath: data.relativePath,
      filename: data.filename,
      isImage: Boolean(data.isImage),
      timestamp: data.timestamp ?? '',
    }
  }
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  if (response.status === 405 || /^(Not Found|Plugin not found|No such API endpoint.*)$/i.test(detail) || (response.status === 404 && !detail)) {
    throw new Error('请先在 Hermes 中启用并启动 daydayos 插件，才能上传图片或附件。')
  }
  throw new Error(detail || `上传“${filename}”失败（HTTP ${response.status}）。`)
}

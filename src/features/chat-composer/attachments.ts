import type { ComposerRequest } from './types'

/** A picked, dropped or pasted file. Bytes stay in memory until the send that stages them. */
export type DraftAttachment = { id: string; name: string; kind: 'image' | 'file'; size: number; file: File }
export type StagedAttachments = { refs: string[]; images: { path: string; mime: string }[] }

/** The owner's `image.attach_bytes` takes these four types up to 25 MB. */
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const IMAGE_LIMIT = 25 * 1024 * 1024
/** A browser file travels as one base64 WebSocket frame; Desktop's staged upload route is not wired here. */
export const FILE_LIMIT = 16 * 1024 * 1024
export const ATTACHMENT_LIMIT = 10
/** Desktop's threshold: a longer plain-text paste becomes a `.txt` attachment. */
export const LARGE_PASTE_THRESHOLD = 3_000

let sequence = 0
export function draftAttachments(files: Iterable<File>, existing: number): { accepted: DraftAttachment[]; rejected: string[] } {
  const accepted: DraftAttachment[] = [], rejected: string[] = []
  for (const file of files) {
    const image = IMAGE_TYPES.has(file.type) && file.size <= IMAGE_LIMIT
    if (existing + accepted.length >= ATTACHMENT_LIMIT) rejected.push(`${file.name}：一次最多添加 ${ATTACHMENT_LIMIT} 个附件`)
    else if (!file.size) rejected.push(`${file.name}：内容为空（浏览器不能直接添加文件夹）`)
    else if (!image && file.size > FILE_LIMIT) rejected.push(`${file.name}：超过 ${FILE_LIMIT / 1024 / 1024} MB`)
    else accepted.push({ id: `attachment-${++sequence}`, name: file.name || 'attachment', kind: image ? 'image' : 'file', size: file.size, file })
  }
  return { accepted, rejected }
}

export function pastedTextFile(text: string): File {
  return new File([text], `pasted_content_${Date.now().toString(36)}.txt`, { type: 'text/plain' })
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function readDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('无法读取所选文件。'))
    reader.readAsDataURL(file)
  })
}

/**
 * Desktop's attach-before-submit: images become `prompt.submit.attachments`, other files an `@file:`
 * reference in the text. Any failure aborts the send, so a message never leaves without its files.
 */
export async function stageAttachments(request: ComposerRequest, profile: string, sessionId: string, items: DraftAttachment[]): Promise<StagedAttachments> {
  const staged: StagedAttachments = { refs: [], images: [] }
  for (const item of items) {
    const dataUrl = await readDataUrl(item.file)
    try {
      if (item.kind === 'image') {
        const result = await request<{ path?: unknown; mime?: unknown }>('image.attach_bytes', {
          profile, session_id: sessionId, content_base64: dataUrl.slice(dataUrl.indexOf(',') + 1), filename: item.name
        })
        if (typeof result.path !== 'string' || typeof result.mime !== 'string') throw new Error('invalid')
        staged.images.push({ path: result.path, mime: result.mime })
      } else {
        const result = await request<{ ref_text?: unknown }>('file.attach', { profile, session_id: sessionId, data_url: dataUrl, name: item.name })
        if (typeof result.ref_text !== 'string' || !result.ref_text) throw new Error('invalid')
        staged.refs.push(result.ref_text)
      }
    } catch {
      throw new Error(`附件“${item.name}”没有上传成功，消息未发送。请检查连接后重试，或移除该附件。`)
    }
  }
  return staged
}

/** Desktop's `buildContextText`: references first, then the words; an image alone still asks something. */
export function textWithAttachments(text: string, staged: StagedAttachments): string {
  return [staged.refs.join('\n'), text].filter(Boolean).join('\n\n') || (staged.images.length ? 'What do you see in this image?' : '')
}

export const attachmentSummary = (text: string, items: DraftAttachment[]) =>
  [text, items.map(item => `📎 ${item.name}`).join('\n')].filter(Boolean).join('\n\n')

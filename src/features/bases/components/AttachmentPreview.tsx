/* 附件与封面预览：图片直出，视频走流接口，其余扩展名明确提示不支持预览。 */
import { FileQuestion } from 'lucide-react'
import { useState } from 'react'
import { parseRef } from '../model/refs'
import type { Value } from '../model/properties'
import { useBase } from '../session'
import { VaultImage } from './ValueView'

const IMAGE_EXT = /\.(avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i
const VIDEO_EXT = /\.(m4v|mkv|mov|mp4|ogv|webm)$/i

const stripQueryHash = (raw: string) => raw.split(/[?#]/, 1)[0]

function extensionOf(raw: string): string {
  const clean = stripQueryHash(raw.trim())
  const base = clean.split('/').at(-1) ?? clean
  const dot = base.lastIndexOf('.')
  return dot > 0 && dot < base.length - 1 ? base.slice(dot).toLowerCase() : ''
}

function cleanSingleSource(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('data:image/')) return trimmed
  const ref = parseRef(trimmed)
  if (ref) return ref.path.trim()
  const embed = /^!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(trimmed)
  if (embed) return embed[1].trim()
  return trimmed.replace(/^!?\[\[|(\|[^\]]*)?\]\]$/g, '').trim()
}

export function extractPreviewSources(value: Value): string[] {
  switch (value.type) {
    case 'List': return value.items.flatMap(extractPreviewSources)
    case 'Link': return value.path ? [value.path.trim()] : []
    case 'Image': return value.src ? [value.src.trim()] : []
    case 'File': return value.path ? [value.path.trim()] : []
    case 'String':
    case 'URL': {
      const source = cleanSingleSource(value.value)
      return source ? [source] : []
    }
    default: return []
  }
}

export function classifyAttachment(source: string): { kind: 'color' | 'image' | 'video' | 'unsupported'; ext: string } {
  const trimmed = source.trim()
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return { kind: 'color', ext: '' }
  if (trimmed.startsWith('data:image/')) return { kind: 'image', ext: '' }
  if (/^[a-z][a-z0-9+.-]+:/i.test(trimmed)) return { kind: 'unsupported', ext: extensionOf(trimmed) }
  const ext = extensionOf(trimmed)
  if (IMAGE_EXT.test(ext)) return { kind: 'image', ext }
  if (VIDEO_EXT.test(ext)) return { kind: 'video', ext }
  return { kind: 'unsupported', ext }
}

function VaultVideo({ source, from }: { source: string; from: string }) {
  const { vault, owner } = useBase()
  const [failed, setFailed] = useState(false)
  const resolved = vault.host.resolve(source, from)
  if (!resolved) {
    return <div className="base-attachment-unsupported" role="note">
      <FileQuestion size={16} aria-hidden="true" />
      <span>找不到视频文件</span>
    </div>
  }
  if (failed) {
    return <div className="base-attachment-unsupported" role="note">
      <FileQuestion size={16} aria-hidden="true" />
      <span>{extensionOf(resolved) || '该'} 视频无法播放</span>
    </div>
  }
  const src = `/api/files/stream?path=${encodeURIComponent(`${vault.root}/${resolved}`)}&profile=${encodeURIComponent(owner)}`
  return <video
    controls
    preload="metadata"
    src={src}
    onClick={event => event.stopPropagation()}
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => event.stopPropagation()}
    onError={() => setFailed(true)}
  />
}

export function AttachmentPreview({ value, from, className = 'base-card-cover', fit = 'cover', aspectRatio }: {
  value: Value
  from: string
  className?: string
  fit?: 'cover' | 'contain'
  aspectRatio?: string
}) {
  const sources = extractPreviewSources(value)
  if (!sources.length) return null
  const primary = sources[0]
  const { kind, ext } = classifyAttachment(primary)
  const color = kind === 'color' ? primary : undefined
  const label = ext ? `${ext} 类型的文件不支持预览` : '该类型的文件不支持预览'
  return <div
    className={className}
    data-fit={fit}
    data-preview-kind={kind}
    style={{ ...(aspectRatio ? { aspectRatio } : {}), ...(color ? { background: color } : {}) }}
  >
    {kind === 'image' && <VaultImage source={primary} from={from} />}
    {kind === 'video' && <VaultVideo source={primary} from={from} />}
    {kind === 'unsupported' && (
      <div className="base-attachment-unsupported" role="note">
        <FileQuestion size={16} aria-hidden="true" />
        <span>{label}</span>
      </div>
    )}
    {sources.length > 1 && <span className="base-card-cover-badge" aria-label={`共 ${sources.length} 个附件`}>1/{sources.length}</span>}
  </div>
}

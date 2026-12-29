/* 属性区标准 Markdown 图片缩略图渲染：等高圆角横排，点击打开大图预览。 */
import { X } from 'lucide-react'
import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { readLocalImage } from '../features/file-links/file-links'
import { openImageLightbox, type LightboxImage } from './markdown-lightbox'
import {
  markdownImageLabel,
  resolveMarkdownImageSource,
  type MarkdownImageRef,
} from './markdown-image-syntax'
import './markdown-properties.css'

type ResolvedState =
  | { kind: 'loading' }
  | { kind: 'ready'; url: string }
  | { kind: 'placeholder'; reason: string }

function placeholderReason(kind: 'remote' | 'outside' | 'unresolved'): string {
  if (kind === 'remote') return '网络图片不自动加载'
  if (kind === 'outside') return '目录外图片'
  return '无法加载图片'
}

export function loadMarkdownImage(
  image: MarkdownImageRef,
  fromFile?: string,
  root?: string,
  profile?: string,
  signal?: AbortSignal,
): Promise<string> {
  const resolved = resolveMarkdownImageSource(image.src, fromFile, root, profile)
  if (resolved.kind === 'data') return Promise.resolve(resolved.url)
  if (resolved.kind === 'local') return readLocalImage(resolved.scope, resolved.path, signal)
  return Promise.reject(new Error(placeholderReason(resolved.kind)))
}

export function buildLightboxImages(
  images: MarkdownImageRef[],
  fromFile?: string,
  root?: string,
  profile?: string,
): LightboxImage[] {
  return images.map(image => ({
    alt: markdownImageLabel(image),
    load: () => loadMarkdownImage(image, fromFile, root, profile),
  }))
}

export function PropertyImageThumb({
  image,
  filePath,
  root,
  profile,
  lightboxImages,
  lightboxIndex = 0,
  editable = false,
  onRemove,
}: {
  image: MarkdownImageRef
  filePath?: string
  root?: string
  profile?: string
  lightboxImages?: LightboxImage[]
  lightboxIndex?: number
  editable?: boolean
  onRemove?: () => void
}) {
  const resolved = useMemo(
    () => resolveMarkdownImageSource(image.src, filePath, root, profile),
    [image.src, filePath, root, profile],
  )
  const [state, setState] = useState<ResolvedState>(() => {
    if (resolved.kind === 'data') return { kind: 'ready', url: resolved.url }
    if (resolved.kind === 'local') return { kind: 'loading' }
    return { kind: 'placeholder', reason: placeholderReason(resolved.kind) }
  })

  useEffect(() => {
    if (resolved.kind === 'data') {
      setState({ kind: 'ready', url: resolved.url })
      return
    }
    if (resolved.kind !== 'local') {
      setState({ kind: 'placeholder', reason: placeholderReason(resolved.kind) })
      return
    }
    const controller = new AbortController()
    setState({ kind: 'loading' })
    void readLocalImage(resolved.scope, resolved.path, controller.signal)
      .then(url => {
        if (!controller.signal.aborted) setState({ kind: 'ready', url })
      })
      .catch(cause => {
        if (controller.signal.aborted) return
        const reason = cause instanceof Error && cause.message === 'outside' ? '目录外图片' : '图片读取失败'
        setState({ kind: 'placeholder', reason })
      })
    return () => controller.abort()
  }, [resolved])

  const label = markdownImageLabel(image)
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (state.kind !== 'ready') return
    const items = lightboxImages ?? [{ alt: label, load: async () => state.url }]
    openImageLightbox(items, lightboxIndex)
  }

  return (
    <span className="md-prop-image-item">
      {state.kind === 'ready' ? (
        <button
          type="button"
          className="md-prop-image-thumb"
          aria-label={`查看图片 ${label}`}
          title={label}
          onClick={open}
        >
          <img src={state.url} alt={label} loading="lazy" draggable={false} />
        </button>
      ) : (
        <span
          className="md-prop-image-chip"
          title={`${image.src}${state.kind === 'placeholder' ? `（${state.reason}）` : '（图片加载中）'}`}
        >
          {label}
        </span>
      )}
      {editable && onRemove && (
        <button
          type="button"
          className="md-prop-image-remove"
          aria-label={`移除 ${label}`}
          title={`移除 ${label}`}
          onClick={event => {
            event.stopPropagation()
            onRemove()
          }}
        >
          <X size={10} aria-hidden="true" />
        </button>
      )}
    </span>
  )
}

export function PropertyImageList({
  images,
  filePath,
  root,
  profile,
  editable = false,
  compact = false,
  onRemoveAt,
}: {
  images: MarkdownImageRef[]
  filePath?: string
  root?: string
  profile?: string
  editable?: boolean
  compact?: boolean
  onRemoveAt?: (index: number) => void
}) {
  const lightboxImages = useMemo(
    () => buildLightboxImages(images, filePath, root, profile),
    [images, filePath, root, profile],
  )
  return (
    <div className={'md-prop-images' + (compact ? ' is-compact' : '')} role="group" aria-label="图片">
      {images.map((image, index) => (
        <PropertyImageThumb
          key={`${index}:${image.raw}`}
          image={image}
          filePath={filePath}
          root={root}
          profile={profile}
          lightboxImages={lightboxImages}
          lightboxIndex={index}
          editable={editable}
          onRemove={onRemoveAt ? () => onRemoveAt(index) : undefined}
        />
      ))}
    </div>
  )
}

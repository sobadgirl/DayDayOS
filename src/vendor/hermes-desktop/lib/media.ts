/*
 * Copied from hermes-agent apps/desktop/src/lib/media.ts @ 2bd378ed1b (MIT, Nous Research; see LICENSE).
 * Excerpt: pure path and href helpers. Local change: mediaExternalUrl keeps only its local branch.
 */
import { fileUrlToNativePath } from '@hermes/shared'
import { capitalize } from './text'

export type MediaKind = 'audio' | 'image' | 'video' | 'file'

interface MediaInfo {
  kind: MediaKind
  mime: string
}

const MEDIA_BY_EXT: Record<string, MediaInfo> = {
  avi: { kind: 'video', mime: 'video/x-msvideo' },
  bmp: { kind: 'image', mime: 'image/bmp' },
  flac: { kind: 'audio', mime: 'audio/flac' },
  gif: { kind: 'image', mime: 'image/gif' },
  jpeg: { kind: 'image', mime: 'image/jpeg' },
  jpg: { kind: 'image', mime: 'image/jpeg' },
  m4a: { kind: 'audio', mime: 'audio/mp4' },
  mkv: { kind: 'video', mime: 'video/x-matroska' },
  mov: { kind: 'video', mime: 'video/quicktime' },
  mp3: { kind: 'audio', mime: 'audio/mpeg' },
  mp4: { kind: 'video', mime: 'video/mp4' },
  ogg: { kind: 'audio', mime: 'audio/ogg' },
  opus: { kind: 'audio', mime: 'audio/ogg; codecs=opus' },
  png: { kind: 'image', mime: 'image/png' },
  svg: { kind: 'image', mime: 'image/svg+xml' },
  wav: { kind: 'audio', mime: 'audio/wav' },
  webm: { kind: 'video', mime: 'video/webm' },
  webp: { kind: 'image', mime: 'image/webp' }
}

function mediaInfo(path: string): MediaInfo | undefined {
  const ext = path.split(/[?#]/, 1)[0]?.split('.').pop()?.toLowerCase()

  return ext ? MEDIA_BY_EXT[ext] : undefined
}

export function mediaKind(path: string): MediaKind {
  return mediaInfo(path)?.kind ?? 'file'
}

// Markdown is renderable content, not an opaque download: the preview rail
// already knows how to render a `.md` file (rendered/source toggle), so the
// MEDIA delivery path routes these to a preview instead of a download link.
const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdown', 'mkd'])

export function isMarkdownDocumentPath(path: string): boolean {
  const ext = path.split(/[?#]/, 1)[0]?.split('.').pop()?.toLowerCase()

  return ext ? MARKDOWN_EXTENSIONS.has(ext) : false
}

export function mediaName(path: string): string {
  // `C:\Users\…` parses as a URL with scheme `c:`; a drive letter is a path, not a scheme.
  if (!/^[A-Za-z]:[\\/]/.test(path)) {
    try {
      return new URL(path).pathname.split('/').filter(Boolean).pop() || path
    } catch {
      // not a URL — fall through to the path split
    }
  }

  return path.split(/[\\/]/).filter(Boolean).pop() || path
}

export function mediaMarkdownHref(path: string): string {
  return `#media:${encodeURIComponent(path)}`
}

/**
 * Escape only the URL-structural characters in a filesystem path so the
 * WHATWG parser (and Node's `fileURLToPath` in the main process) keeps the
 * whole path: a raw `#`/`?` is parsed as fragment/query and truncates the
 * path, and a raw `%` that isn't a valid hex escape makes decoding throw.
 * Spaces, unicode, Windows drive letters and a leading `~/` stay literal for
 * the main process to expand (#84361).
 */
export function pathToLocalFileUrl(path: string): string {
  if (/^file:/i.test(path)) {
    return path
  }

  const escaped = path.replace(/%/g, '%25').replace(/#/g, '%23').replace(/\?/g, '%3F')

  return `file://${escaped}`
}

export function isArtifactFilePath(path: string): boolean {
  return /^(?:file:|\/|[~.][\\/]|\.\.[\\/]|[a-z]:[\\/]|\\\\)/i.test(path)
}

export function isFileMediaPath(path: string): boolean {
  return /^(?:file:|\/|~\/|[a-z]:[\\/]|\\\\)/i.test(path)
}

export function mediaPathFromMarkdownHref(href?: string): string | null {
  if (!href?.startsWith('#media:')) {
    return null
  }

  try {
    return decodeURIComponent(href.slice('#media:'.length))
  } catch {
    return null
  }
}

// A drive or UNC URL becomes its Windows path (`C:\…`, `\\host\share\…`): the
// desktop fs bridge and the gateway's fs routes open those on Windows, while
// the URL's own `/C:/…` pathname opens nothing there. A URL that does not
// decode, or encodes a separator, keeps its text undecoded.
export function filePathFromMediaPath(path: string): string {
  if (!/^file:/i.test(path)) {
    return path
  }

  return fileUrlToNativePath(path) ?? path.replace(/^file:\/\//i, '')
}

export function mediaDisplayLabel(path: string): string {
  const escaped = mediaName(path).replace(/[[\]\\]/g, '\\$&')
  const kind = mediaKind(path)

  return `${capitalize(kind)}: ${escaped}`
}

export function mediaExternalUrl(path: string): string {
  if (/^(?:https?|data|blob):/i.test(path)) {
    return path
  }

  return /^file:/i.test(path) ? path : pathToLocalFileUrl(path)
}

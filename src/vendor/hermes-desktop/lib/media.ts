/*
 * Copied from hermes-agent apps/desktop/src/lib/media.ts @ 2e0157dd93 (MIT, Nous Research; see LICENSE).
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

// A native path may contain a literal `#` or `?` (`C:\Music\track #07.mp3`).
// Cutting the path there drops the extension, so a playable file is typed as
// a plain file. A real URL still loses its query and fragment first.
function pathExtension(path: string, known: (ext: string) => boolean): string | undefined {
  const extOf = (value: string): string | undefined => {
    const base = value.split(/[\\/]/).pop() ?? ''
    const dot = base.lastIndexOf('.')

    if (dot <= 0 || dot === base.length - 1) {
      return undefined
    }

    return base.slice(dot + 1).toLowerCase()
  }

  const isUrl = /^[a-z][a-z0-9+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)

  if (isUrl) {
    return extOf(path.split(/[?#]/, 1)[0] ?? '')
  }

  const literal = extOf(path)

  if (literal && known(literal)) {
    return literal
  }

  return extOf(path.split(/[?#]/, 1)[0] ?? '')
}

function mediaInfo(path: string): MediaInfo | undefined {
  const ext = pathExtension(path, value => Object.prototype.hasOwnProperty.call(MEDIA_BY_EXT, value))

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
  const ext = pathExtension(path, value => MARKDOWN_EXTENSIONS.has(value))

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

const MEDIA_IMAGE_HREF_PREFIX = '#media-image:'

const LOCAL_FILESYSTEM_IMAGE_TARGET_RE = /^(?:\/(?!(?:[/\\]|%2f|%5c))|~\/|[a-z]:[\\/])/i

const REMOTE_UNC_OR_MIXED_PREFIX_RE = /^(?:[\\/]{2}|[\\/](?:%2f|%5c))/i

/** Whether a markdown or tool image path targets the local filesystem rather
 *  than a remote UNC/SMB share (`\\host\share`, `file://host/...`,
 *  `file:////host/...`, `/\host\...`). Auto-rendered images must never open
 *  outbound SMB sessions on Windows. */
export function isLocalFilesystemImageTarget(target: string): boolean {
  const trimmed = target.trim()

  if (!trimmed) {
    return false
  }

  if (/^file:/i.test(trimmed)) {
    if (!/^file:\/\/\//i.test(trimmed)) {
      return false
    }

    try {
      const parsed = new URL(trimmed)

      if (parsed.protocol !== 'file:' || parsed.hostname !== '') {
        return false
      }

      if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
        return false
      }
    } catch {
      return false
    }

    const nativePath = fileUrlToNativePath(trimmed)

    return Boolean(nativePath && !REMOTE_UNC_OR_MIXED_PREFIX_RE.test(nativePath))
  }

  return LOCAL_FILESYSTEM_IMAGE_TARGET_RE.test(trimmed)
}

export function mediaImageMarkdownHref(path: string): string {
  // Escape `~` and parentheses so home-relative paths (`~/...`) and filenames
  // like `Screenshot (1).png` cannot trigger GFM strikethrough, lone-tilde
  // escaping, or premature Markdown link termination.
  return `${MEDIA_IMAGE_HREF_PREFIX}${encodeURIComponent(path)
    .replace(/~/g, '%7E')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')}`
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

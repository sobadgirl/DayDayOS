import {
  Check,
  Copy,
  Database,
  ExternalLink,
  File,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Search,
  X,
} from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { relativePath } from '../file-links/file-links'
import {
  RECENT_GROUP_ORDER,
  groupRecentLabel,
  readRecentFiles,
  type RecentGroupLabel,
} from './recentFiles'
import {
  searchProjectDocs,
  startVectorIndex,
  type DocSearchItem,
  type DocSearchResult,
  type DocTarget,
  type FileCategory,
  type IndexStats,
  type SemanticHit,
  type SemanticSearchResult,
} from './service'
import '../session-management/session-management.css'
import '../file-move/file-move.css'
import './doc-store.css'

const SEARCH_DEBOUNCE_MS = 180
const SEMANTIC_DEBOUNCE_MS = 320
const SEMANTIC_WARMING_RETRY_MS = 2500
const PREVIEW_MAX_CHARS = 4000
const PREVIEW_CACHE_LIMIT = 30
const RRF_K = 20
const PAGE_SIZE = 40
const MAX_SEARCH_RESULTS = 500
const MEDIA_CATEGORIES = new Set<FileCategory>(['video', 'image', 'audio'])

export type SearchMode = 'all' | 'text' | 'semantic'

const SEARCH_MODE_OPTIONS: { id: SearchMode; label: string }[] = [
  { id: 'all', label: '综合' },
  { id: 'text', label: '文本搜索' },
  { id: 'semantic', label: '语义搜索' },
]

export const FILE_CATEGORY_OPTIONS: { id: Exclude<FileCategory, 'all'>; label: string }[] = [
  { id: 'md', label: 'MD 文档' },
  { id: 'dbase', label: '数据库' },
  { id: 'txt', label: 'TXT' },
  { id: 'pdf', label: 'PDF' },
  { id: 'word', label: 'Word' },
  { id: 'ppt', label: 'PPT' },
  { id: 'excel', label: '表格' },
  { id: 'image', label: '图片' },
  { id: 'video', label: '视频' },
  { id: 'audio', label: '音频' },
  { id: 'other', label: '其他' },
]

const CATEGORY_LABELS = new Map<string, string>(FILE_CATEGORY_OPTIONS.map(opt => [opt.id, opt.label]))

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif'])
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.m4v'])
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac'])
const WORD_EXTS = new Set(['.doc', '.docx', '.rtf', '.odt'])
const PPT_EXTS = new Set(['.ppt', '.pptx', '.key', '.odp'])
const EXCEL_EXTS = new Set(['.xls', '.xlsx', '.csv', '.tsv', '.ods', '.numbers'])
const TXT_EXTS = new Set(['.txt', '.log', '.text'])
const MD_EXTS = new Set(['.md', '.markdown'])
const CODE_EXTS = new Set([
  '.json', '.jsonl', '.yaml', '.yml', '.xml', '.html', '.htm', '.css', '.scss',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.sh', '.sql', '.toml',
  '.ini', '.conf', '.env', '.rs', '.go', '.java', '.c', '.h', '.cpp', '.rb',
  '.php', '.swift', '.kt', '.vue', '.svelte',
])
const TEXT_PREVIEW_EXTS = new Set([...MD_EXTS, ...TXT_EXTS, ...CODE_EXTS, '.csv', '.tsv'])

type CachedPreview = { text: string; truncated?: boolean; binary?: boolean }
type HitSources = { text?: boolean; semantic?: boolean }
type RenderItem = { key: string; item: DocSearchItem; semantic?: SemanticHit; sources?: HitSources }
type SearchSection = { label: string; items: RenderItem[] }
type PreviewState =
  | { status: 'loading'; path: string }
  | { status: 'ready'; path: string; data: CachedPreview }
  | { status: 'error'; path: string; message: string }

const extOf = (filePath: string) => {
  const name = filePath.split('/').filter(Boolean).at(-1) ?? ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

const displayPath = (root: string, filePath: string) => {
  const base = root.replace(/\/+$/, '')
  return base && filePath.startsWith(`${base}/`) ? relativePath(`${base}/x`, filePath) : filePath
}

const fullPathOf = (root: string, filePath: string) => {
  if (!filePath || filePath.startsWith('/')) return filePath
  const base = root.replace(/\/+$/, '')
  return base ? `${base}/${filePath.replace(/^\/+/, '')}` : filePath
}

const titleOf = (item: DocSearchItem) =>
  item.name || item.label || item.path.split('/').filter(Boolean).at(-1) || item.path

const downloadUrlOf = (fullPath: string, profile: string) =>
  `/api/fs/download?path=${encodeURIComponent(fullPath)}&profile=${encodeURIComponent(profile)}`

function inferCategory(filePath: string, declared?: string): Exclude<FileCategory, 'all'> {
  if (declared && declared !== 'all' && CATEGORY_LABELS.has(declared)) {
    return declared as Exclude<FileCategory, 'all'>
  }
  const ext = extOf(filePath)
  if (MD_EXTS.has(ext)) return 'md'
  if (ext === '.dbase') return 'dbase'
  if (TXT_EXTS.has(ext)) return 'txt'
  if (ext === '.pdf') return 'pdf'
  if (WORD_EXTS.has(ext)) return 'word'
  if (PPT_EXTS.has(ext)) return 'ppt'
  if (EXCEL_EXTS.has(ext)) return 'excel'
  if (IMAGE_EXTS.has(ext) || ext === '.ico') return 'image'
  if (VIDEO_EXTS.has(ext) || ext === '.mkv' || ext === '.avi') return 'video'
  if (AUDIO_EXTS.has(ext)) return 'audio'
  return 'other'
}

function renderCategoryIcon(category: Exclude<FileCategory, 'all'>, filePath: string, size = 15) {
  switch (category) {
    case 'md':
    case 'txt':
    case 'word':
      return <FileText size={size} aria-hidden="true" />
    case 'dbase':
      return <Database size={size} aria-hidden="true" />
    case 'excel':
      return <FileSpreadsheet size={size} aria-hidden="true" />
    case 'image':
      return <ImageIcon size={size} aria-hidden="true" />
    case 'video':
      return <Film size={size} aria-hidden="true" />
    case 'audio':
      return <Music size={size} aria-hidden="true" />
    default:
      if (CODE_EXTS.has(extOf(filePath))) return <FileCode size={size} aria-hidden="true" />
      return <File size={size} aria-hidden="true" />
  }
}

function stripIdFrontmatter(text: string): string {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!match || !/^_id[ \t]*:/m.test(match[1])) return text
  return text.slice(match[0].length).replace(/^\s+/, '')
}

function formatBytes(bytes?: number): string | undefined {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return undefined
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatDate(mtime?: number): string | undefined {
  if (typeof mtime !== 'number' || !Number.isFinite(mtime) || mtime <= 0) return undefined
  const ms = mtime < 1e12 ? mtime * 1000 : mtime
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function formatTimeRange(startSec?: number, endSec?: number): string | undefined {
  if (typeof startSec !== 'number' || !Number.isFinite(startSec) || startSec < 0) return undefined
  if (typeof endSec === 'number' && Number.isFinite(endSec) && endSec > startSec) {
    return `${formatClock(startSec)}–${formatClock(endSec)}`
  }
  return formatClock(startSec)
}

function semanticLocationBadge(hit: SemanticHit): string | undefined {
  if (hit.kind === 'video' || hit.kind === 'audio') {
    return formatTimeRange(hit.startSec, hit.endSec) ?? (hit.loc || undefined)
  }
  if (hit.kind === 'pdf' && typeof hit.page === 'number' && Number.isFinite(hit.page)) {
    return `第 ${hit.page} 页`
  }
  if (hit.kind === 'text') {
    if (!hit.loc) return undefined
    if (hit.loc === 'intro') return '简介'
    const paraMatch = /^p(\d+)$/i.exec(hit.loc)
    return paraMatch ? `第 ${paraMatch[1]} 段` : undefined
  }
  return hit.loc || undefined
}

function semanticKindToCategory(hit: SemanticHit): Exclude<FileCategory, 'all'> {
  if (hit.category) return hit.category
  if (hit.kind === 'video' || hit.kind === 'image' || hit.kind === 'audio' || hit.kind === 'pdf') return hit.kind
  return inferCategory(hit.path)
}

function semanticItemFromHit(hit: SemanticHit): DocSearchItem {
  return {
    path: hit.path,
    name: hit.name,
    kind: hit.kind,
    category: semanticKindToCategory(hit),
    snippet: hit.snippet,
    size: hit.size,
    mtime: hit.mtime,
  }
}

const REGEX_META_RE = /[.*+?^${}()|[\]\\]/g

function extractHighlightTerms(query: string): string[] {
  const trimmed = query.trim()
  if (!trimmed) return []
  const candidates = [trimmed, ...trimmed.split(/\s+/)]
  const seen = new Set<string>()
  const unique: string[] = []
  for (const raw of candidates) {
    const token = raw.trim()
    if (!token) continue
    const key = token.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(token)
    if (unique.length >= 20) break
  }
  return unique.sort((a, b) => b.length - a.length)
}

function buildTermsRegex(terms: string[]): RegExp | null {
  if (terms.length === 0) return null
  const pattern = terms.map(term => term.replace(REGEX_META_RE, '\\$&')).join('|')
  return pattern ? new RegExp(pattern, 'gi') : null
}

function renderHighlightedText(
  text: string,
  terms: string[],
  firstHitState?: { used: boolean },
  firstHitRef?: RefObject<HTMLElement | null>,
): ReactNode {
  if (!text || terms.length === 0) return text
  const re = buildTermsRegex(terms)
  if (!re) return text
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  let keyIdx = 0
  while ((match = re.exec(text)) !== null) {
    const hit = match[0]
    if (!hit) {
      re.lastIndex += 1
      continue
    }
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const isFirst = Boolean(firstHitState && !firstHitState.used)
    if (isFirst && firstHitState) firstHitState.used = true
    nodes.push(
      <mark
        key={`m-${keyIdx++}`}
        className="doc-search-mark"
        ref={isFirst ? firstHitRef : undefined}
        data-first-hit={isFirst ? 'true' : undefined}
      >
        {hit}
      </mark>,
    )
    lastIndex = match.index + hit.length
  }
  if (nodes.length === 0) return text
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

function normalizeWithOffsets(text: string): { norm: string; starts: number[]; ends: number[] } {
  let norm = ''
  const starts: number[] = []
  const ends: number[] = []
  let inSpace = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (/\s/.test(ch)) {
      if (norm.length > 0 && !inSpace) {
        norm += ' '
        starts.push(i)
        ends.push(i + 1)
        inSpace = true
      } else if (inSpace && ends.length > 0) {
        ends[ends.length - 1] = i + 1
      }
      continue
    }
    inSpace = false
    const lower = ch.toLowerCase()
    for (let j = 0; j < lower.length; j += 1) {
      norm += lower[j]
      starts.push(i)
      ends.push(i + 1)
    }
  }
  if (norm.endsWith(' ')) {
    norm = norm.slice(0, -1)
    starts.pop()
    ends.pop()
  }
  return { norm, starts, ends }
}

function findSnippetRange(text: string, snippet: string): { start: number; end: number } | null {
  const cleaned = snippet.replace(/^[….…\s]+|[….…\s]+$/g, '').trim()
  if (!text || cleaned.length < 4) return null
  const exactIdx = text.indexOf(cleaned)
  if (exactIdx >= 0) return { start: exactIdx, end: exactIdx + cleaned.length }

  const { norm, starts, ends } = normalizeWithOffsets(text)
  const matchNeedle = (needle: string, extend: boolean): { start: number; end: number } | null => {
    const normNeedle = needle.replace(/\s+/g, ' ').trim().toLowerCase()
    if (normNeedle.length < 4) return null
    const idx = norm.indexOf(normNeedle)
    if (idx < 0) return null
    const start = starts[idx]
    let end = ends[idx + normNeedle.length - 1]
    if (extend) {
      const targetEnd = Math.min(text.length, Math.max(end, start + Math.min(cleaned.length, 240)))
      const blankIdx = text.indexOf('\n\n', end)
      end = blankIdx !== -1 && blankIdx < targetEnd ? blankIdx : targetEnd
    }
    return { start, end }
  }

  const fullMatch = matchNeedle(cleaned, false)
  if (fullMatch) return fullMatch

  const lines = cleaned
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length >= 10)
    .sort((a, b) => b.length - a.length)
  for (const line of lines) {
    const lineMatch = matchNeedle(line, false)
    if (lineMatch) return lineMatch
  }

  const collapsed = cleaned.replace(/\s+/g, ' ')
  if (collapsed.length > 48) {
    const m48 = matchNeedle(collapsed.slice(0, 48), true)
    if (m48) return m48
  }
  if (collapsed.length > 24) {
    const m24 = matchNeedle(collapsed.slice(0, 24), true)
    if (m24) return m24
  }
  return null
}

function buildPreviewExcerpt(
  cleaned: string,
  terms: string[],
  semanticSnippet?: string,
  serverTruncated?: boolean,
): {
  excerpt: string
  semanticRange: { start: number; end: number } | null
  prefixTruncated: boolean
  isTruncated: boolean
} {
  const semanticRangeFull = semanticSnippet ? findSnippetRange(cleaned, semanticSnippet) : null
  let firstTermIdx: number | null = null
  if (!semanticRangeFull && terms.length > 0) {
    const re = buildTermsRegex(terms)
    const hit = re?.exec(cleaned)
    if (hit) firstTermIdx = hit.index
  }
  const focusStart = semanticRangeFull?.start ?? firstTermIdx
  let windowStart = 0
  if (
    focusStart !== null
    && cleaned.length > PREVIEW_MAX_CHARS
    && (focusStart >= PREVIEW_MAX_CHARS - 200 || (semanticRangeFull && semanticRangeFull.end > PREVIEW_MAX_CHARS))
  ) {
    windowStart = Math.max(
      0,
      Math.min(cleaned.length - PREVIEW_MAX_CHARS, focusStart - Math.floor(PREVIEW_MAX_CHARS * 0.35)),
    )
    const nextNl = cleaned.indexOf('\n', windowStart)
    if (nextNl !== -1 && nextNl < focusStart) {
      windowStart = nextNl + 1
    }
  }
  const windowEnd = Math.min(cleaned.length, windowStart + PREVIEW_MAX_CHARS)
  const excerpt = cleaned.slice(windowStart, windowEnd)
  const semanticRange = semanticRangeFull
    ? (() => {
        const start = Math.max(0, semanticRangeFull.start - windowStart)
        const end = Math.min(excerpt.length, semanticRangeFull.end - windowStart)
        return end > start ? { start, end } : null
      })()
    : null
  return {
    excerpt,
    semanticRange,
    prefixTruncated: windowStart > 0,
    isTruncated: Boolean(serverTruncated || windowStart > 0 || windowEnd < cleaned.length),
  }
}

export type DocSearchDialogProps = {
  target: DocTarget
  root: string
  projectKey?: string
  stats?: IndexStats
  onOpenFile: (path: string, options?: { newTab?: boolean }) => void
  onClose: () => void
  readPreview?: (path: string) => Promise<{ text: string; truncated?: boolean; binary?: boolean }>
}

/** Notion 风格项目文件搜索弹窗：类型胶囊筛选、最近打开分组、实时右侧预览。 */
export function DocSearchDialog({
  target,
  root,
  projectKey,
  stats,
  onOpenFile,
  onClose,
  readPreview,
}: DocSearchDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const previewBodyRef = useRef<HTMLDivElement>(null)
  const firstHitRef = useRef<HTMLElement>(null)
  const previewCacheRef = useRef<Map<string, CachedPreview>>(new Map())
  const activePathRef = useRef<string>('')
  const copyTimerRef = useRef<number | undefined>(undefined)
  const loadMoreAbortRef = useRef<AbortController | null>(null)
  const loadingMoreRef = useRef(false)
  const offsetRef = useRef(0)
  const semanticOffsetRef = useRef(0)

  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<SearchMode>('all')
  const [category, setCategory] = useState<FileCategory>('all')
  const [result, setResult] = useState<DocSearchResult | null>(null)
  const [extraItems, setExtraItems] = useState<DocSearchItem[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [semanticResult, setSemanticResult] = useState<SemanticSearchResult | null>(null)
  const [extraSemanticItems, setExtraSemanticItems] = useState<SemanticHit[]>([])
  const [semanticHasMore, setSemanticHasMore] = useState(false)
  const [semanticLoading, setSemanticLoading] = useState(false)
  const [semanticError, setSemanticError] = useState('')
  const [vectorStartBusy, setVectorStartBusy] = useState(false)
  const [vectorStartNotice, setVectorStartNotice] = useState('')
  const [vectorStartError, setVectorStartError] = useState('')
  const [activeKey, setActiveKey] = useState<string>('')
  const [previewState, setPreviewState] = useState<PreviewState | null>(null)
  const [mediaErrorPath, setMediaErrorPath] = useState<string>('')
  const [copiedPath, setCopiedPath] = useState<string>('')

  const recentFiles = useMemo(
    () => (projectKey ? readRecentFiles(projectKey) : []),
    [projectKey],
  )

  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (typeof node.showModal === 'function') {
      if (!node.open) node.showModal()
    } else {
      node.setAttribute('open', '')
    }
    inputRef.current?.focus()
    return () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current)
      loadMoreAbortRef.current?.abort()
    }
  }, [])

  const targetProjectId = target.projectId
  const targetOwner = target.owner

  useEffect(() => {
    loadMoreAbortRef.current?.abort()
    loadingMoreRef.current = false
    offsetRef.current = 0
    setExtraItems([])
    setHasMore(false)
    setLoadingMore(false)
    setLoadMoreError('')
    const trimmed = query.trim()
    if (trimmed && mode === 'semantic') {
      setResult(null)
      setLoading(false)
      setError('')
      return
    }
    const controller = new AbortController()
    const run = () => {
      setLoading(true)
      setError('')
      const content = trimmed.length > 0
      const limit = trimmed.length === 0 && category === 'all' ? 30 : 40
      void searchProjectDocs({ projectId: targetProjectId, owner: targetOwner }, trimmed, {
        limit,
        offset: 0,
        category,
        content,
        semantic: false,
        signal: controller.signal,
      })
        .then(next => {
          if (controller.signal.aborted) return
          setResult(next)
          offsetRef.current = next.items.length
          setHasMore(Boolean(next.hasMore))
          setLoading(false)
        })
        .catch(cause => {
          if (controller.signal.aborted || (cause instanceof DOMException && cause.name === 'AbortError')) return
          setResult(null)
          offsetRef.current = 0
          setHasMore(false)
          setLoading(false)
          setError(cause instanceof Error ? cause.message : '搜索未完成。')
        })
    }

    if (trimmed) {
      setLoading(true)
      setError('')
      const timer = window.setTimeout(run, SEARCH_DEBOUNCE_MS)
      return () => {
        window.clearTimeout(timer)
        controller.abort()
      }
    }
    run()
    return () => {
      controller.abort()
    }
  }, [targetProjectId, targetOwner, query, category, mode])

  useEffect(() => {
    const trimmed = query.trim()
    semanticOffsetRef.current = 0
    setSemanticResult(null)
    setExtraSemanticItems([])
    setSemanticHasMore(false)
    setSemanticError('')
    setVectorStartNotice('')
    setVectorStartError('')
    if (mode === 'text' || trimmed.length < 2) {
      setSemanticLoading(false)
      return
    }

    const controller = new AbortController()
    let timer: number | undefined
    let retryTimer: number | undefined
    let retried = false

    const runSemantic = () => {
      setSemanticLoading(true)
      setSemanticError('')
      void searchProjectDocs({ projectId: targetProjectId, owner: targetOwner }, trimmed, {
        category,
        limit: PAGE_SIZE,
        offset: 0,
        content: false,
        semantic: true,
        signal: controller.signal,
      })
        .then(next => {
          if (controller.signal.aborted) return
          setSemanticLoading(false)
          if (!next.semantic) {
            setSemanticResult(null)
            semanticOffsetRef.current = 0
            setSemanticHasMore(false)
            return
          }
          setSemanticResult(next.semantic)
          semanticOffsetRef.current = next.semantic.items.length
          setSemanticHasMore(Boolean(next.semantic.hasMore && next.semantic.items.length < MAX_SEARCH_RESULTS))
          if (next.semantic.status === 'warming' && !retried) {
            retried = true
            retryTimer = window.setTimeout(() => {
              if (!controller.signal.aborted) runSemantic()
            }, SEMANTIC_WARMING_RETRY_MS)
          }
        })
        .catch(cause => {
          if (controller.signal.aborted || (cause instanceof DOMException && cause.name === 'AbortError')) return
          setSemanticLoading(false)
          setSemanticResult(null)
          setSemanticError(cause instanceof Error ? cause.message : '语义检索暂时不可用。')
        })
    }

    setSemanticLoading(true)
    timer = window.setTimeout(runSemantic, SEMANTIC_DEBOUNCE_MS)
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      controller.abort()
    }
  }, [targetProjectId, targetOwner, query, category, mode])

  const trimmed = query.trim()
  const isSearching = trimmed.length > 0
  const highlightTerms = useMemo(() => {
    const base = extractHighlightTerms(trimmed)
    const extra = mode !== 'semantic' ? (result?.queryTerms ?? []) : []
    if (extra.length === 0) return base
    const seen = new Set<string>()
    const merged: string[] = []
    for (const raw of [...extra, ...base]) {
      const token = raw.trim()
      if (!token) continue
      const key = token.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(token)
      if (merged.length >= 24) break
    }
    return merged.sort((a, b) => b.length - a.length)
  }, [trimmed, mode, result?.queryTerms])
  const semanticTypeCounts = useMemo<Record<string, number> | undefined>(() => {
    if (mode !== 'semantic' || !isSearching || semanticResult?.status !== 'ready') return undefined
    const counts: Record<string, number> = { all: 0 }
    const seen = new Set<string>()
    for (const hit of [...semanticResult.items, ...extraSemanticItems]) {
      if (seen.has(hit.path)) continue
      seen.add(hit.path)
      const cat = semanticKindToCategory(hit)
      counts[cat] = (counts[cat] ?? 0) + 1
      counts.all += 1
    }
    return counts
  }, [mode, isSearching, semanticResult, extraSemanticItems])
  const isMatchCounts = isSearching && (
    mode === 'semantic'
      ? semanticTypeCounts !== undefined
      : result?.typeCountsScope === 'match'
  )
  const typeCounts = isSearching
    ? (mode === 'semantic'
      ? semanticTypeCounts
      : (result?.typeCountsScope === 'match' ? result.typeCounts : undefined))
    : (result?.typeCounts ?? stats?.typeCounts)
  const visibleCategoryOptions = useMemo(
    () => FILE_CATEGORY_OPTIONS.filter(opt => (
      opt.id !== 'other' || category === 'other' || (typeof typeCounts?.other === 'number' && typeCounts.other > 0)
    )),
    [category, typeCounts],
  )

  const allExactItems = useMemo(() => {
    const base = result?.items ?? []
    if (extraItems.length === 0) return base
    const seen = new Set(base.map(item => item.path))
    const merged = [...base]
    for (const item of extraItems) {
      if (seen.has(item.path)) continue
      seen.add(item.path)
      merged.push(item)
    }
    return merged
  }, [result?.items, extraItems])

  const sections = useMemo<SearchSection[]>(() => {
    if (!trimmed) {
      if (category === 'all') {
        if (recentFiles.length > 0) {
          const grouped = new Map<RecentGroupLabel, RenderItem[]>()
          for (const entry of recentFiles) {
            const groupLabel = groupRecentLabel(entry.openedAt)
            const bucket = grouped.get(groupLabel) ?? []
            bucket.push({
              key: `recent-${entry.path}`,
              item: {
                path: entry.path,
                name: entry.name,
                kind: 'file',
                mtime: entry.openedAt,
                category: inferCategory(entry.path),
              },
            })
            grouped.set(groupLabel, bucket)
          }
          return RECENT_GROUP_ORDER
            .filter(groupLabel => (grouped.get(groupLabel)?.length ?? 0) > 0)
            .map(groupLabel => ({ label: groupLabel, items: grouped.get(groupLabel)! }))
        }
        const recentFallback = allExactItems.map((item, index) => ({
          key: `modified-${item.path}-${index}`,
          item,
        }))
        return recentFallback.length > 0 ? [{ label: '最近修改', items: recentFallback }] : []
      }
      const catLabel = CATEGORY_LABELS.get(category) ?? '文件'
      const entries = allExactItems.map((item, index) => ({
        key: `cat-${category}-${item.path}-${index}`,
        item,
      }))
      return entries.length > 0 ? [{ label: catLabel, items: entries }] : []
    }

    if (mode === 'text') {
      const textHits: RenderItem[] = allExactItems.map((item, index) => ({
        key: `text-${item.path}-${item.line ?? index}`,
        item,
        sources: { text: true },
      }))
      return textHits.length > 0 ? [{ label: '文本检索', items: textHits }] : []
    }

    if (mode === 'semantic') {
      if (trimmed.length < 2 || semanticResult?.status !== 'ready') return []
      const seenSem = new Set<string>()
      const semHits: RenderItem[] = []
      const allSem = [...semanticResult.items, ...extraSemanticItems]
      allSem.forEach((hit, index) => {
        if (seenSem.has(hit.path)) return
        seenSem.add(hit.path)
        semHits.push({
          key: `semantic-${hit.path}-${hit.loc || index}-${index}`,
          item: semanticItemFromHit(hit),
          semantic: hit,
          sources: { semantic: true },
        })
      })
      return semHits.length > 0 ? [{ label: '语义检索', items: semHits }] : []
    }

    // 综合模式：使用 RRF（Reciprocal Rank Fusion）将文本第一页（40 条）与语义第一页（40 条）融合成单一综合排序列表，
    // 同文件去重并叠加双源分数（文本+语义同时命中的文档自然排在最前）；后续触底分页拉取的文本/语义结果追加在末尾防止顶部跳动。
    const firstPage = result?.items ?? []
    const semReady = trimmed.length >= 2 && semanticResult?.status === 'ready' ? semanticResult.items : []
    if (firstPage.length === 0 && semReady.length === 0 && extraItems.length === 0 && extraSemanticItems.length === 0) return []

    type Fused = {
      key: string
      item: DocSearchItem
      semantic?: SemanticHit
      sources: HitSources
      score: number
      order: number
    }
    const fusedMap = new Map<string, Fused>()
    let order = 0

    firstPage.forEach((item, tIdx) => {
      if (fusedMap.has(item.path)) return
      const titleBoost = typeof item.score === 'number' && item.score >= 450 ? 0.03 : 0
      fusedMap.set(item.path, {
        key: `hybrid-${item.path}`,
        item,
        sources: { text: true },
        score: 1 / (RRF_K + tIdx) + titleBoost,
        order: order++,
      })
    })

    semReady.forEach((hit, sIdx) => {
      const sim = Number.isFinite(hit.score) ? Math.max(0, Math.min(1, hit.score)) : 0.5
      const semContrib = (0.78 + 0.25 * sim) / (RRF_K + sIdx)
      const existing = fusedMap.get(hit.path)
      if (existing) {
        if (!existing.sources.semantic) {
          existing.score += semContrib
          existing.sources.semantic = true
        }
        if (!existing.semantic || (Number.isFinite(hit.score) && hit.score > (existing.semantic.score ?? -Infinity))) {
          existing.semantic = hit
        }
        if (!existing.item.snippet && hit.snippet) {
          existing.item = { ...existing.item, snippet: hit.snippet }
        }
      } else {
        fusedMap.set(hit.path, {
          key: `hybrid-${hit.path}`,
          item: semanticItemFromHit(hit),
          semantic: hit,
          sources: { semantic: true },
          score: semContrib,
          order: order++,
        })
      }
    })

    const mergedHead: RenderItem[] = Array.from(fusedMap.values())
      .sort((a, b) => (b.score - a.score) || (a.order - b.order))
      .map(({ key, item, semantic, sources }) => ({ key, item, semantic, sources }))

    const seenPaths = new Set(fusedMap.keys())
    const tail: RenderItem[] = []
    for (let i = 0; i < extraItems.length; i += 1) {
      const item = extraItems[i]
      if (seenPaths.has(item.path)) continue
      seenPaths.add(item.path)
      tail.push({ key: `hybrid-extra-t-${item.path}-${i}`, item, sources: { text: true } })
    }
    for (let i = 0; i < extraSemanticItems.length; i += 1) {
      const hit = extraSemanticItems[i]
      if (seenPaths.has(hit.path)) continue
      seenPaths.add(hit.path)
      tail.push({
        key: `hybrid-extra-s-${hit.path}-${i}`,
        item: semanticItemFromHit(hit),
        semantic: hit,
        sources: { semantic: true },
      })
    }
    return [{ label: '综合结果', items: [...mergedHead, ...tail] }]
  }, [trimmed, category, mode, recentFiles, allExactItems, result?.items, extraItems, semanticResult, extraSemanticItems])

  const flatItems = useMemo(
    () => sections.flatMap(section => section.items),
    [sections],
  )

  const activeEntry = useMemo(
    () => flatItems.find(entry => entry.key === activeKey) ?? flatItems[0] ?? null,
    [flatItems, activeKey],
  )
  const activeItem = activeEntry?.item ?? null
  const activeFullPath = activeItem ? fullPathOf(root, activeItem.path) : ''
  const activeExt = activeItem ? extOf(activeItem.path) : ''
  const activeCategory = activeItem ? inferCategory(activeItem.path, activeItem.category) : 'other'
  const isImagePreview = Boolean(activeItem && IMAGE_EXTS.has(activeExt))
  const isVideoPreview = Boolean(activeItem && VIDEO_EXTS.has(activeExt))
  const isTextPreview = Boolean(activeItem && readPreview && TEXT_PREVIEW_EXTS.has(activeExt))

  useEffect(() => {
    activePathRef.current = activeFullPath
    if (!activeFullPath || !isTextPreview || !readPreview) {
      setPreviewState(null)
      return
    }
    const cached = previewCacheRef.current.get(activeFullPath)
    if (cached) {
      previewCacheRef.current.delete(activeFullPath)
      previewCacheRef.current.set(activeFullPath, cached)
      setPreviewState({ status: 'ready', path: activeFullPath, data: cached })
      return
    }
    let cancelled = false
    setPreviewState({ status: 'loading', path: activeFullPath })
    void readPreview(activeFullPath)
      .then(data => {
        if (cancelled || activePathRef.current !== activeFullPath) return
        if (!data.binary) {
          const cache = previewCacheRef.current
          if (cache.has(activeFullPath)) cache.delete(activeFullPath)
          while (cache.size >= PREVIEW_CACHE_LIMIT) {
            const oldestKey = cache.keys().next().value
            if (oldestKey === undefined) break
            cache.delete(oldestKey)
          }
          cache.set(activeFullPath, data)
        }
        setPreviewState({ status: 'ready', path: activeFullPath, data })
      })
      .catch(cause => {
        if (cancelled || activePathRef.current !== activeFullPath) return
        setPreviewState({
          status: 'error',
          path: activeFullPath,
          message: cause instanceof Error ? cause.message : '无法加载预览。',
        })
      })
    return () => {
      cancelled = true
    }
  }, [activeFullPath, isTextPreview, readPreview])

  useEffect(() => {
    const body = previewBodyRef.current
    if (!activeItem) return
    if (isTextPreview && previewState?.status === 'ready' && previewState.path === activeFullPath) {
      const hitNode = firstHitRef.current
      if (hitNode && typeof hitNode.scrollIntoView === 'function') {
        hitNode.scrollIntoView({ block: 'center', behavior: 'auto' })
      } else if (body) {
        body.scrollTop = 0
      }
      return
    }
    if (body) body.scrollTop = 0
  }, [activeEntry?.key, activeFullPath, isTextPreview, previewState, trimmed, mode, activeItem])

  const pick = (item: DocSearchItem, event?: ReactMouseEvent | ReactKeyboardEvent) => {
    const modified = Boolean(event && (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey))
    if (modified) event?.preventDefault()
    onOpenFile(fullPathOf(root, item.path), { newTab: true })
    onClose()
  }

  const moveSelection = (delta: number) => {
    if (flatItems.length === 0) return
    const currentIndex = activeEntry ? flatItems.findIndex(entry => entry.key === activeEntry.key) : 0
    const nextIndex = (currentIndex + delta + flatItems.length) % flatItems.length
    const next = flatItems[nextIndex]
    setActiveKey(next.key)
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(next.key)
      : next.key.replace(/"/g, '\\"')
    const node = listRef.current?.querySelector<HTMLElement>(`[data-doc-search-key="${escaped}"]`)
    node?.scrollIntoView?.({ block: 'nearest' })
  }

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveSelection(1)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveSelection(-1)
      return
    }
    if (event.key === 'Enter' && activeItem) {
      const targetEl = event.target as HTMLElement | null
      if (targetEl === inputRef.current) {
        event.preventDefault()
        pick(activeItem, event)
      }
    }
  }

  const copyActivePath = () => {
    if (!activeFullPath) return
    try {
      const copied = navigator.clipboard?.writeText(activeFullPath)
      if (copied) {
        void copied.then(() => {
          setCopiedPath(activeFullPath)
          if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current)
          copyTimerRef.current = window.setTimeout(() => setCopiedPath(''), 1500)
        }).catch(() => undefined)
      }
    } catch {
      // 剪贴板不可用时静默忽略
    }
  }

  const handleStartVector = () => {
    setVectorStartBusy(true)
    setVectorStartError('')
    setVectorStartNotice('')
    void startVectorIndex({ projectId: targetProjectId, owner: targetOwner })
      .then(() => {
        setVectorStartNotice('已开始建立语义索引，完成后可搜索画面与声音内容。')
      })
      .catch(cause => {
        setVectorStartError(cause instanceof Error ? cause.message : '启动语义索引失败。')
      })
      .finally(() => {
        setVectorStartBusy(false)
      })
  }

  const showingRecent = !trimmed && category === 'all' && recentFiles.length > 0
  const canPaginate = !showingRecent
  const hasAnyMore = (
    (mode !== 'semantic' && hasMore && (!trimmed || offsetRef.current < MAX_SEARCH_RESULTS))
    || (mode !== 'text' && trimmed.length >= 2 && semanticHasMore && semanticOffsetRef.current < MAX_SEARCH_RESULTS)
  )
  const hasLoadedExtra = extraItems.length > 0 || extraSemanticItems.length > 0

  const loadMore = () => {
    if (!canPaginate || loading || loadingMoreRef.current || !hasAnyMore) return
    const wantText = mode !== 'semantic' && hasMore && (!trimmed || offsetRef.current < MAX_SEARCH_RESULTS)
    const wantSemantic = mode !== 'text' && trimmed.length >= 2 && semanticHasMore && semanticOffsetRef.current < MAX_SEARCH_RESULTS
    if (!wantText && !wantSemantic) return

    const controller = new AbortController()
    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = controller
    loadingMoreRef.current = true
    setLoadingMore(true)
    setLoadMoreError('')

    const jobs: Promise<void>[] = []
    if (wantText) {
      const nextOffset = offsetRef.current
      const limit = trimmed.length === 0 && category === 'all'
        ? 30
        : trimmed
          ? Math.min(PAGE_SIZE, MAX_SEARCH_RESULTS - nextOffset)
          : PAGE_SIZE
      jobs.push(
        searchProjectDocs({ projectId: targetProjectId, owner: targetOwner }, trimmed, {
          limit,
          offset: nextOffset,
          category,
          content: trimmed.length > 0,
          semantic: false,
          signal: controller.signal,
        }).then(next => {
          if (controller.signal.aborted) return
          if (next.items.length === 0) {
            setHasMore(false)
            return
          }
          const totalLoaded = nextOffset + next.items.length
          offsetRef.current = totalLoaded
          setExtraItems(prev => [...prev, ...next.items])
          setHasMore(Boolean(next.hasMore && (!trimmed || totalLoaded < MAX_SEARCH_RESULTS)))
        }),
      )
    }
    if (wantSemantic) {
      const nextSemOffset = semanticOffsetRef.current
      const semLimit = Math.min(PAGE_SIZE, MAX_SEARCH_RESULTS - nextSemOffset)
      jobs.push(
        searchProjectDocs({ projectId: targetProjectId, owner: targetOwner }, trimmed, {
          limit: semLimit,
          offset: nextSemOffset,
          category,
          content: false,
          semantic: true,
          signal: controller.signal,
        }).then(next => {
          if (controller.signal.aborted) return
          const sem = next.semantic
          if (!sem || sem.status !== 'ready' || sem.items.length === 0) {
            setSemanticHasMore(false)
            return
          }
          const totalSemLoaded = nextSemOffset + sem.items.length
          semanticOffsetRef.current = totalSemLoaded
          setExtraSemanticItems(prev => [...prev, ...sem.items])
          setSemanticHasMore(Boolean(sem.hasMore && totalSemLoaded < MAX_SEARCH_RESULTS))
        }),
      )
    }

    void Promise.allSettled(jobs).then(outcomes => {
      if (controller.signal.aborted) return
      loadingMoreRef.current = false
      setLoadingMore(false)
      const failed = outcomes.find(o => o.status === 'rejected') as PromiseRejectedResult | undefined
      if (failed) {
        const cause = failed.reason
        if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
          setLoadMoreError(cause instanceof Error ? cause.message : '加载更多失败。')
        }
      }
    })
  }

  const handleListScroll = () => {
    const el = listRef.current
    if (!el || !canPaginate || !hasAnyMore || loadingMoreRef.current || loading) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 120) {
      loadMore()
    }
  }
  const activeSemantic = activeEntry?.semantic
  const activeSources = activeEntry?.sources
  const activeSemanticLoc = activeSemantic ? semanticLocationBadge(activeSemantic) : undefined
  const activeSemanticScore = activeSemantic && Number.isFinite(activeSemantic.score)
    ? activeSemantic.score.toFixed(2)
    : undefined

  const renderSourceBadge = (isSemantic: boolean) => (
    <span className={`doc-search-source-badge${isSemantic ? ' is-semantic' : ' is-text'}`}>
      {isSemantic ? '语义检索' : '文本检索'}
    </span>
  )

  const renderHitMeta = (sources?: HitSources, semantic?: SemanticHit) => {
    const showText = Boolean(isSearching && sources?.text)
    const showSemantic = Boolean(isSearching && (sources?.semantic || semantic))
    const scoreText = semantic && Number.isFinite(semantic.score) ? semantic.score.toFixed(2) : undefined
    const locText = semantic ? semanticLocationBadge(semantic) : undefined
    if (!showText && !showSemantic && !scoreText && !locText) return null
    return (
      <span className="doc-search-hit-meta">
        {showText && renderSourceBadge(false)}
        {showSemantic && renderSourceBadge(true)}
        {scoreText && <span className="doc-search-score" title="余弦相似度">{scoreText}</span>}
        {locText && <span className="doc-search-loc">{locText}</span>}
      </span>
    )
  }

  const renderMetadataCard = (item: DocSearchItem, notice?: string) => {
    const categoryLabel = CATEGORY_LABELS.get(activeCategory) ?? '其他'
    const sizeText = formatBytes(item.size)
    const dateText = formatDate(item.mtime)
    const shown = displayPath(root, item.path)
    return (
      <div className="doc-search-meta-card">
        <div className="doc-search-meta-icon">{renderCategoryIcon(activeCategory, item.path, 30)}</div>
        <h4 className="doc-search-meta-title">{renderHighlightedText(titleOf(item), highlightTerms)}</h4>
        <p className="doc-search-meta-path">{shown}</p>
        {(isSearching || activeSemanticScore || activeSemanticLoc) && renderHitMeta(activeSources, activeSemantic)}
        <dl className="doc-search-meta-grid">
          <dt>类型</dt>
          <dd>{categoryLabel}</dd>
          {sizeText && <>
            <dt>大小</dt>
            <dd>{sizeText}</dd>
          </>}
          {dateText && <>
            <dt>修改时间</dt>
            <dd>{dateText}</dd>
          </>}
        </dl>
        {notice && <p className="doc-search-meta-note">{notice}</p>}
        {item.snippet && (
          <blockquote className="doc-search-meta-snippet">
            {renderHighlightedText(item.snippet, highlightTerms)}
          </blockquote>
        )}
      </div>
    )
  }

  const renderPreviewBody = () => {
    if (!activeItem) {
      return <div className="doc-search-preview-empty">选择左侧文件以预览</div>
    }
    const baseMediaUrl = downloadUrlOf(activeFullPath, target.owner)
    const videoStartSec = activeSemantic && typeof activeSemantic.startSec === 'number' && Number.isFinite(activeSemantic.startSec) && activeSemantic.startSec >= 0
      ? Math.floor(activeSemantic.startSec)
      : undefined
    const videoUrl = videoStartSec !== undefined ? `${baseMediaUrl}#t=${videoStartSec}` : baseMediaUrl
    if (isImagePreview && mediaErrorPath !== activeFullPath) {
      return (
        <div className="doc-search-preview-doc">
          {(isSearching || activeSemanticScore || activeSemanticLoc) && (
            <div className="doc-search-hit-meta">
              {isSearching && renderSourceBadge(Boolean(activeSemantic))}
              {activeSemanticScore && <span className="doc-search-score" title="余弦相似度">{activeSemanticScore}</span>}
              {activeSemanticLoc && <span className="doc-search-loc">{activeSemanticLoc}</span>}
            </div>
          )}
          <div className="doc-search-preview-media">
            <img
              src={baseMediaUrl}
              alt={titleOf(activeItem)}
              onError={() => setMediaErrorPath(activeFullPath)}
            />
          </div>
          {activeItem.snippet && (
            <blockquote className="doc-search-meta-snippet">
              {renderHighlightedText(activeItem.snippet, highlightTerms)}
            </blockquote>
          )}
        </div>
      )
    }
    if (isImagePreview) {
      return renderMetadataCard(activeItem, '无法加载图片预览。')
    }
    if (isVideoPreview && mediaErrorPath !== activeFullPath) {
      return (
        <div className="doc-search-preview-doc">
          {(isSearching || activeSemanticScore || activeSemanticLoc) && (
            <div className="doc-search-hit-meta">
              {isSearching && renderSourceBadge(Boolean(activeSemantic))}
              {activeSemanticScore && <span className="doc-search-score" title="余弦相似度">{activeSemanticScore}</span>}
              {activeSemanticLoc && <span className="doc-search-loc">{activeSemanticLoc}</span>}
            </div>
          )}
          <div className="doc-search-preview-media">
            <video
              key={videoUrl}
              controls
              preload="metadata"
              src={videoUrl}
              onError={() => setMediaErrorPath(activeFullPath)}
            />
          </div>
          {activeItem.snippet && (
            <blockquote className="doc-search-meta-snippet">
              {renderHighlightedText(activeItem.snippet, highlightTerms)}
            </blockquote>
          )}
        </div>
      )
    }
    if (isVideoPreview) {
      return renderMetadataCard(activeItem, '浏览器无法播放此视频，可打开文件查看。')
    }
    if (isTextPreview) {
      const current = previewState?.path === activeFullPath ? previewState : null
      if (!current || current.status === 'loading') {
        return <div className="doc-search-preview-empty" role="status">正在加载预览…</div>
      }
      if (current.status === 'error') {
        return renderMetadataCard(activeItem, current.message)
      }
      if (current.data.binary) {
        return renderMetadataCard(activeItem, '二进制文件，暂不支持文本预览。')
      }
      const cleaned = stripIdFrontmatter(current.data.text)
      const { excerpt, semanticRange, prefixTruncated, isTruncated } = buildPreviewExcerpt(
        cleaned,
        highlightTerms,
        activeSemantic ? activeItem.snippet : undefined,
        current.data.truncated,
      )
      const firstHitState = { used: false }
      let previewContent: ReactNode
      if (!excerpt) {
        previewContent = '（空文件）'
      } else if (semanticRange) {
        const before = excerpt.slice(0, semanticRange.start)
        const hit = excerpt.slice(semanticRange.start, semanticRange.end)
        const after = excerpt.slice(semanticRange.end)
        previewContent = (
          <>
            {before && renderHighlightedText(before, highlightTerms)}
            <mark
              className="doc-search-semantic-hit"
              ref={firstHitRef}
              data-first-hit="true"
            >
              {renderHighlightedText(hit, highlightTerms)}
            </mark>
            {after && renderHighlightedText(after, highlightTerms)}
          </>
        )
      } else {
        previewContent = renderHighlightedText(excerpt, highlightTerms, firstHitState, firstHitRef)
      }
      return (
        <article className="doc-search-preview-doc">
          <h4 className="doc-search-preview-doc-title">{renderHighlightedText(titleOf(activeItem), highlightTerms)}</h4>
          {(isSearching || activeSemanticScore || activeSemanticLoc) && (
            <div className="doc-search-hit-meta">
              {isSearching && renderSourceBadge(Boolean(activeSemantic))}
              {activeSemanticScore && <span className="doc-search-score" title="余弦相似度">{activeSemanticScore}</span>}
              {activeSemanticLoc && <span className="doc-search-loc">{activeSemanticLoc}</span>}
            </div>
          )}
          {activeItem.snippet && (
            <blockquote className="doc-search-meta-snippet">
              {renderHighlightedText(activeItem.snippet, highlightTerms)}
            </blockquote>
          )}
          <pre className="doc-search-preview-text">{previewContent}</pre>
          {isTruncated && (
            <p className="doc-search-preview-note">
              {prefixTruncated ? '已定位到匹配位置附近，打开文件查看全部内容。' : '预览已截断，打开文件查看全部内容。'}
            </p>
          )}
        </article>
      )
    }
    return renderMetadataCard(activeItem)
  }

  const renderSectionList = (group: SearchSection[]) => group.map(section => (
    <section key={section.label} className="doc-search-group" aria-label={section.label}>
      <h3>{section.label}</h3>
      <ul className="doc-search-list">
        {section.items.map(entry => {
          const { item, key, semantic, sources } = entry
          const title = titleOf(item)
          const shown = displayPath(root, item.path)
          const itemCategory = inferCategory(item.path, item.category)
          const isActive = activeEntry?.key === key
          return (
            <li key={key}>
              <button
                type="button"
                data-doc-search-key={key}
                className={`doc-search-hit${isActive ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveKey(key)}
                onFocus={() => setActiveKey(key)}
                onClick={event => pick(item, event)}
              >
                <span className="doc-search-hit-icon">
                  {renderCategoryIcon(itemCategory, item.path, 15)}
                </span>
                <span className="doc-search-hit-body">
                  <span className="doc-search-hit-title">{renderHighlightedText(title, highlightTerms)}</span>
                  {shown !== title && <span className="doc-search-hit-path">{shown}</span>}
                  {renderHitMeta(sources, semantic)}
                  {item.snippet && (
                    <span className="doc-search-snippet">{renderHighlightedText(item.snippet, highlightTerms)}</span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  ))

  const showMediaEmptyHint = Boolean(
    trimmed
    && mode !== 'text'
    && MEDIA_CATEGORIES.has(category)
    && sections.length === 0
    && semanticResult?.status !== 'ready',
  )
  const hasSemanticStatus = Boolean(
    mode !== 'text' && trimmed.length >= 2 && (
      semanticLoading
      || semanticError
      || (semanticResult && semanticResult.status !== 'ready')
    ),
  )

  return (
    <dialog
      ref={dialogRef}
      className="sm-dialog sm-native fm-dialog doc-search-dialog"
      aria-label="搜索项目文件"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === dialogRef.current) onClose() }}
      onKeyDown={handleDialogKeyDown}
    >
      <div className="doc-search-shell">
        <div className="doc-search-bar">
          <Search size={17} className="doc-search-bar-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            className="doc-search-input"
            aria-label="搜文件名，满两个字同时搜正文"
            placeholder={mode === 'semantic' ? '输入关键词，满两个字开始语义搜索…' : '搜文件名，满两个字同时搜正文…'}
            value={query}
            onChange={event => setQuery(event.target.value)}
            autoFocus
          />
          {query && (
            <button
              type="button"
              className="doc-search-clear"
              aria-label="清除搜索词"
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="doc-search-pills" role="group" aria-label="文件类型筛选">
          <select
            className="doc-search-mode-select"
            aria-label="检索类型"
            value={mode}
            onChange={event => setMode(event.target.value as SearchMode)}
          >
            {SEARCH_MODE_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </select>
          <span className="doc-search-pills-sep" aria-hidden="true" />
          {visibleCategoryOptions.map(opt => {
            const count = isMatchCounts
              ? (typeof typeCounts?.[opt.id] === 'number' ? typeCounts[opt.id] : 0)
              : (typeof typeCounts?.[opt.id] === 'number' ? typeCounts[opt.id] : undefined)
            const selected = category === opt.id
            const dimmed = isMatchCounts && count === 0
            return (
              <span key={opt.id} className={`doc-search-pill-wrap${selected ? ' is-active' : ''}`}>
                <button
                  type="button"
                  className={`doc-search-pill${selected ? ' is-active' : ''}${dimmed ? ' is-empty' : ''}`}
                  aria-pressed={selected}
                  onClick={() => setCategory(selected ? 'all' : opt.id)}
                >
                  <span>{opt.label}</span>
                  {count !== undefined && (
                    <span className="doc-search-pill-count">
                      {mode === 'semantic' && isSearching && semanticHasMore && count > 0 ? `${count}+` : count}
                    </span>
                  )}
                </button>
                {selected && (
                  <button
                    type="button"
                    className="doc-search-pill-clear"
                    aria-label={`取消筛选${opt.label}`}
                    title="取消筛选"
                    onClick={event => {
                      event.stopPropagation()
                      setCategory('all')
                    }}
                  >
                    <X size={9} strokeWidth={2.6} aria-hidden="true" />
                  </button>
                )}
              </span>
            )
          })}
        </div>

        <div className="doc-search-body">
          <div className="doc-search-results-col" ref={listRef} onScroll={handleListScroll}>
            {(!showingRecent && (mode === 'semantic' ? (trimmed.length >= 2 && semanticLoading) : loading)) ? (
              <div className="doc-search-searching" role="status" aria-live="polite">
                正在搜索…
              </div>
            ) : (
              <>
                {result && mode !== 'semantic' && !result.indexReady && (
                  <p className="fm-note doc-search-hint">索引还未建立，可在「索引」面板开始核对。</p>
                )}
                {trimmed.length === 1 && (
                  <p className="fm-note doc-search-hint">
                    {mode === 'semantic' ? '再输入 1 个字可开始语义搜索。' : '再输入 1 个字可同时搜正文。'}
                  </p>
                )}
                {error && <p role="alert" className="sm-error doc-search-hint">{error}</p>}
                {!error && sections.length === 0 && !(mode === 'semantic' && hasSemanticStatus) && (
                  <p className="fm-note doc-search-empty">
                    {showMediaEmptyHint
                      ? '文件名未匹配；建立语义索引后可搜索画面与声音内容。'
                      : trimmed
                        ? (mode === 'semantic' ? '没有找到匹配的语义内容。' : '没有找到匹配的文件或正文。')
                        : category !== 'all'
                          ? '该类型下没有找到文件。'
                          : '还没有可展示的文件。'}
                  </p>
                )}
                {sections.length > 0 && (
                  <div className="doc-search-results">
                    {renderSectionList(sections)}
                  </div>
                )}
                {canPaginate && sections.length > 0 && (hasAnyMore || loadingMore || loadMoreError || hasLoadedExtra) && (
                  <div className="doc-search-load-more">
                    {loadingMore && <span role="status" className="fm-note">正在加载更多…</span>}
                    {!loadingMore && loadMoreError && (
                      <>
                        <span role="alert" className="sm-error">{loadMoreError}</span>
                        <button type="button" className="ghost-action" onClick={loadMore}>重试</button>
                      </>
                    )}
                    {!loadingMore && !loadMoreError && hasAnyMore && (
                      <button type="button" className="ghost-action" onClick={loadMore}>加载更多</button>
                    )}
                    {!loadingMore && !loadMoreError && !hasAnyMore && hasLoadedExtra && (
                      <span className="fm-note">
                        {trimmed && mode === 'all' && offsetRef.current >= MAX_SEARCH_RESULTS && semanticOffsetRef.current >= MAX_SEARCH_RESULTS
                          ? '已显示前 500 条文本与 500 条语义结果'
                          : trimmed && ((mode !== 'semantic' && offsetRef.current >= MAX_SEARCH_RESULTS) || (mode === 'semantic' && semanticOffsetRef.current >= MAX_SEARCH_RESULTS))
                            ? '已显示前 500 条结果'
                            : '已显示全部结果'}
                      </span>
                    )}
                  </div>
                )}
                {hasSemanticStatus && (
                  <div className="doc-search-semantic-block">
                    {semanticResult?.status === 'warming' && (
                      <p role="status" className="doc-search-semantic-note is-warming">
                        语义模型预热中，稍后自动补充结果…
                      </p>
                    )}
                    {semanticResult?.status === 'empty' && (
                      <div className="doc-search-semantic-note">
                        <span>{vectorStartNotice || '尚未建立语义索引'}</span>
                        {!vectorStartNotice && (
                          <button
                            type="button"
                            className="ghost-action"
                            disabled={vectorStartBusy}
                            onClick={handleStartVector}
                          >
                            开始建立语义索引
                          </button>
                        )}
                        {vectorStartError && <p role="alert" className="sm-error">{vectorStartError}</p>}
                      </div>
                    )}
                    {semanticResult?.status === 'unavailable' && (
                      <p className="doc-search-semantic-note">
                        {semanticResult.reason || '当前环境未配置语义检索运行时'}
                      </p>
                    )}
                    {semanticResult?.status === 'error' && (
                      <p role="alert" className="doc-search-semantic-note is-error">
                        {semanticResult.reason || '语义检索暂时不可用。'}
                      </p>
                    )}
                    {!semanticResult && semanticError && (
                      <p role="alert" className="doc-search-semantic-note is-error">{semanticError}</p>
                    )}
                    {!semanticResult && !semanticError && semanticLoading && (
                      <p role="status" className="doc-search-semantic-note is-warming">正在补充语义结果…</p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <aside className="doc-search-preview" aria-label="文件预览">
            {activeItem && (
              <div className="doc-search-preview-head">
                <span className="doc-search-preview-path" title={displayPath(root, activeItem.path)}>
                  {displayPath(root, activeItem.path)}
                </span>
                <div className="doc-search-preview-actions">
                  <button
                    type="button"
                    className="doc-search-preview-btn"
                    onClick={event => pick(activeItem, event)}
                  >
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>新标签打开</span>
                  </button>
                  <button
                    type="button"
                    className="doc-search-preview-btn"
                    onClick={copyActivePath}
                    aria-label="复制路径"
                  >
                    {copiedPath === activeFullPath
                      ? <Check size={13} aria-hidden="true" />
                      : <Copy size={13} aria-hidden="true" />}
                    <span>{copiedPath === activeFullPath ? '已复制' : '复制路径'}</span>
                  </button>
                </div>
              </div>
            )}
            <div className="doc-search-preview-body" ref={previewBodyRef}>{renderPreviewBody()}</div>
          </aside>
        </div>

        <footer className="doc-search-footer">
          <span className="doc-search-footer-hint">点击 / Shift+点击 / Alt+点击 在新标签打开 · ↑↓ 切换 · Esc 关闭</span>
          <button type="button" className="ghost-action" onClick={onClose}>关闭</button>
        </footer>
      </div>
    </dialog>
  )
}

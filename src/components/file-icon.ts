import { Database, File, FileArchive, FileBraces, FileCode, FileCog, FileImage, FileKey, FileLock, FileMusic, FileSpreadsheet, FileTerminal, FileText, FileType, FileVideoCamera, Presentation, Table2, type LucideIcon } from 'lucide-react'

export type FileIconKind = { icon: LucideIcon; tone: string }

const kind = (icon: LucideIcon, tone: string): FileIconKind => ({ icon, tone })

// 颜色只取 tokens.css 里的语法色与状态色。
const DOC = kind(FileText, 'var(--code-type)')
const TEXT = kind(FileText, 'var(--mute)')
const CODE = kind(FileCode, 'var(--code-function)')
const MARKUP = kind(FileCode, 'var(--code-number)')
const STYLE = kind(FileCode, 'var(--code-keyword)')
const DATA = kind(FileBraces, 'var(--warn)')
const CONFIG = kind(FileCog, 'var(--code-meta)')
const SHELL = kind(FileTerminal, 'var(--code-string)')
const SHEET = kind(FileSpreadsheet, 'var(--ok)')
const SLIDES = kind(Presentation, 'var(--code-number)')
const PDF = kind(FileType, 'var(--bad)')
const IMAGE = kind(FileImage, 'var(--code-property)')
const AUDIO = kind(FileMusic, 'var(--code-keyword)')
const VIDEO = kind(FileVideoCamera, 'var(--code-keyword)')
const ARCHIVE = kind(FileArchive, 'var(--warn)')
const DB = kind(Database, 'var(--code-property)')
const KEY = kind(FileKey, 'var(--bad)')
const LOCK = kind(FileLock, 'var(--mute)')
const OTHER = kind(File, 'var(--mute)')
const BASE = kind(Table2, 'var(--code-keyword)')

const byExtension = new Map<string, FileIconKind>(([
  [DOC, 'md mdx markdown doc docx rtf odt pages'],
  [TEXT, 'txt log rst org tex'],
  [CODE, 'js jsx mjs cjs ts tsx mts cts py rb go rs java kt kts swift c h cc cpp cxx hpp cs m mm php lua r scala dart ex exs clj lisp el hs zig sql graphql proto vue svelte ipynb'],
  [MARKUP, 'html htm xml xhtml astro'],
  [STYLE, 'css scss sass less styl'],
  [DATA, 'json jsonc json5 jsonl ndjson'],
  [CONFIG, 'yaml yml toml ini cfg conf properties plist editorconfig gitignore gitattributes dockerignore npmrc nvmrc'],
  [SHELL, 'sh bash zsh fish ps1 bat cmd command'],
  [SHEET, 'csv tsv xls xlsx ods numbers'],
  [SLIDES, 'ppt pptx odp'],
  [PDF, 'pdf'],
  [IMAGE, 'png jpg jpeg gif webp avif bmp ico tif tiff heic svg'],
  [AUDIO, 'mp3 wav m4a aac flac ogg opus'],
  [VIDEO, 'mp4 mov m4v webm avi mkv'],
  [ARCHIVE, 'zip tar gz tgz bz2 xz 7z rar dmg jar whl'],
  [DB, 'db sqlite sqlite3 parquet'],
  [KEY, 'pem key crt cer p12 pfx pub'],
  [LOCK, 'lock lockb'],
  [BASE, 'dbase'],
] as const).flatMap(([value, extensions]) => extensions.split(' ').map(extension => [extension, value] as const)))

/** 按整名匹配，优先于扩展名。键为小写。 */
const byName = new Map<string, FileIconKind>([
  ['dockerfile', CONFIG], ['makefile', SHELL], ['procfile', CONFIG],
  ['package-lock.json', LOCK], ['pnpm-lock.yaml', LOCK],
  ['license', TEXT], ['readme', DOC],
])

export function fileIconFor(name: string): FileIconKind {
  const lower = name.toLowerCase()
  const exact = byName.get(lower)
  if (exact) return exact
  // .env、.env.local 等可能含密钥。
  if (lower === '.env' || lower.startsWith('.env.')) return KEY
  const dot = lower.lastIndexOf('.')
  return (dot >= 0 && byExtension.get(lower.slice(dot + 1))) || OTHER
}

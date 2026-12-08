import type { FileItem } from '../../domain/types'
import type { NativeCompletion } from '../chat-composer/types'

/*
 * 工作目录内按名称找文件。不用 `complete.path`：Hermes 网关只在带会话时应答它，且根目录取会话自己的
 * cwd，文件编辑器两样都没有，会一直得到空结果。这里改用目录树同一个列目录接口。
 */

export type ListDirectory = (path: string) => Promise<FileItem[]>

const SKIP = new Set(['node_modules', 'venv', 'dist', 'build', 'target', '__pycache__'])
const MAX_FOLDERS = 600
const MAX_RESULTS = 30
const CACHE_MS = 5000
const PARALLEL = 8

type Entry = { relative: string; name: string; folder: boolean }

/** 返回和 `complete.path` 一样的 `@file:` / `@folder:` 写法，调用方不必区分来源。 */
export function listingSearch(root: string, list: ListDirectory) {
  const base = root.replace(/\/+$/, '') || '/'
  const cache = new Map<string, { at: number; entries: Promise<Entry[]> }>()

  const read = (folder: string) => {
    const cached = cache.get(folder)
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.entries
    const entries = list(folder ? `${base}/${folder}` : base).then(files => files
      .map(file => ({ relative: folder ? `${folder}/${file.name}` : file.name, name: file.name, folder: file.kind === 'folder' })))
    cache.set(folder, { at: Date.now(), entries })
    entries.catch(() => cache.delete(folder))
    return entries
  }
  const visible = (entry: Entry) => !entry.name.startsWith('.') && !(entry.folder && SKIP.has(entry.name))

  /** 按层展开整个工作目录，到上限为止；读不了的子目录跳过。 */
  const walk = async () => {
    const found = (await read('')).filter(visible)
    const queue = found.filter(entry => entry.folder).map(entry => entry.relative)
    for (let visited = 0; queue.length && visited < MAX_FOLDERS;) {
      const batch = queue.splice(0, Math.min(PARALLEL, MAX_FOLDERS - visited))
      visited += batch.length
      for (const entries of await Promise.all(batch.map(folder => read(folder).catch(() => [])))) {
        for (const entry of entries.filter(visible)) {
          found.push(entry)
          if (entry.folder) queue.push(entry.relative)
        }
      }
    }
    return found
  }

  /** word：`@file:名称` 或 `@folder:名称`。空或带 `/` 时只看那一层，否则搜整个目录。 */
  return async (word: string): Promise<NativeCompletion[]> => {
    const match = /^@(file|folder):(.*)$/s.exec(word)
    if (!match) return []
    const [, kind, query] = match
    const slash = query.lastIndexOf('/')
    const directory = slash < 0 ? '' : query.slice(0, slash)
    const name = query.slice(slash + 1).toLowerCase()
    if (directory.split('/').includes('..')) return []
    const entries = name && slash < 0 ? await walk() : (await read(directory)).filter(visible)
    const rank = (entry: Entry) => entry.name.toLowerCase().startsWith(name) ? 0 : 1
    return entries
      .filter(entry => entry.folder === (kind === 'folder') && entry.name.toLowerCase().includes(name))
      .sort((a, b) => rank(a) - rank(b) || a.relative.length - b.relative.length || a.relative.localeCompare(b.relative))
      .slice(0, MAX_RESULTS)
      .map(entry => ({ text: `@${kind}:${entry.relative}${entry.folder ? '/' : ''}` }))
  }
}

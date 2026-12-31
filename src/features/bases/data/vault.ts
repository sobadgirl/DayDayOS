/*
 * 数据来自插件 `/api/plugins/daydayos/projects/{id}/scan`：目录内全部文件的元数据，不含查询。
 * 这里把它整理成解析库要的 BaseHost；筛选、公式、排序和分组都由库在浏览器里完成。
 */
import { readYaml, type BaseHost } from '@type32/obsidian-bases-parser'
import { parseRef, refName } from '../model/refs'
import { vaultPath } from './paths'

type Link = { link: string; display: string }
export type ScanFile = { path: string; size: number; ctime: number; mtime: number; id?: string; frontmatter?: string | null; tags?: string[]; links?: Link[]; embeds?: Link[] }
export type Scan = {
  root: string
  files: ScanFile[]
  folders?: string[]
  truncated: boolean
  unread: number
  signature?: string
  mode?: string
  scopedFolders?: string[]
  unchanged?: boolean
}

export type Vault = {
  /** 库根目录（绝对路径），文件路径都相对它。 */
  root: string
  paths: string[]
  /** 扫描得到的全部文件夹（相对库根，含空目录）。 */
  folders: string[]
  host: BaseHost
  /** 全部文件的原始元数据；编辑属性时取这里的 frontmatter。 */
  file: (path: string) => (ScanFile & { values: Record<string, unknown> }) | undefined
  /** 一个关联值（`[显示内容](路径 "id:编号")` 或 `[[名称]]`）指向库里哪个文件。 */
  resolveRef: (value: unknown, from: string) => string | null
  truncated: boolean
  /** 太大或非 UTF-8、没读到属性的笔记数。 */
  unread: number
  /** frontmatter 写错、属性被忽略的笔记。 */
  invalid: string[]
}

export async function scanVault(projectId: string, owner: string, path: string, signal?: AbortSignal, knownSignature?: string): Promise<Scan> {
  const body: { owner: string; path: string; knownSignature?: string } = { owner, path }
  if (knownSignature) body.knownSignature = knownSignature
  const response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/scan`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
  const data = await response.json().catch(() => null) as (Scan & { detail?: unknown }) | null
  if (response.ok && data && (Array.isArray(data.files) || data.unchanged === true)) return data
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  // 插件没装、没启用或是旧版本时，Hermes 回英文的 404 / 405。
  if (response.status === 405 || /^(Not Found|Plugin not found|No such API endpoint.*)$/i.test(detail) || response.status === 404 && !detail) {
    throw new Error('这台 Hermes 的 daydayos 插件没有查询接口。请更新并启用插件后重启 Hermes。')
  }
  throw new Error(detail || `读取笔记清单失败（HTTP ${response.status}）。`)
}

const parts = (path: string) => path.split('/')
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** `from` 目录里的相对写法归一化成库内路径；越出库根返回 null。 */
function join(from: string, link: string) {
  const out = from ? parts(from) : []
  for (const part of parts(link)) {
    if (part === '..') { if (!out.pop()) return null } else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

function frontmatterLinks(value: unknown, found: Link[]) {
  if (typeof value === 'string') {
    const match = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(value.trim())
    if (match) found.push({ link: match[1], display: match[2] ?? match[1] })
  } else if (value && typeof value === 'object') Object.values(value).forEach(item => frontmatterLinks(item, found))
}

export function buildVault(scan: Scan): Vault {
  const invalid: string[] = []
  const records = new Map<string, ScanFile & { values: Record<string, unknown> }>()
  const files = new Map(scan.files.map(file => {
    let frontmatter: Record<string, unknown> | null = null
    if (file.frontmatter) {
      try {
        const value = readYaml(file.frontmatter)
        if (value && typeof value === 'object' && !Array.isArray(value)) frontmatter = value as Record<string, unknown>
      } catch { invalid.push(file.path) }
    }
    records.set(file.path, { ...file, values: frontmatter ?? {} })
    const embeds = file.embeds ?? []
    return [file.path, { path: file.path, size: file.size, ctime: file.ctime, mtime: file.mtime, frontmatter, tags: file.tags ?? [], links: [...file.links ?? [], ...embeds], embeds }]
  }))

  // 按文件名找链接目标，重名时路径短的优先。
  const byName = new Map<string, string[]>()
  for (const path of [...files.keys()].sort((a, b) => parts(a).length - parts(b).length || a.localeCompare(b))) {
    const name = parts(path).at(-1)!.toLowerCase()
    byName.set(name, [...byName.get(name) ?? [], path])
  }
  const resolve = (link: string, from: string) => {
    const target = link.split('#')[0].trim().replace(/^\//, '')
    if (!target) return from
    for (const candidate of [target, `${target}.md`]) {
      const relative = join(folderOf(from), candidate)
      if (/^\.\.?\//.test(candidate)) { if (relative && files.has(relative)) return relative; continue }
      if (files.has(candidate)) return candidate
      // 同名伴生目录（如 `文档.md` 旁的 `文档/视频.mp4`）优先于全库按名匹配，避免多个记录同名附件串台。
      const bundle = /\.md$/i.test(from) ? `${from.slice(0, -3)}/${candidate}` : ''
      if (bundle && files.has(bundle)) return bundle
      if (relative && files.has(relative)) return relative
      const suffix = `/${candidate.toLowerCase()}`
      const named = (byName.get(parts(candidate).at(-1)!.toLowerCase()) ?? []).filter(path => `/${path.toLowerCase()}`.endsWith(suffix))
      const found = named.find(path => folderOf(path) === folderOf(from)) ?? named[0]
      if (found) return found
    }
    return null
  }

  const byId = new Map<string, string[]>()
  for (const [path, record] of records) {
    const id = typeof record.values._id === 'string' && record.values._id ? record.values._id : record.id
    if (typeof id === 'string' && id) byId.set(id, [...byId.get(id) ?? [], path])
  }
  const resolveRef = (value: unknown, from: string) => {
    const ref = parseRef(value)
    if (!ref) return null
    if (ref.kind === 'wiki') return resolve(ref.path, from)
    const written = ref.path.startsWith('/') ? null : join(folderOf(from), ref.path)
    const exists = written && files.has(written) ? written : null
    if (!ref.id) return exists
    const heldRecord = exists ? records.get(exists)! : undefined
    const held = heldRecord && (typeof heldRecord.values._id === 'string' && heldRecord.values._id ? heldRecord.values._id : heldRecord.id)
    if (held === ref.id) return exists
    const named = byId.get(ref.id) ?? []
    if (named.length === 1) return named[0]
    // 目标的编号还没读到（刚补上，或文件太大没读属性）时按路径认。
    return exists && !held && !named.length ? exists : null
  }

  // 查询引擎只认 `[[ ]]`：把链接写法换给它看；`file(path).values` 仍是磁盘上的原样。
  const plain = (text: string) => text.replace(/[[\]|#]+/g, ' ')
  const forQuery = (value: unknown, from: string): unknown => {
    const ref = parseRef(value)
    if (ref?.kind !== 'markdown') return value
    const target = resolveRef(value, from)
    if (!target && !ref.id) return value
    const to = target ? target.replace(/\.md$/i, '') : `断开:${plain(ref.path)}`
    return /[[\]|#]/.test(to) ? value : `[[${to}|${plain(refName(ref, target))}]]`
  }
  for (const file of files.values()) {
    if (!file.frontmatter) continue
    const frontmatter = Object.fromEntries(Object.entries(file.frontmatter).map(([key, value]) =>
      [key, Array.isArray(value) ? value.map(item => forQuery(item, file.path)) : forQuery(value, file.path)]))
    const links: Link[] = []
    frontmatterLinks(frontmatter, links)
    file.frontmatter = frontmatter
    file.links = [...links, ...file.links]
  }

  let incoming: Map<string, Set<string>> | undefined
  const backlinks = (path: string) => {
    if (!incoming) {
      incoming = new Map()
      for (const file of files.values()) for (const { link } of file.links) {
        const target = resolve(link, file.path)
        if (target) incoming.set(target, (incoming.get(target) ?? new Set()).add(file.path))
      }
    }
    return [...incoming.get(path) ?? []]
  }

  const folders = new Set<string>(scan.folders ?? [])
  for (const path of files.keys()) {
    const segs = path.split('/').slice(0, -1)
    for (let index = 1; index <= segs.length; index++) folders.add(segs.slice(0, index).join('/'))
  }
  return { root: vaultPath(scan.root).replace(/\/+$/, ''), paths: [...files.keys()], folders: [...folders].sort((a, b) => a.localeCompare(b, 'zh')), host: { file: path => files.get(path) ?? null, resolve, backlinks }, file: path => records.get(path), resolveRef, truncated: scan.truncated, unread: scan.unread, invalid }
}

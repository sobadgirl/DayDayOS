/*
 * 数据来自插件 `/api/plugins/daydayos/projects/{id}/scan`：目录内全部文件的元数据，不含查询。
 * 这里把它整理成解析库要的 BaseHost；筛选、公式、排序和分组都由库在浏览器里完成。
 */
import { readYaml, type BaseHost } from '@type32/obsidian-bases-parser'

type Link = { link: string; display: string }
export type ScanFile = { path: string; size: number; ctime: number; mtime: number; frontmatter?: string | null; tags?: string[]; links?: Link[]; embeds?: Link[] }
export type Scan = { root: string; files: ScanFile[]; truncated: boolean; unread: number }

export type Vault = {
  /** 库根目录（绝对路径），文件路径都相对它。 */
  root: string
  paths: string[]
  host: BaseHost
  /** 全部文件的原始元数据；编辑属性时取这里的 frontmatter。 */
  file: (path: string) => (ScanFile & { values: Record<string, unknown> }) | undefined
  truncated: boolean
  /** 太大或非 UTF-8、没读到属性的笔记数。 */
  unread: number
  /** frontmatter 写错、属性被忽略的笔记。 */
  invalid: string[]
}

export async function scanVault(projectId: string, owner: string, path: string, signal?: AbortSignal): Promise<Scan> {
  const response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/scan`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owner, path }), signal,
  })
  const data = await response.json().catch(() => null) as (Scan & { detail?: unknown }) | null
  if (response.ok && data?.files) return data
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
    const links: Link[] = []
    frontmatterLinks(frontmatter, links)
    const embeds = file.embeds ?? []
    return [file.path, { path: file.path, size: file.size, ctime: file.ctime, mtime: file.mtime, frontmatter, tags: file.tags ?? [], links: [...links, ...file.links ?? [], ...embeds], embeds }]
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
      if (relative && files.has(relative)) return relative
      const suffix = `/${candidate.toLowerCase()}`
      const named = (byName.get(parts(candidate).at(-1)!.toLowerCase()) ?? []).filter(path => `/${path.toLowerCase()}`.endsWith(suffix))
      const found = named.find(path => folderOf(path) === folderOf(from)) ?? named[0]
      if (found) return found
    }
    return null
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

  return { root: scan.root.replace(/\/+$/, ''), paths: [...files.keys()], host: { file: path => files.get(path) ?? null, resolve, backlinks }, file: path => records.get(path), truncated: scan.truncated, unread: scan.unread, invalid }
}

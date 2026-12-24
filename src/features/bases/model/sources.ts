/*
 * 数据源（`schema.sources`）解析：
 * - `schema.sources` 是有序列表，支持：具体文件夹路径、glob 通配符（`*` 单层 / `**` 多层）、
 *   显式正则（`re:...`）以及 `.dbase` 活引用（Markdown 链接含 `_id`，或相对路径）。
 * - 展开后得到去重保序的文件夹列表（第 0 项为默认新建数据源）；每个文件夹只取直接文件，不递归子目录。
 * - 引用 `.dbase` 时递归展开其 `sources` 并带上其库级 `filters`（做环检测与深度限制，单源失败不阻塞其余源）。
 */
import { runQuery, type Base, type FilterNode } from '@type32/obsidian-bases-parser'
import type { Vault } from '../data/vault'
import { parseRef } from './refs'
import { DBASE_FOLDER_FILTER, readSources } from './schema'

export const MAX_SOURCE_DEPTH = 8

export type ResolvedSourceEntry = {
  /** 具体文件夹路径（相对项目根，`""` 表示项目根目录）。 */
  folder: string
  /** 该条目对应的外层来源展示名。 */
  origin: string
  /** 展开自某个 `.dbase` 时，用于求值 `this.file.*` 的源库路径（相对项目根）。 */
  thisPath?: string
  /** 沿引用链继承的库级 `filters`（展开叶子源前已去掉默认文件夹条件）。 */
  filters: FilterNode[]
}

export type SourceWarning = {
  entry: string
  reason: 'missing' | 'cycle' | 'depth' | 'invalid-regex' | 'parse-error' | 'no-match' | 'filter-error'
  message: string
}

export type ResolvedSources = {
  configured: boolean
  raw: string[]
  entries: ResolvedSourceEntry[]
  /** 去重保序的具体文件夹列表（第 0 项 = 默认新建数据源）。 */
  folders: string[]
  warnings: SourceWarning[]
}

export type SourceMatch = {
  folder: string
  origin: string
  origins: string[]
}

export type MatchedSources = {
  paths: string[]
  byPath: Map<string, SourceMatch>
  warnings: SourceWarning[]
}

export type DbLookup = (relPath: string) => { base?: Base; error?: string } | undefined

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const stemOf = (path: string) => path.split('/').at(-1)!.replace(/\.dbase$/i, '')
const cleanFolder = (value: string) => value.trim().replace(/^\/+|\/+$/g, '')

export const defaultFolderForDb = (relDbPath: string) => {
  const dir = folderOf(relDbPath)
  const stem = stemOf(relDbPath)
  return dir ? `${dir}/${stem}` : stem
}

/** 路径归一化：把 `from` 目录下的相对路径整理成相对库根路径；越出库根返回 null。 */
function joinRelative(fromDir: string, link: string): string | null {
  const out = fromDir ? fromDir.split('/') : []
  for (const part of link.split('/')) {
    if (part === '..') { if (!out.pop()) return null }
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

export const isDbaseSource = (raw: string): boolean => {
  if (raw.startsWith('re:')) return false
  const ref = parseRef(raw)
  if (ref) return ref.path.toLowerCase().endsWith('.dbase')
  return raw.trim().toLowerCase().endsWith('.dbase') && !/[*?]/.test(raw)
}

export const isRegexSource = (raw: string): boolean => raw.startsWith('re:')
export const isGlobSource = (raw: string): boolean => !isRegexSource(raw) && !isDbaseSource(raw) && /[*?]/.test(raw)

/** 把一条 `.dbase` 引用解析成相对库根的路径；找不到返回 null。 */
export function resolveDbaseRef(raw: string, fromDbPath: string, vault: Vault): string | null {
  const trimmed = raw.trim()
  const ref = parseRef(trimmed)
  if (ref) {
    if (!ref.path.toLowerCase().endsWith('.dbase')) return null
    const resolved = vault.resolveRef(trimmed, fromDbPath)
    if (resolved && resolved.toLowerCase().endsWith('.dbase')) return resolved
    const normalized = ref.path.replace(/^\/+/, '')
    if (!/^\.\.?\//.test(ref.path) && vault.file(normalized)) return normalized
    return null
  }
  if (!trimmed.toLowerCase().endsWith('.dbase')) return null
  const normalized = trimmed.replace(/^\/+/, '')
  if (!/^\.\.?\//.test(trimmed) && vault.file(normalized)) return normalized
  const relative = joinRelative(folderOf(fromDbPath), trimmed)
  return relative && vault.file(relative) ? relative : null
}

/** 展示用的来源名称。 */
export function sourceLabel(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed === '/') return '/（项目根目录）'
  const ref = parseRef(trimmed)
  if (ref) return ref.label || stemOf(ref.path)
  if (trimmed.toLowerCase().endsWith('.dbase')) return stemOf(trimmed)
  return trimmed
}

/** 把 glob（`*` 单层，`**` 多层，`?` 单字符）编译为锚定正则。 */
export function compileGlob(pattern: string): RegExp {
  const cleaned = cleanFolder(pattern)
  if (!cleaned) return /^$/
  let source = ''
  for (let index = 0; index < cleaned.length; index++) {
    const char = cleaned[index]
    if (cleaned.startsWith('/**/', index)) {
      source += '(?:/|/.+/)'
      index += 3
    } else if (cleaned.startsWith('/**', index) && index + 3 === cleaned.length) {
      source += '(?:/.*)?'
      index += 2
    } else if (cleaned.startsWith('**/', index) && index === 0) {
      source += '(?:.*/)?'
      index += 2
    } else if (cleaned.startsWith('**', index)) {
      source += '.*'
      index += 1
    } else if (char === '*') {
      source += '[^/]*'
    } else if (char === '?') {
      source += '[^/]'
    } else if (/[.+^${}()|[\]\\]/.test(char)) {
      source += `\\${char}`
    } else {
      source += char
    }
  }
  return new RegExp(`^${source}$`)
}

/** 清理掉默认同名文件夹条件；若无显式 `sources` 且顶层 `and` 含字面 `file.folder == "..."`，同时提取出该目录。 */
function extractInheritedFilters(filters: unknown, extractFolder: boolean): { filter?: FilterNode; folders?: string[] } {
  const foundFolders: string[] = []
  const literalFolder = (expression: string) => {
    const match = /^file\.folder\s*==\s*"([^"]*)"$/.exec(expression.trim())
    return match ? cleanFolder(match[1]) : undefined
  }
  const clean = (node: unknown, topAnd: boolean): unknown => {
    if (typeof node === 'string') {
      const trimmed = node.trim()
      if (trimmed === DBASE_FOLDER_FILTER || trimmed === 'file.folder == this.file.folder') return undefined
      if (extractFolder && topAnd) {
        const folder = literalFolder(trimmed)
        if (folder !== undefined) {
          foundFolders.push(folder)
          return undefined
        }
      }
      return node
    }
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(node)) {
      if (!Array.isArray(value)) { out[key] = value; continue }
      const next = value.map(item => clean(item, topAnd && key === 'and')).filter(item => item !== undefined)
      if (next.length) out[key] = next
    }
    return Object.keys(out).length ? out : undefined
  }
  const cleaned = clean(filters, true) as FilterNode | undefined
  return {
    ...cleaned ? { filter: cleaned } : {},
    ...foundFolders.length ? { folders: [...new Set(foundFolders)] } : {},
  }
}

/** 收集当前 `.dbase` 沿引用链可到达、需要读取的 `.dbase` 相对路径列表。 */
export function collectReferencedDbases(base: Base, basePath: string, vault: Vault, readDb: DbLookup): string[] {
  const needed = new Set<string>()
  const queue: { base: Base; path: string; depth: number; visited: Set<string> }[] = [{ base, path: basePath, depth: 0, visited: new Set([basePath]) }]
  while (queue.length) {
    const current = queue.shift()!
    if (current.depth >= MAX_SOURCE_DEPTH) continue
    const rawSources = readSources(current.base)
    if (!rawSources) continue
    for (const raw of rawSources) {
      if (!isDbaseSource(raw)) continue
      const target = resolveDbaseRef(raw, current.path, vault)
      if (!target || current.visited.has(target)) continue
      needed.add(target)
      const loaded = readDb(target)
      if (loaded?.base) {
        const nextVisited = new Set(current.visited)
        nextVisited.add(target)
        queue.push({ base: loaded.base, path: target, depth: current.depth + 1, visited: nextVisited })
      }
    }
  }
  return [...needed].sort((a, b) => a.localeCompare(b))
}

/** 获取候选文件夹清单（含空目录）。 */
export function allVaultFolders(vault: Vault): string[] {
  const folders = new Set<string>(vault.folders)
  for (const path of vault.paths) {
    const dir = folderOf(path)
    if (!dir) continue
    const parts = dir.split('/')
    for (let index = 1; index <= parts.length; index++) folders.add(parts.slice(0, index).join('/'))
  }
  return [...folders].sort((a, b) => a.localeCompare(b, 'zh'))
}

/** 递归展开 `schema.sources` 为扁平叶子来源条目与去重保序文件夹列表。 */
export function resolveSources(base: Base, basePath: string, vault: Vault, readDb: DbLookup = () => undefined): ResolvedSources {
  const rawSources = readSources(base)
  if (!rawSources) return { configured: false, raw: [], entries: [], folders: [], warnings: [] }
  const candidateFolders = allVaultFolders(vault)
  const entries: ResolvedSourceEntry[] = []
  const warnings: SourceWarning[] = []

  const expandItem = (raw: string, fromDbPath: string, depth: number, visiting: Set<string>, inheritedFilters: FilterNode[], originOverride?: string) => {
    const origin = originOverride ?? sourceLabel(raw)
    if (isDbaseSource(raw)) {
      const target = resolveDbaseRef(raw, fromDbPath, vault)
      if (!target) {
        warnings.push({ entry: raw, reason: 'missing', message: `找不到引用的数据库：${sourceLabel(raw)}` })
        return
      }
      if (visiting.has(target)) {
        warnings.push({ entry: raw, reason: 'cycle', message: `检测到循环引用：${sourceLabel(raw)}` })
        return
      }
      if (depth >= MAX_SOURCE_DEPTH) {
        warnings.push({ entry: raw, reason: 'depth', message: `引用层级过深（超过 ${MAX_SOURCE_DEPTH} 层）：${sourceLabel(raw)}` })
        return
      }
      const loaded = readDb(target)
      if (!loaded) return // 尚在加载中
      if (loaded.error || !loaded.base) {
        warnings.push({ entry: raw, reason: 'parse-error', message: `无法解析数据库 ${sourceLabel(raw)}：${loaded.error ?? '格式无效'}` })
        return
      }
      const childSources = readSources(loaded.base)
      const { filter: childFilter, folders: explicitFolders } = extractInheritedFilters(loaded.base.filters, !childSources)
      const nextFilters = childFilter ? [...inheritedFilters, childFilter] : inheritedFilters
      const nextOrigin = originOverride ?? sourceLabel(raw)
      const nextVisiting = new Set(visiting)
      nextVisiting.add(target)
      if (childSources) {
        for (const item of childSources) expandItem(item, target, depth + 1, nextVisiting, nextFilters, nextOrigin)
      } else {
        const targetFolders = explicitFolders?.length ? explicitFolders : [defaultFolderForDb(target)]
        for (const folder of targetFolders) entries.push({ folder, origin: nextOrigin, thisPath: target, filters: nextFilters })
      }
      return
    }
    if (isRegexSource(raw)) {
      let matcher: RegExp
      try { matcher = new RegExp(raw.slice(3)) } catch (cause) {
        warnings.push({ entry: raw, reason: 'invalid-regex', message: `正则无效（${raw}）：${cause instanceof Error ? cause.message : String(cause)}` })
        return
      }
      const matched = candidateFolders.filter(folder => matcher.test(folder))
      if (!matched.length) {
        warnings.push({ entry: raw, reason: 'no-match', message: `正则未匹配到任何文件夹：${raw}` })
        return
      }
      for (const folder of matched) entries.push({ folder, origin, thisPath: fromDbPath, filters: inheritedFilters })
      return
    }
    if (isGlobSource(raw)) {
      const matcher = compileGlob(raw)
      const matched = candidateFolders.filter(folder => matcher.test(folder))
      if (!matched.length) {
        warnings.push({ entry: raw, reason: 'no-match', message: `通配符未匹配到任何文件夹：${raw}` })
        return
      }
      for (const folder of matched) entries.push({ folder, origin, thisPath: fromDbPath, filters: inheritedFilters })
      return
    }
    entries.push({ folder: cleanFolder(raw), origin, thisPath: fromDbPath, filters: inheritedFilters })
  }

  const rootVisiting = new Set([basePath])
  for (const raw of rawSources) expandItem(raw, basePath, 0, rootVisiting, [])

  const folders: string[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (!seen.has(entry.folder)) { seen.add(entry.folder); folders.push(entry.folder) }
  }
  return { configured: true, raw: rawSources, entries, folders, warnings }
}

/**
 * 按展平后的 `entries` 逐条筛出命中的直接文件（`folderOf(p) === entry.folder`），
 * 并保留每个文件的来源归属（`origin` / `origins` / `folder`）。
 */
export function matchSourcePaths(
  resolved: ResolvedSources,
  vault: Vault,
  now: Date,
  fallbackThisPath: string,
  expand: (filters: FilterNode, now: Date) => FilterNode,
): MatchedSources {
  const byFolder = new Map<string, string[]>()
  for (const path of vault.paths) {
    const dir = folderOf(path)
    const list = byFolder.get(dir)
    if (list) list.push(path); else byFolder.set(dir, [path])
  }
  const byPath = new Map<string, SourceMatch>()
  const warnings: SourceWarning[] = []
  for (const entry of resolved.entries) {
    const candidates = byFolder.get(entry.folder)
    if (!candidates?.length) continue
    let matched = candidates
    if (entry.filters.length) {
      try {
        const filters = expand(entry.filters.length === 1 ? entry.filters[0] : { and: entry.filters }, now)
        const synthetic = { filters, views: [{ type: 'table', name: '__src' }] } as Base
        matched = runQuery(synthetic, '__src', {
          host: vault.host,
          paths: candidates,
          now: now.getTime(),
          thisPath: entry.thisPath ?? fallbackThisPath,
        }).rows.map(row => row.path)
      } catch (cause) {
        warnings.push({ entry: entry.origin, reason: 'filter-error', message: `来源「${entry.origin}」的筛选出错：${cause instanceof Error ? cause.message : String(cause)}` })
        continue
      }
    }
    for (const path of matched) {
      const existing = byPath.get(path)
      if (!existing) byPath.set(path, { folder: entry.folder, origin: entry.origin, origins: [entry.origin] })
      else if (!existing.origins.includes(entry.origin)) existing.origins.push(entry.origin)
    }
  }
  return { paths: [...byPath.keys()], byPath, warnings }
}

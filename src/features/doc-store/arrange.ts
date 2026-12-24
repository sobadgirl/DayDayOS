/*
 * 文件树的整理：把 Hermes 返回的目录列表按“文件夹顺序”排好，并把文档的同名文件夹并入文档本身。
 * 只改显示，不改磁盘；Hermes 的列表仍是目录内容的真源，插件只提供顺序和配对信息。
 */
import type { FileItem } from '../../domain/types'
import type { ChildItem, FolderSortMode } from './service'

export type FolderInfo = { children: ChildItem[]; order: string[]; mix?: boolean; sort?: FolderSortMode }
/** `subFolder` 有值：这一行是带子文档的文档，展开显示它的同名文件夹。 */
export type TreeRow = FileItem & { subFolder?: string }

export const FOLDER_SORT_OPTIONS: ReadonlyArray<{ value: FolderSortMode; label: string }> = [
  { value: 'name_asc', label: '名称（A → Z）' },
  { value: 'name_desc', label: '名称（Z → A）' },
  { value: 'mtime_desc', label: '修改时间（最新优先）' },
  { value: 'mtime_asc', label: '修改时间（最早优先）' },
  { value: 'type', label: '文件类型' },
  { value: 'custom', label: '自定义' },
]

const stem = (name: string) => name.replace(/\.[^.]*$/, '')
const extOf = (row: TreeRow) => {
  if (row.kind === 'folder') return ''
  const dot = row.name.lastIndexOf('.')
  return dot > 0 ? row.name.slice(dot + 1).toLowerCase() : ''
}
const NAME_COLLATOR = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const compareName = (a: string, b: string) => NAME_COLLATOR.compare(a, b) || a.localeCompare(b)
/** 插件自己维护的系统目录、配置与索引文件（与 plugin/dashboard/doc_store/rules.py 保持一致）。 */
const SYSTEM_DIRS = new Set(['.trash', '.daydayos'])
const DBASE_CONFIG_DIR = /^\..+_dbase_config$/
const SYSTEM_FILES = new Set(['.config.yaml', '_config.yaml', '.files.jsonl', '.files.index.jsonl', '.trash.jsonl', '.trash.index.jsonl', '.index.jsonl'])
const HIDDEN = new Set(['.config.yaml', '_config.yaml'])
/** 数据库视图的手动顺序文件，同样不显示。 */
const ORDER = /^[0-9A-Za-z][0-9A-Za-z_-]*_order\.jsonl$/
/** 目录册与回收站索引缓存。顶层有“显示隐藏项”开关可以看到它们；展开的子文件夹没有这个开关，所以那里不显示。 */
const CACHE = new Set(['.files.jsonl', '.files.index.jsonl', '.trash.index.jsonl'])

export type ArrangeVisibility = { showHidden?: boolean; showSystem?: boolean; keepPath?: string | null }

/** 是否为应用自身维护的系统配置、索引或回收站条目。 */
export const isSystemItem = (file: Pick<FileItem, 'name' | 'kind'>): boolean =>
  file.kind === 'folder'
    ? SYSTEM_DIRS.has(file.name) || DBASE_CONFIG_DIR.test(file.name)
    : SYSTEM_FILES.has(file.name) || ORDER.test(file.name)

/** 是否为普通隐藏项（以 `.` 开头且不属于系统配置条目）。 */
export const isHiddenItem = (file: Pick<FileItem, 'name' | 'kind'>): boolean =>
  file.name.startsWith('.') && !isSystemItem(file)

const isVisibleByFlags = (file: FileItem, options: ArrangeVisibility): boolean => {
  if (options.keepPath && file.path === options.keepPath) return true
  if (isSystemItem(file)) return Boolean(options.showSystem)
  if (isHiddenItem(file)) return Boolean(options.showHidden)
  return true
}

/** 一行在顺序清单里的名字：有编号的文档用编号，其他用文件名。 */
export const orderKey = (name: string, info?: FolderInfo) => info?.children.find(child => child.名 === name)?._id ?? name

/** 没有信息（非项目、接口不可用）时原样返回，树的显示不受影响。`nested`：这是展开的子文件夹，不是顶层；`nestDocFolders`：是否把同名文件夹折叠进文档行。 */
export function arrangeRows(files: FileItem[], info?: FolderInfo, nested = false, nestDocFolders = true, options?: ArrangeVisibility): TreeRow[] {
  if (!info) return options ? files.filter(file => isVisibleByFlags(file, options)) : files
  const withChildren = nestDocFolders
    ? new Map(info.children.filter(child => child.类型 === '文档' && child.子文档).map(child => [stem(child.名), child]))
    : new Map<string, ChildItem>()
  // 只放数据库手动排序的同名文件夹整个不显示。
  const orderOnly = new Set(info.children.filter(child => child.仅排序).map(child => stem(child.名)))
  const rows: TreeRow[] = []
  for (const file of files) {
    if (file.kind === 'folder' && orderOnly.has(file.name)) continue
    if (options) {
      if (!isVisibleByFlags(file, options)) continue
    } else if (file.kind === 'file' && (HIDDEN.has(file.name) || ORDER.test(file.name) || (nested && CACHE.has(file.name)))) {
      continue
    }
    // 同名文件夹并入文档；只有插件确认两者成对时才折叠（普通的同名文件夹照常显示）。
    if (file.kind === 'folder' && withChildren.has(file.name)) continue
    const doc = file.kind === 'file' ? withChildren.get(stem(file.name)) : undefined
    const folderPath = doc && file.path && doc.名 === file.name ? `${file.path.slice(0, file.path.lastIndexOf('/') + 1)}${stem(file.name)}` : undefined
    rows.push(folderPath ? { ...file, subFolder: folderPath } : file)
  }
  // 兼容未提供 mix/sort 的旧数据：无 order 时保持 Hermes 列表原顺序，有 order 时按清单混排。
  const metaByName = new Map(info.children.map(child => [child.名, child]))
  const rank = new Map(info.order.map((key, position) => [key, position]))
  const rankOf = (row: TreeRow) => {
    const id = metaByName.get(row.name)?._id
    return (id !== undefined ? rank.get(id) : undefined) ?? rank.get(row.name) ?? Number.MAX_SAFE_INTEGER
  }
  if (info.sort === undefined && info.mix === undefined) {
    if (!info.order.length) return rows
    return rows.map((row, index) => ({ row, index, pos: rankOf(row) }))
      .sort((a, b) => a.pos - b.pos || a.index - b.index)
      .map(item => item.row)
  }

  const mix = Boolean(info.mix)
  const sort: FolderSortMode = info.sort ?? (info.order.length ? 'custom' : 'name_asc')
  const mtimeOf = (row: TreeRow) => metaByName.get(row.name)?.修改

  const compare = (a: TreeRow, b: TreeRow): number => {
    if (!mix && a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
    switch (sort) {
      case 'custom': {
        const diff = rankOf(a) - rankOf(b)
        return diff || compareName(a.name, b.name)
      }
      case 'name_desc':
        return compareName(b.name, a.name)
      case 'mtime_desc':
      case 'mtime_asc': {
        const ta = mtimeOf(a), tb = mtimeOf(b)
        if (ta === undefined && tb === undefined) return compareName(a.name, b.name)
        if (ta === undefined) return 1
        if (tb === undefined) return -1
        const diff = sort === 'mtime_desc' ? tb - ta : ta - tb
        return diff || compareName(a.name, b.name)
      }
      case 'type': {
        const diff = compareName(extOf(a), extOf(b))
        return diff || compareName(a.name, b.name)
      }
      case 'name_asc':
      default:
        return compareName(a.name, b.name)
    }
  }
  return [...rows].sort(compare)
}

/** 调整顺序后是否把文件夹和文件排到了一起（需要自动开启混排）。 */
export function orderCrossesKinds(rows: TreeRow[], keys: string[], info?: FolderInfo): boolean {
  const kindByKey = new Map(rows.map(row => [orderKey(row.name, info), row.kind]))
  let seenFile = false
  for (const key of keys) {
    const kind = kindByKey.get(key)
    if (kind === 'file') seenFile = true
    else if (kind === 'folder' && seenFile) return true
  }
  return false
}

/** 把 `name` 在显示顺序里挪到 `before` 之前（`before` 为空表示移到末尾），返回要保存的完整顺序。 */
export function reorderedKeys(rows: TreeRow[], info: FolderInfo | undefined, name: string, before?: string): string[] | null {
  const names = rows.map(row => row.name)
  const from = names.indexOf(name)
  if (from < 0 || before === name) return null
  names.splice(from, 1)
  const to = before === undefined ? names.length : names.indexOf(before)
  if (to < 0) return null
  names.splice(to, 0, name)
  return names.map(item => orderKey(item, info))
}

/** 上移或下移一格；已在边上返回 null。 */
export function steppedKeys(rows: TreeRow[], info: FolderInfo | undefined, name: string, step: -1 | 1): string[] | null {
  const index = rows.findIndex(row => row.name === name)
  const next = index + step
  if (index < 0 || next < 0 || next >= rows.length) return null
  return reorderedKeys(rows, info, name, step < 0 ? rows[next].name : rows[next + 1]?.name)
}

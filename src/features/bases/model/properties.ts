/*
 * 属性：名称、类型、能否编辑。字段、类型和选项以 `.base` 里定义的 schema 为准；
 * 没有 schema 的文件只认视图里引用到的属性，类型按值推断，直到用户导入或新建字段。
 */
import type { Base, PropertyKind, RowScope } from '@type32/obsidian-bases-parser'
import type { Vault } from '../data/vault'
import { isComputed, isMultiple, readSchema, type DateFormat, type Field, type FieldType, type NumberFormat, type Option } from './schema'

export type Value = ReturnType<RowScope['property']>

const FILE_LABELS: Record<string, string> = {
  name: '名称', basename: '名称', path: '路径', folder: '文件夹', ext: '扩展名', size: '大小', ctime: '创建时间', mtime: '修改时间',
  tags: '标签', links: '链接', backlinks: '反向链接', embeds: '嵌入',
}
export const FILE_PROPERTIES = ['file.name', 'file.folder', 'file.tags', 'file.links', 'file.size', 'file.ctime', 'file.mtime', 'file.ext']

export const bare = (property: string) => property.replace(/^note\./, '')
export const sameProperty = (a: string, b: string) => bare(a) === bare(b)
export const isName = (property: string) => property === 'file.name' || property === 'file.basename'
/** 只有笔记属性能直接改；文件属性和公式是算出来的。 */
export const isNoteProperty = (property: string) => !/^(file|formula|this)\./.test(property)

/** 按两种写法（带不带 `note.`）取配置。 */
export const lookup = <T>(record: Record<string, T> | undefined, property: string): T | undefined =>
  record?.[property] ?? record?.[bare(property)] ?? record?.[`note.${bare(property)}`]

export function labelOf(base: Base, property: string) {
  const config = lookup(base.properties, property)
  if (typeof config?.displayName === 'string') return config.displayName
  if (property.startsWith('file.')) return FILE_LABELS[property.slice(5)] ?? property.slice(5)
  return bare(property).replace(/^formula\./, '')
}

export function inferType(value: unknown): FieldType | undefined {
  if (value === null || value === undefined || value === '') return undefined
  if (typeof value === 'boolean') return 'checkbox'
  if (typeof value === 'number') return 'number'
  if (Array.isArray(value)) return 'multi_select'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return 'date'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return 'datetime'
  if (typeof value === 'string' && /^https?:\/\//.test(value)) return 'url'
  return 'text'
}

export type Catalog = {
  /** 是否已经定义了字段。 */
  defined: boolean
  /** 可用的笔记属性名，按定义顺序。 */
  keys: string[]
  field: (property: string) => Field | undefined
  kind: (property: string) => FieldType
  /** 值实际是什么类型：公式按算出的结果推断，创建/编辑时间是日期时间；其他同 `kind`。 */
  resultKind: (property: string) => FieldType
  options: (property: string) => Option[]
}

/** 视图、分组、排序等处引用到的笔记属性。 */
function referenced(base: Base) {
  const ids = Object.keys(base.properties ?? {})
  for (const view of base.views ?? []) {
    ids.push(...view.order ?? [], ...(Array.isArray(view.sort) ? view.sort.map(item => item.property) : []))
    for (const id of [view.groupBy?.property, view.start, view.end, view.colorBy, view.image, view.parent, view.depends, view.subGroupBy, view.x, view.y]) if (typeof id === 'string') ids.push(id)
  }
  return [...new Set(ids.filter(isNoteProperty).map(bare))]
}

export function buildCatalog(base: Base, vault: Vault, people: string[] = []): Catalog {
  const schema = readSchema(base)
  const keys = schema ? schema.map(field => field.name) : referenced(base)
  const fields = new Map((schema ?? []).map(field => [field.name, field]))
  const inferred = new Map<string, FieldType>()
  if (!schema) for (const key of keys) {
    for (const path of vault.paths) {
      const type = inferType(vault.file(path)?.values[key])
      if (type) { inferred.set(key, type); break }
    }
  }
  const field = (property: string) => fields.get(bare(property))
  const kind = (property: string): FieldType => field(property)?.type ?? inferred.get(bare(property)) ?? 'text'
  const options = (property: string): Option[] => {
    const own = field(property)?.options ?? []
    if (kind(property) !== 'person') return own
    return [...own, ...people.filter(name => !own.some(option => option.name === name)).map(name => ({ name, color: 'gray' as const }))]
  }
  const results = new Map<string, FieldType>()
  const resultKind = (property: string): FieldType => {
    const own = kind(property)
    if (!isComputed(own)) return own
    if (own !== 'formula') return 'datetime'
    const key = bare(property)
    let found = results.get(key)
    if (!found) {
      for (const path of vault.paths) {
        if (!path.toLowerCase().endsWith('.md')) continue
        found = inferType(vault.file(path)?.values[key])
        if (found) break
      }
      results.set(key, found ??= 'text')
    }
    return found
  }
  return { defined: Boolean(schema), keys, field, kind, resultKind, options }
}

/** 为还没定义字段的数据库，从这些记录的现有值生成字段定义。 */
export function fieldsFromRecords(vault: Vault, paths: string[]): Field[] {
  const found = new Map<string, { type?: FieldType; values: Set<string> }>()
  for (const path of paths) for (const [key, value] of Object.entries(vault.file(path)?.values ?? {})) {
    if (key === 'comments' || key === '_id' || key === 'icon' || key === 'cover') continue
    const entry = found.get(key) ?? { values: new Set<string>() }
    entry.type ??= inferType(value)
    for (const item of Array.isArray(value) ? value : []) if (typeof item === 'string' && item) entry.values.add(item)
    found.set(key, entry)
  }
  return [...found].map(([name, { type = 'text', values }]) => ({ name, type, options: type === 'multi_select' ? [...values].slice(0, 50).map(value => ({ name: value, color: 'gray' as const })) : [] }))
}

/** 解析库筛选器需要的类型。 */
export function filterKind(catalog: Catalog, property: string): PropertyKind {
  const kind = catalog.resultKind(property)
  if (kind === 'number' || kind === 'checkbox') return kind
  return kind === 'date' || kind === 'datetime' ? 'date' : isMultiple(kind) ? 'list' : 'text'
}

export const isEmptyValue = (value: Value) => value.type === 'Null' || value.type === 'String' && !value.value || value.type === 'List' && !value.items.length

const CURRENCY: Partial<Record<NumberFormat, string>> = { yuan: '¥', dollar: '$', euro: '€', pound: '£', yen: 'JP¥', hkd: 'HK$' }

export function formatNumber(value: number, format: NumberFormat | undefined, decimals?: number) {
  if (!Number.isFinite(value)) return String(value)
  if (!format || format === 'plain') return decimals === undefined ? String(value) : value.toFixed(decimals)
  const comma = value.toLocaleString('zh-CN', decimals === undefined ? { maximumFractionDigits: 2 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return format === 'comma' ? comma : format === 'percent' ? `${comma}%` : `${CURRENCY[format]}${comma}`
}

const pad = (number: number) => String(number).padStart(2, '0')

/** 字段设置的日期显示格式；相对格式只对前后一周内用词，再远显示日期。 */
export function formatDateAs(ms: number, time: boolean, format: DateFormat | undefined, now = new Date()) {
  const date = new Date(ms)
  const clock = time ? ` ${pad(date.getHours())}:${pad(date.getMinutes())}` : ''
  const full = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
  switch (format) {
    case 'short': return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}年`}${date.getMonth() + 1}月${date.getDate()}日${clock}`
    case 'iso': return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}${clock}`
    case 'slash': return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}${clock}`
    case 'relative': {
      const days = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
      const word = days === 0 ? '今天' : days === -1 ? '昨天' : days === 1 ? '明天' : days < 0 && days >= -7 ? `${-days} 天前` : days > 0 && days <= 7 ? `${days} 天后` : full
      return `${word}${clock}`
    }
    default: return `${full}${clock}`
  }
}

/** 文本框里的内容换成要写入的值；空内容表示删除属性。 */
export function parseInput(kind: FieldType, input: string): unknown {
  const text = input.trim()
  if (!text) return undefined
  if (kind === 'number') {
    const number = Number(text)
    if (!Number.isFinite(number)) throw new Error('请输入数字。')
    return number
  }
  return input
}

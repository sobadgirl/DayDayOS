/*
 * 查询前的“派生层”：查询库只认识笔记属性和 Obsidian 表达式，这里补上 Notion 有而它没有的东西。
 * - 公式、创建时间、最后编辑时间：逐条算出来，当作属性交给查询库（不写进笔记）。
 * - 日期按日/周/月/年分组：多给一个分组用的属性。
 * - 相对日期筛选 `relativeDate(属性, "this_week")`：换成带具体日期的表达式。
 */
import { toText, type Base, type BaseView, type FilterNode } from '@type32/obsidian-bases-parser'
import type { DbaseQueryFieldError, DbaseQueryResponse } from '../data/query'
import type { Vault } from '../data/vault'
import { compileFormula, FormulaError, type Compiled, type FormulaValue, type PageRef } from '../formula'
import { addDays, dayKey, startOfWeek } from './dates'
import { bare, type Value } from './properties'
import { isComputed, readSchema, readSources, type Field } from './schema'

// ---------------------------------------------------------------- 相对日期

export const RELATIVE_PRESETS = {
  today: '今天', yesterday: '昨天', tomorrow: '明天', this_week: '本周', last_week: '上周', next_week: '下周',
  this_month: '本月', last_month: '上月', next_month: '下月', this_year: '今年', past_days: '过去 N 天', next_days: '未来 N 天',
  before_today: '早于今天', after_today: '晚于今天',
} as const
export type RelativePreset = keyof typeof RELATIVE_PRESETS
export const needsDays = (preset: RelativePreset) => preset === 'past_days' || preset === 'next_days'

const RELATIVE = /relativeDate\(\s*(note\["(?:[^"\\]|\\.)*"\]|[^,()"]+?)\s*,\s*"([a-z_]+)"\s*(?:,\s*(\d+)\s*)?\)/g
export type Relative = { property: string; preset: RelativePreset; days: number }

/** 整条表达式就是一个相对日期条件时解析出来，供筛选菜单用下拉编辑。 */
export function readRelative(expression: string): Relative | undefined {
  const text = expression.trim()
  const match = new RegExp(`^${RELATIVE.source}$`).exec(text)
  if (!match || !(match[2] in RELATIVE_PRESETS)) return undefined
  const property = match[1].startsWith('note[') ? JSON.parse(match[1].slice(5, -1)) as string : match[1].trim()
  return { property, preset: match[2] as RelativePreset, days: Number(match[3] ?? 7) }
}

const reference = (property: string) => /^(file|formula)\./.test(property) ? property : `note[${JSON.stringify(bare(property))}]`
export const writeRelative = ({ property, preset, days }: Relative) =>
  `relativeDate(${reference(property)}, "${preset}"${needsDays(preset) ? `, ${days}` : ''})`

/** `[起, 止)`，缺省的一端表示不限。 */
function range(preset: RelativePreset, days: number, now: Date): [Date?, Date?] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const week = startOfWeek(today)
  const month = (offset: number) => new Date(today.getFullYear(), today.getMonth() + offset, 1)
  switch (preset) {
    case 'today': return [today, addDays(today, 1)]
    case 'yesterday': return [addDays(today, -1), today]
    case 'tomorrow': return [addDays(today, 1), addDays(today, 2)]
    case 'this_week': return [week, addDays(week, 7)]
    case 'last_week': return [addDays(week, -7), week]
    case 'next_week': return [addDays(week, 7), addDays(week, 14)]
    case 'this_month': return [month(0), month(1)]
    case 'last_month': return [month(-1), month(0)]
    case 'next_month': return [month(1), month(2)]
    case 'this_year': return [new Date(today.getFullYear(), 0, 1), new Date(today.getFullYear() + 1, 0, 1)]
    case 'past_days': return [addDays(today, -days), addDays(today, 1)]
    case 'next_days': return [today, addDays(today, days + 1)]
    case 'before_today': return [undefined, today]
    case 'after_today': return [addDays(today, 1), undefined]
  }
}

export function expandRelative(expression: string, now: Date) {
  return expression.replace(RELATIVE, (whole, property: string, preset: string, days?: string) => {
    if (!(preset in RELATIVE_PRESETS)) return whole
    const [from, to] = range(preset as RelativePreset, Number(days ?? 7), now)
    const tests = [from && `${property} >= date("${dayKey(from)}")`, to && `${property} < date("${dayKey(to)}")`].filter(Boolean).join(' && ')
    return `if(${property}.isEmpty(), false, ${tests})`
  })
}

export function expandFilters(filters: FilterNode, now: Date): FilterNode {
  if (typeof filters === 'string') return expandRelative(filters, now)
  return Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, Array.isArray(value) ? value.map(item => expandFilters(item as FilterNode, now)) : value])) as FilterNode
}

// ---------------------------------------------------------------- 日期分组

export const GROUP_UNITS = { day: '按日', week: '按周', month: '按月', year: '按年' } as const
export type GroupUnit = keyof typeof GROUP_UNITS
export const groupUnitOf = (view: BaseView): GroupUnit | undefined => typeof view.groupUnit === 'string' && view.groupUnit in GROUP_UNITS ? view.groupUnit as GroupUnit : undefined
const GROUP_KEY = '__group'

const pad = (number: number) => String(number).padStart(2, '0')
export function dateBucket(date: Date, unit: GroupUnit) {
  const start = unit === 'week' ? startOfWeek(date) : date
  const year = `${start.getFullYear()}年`
  if (unit === 'year') return year
  if (unit === 'month') return `${year}${pad(start.getMonth() + 1)}月`
  return `${year}${pad(start.getMonth() + 1)}月${pad(start.getDate())}日${unit === 'week' ? '起的一周' : ''}`
}

/** 交给查询库的配置：展开相对日期，日期分组换成分组键。若尚未经 `matchSourcePaths` 预筛选，则注入字面文件夹条件。 */
export function queryBase(base: Base, viewName: string, now: Date, sourcesApplied = false): Base {
  const sources = sourcesApplied ? undefined : readSources(base)
  const sourceCondition = sources && sources.every(item => !item.startsWith('re:') && !/[*?]/.test(item) && !item.toLowerCase().endsWith('.dbase') && !/^\[/.test(item))
    ? sources.map(folder => `file.folder == ${JSON.stringify(folder || '/')}`).join(' || ')
    : undefined
  const baseFilters = base.filters ? expandFilters(base.filters as FilterNode, now) : undefined
  const filters = sourceCondition
    ? (baseFilters ? { and: [sourceCondition, baseFilters] } : { and: [sourceCondition] }) as FilterNode
    : baseFilters
  return {
    ...base,
    ...filters ? { filters } : {},
    views: (base.views ?? []).map(view => view.name !== viewName ? view : {
      ...view,
      ...view.filters ? { filters: expandFilters(view.filters as FilterNode, now) } : {},
      ...view.groupBy && groupUnitOf(view) ? { groupBy: { ...view.groupBy, property: GROUP_KEY } } : {},
    }),
  } as Base
}

// ---------------------------------------------------------------- 计算字段

const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/

export function parseDateValue(text: unknown): FormulaValue | undefined {
  const match = typeof text === 'string' ? DATE_TEXT.exec(text.trim()) : null
  if (!match) return undefined
  const [, year, month, day, hour, minute, second] = match
  return { kind: 'date', at: new Date(Number(year), Number(month) - 1, Number(day), Number(hour ?? 0), Number(minute ?? 0), Number(second ?? 0)), hasTime: hour !== undefined }
}

const dateText = (date: Date, time: boolean) => `${dayKey(date)}${time ? `T${pad(date.getHours())}:${pad(date.getMinutes())}` : ''}`

export type BackendQueryOverlay = {
  /** `relPath` → backend `computed` map from `POST /projects/{id}/dbase/query`. */
  computedByPath: Map<string, Record<string, unknown>>
  /** `relPath` → backend coerced `properties` map from `POST /projects/{id}/dbase/query`. */
  propertiesByPath: Map<string, Record<string, unknown>>
  /** `errorKey(path, field)` → backend error reason from `fieldErrors`. */
  errors: Map<string, string>
  /** Raw `fieldErrors` list from backend response. */
  fieldErrors: DbaseQueryFieldError[]
  /** True when backend `/dbase/query` is the single authoritative formula source (no frontend formula eval). */
  authoritative: boolean
}

export type FormulaColumnPatch = {
  formula: string
  values: Record<string, unknown>
  errors: Record<string, string>
}

export function buildBackendOverlay(
  data: DbaseQueryResponse,
  columnPatches?: ReadonlyMap<string, FormulaColumnPatch>,
): BackendQueryOverlay {
  const computedByPath = new Map<string, Record<string, unknown>>()
  const propertiesByPath = new Map<string, Record<string, unknown>>()
  const errors = new Map<string, string>()
  const patchedFields = new Set<string>()
  if (columnPatches) {
    for (const field of columnPatches.keys()) patchedFields.add(field)
  }
  for (const row of data.rows) {
    const baseComputed: Record<string, unknown> = { ...(row.computed ?? {}) }
    if (columnPatches) {
      for (const [field, patch] of columnPatches) {
        if (Object.prototype.hasOwnProperty.call(patch.values, row.path)) {
          baseComputed[field] = patch.values[row.path]
        }
      }
    }
    computedByPath.set(row.path, baseComputed)
    propertiesByPath.set(row.path, row.properties ?? {})
  }
  for (const item of data.fieldErrors ?? []) {
    if (item.path && item.field && !patchedFields.has(item.field) && !errors.has(errorKey(item.path, item.field))) {
      errors.set(errorKey(item.path, item.field), item.reason || '校验或公式出错')
    }
  }
  if (columnPatches) {
    for (const [field, patch] of columnPatches) {
      for (const [rowPath, reason] of Object.entries(patch.errors ?? {})) {
        if (reason) errors.set(errorKey(rowPath, field), reason)
      }
    }
  }
  return { computedByPath, propertiesByPath, errors, fieldErrors: data.fieldErrors ?? [], authoritative: true }
}

export type Derived = {
  vault: Vault
  /** 公式出错的单元格：`路径\n字段` → 原因。 */
  errors: Map<string, string>
}

export const errorKey = (path: string, field: string) => `${path}\n${field}`

export function derive(base: Base, vault: Vault, view: BaseView | undefined, now: Date, backend?: BackendQueryOverlay): Derived {
  const schema = readSchema(base) ?? []
  const fields = new Map(schema.map(field => [field.name, field]))
  const computed = schema.filter(field => isComputed(field.type))
  const unit = view?.groupBy ? groupUnitOf(view) : undefined
  const errors = new Map<string, string>()
  const authoritative = Boolean(backend?.authoritative)
  if (!computed.length && !unit && !authoritative) return { vault, errors }
  if (authoritative && backend) {
    for (const [key, reason] of backend.errors) errors.set(key, reason)
  }

  const compiled = new Map<string, Compiled | string>()
  if (!authoritative) {
    for (const field of computed) if (field.type === 'formula') {
      try { compiled.set(field.name, compileFormula(field.formula ?? '')) } catch (cause) { compiled.set(field.name, cause instanceof Error ? cause.message : '公式有误') }
    }
  }
  const results = new Map<string, FormulaValue>()
  const running = new Set<string>()
  const title = (page: PageRef) => page.path.split('/').at(-1)!.replace(/\.md$/i, '')

  const link = (value: unknown, from: string): PageRef | undefined => {
    const target = vault.resolveRef(value, from)
    return target ? { kind: 'page', path: target } : undefined
  }
  const convert = (value: unknown, from: string): FormulaValue => Array.isArray(value) ? value.map(item => convert(item, from))
    : value === undefined || value === null ? null
      : typeof value === 'number' || typeof value === 'boolean' ? value
        : link(value, from) ?? parseDateValue(value) ?? (typeof value === 'object' ? JSON.stringify(value) : String(value))

  /** 汇总等查询库公式的结果换成公式语言的值。 */
  const fromQuery = (value: Value, from: string): FormulaValue => {
    switch (value.type) {
      case 'Null': return null
      case 'Number': case 'Boolean': return value.value
      case 'String': return value.value
      case 'Date': return { kind: 'date', at: new Date(value.ms), hasTime: value.time }
      case 'List': return value.items.map(item => fromQuery(item, from))
      case 'File': return { kind: 'page', path: value.path }
      case 'Link': return link(`[[${value.path}]]`, value.from || from) ?? value.path
      default: return toText(value)
    }
  }

  const compute = (path: string, field: Field): FormulaValue => {
    const key = errorKey(path, field.name)
    const known = results.get(key)
    if (known !== undefined) return known
    const file = vault.file(path)
    if (field.type !== 'formula') {
      const time = field.type === 'created_time' ? file?.ctime : file?.mtime
      return time ? { kind: 'date', at: new Date(time), hasTime: true } : null
    }
    const program = compiled.get(field.name)
    if (running.has(key)) throw new FormulaError('公式互相引用，形成了循环。')
    if (!program || typeof program === 'string') throw new FormulaError(program || '公式有误')
    running.add(key)
    try {
      const value = program.evaluate({ self: { kind: 'page', path }, now, prop: (page, name) => property(page.path, name), title })
      results.set(key, value)
      return value
    } finally {
      running.delete(key)
    }
  }

  // 笔记里出现过的全部属性名：没有定义字段的属性为空时按空值处理，写错的名字才报“找不到属性”。
  let used: Set<string> | undefined
  const known = (name: string) => (used ??= new Set(vault.paths.flatMap(path => Object.keys(vault.file(path)?.values ?? {})))).has(name)

  const property = (path: string, name: string): FormulaValue | undefined => {
    const field = fields.get(name)
    if (field && isComputed(field.type)) return compute(path, field)
    const values = vault.file(path)?.values
    const raw = values?.[name]
    if (!field) {
      if (raw !== undefined) return convert(raw, path)
      return name === '名称' || name === 'Name' || name === 'Title' ? title({ kind: 'page', path }) : known(name) ? null : undefined
    }
    const list = () => (Array.isArray(raw) ? raw : raw === undefined || raw === null || raw === '' ? [] : [raw])
    switch (field.type) {
      case 'relation': return list().flatMap(item => { const page = link(item, path); return page ? [page] : [] })
      case 'multi_select': case 'person': case 'files': return list().map(String)
      case 'checkbox': return raw === true
      case 'number': return typeof raw === 'number' ? raw : null
      case 'date': case 'datetime': return parseDateValue(raw) ?? null
      default: return raw === undefined || raw === null ? '' : String(raw)
    }
  }

  const toRaw = (value: FormulaValue): unknown => {
    if (value === null) return undefined
    if (Array.isArray(value)) return value.map(toRaw).filter(item => item !== undefined)
    if (typeof value !== 'object') return value
    if (value.kind === 'page') return `[[${value.path.replace(/\.md$/i, '')}|${title(value)}]]`
    if (value.kind === 'date') return dateText(value.at, value.hasTime)
    return `${dateText(value.start, false)} → ${dateText(value.end, false)}`
  }

  const added = new Map<string, Record<string, unknown>>()
  const coercedExtra = new Map<string, Record<string, unknown>>()
  const extra = (path: string) => {
    let values = added.get(path)
    if (values) return values
    values = {}
    added.set(path, values)
    const file = vault.file(path)
    const backendComputed = authoritative ? backend?.computedByPath.get(path) : undefined
    for (const field of computed) {
      if (field.type !== 'formula') {
        const time = field.type === 'created_time' ? file?.ctime : file?.mtime
        values[field.name] = time ? dateText(new Date(time), true) : undefined
        continue
      }
      if (authoritative) {
        const raw = backendComputed?.[field.name]
        values[field.name] = raw === null || raw === undefined ? undefined : raw
        continue
      }
      try {
        values[field.name] = toRaw(compute(path, field))
      } catch (cause) {
        values[field.name] = undefined
        errors.set(errorKey(path, field.name), cause instanceof Error ? cause.message : '公式出错')
      }
    }
    if (unit && view?.groupBy) {
      const name = bare(view.groupBy.property)
      const source = name === 'file.ctime' ? file?.ctime : name === 'file.mtime' ? file?.mtime : undefined
      const date = source ? new Date(source) : (parseDateValue(values[name] ?? file?.values[name]) as { at?: Date } | undefined)?.at
      values[GROUP_KEY] = date ? dateBucket(date, unit) : undefined
    }
    return values
  }
  const coercedForHost = (path: string) => {
    if (!authoritative || !backend) return undefined
    let overlay = coercedExtra.get(path)
    if (overlay) return overlay
    overlay = {}
    coercedExtra.set(path, overlay)
    const props = backend.propertiesByPath.get(path)
    if (!props) return overlay
    for (const field of schema) {
      // relation / files keep vault.ts's `[[target|label]]` query formatting intact.
      if (isComputed(field.type) || field.type === 'relation' || field.type === 'files') continue
      if (!Object.hasOwn(props, field.name)) continue
      const val = props[field.name]
      overlay[field.name] = val === null ? undefined : val
    }
    return overlay
  }

  const note = (path: string) => path.toLowerCase().endsWith('.md')
  const merged = new Map<string, ReturnType<Vault['file']>>()
  return {
    errors,
    vault: {
      ...vault,
      file: path => {
        const file = vault.file(path)
        if (!file || !note(path)) return file
        if (!merged.has(path)) merged.set(path, { ...file, values: { ...file.values, ...extra(path) } })
        return merged.get(path)
      },
      host: {
        ...vault.host,
        file: path => {
          const file = vault.host.file(path)
          return file && note(path)
            ? { ...file, frontmatter: { ...file.frontmatter, ...coercedForHost(path), ...extra(path) } }
            : file
        },
      },
    },
  }
}

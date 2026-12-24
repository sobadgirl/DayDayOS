/*
 * Hermes 数据库协议 v1：字段定义（对应 Notion 的数据库属性）写在 `.base` 顶层的 `schema` 键里。
 * 视图、筛选、排序、公式仍用 Obsidian 的标准键；Obsidian 不使用 `schema`。完整说明见 ../README.md。
 */
import type { Base } from '@type32/obsidian-bases-parser'

export const SCHEMA_VERSION = 1
export const FIELD_TYPES = ['text', 'number', 'select', 'multi_select', 'status', 'date', 'datetime', 'checkbox', 'url', 'email', 'phone', 'relation', 'person', 'files', 'id', 'button', 'formula', 'created_time', 'updated_time'] as const
export type FieldType = typeof FIELD_TYPES[number]
export const TYPE_LABELS: Record<FieldType, string> = {
  text: '文本', number: '数字', select: '单选', multi_select: '多选', status: '状态', date: '日期', datetime: '日期时间', checkbox: '复选框',
  url: '网址', email: '邮箱', phone: '电话', relation: '关联', person: '人员', files: '附件', id: '编号', button: '按钮', formula: '公式', created_time: '创建时间', updated_time: '最后编辑时间',
}
/** 算出来的类型：只读，不写进笔记。 */
export const isComputed = (type: FieldType) => type === 'formula' || type === 'created_time' || type === 'updated_time'

export const NUMBER_FORMATS = ['plain', 'comma', 'percent', 'yuan', 'dollar', 'euro', 'pound', 'yen', 'hkd'] as const
export type NumberFormat = typeof NUMBER_FORMATS[number]
export const FORMAT_LABELS: Record<NumberFormat, string> = { plain: '数字', comma: '千分位', percent: '百分比', yuan: '人民币', dollar: '美元', euro: '欧元', pound: '英镑', yen: '日元', hkd: '港币' }
export const NUMBER_DISPLAYS = { number: '数字', bar: '进度条', ring: '进度环' } as const
export type NumberDisplay = keyof typeof NUMBER_DISPLAYS
export const DATE_FORMATS = { full: '2026年12月16日', short: '12月16日', iso: '2026-12-16', slash: '2026/12/16', relative: '相对（今天、昨天）' } as const
export type DateFormat = keyof typeof DATE_FORMATS
/** 记录页里的属性显隐。 */
export const VISIBILITY = { show: '总是显示', empty: '为空时隐藏', always: '总是隐藏' } as const
export type Hidden = 'empty' | 'always'
export type Action = { set: string; value: string }

export const STATUS_GROUPS = ['todo', 'doing', 'done'] as const
export type StatusGroup = typeof STATUS_GROUPS[number]
export const GROUP_LABELS: Record<StatusGroup, string> = { todo: '未开始', doing: '进行中', done: '已完成' }

export const COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'teal'] as const
export type Color = typeof COLORS[number]
export const COLOR_LABELS: Record<Color, string> = { gray: '灰', red: '红', orange: '橙', yellow: '黄', green: '绿', blue: '蓝', purple: '紫', teal: '青' }

export type Option = { name: string; color: Color; group?: StatusGroup }
export type Field = {
  /** 笔记 frontmatter 里的键。 */
  name: string
  type: FieldType
  options: Option[]
  /** 数字的显示格式。 */
  format?: NumberFormat
  /** 关联字段可选记录所在的目录（相对库根）；不填时是整个库。 */
  folder?: string
  /** 关联字段指向的目标 `.dbase`（Markdown 链接含 `id:` 或相对路径）；设置后优先于 `folder`。 */
  database?: string
  /** 关联目标 `.dbase` 内限定的视图（视图 `id` 或 `name`）。 */
  view?: string
  /** 双向关联：对方记录里指回来的字段。 */
  reverse?: string
  /** 编号前缀。 */
  prefix?: string
  /** 按钮：点击时依次执行的写入动作。单步按钮在文件里仍写成 `set` / `value`。 */
  actions?: Action[]
  /** 公式源码（Notion 公式语法）。 */
  formula?: string
  display?: NumberDisplay
  /** 进度条和进度环的满值，默认 100。 */
  max?: number
  decimals?: number
  dateFormat?: DateFormat
  hidden?: Hidden
}
export const readActions = (raw: { actions?: unknown; set?: unknown; value?: unknown }): Action[] => (Array.isArray(raw.actions) ? raw.actions : typeof raw.set === 'string' && raw.set ? [raw] : [])
  .flatMap((item: { set?: unknown; value?: unknown } | null) => typeof item?.set === 'string' && item.set ? [{ set: item.set, value: String(item.value ?? '') }] : [])
export const writeActions = (actions: Action[]) => actions.length === 1 ? { set: actions[0].set, value: actions[0].value } : actions.length ? { actions: actions.map(action => ({ ...action })) } : {}

export const hasOptions = (type: FieldType) => type === 'select' || type === 'multi_select' || type === 'status' || type === 'person'
/** 值是列表的类型。 */
export const isMultiple = (type: FieldType) => type === 'multi_select' || type === 'person' || type === 'relation' || type === 'files'

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T) => list.includes(value as T) ? value as T : fallback

const defaultStatuses = (): Option[] => [
  { name: '未开始', color: 'gray', group: 'todo' },
  { name: '进行中', color: 'blue', group: 'doing' },
  { name: '已完成', color: 'green', group: 'done' },
]

/** 状态选项按分组排列：未开始、进行中、已完成。 */
const grouped = (options: Option[]) => STATUS_GROUPS.flatMap(group => options.filter(option => option.group === group))

function readField(raw: Record<string, unknown>, name: string): Field {
  const type = oneOf(FIELD_TYPES, raw.type, 'text')
  const options = (Array.isArray(raw.options) ? raw.options : []).flatMap((item: unknown): Option[] => {
    const option = (typeof item === 'string' ? { name: item } : item ?? {}) as { name?: unknown; color?: unknown; group?: unknown }
    if (typeof option.name !== 'string' || !option.name) return []
    return [{ name: option.name, color: oneOf(COLORS, option.color, 'gray'), ...type === 'status' ? { group: oneOf(STATUS_GROUPS, option.group, 'todo') } : {} }]
  })
  const numeric = type === 'number' || type === 'formula'
  const dated = type === 'date' || type === 'datetime' || isComputed(type)
  const actions = type === 'button' ? readActions(raw) : []
  return {
    name, type, options: type === 'status' ? grouped(options) : options,
    ...numeric ? { format: oneOf(NUMBER_FORMATS, raw.format, 'plain') } : {},
    ...(type === 'relation' || type === 'files') && typeof raw.folder === 'string' ? { folder: raw.folder } : {},
    ...type === 'relation' && typeof raw.database === 'string' && raw.database.trim() ? { database: raw.database.trim() } : {},
    ...type === 'relation' && typeof raw.view === 'string' && raw.view.trim() ? { view: raw.view.trim() } : {},
    ...Object.fromEntries((['reverse', 'prefix'] as const).flatMap(key => typeof raw[key] === 'string' && raw[key] ? [[key, raw[key] as string]] : [])),
    ...actions.length ? { actions } : {},
    ...type === 'formula' ? { formula: typeof raw.formula === 'string' ? raw.formula : '' } : {},
    ...numeric && (raw.display === 'bar' || raw.display === 'ring') ? { display: raw.display } : {},
    ...numeric && typeof raw.max === 'number' && raw.max > 0 ? { max: raw.max } : {},
    ...numeric && typeof raw.decimals === 'number' && raw.decimals >= 0 && raw.decimals <= 6 ? { decimals: Math.floor(raw.decimals) } : {},
    ...dated && typeof raw.dateFormat === 'string' && raw.dateFormat in DATE_FORMATS ? { dateFormat: raw.dateFormat as DateFormat } : {},
    ...raw.hidden === 'empty' || raw.hidden === 'always' ? { hidden: raw.hidden } : {},
  }
}

/** 没有 `schema` 键时返回 null（例如 Obsidian 里建的文件）。 */
export function readSchema(base: Base): Field[] | null {
  const schema = base.schema as { properties?: unknown } | undefined
  if (!schema || typeof schema !== 'object') return null
  const fields = new Map<string, Field>()
  for (const raw of (Array.isArray(schema.properties) ? schema.properties : []) as Record<string, unknown>[]) {
    const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
    if (name && !fields.has(name)) fields.set(name, readField(raw, name))
  }
  return [...fields.values()]
}

const writeField = (field: Field) => ({
  name: field.name,
  type: field.type,
  ...(field.type === 'number' || field.type === 'formula') && field.format && field.format !== 'plain' ? { format: field.format } : {},
  ...(field.type === 'relation' || field.type === 'files') && field.folder ? { folder: field.folder } : {},
  ...field.type === 'relation' && field.database ? { database: field.database } : {},
  ...field.type === 'relation' && field.view ? { view: field.view } : {},
  ...field.type === 'relation' && field.reverse ? { reverse: field.reverse } : {},
  ...field.type === 'id' && field.prefix ? { prefix: field.prefix } : {},
  ...field.type === 'button' ? writeActions(field.actions ?? []) : {},
  ...field.type === 'formula' ? { formula: field.formula ?? '' } : {},
  ...Object.fromEntries((['display', 'max', 'decimals', 'dateFormat', 'hidden'] as const).flatMap(key => field[key] === undefined ? [] : [[key, field[key]]])),
  ...hasOptions(field.type) ? { options: field.options.map(option => ({ ...option })) } : {},
})

/** 追加或替换字段定义（公式预览也用它）。 */
export const writeFields = (base: Base, added: Field[]): Base => writeSchema(base, [...(readSchema(base) ?? []).filter(field => !added.some(item => item.name === field.name)), ...added])

const writeSchema = (base: Base, fields: Field[]): Base => ({
  ...base,
  schema: { ...base.schema as object | undefined, version: SCHEMA_VERSION, properties: fields.map(writeField) },
})

type SchemaChange = (base: Base) => Base
const edit = (change: (fields: Field[]) => Field[]): SchemaChange => base => writeSchema(base, change(readSchema(base) ?? []))
const editField = (name: string, change: (field: Field) => Field) => edit(fields => fields.map(field => field.name === name ? change(field) : field))

export const isValidFieldName = (name: string) => Boolean(name.trim()) && !/^(file|formula|this|note)(\.|$)/.test(name.trim())

export const addFields = (added: Field[]) => edit(fields => [...fields, ...added.filter(item => !fields.some(field => field.name === item.name))])
export const setFieldType = (name: string, type: FieldType) => editField(name, field => ({
  ...field, type,
  // 改成状态时，已有选项归到“未开始”；一个选项都没有就给默认三项。
  options: type === 'status' ? field.options.length ? field.options.map(option => ({ ...option, group: option.group ?? 'todo' })) : defaultStatuses()
    : field.options.map(({ name: option, color }) => ({ name: option, color })),
}))
export const updateField = (name: string, next: Omit<Partial<Field>, 'name' | 'type' | 'options'>) => editField(name, field => ({ ...field, ...next }))
export const newField = (name: string, type: FieldType): Field => ({ name, type, options: type === 'status' ? defaultStatuses() : [] })

/** 下一个选项用最少见的颜色。 */
export const nextColor = (options: Option[]): Color => COLORS.slice(1).find(color => !options.some(option => option.color === color)) ?? COLORS[options.length % COLORS.length]

export const addOption = (name: string, option: string, group: StatusGroup = 'todo') => editField(name, field => field.options.some(item => item.name === option)
  ? field : { ...field, options: [...field.options, { name: option, color: nextColor(field.options), ...field.type === 'status' ? { group } : {} }] })
export const updateOption = (name: string, option: string, next: Partial<Option>) => editField(name, field => ({ ...field, options: field.options.map(item => item.name === option ? { ...item, ...next } : item) }))
export const removeOption = (name: string, option: string) => editField(name, field => ({ ...field, options: field.options.filter(item => item.name !== option) }))
export const moveOption = (name: string, option: string, offset: number) => editField(name, field => {
  const options = [...field.options]
  const from = options.findIndex(item => item.name === option), to = from + offset
  if (from < 0 || to < 0 || to >= options.length) return field
  options.splice(to, 0, ...options.splice(from, 1))
  return { ...field, options }
})

export const BASE_RESERVED_KEYS = new Set(['icon', 'cover', 'comments'])

/** 从已有属性值推断最合适的 `.dbase` 字段类型。 */
export function inferFieldType(value: unknown): FieldType {
  if (typeof value === 'boolean') return 'checkbox'
  if (typeof value === 'number') return 'number'
  if (Array.isArray(value)) return 'multi_select'
  if (value instanceof Date) return 'date'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return 'date'
  return 'text'
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function rewriteKeyInExpr(expr: string, from: string, to: string): string {
  const escaped = escapeRegExp(from)
  const quotedDouble = new RegExp(`prop\\(\\s*"${escaped}"\\s*\\)`, 'g')
  const quotedSingle = new RegExp(`prop\\(\\s*'${escaped}'\\s*\\)`, 'g')
  const noteDot = new RegExp(`(^|[^\\w.])note\\.${escaped}(?=$|[^\\w.])`, 'g')
  return expr
    .replace(quotedDouble, `prop("${to}")`)
    .replace(quotedSingle, `prop('${to}')`)
    .replace(noteDot, `$1note.${to}`)
}

function rewriteFilterNode<T>(node: T, from: string, to: string): T {
  if (typeof node === 'string') return rewriteKeyInExpr(node, from, to) as T
  if (Array.isArray(node)) return node.map(item => rewriteFilterNode(item, from, to)) as T
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, rewriteFilterNode(v, from, to)])) as T
  }
  return node
}

/** 将当前 `.dbase` 配置中的字段键名从 `from` 改为 `to`（同步更新视图列、排序、分组、汇总、筛选与公式）。 */
export const renameFieldKey = (from: string, to: string): SchemaChange => base => {
  if (!from || !to || from === to) return base
  const renameId = (id: string) => id === from ? to : id === `note.${from}` ? `note.${to}` : id
  const renameRecord = <T>(record: Record<string, T> | undefined) => {
    if (!record) return undefined
    const out: Record<string, T> = {}
    for (const [key, value] of Object.entries(record)) {
      out[renameId(key)] = value
    }
    return out
  }
  const next = edit(fields => fields.map(field => field.name === from ? { ...field, name: to } : field))(base)
  const nextProps = next.properties ? renameRecord(next.properties) : undefined
  if (nextProps) {
    for (const key of [to, `note.${to}`]) {
      if (nextProps[key]?.displayName === from) {
        const rest = { ...nextProps[key] }
        delete rest.displayName
        if (Object.keys(rest).length) nextProps[key] = rest
        else delete nextProps[key]
      }
    }
  }
  return {
    ...next,
    ...nextProps && Object.keys(nextProps).length ? { properties: nextProps } : next.properties ? { properties: undefined } : {},
    ...next.filters !== undefined ? { filters: rewriteFilterNode(next.filters, from, to) } : {},
    views: (next.views ?? []).map(view => {
      const updated = { ...view }
      if (view.filters !== undefined) updated.filters = rewriteFilterNode(view.filters, from, to)
      if (view.order) updated.order = view.order.map(renameId)
      if (Array.isArray(view.sort)) updated.sort = view.sort.map(item => ({ ...item, property: renameId(item.property) }))
      if (view.groupBy) updated.groupBy = { ...view.groupBy, property: renameId(view.groupBy.property) }
      if (view.summaries) updated.summaries = renameRecord(view.summaries)
      for (const key of ['start', 'end', 'image', 'parent', 'depends', 'subGroupBy', 'x', 'y', 'freeze', 'series'] as const) {
        if (typeof view[key] === 'string') (updated as Record<string, unknown>)[key] = renameId(view[key] as string)
      }
      return updated
    }),
  }
}

/** 从定义、显示和视图配置里拿掉这个字段；笔记里已有的值保留。 */
export const removeField = (name: string): SchemaChange => base => {
  const ids = [name, `note.${name}`]
  const without = <T>(record: Record<string, T> | undefined) => record && Object.fromEntries(Object.entries(record).filter(([key]) => !ids.includes(key)))
  const next = edit(fields => fields.filter(field => field.name !== name))(base)
  return {
    ...next,
    ...next.properties ? { properties: without(next.properties) } : {},
    views: (next.views ?? []).map(view => {
      const cleaned = { ...view }
      if (view.order) cleaned.order = view.order.filter(id => !ids.includes(id))
      if (Array.isArray(view.sort)) cleaned.sort = view.sort.filter(item => !ids.includes(item.property))
      if (view.groupBy && ids.includes(view.groupBy.property)) delete cleaned.groupBy
      if (view.summaries) cleaned.summaries = without(view.summaries)
      for (const key of ['start', 'end', 'image', 'parent', 'depends', 'subGroupBy', 'x', 'y', 'freeze', 'series'] as const) if (ids.includes(view[key] as string)) delete cleaned[key]
      return cleaned
    }),
  }
}

/** 数据库本身的信息：图标、说明、锁定。 */
export type Meta = { icon?: string; description?: string; locked?: boolean }

export function readMeta(base: Base): Meta {
  const schema = (base.schema ?? {}) as Record<string, unknown>
  return {
    ...typeof schema.icon === 'string' && schema.icon ? { icon: schema.icon } : {},
    ...typeof schema.description === 'string' && schema.description ? { description: schema.description } : {},
    ...schema.locked === true ? { locked: true } : {},
  }
}

export const writeMeta = (patch: Meta): SchemaChange => base => {
  const schema: Record<string, unknown> = { version: SCHEMA_VERSION, properties: [], ...base.schema as object | undefined }
  for (const [key, value] of Object.entries(patch)) if (value) schema[key] = value; else delete schema[key]
  return { ...base, schema }
}

/** 新建 `.dbase` 时默认的文件夹筛选：指向同目录的同名文件夹。 */
export const DBASE_FOLDER_FILTER = 'file.folder == (if(this.file.folder == "/", this.file.basename, this.file.folder + "/" + this.file.basename))'

/** `.dbase` 数据源有序列表：可为文件夹路径、glob（`*` / `**`）、正则（`re:...`）或 `.dbase` 引用；第 0 项展平结果作为默认新建数据源。 */
export type DataSources = string[]

const cleanFolder = (value: string) => value.trim().replace(/^\/+|\/+$/g, '')

const normalizeSourceItem = (value: string): string | undefined => {
  const trimmed = value.trim()
  if (trimmed === '' || trimmed === '/') return ''
  if (trimmed.startsWith('re:') || /^\[/.test(trimmed) || trimmed.toLowerCase().endsWith('.dbase')) return trimmed
  return cleanFolder(trimmed)
}

export function readSources(base: Base): DataSources | undefined {
  const schema = (base.schema ?? {}) as Record<string, unknown>
  const raw = schema.sources
  if (!raw) return undefined
  if (Array.isArray(raw)) {
    const out: string[] = []
    for (const item of raw) {
      if (typeof item !== 'string') continue
      const normalized = normalizeSourceItem(item)
      if (normalized !== undefined && !out.includes(normalized)) out.push(normalized)
    }
    return out.length ? out : undefined
  }
  // 兼容已有对象形态（无显式迁移脚本时仍可正常读取）。
  if (typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (typeof record.primary !== 'string') return undefined
    const primary = cleanFolder(record.primary)
    const others = Array.isArray(record.others)
      ? record.others.filter((item): item is string => typeof item === 'string').map(cleanFolder).filter(item => item !== primary)
      : []
    return [...new Set([primary, ...others])]
  }
  return undefined
}

function stripDefaultFolderFilter(node: unknown): unknown {
  if (typeof node === 'string') return node.trim() === DBASE_FOLDER_FILTER || node.trim() === 'file.folder == this.file.folder' ? undefined : node
  if (!node || typeof node !== 'object' || Array.isArray(node)) return node
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(node)) {
    if (!Array.isArray(value)) { out[key] = value; continue }
    const next = value.map(stripDefaultFolderFilter).filter(item => item !== undefined)
    if (next.length) out[key] = next
  }
  return Object.keys(out).length ? out : undefined
}

export const writeSources = (sources: DataSources | undefined): SchemaChange => base => {
  const schema: Record<string, unknown> = { version: SCHEMA_VERSION, properties: [], ...base.schema as object | undefined }
  const cleaned = sources
    ? sources.flatMap(item => { const next = normalizeSourceItem(item); return next === undefined ? [] : [next] }).filter((item, index, list) => list.indexOf(item) === index)
    : []
  if (!cleaned.length) {
    delete schema.sources
    return { ...base, schema }
  }
  schema.sources = cleaned
  const cleanedFilters = stripDefaultFolderFilter(base.filters)
  const next = { ...base, schema } as Base
  if (cleanedFilters) next.filters = cleanedFilters as Base['filters']
  else delete next.filters
  return next
}

/** 新建数据库时的默认字段和视图。 */
export const DATABASE_TEMPLATE = `schema:
  version: 1
  properties:
    - name: 状态
      type: status
      options:
        - name: 未开始
          color: gray
          group: todo
        - name: 进行中
          color: blue
          group: doing
        - name: 已完成
          color: green
          group: done
    - name: 标签
      type: multi_select
      options: []
    - name: 日期
      type: date
filters:
  and:
    - file.folder == this.file.folder
    - file.ext == "md"
views:
  - type: table
    name: 表格
    order:
      - file.name
      - 状态
      - 标签
      - 日期
  - type: kanban
    name: 看板
    groupBy:
      property: 状态
      direction: ASC
    order:
      - file.name
      - 标签
      - 日期
  - type: calendar
    name: 日历
    start: 日期
    order:
      - file.name
`

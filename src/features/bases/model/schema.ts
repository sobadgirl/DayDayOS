/*
 * Hermes 数据库协议 v1：字段定义（对应 Notion 的数据库属性）写在 `.base` 顶层的 `schema` 键里。
 * 视图、筛选、排序、公式仍用 Obsidian 的标准键；Obsidian 不使用 `schema`。完整说明见 ../README.md。
 */
import type { Base } from '@type32/obsidian-bases-parser'

export const SCHEMA_VERSION = 1
export const FIELD_TYPES = ['text', 'number', 'select', 'multi_select', 'status', 'date', 'datetime', 'checkbox', 'url', 'email', 'phone', 'relation', 'person', 'files', 'id', 'button'] as const
export type FieldType = typeof FIELD_TYPES[number]
export const TYPE_LABELS: Record<FieldType, string> = {
  text: '文本', number: '数字', select: '单选', multi_select: '多选', status: '状态', date: '日期', datetime: '日期时间', checkbox: '复选框',
  url: '网址', email: '邮箱', phone: '电话', relation: '关联', person: '人员', files: '附件', id: '编号', button: '按钮',
}

export const NUMBER_FORMATS = ['plain', 'comma', 'percent', 'yuan', 'dollar'] as const
export type NumberFormat = typeof NUMBER_FORMATS[number]
export const FORMAT_LABELS: Record<NumberFormat, string> = { plain: '数字', comma: '千分位', percent: '百分比', yuan: '人民币', dollar: '美元' }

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
  /** 双向关联：对方记录里指回来的字段。 */
  reverse?: string
  /** 编号前缀。 */
  prefix?: string
  /** 按钮：点击时把 `set` 字段写成 `value`。 */
  set?: string
  value?: string
}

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
  return {
    name, type, options: type === 'status' ? grouped(options) : options,
    ...type === 'number' ? { format: oneOf(NUMBER_FORMATS, raw.format, 'plain') } : {},
    ...(type === 'relation' || type === 'files') && typeof raw.folder === 'string' ? { folder: raw.folder } : {},
    ...Object.fromEntries((['reverse', 'prefix', 'set', 'value'] as const).flatMap(key => typeof raw[key] === 'string' && raw[key] ? [[key, raw[key] as string]] : [])),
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
  ...field.type === 'number' && field.format && field.format !== 'plain' ? { format: field.format } : {},
  ...(field.type === 'relation' || field.type === 'files') && field.folder ? { folder: field.folder } : {},
  ...field.type === 'relation' && field.reverse ? { reverse: field.reverse } : {},
  ...field.type === 'id' && field.prefix ? { prefix: field.prefix } : {},
  ...field.type === 'button' && field.set ? { set: field.set, value: field.value ?? '' } : {},
  ...hasOptions(field.type) ? { options: field.options.map(option => ({ ...option })) } : {},
})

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
export const updateField = (name: string, next: Pick<Partial<Field>, 'format' | 'folder' | 'reverse' | 'prefix' | 'set' | 'value'>) => editField(name, field => ({ ...field, ...next }))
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
      for (const key of ['start', 'end', 'image', 'parent', 'depends', 'subGroupBy', 'x', 'y', 'freeze'] as const) if (ids.includes(view[key] as string)) delete cleaned[key]
      return cleaned
    }),
  }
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

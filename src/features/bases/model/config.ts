/* `.base` 配置的改动。能用解析库编辑函数的都用它，输出与 Obsidian 一致。 */
import { setViewOption, type Base, type BaseView } from '@type32/obsidian-bases-parser'
import { bare, sameProperty } from './properties'
import { addFields, newField, type FieldType } from './schema'

export type Change = (base: Base) => Base
export const LAYOUTS = ['table', 'kanban', 'cards', 'list', 'calendar', 'timeline', 'chart'] as const
export type Layout = typeof LAYOUTS[number]
export const LAYOUT_LABELS: Record<Layout, string> = { table: '表格', kanban: '看板', cards: '画廊', list: '列表', calendar: '日历', timeline: '甘特图', chart: '图表' }

export const layoutOf = (view: BaseView): Layout => (LAYOUTS as readonly string[]).includes(view.type) ? view.type as Layout : 'table'
export const columnsOf = (view: BaseView) => view.order?.length ? view.order : ['file.name']
export const sortOf = (view: BaseView) => Array.isArray(view.sort) ? view.sort : []

export const updateView = (name: string, change: (view: BaseView) => BaseView): Change =>
  base => ({ ...base, views: (base.views ?? []).map(view => view.name === name ? change(view) : view) })

export function moveColumn(columns: string[], property: string, before: string | null) {
  if (before && sameProperty(property, before)) return columns
  const rest = columns.filter(item => !sameProperty(item, property))
  const at = before ? rest.findIndex(item => sameProperty(item, before)) : -1
  rest.splice(at < 0 ? rest.length : at, 0, property)
  return rest
}

export const toggleColumn = (columns: string[], property: string) => columns.some(item => sameProperty(item, property))
  ? columns.filter(item => !sameProperty(item, property))
  : [...columns, bare(property)]

/** 定义字段并显示在这个视图里。`existing` 是还没有 schema 时需要一起补上的字段。 */
export const addVisibleField = (viewName: string, name: string, type: FieldType, existing: { name: string; type: FieldType }[]): Change => base =>
  updateView(viewName, view => ({ ...view, order: [...columnsOf(view).filter(item => !sameProperty(item, name)), name] }))(
    addFields([...existing, { name, type }].map(field => newField(field.name, field.type)))(base))

export const setOptions = (view: string, options: Record<string, unknown>): Change =>
  base => Object.entries(options).reduce((current, [key, value]) => setViewOption(current, view, key, value ?? null), base)

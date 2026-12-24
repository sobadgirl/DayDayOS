/* `.dbase` 配置的改动。能用解析库编辑函数的都用它。 */
import { deleteView, duplicateView, renameView, setDefaultView, setViewOption, type Base, type BaseView } from '@type32/obsidian-bases-parser'
import { bare, sameProperty } from './properties'
import { addFields, newField, type FieldType } from './schema'

export type Change = (base: Base) => Base
export const LAYOUTS = ['table', 'kanban', 'cards', 'list', 'calendar', 'timeline', 'chart', 'feed'] as const
export type Layout = typeof LAYOUTS[number]
export const LAYOUT_LABELS: Record<Layout, string> = { table: '表格', kanban: '看板', cards: '画廊', list: '列表', calendar: '日历', timeline: '甘特图', chart: '图表', feed: '动态' }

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

/** 定义字段并显示在这个视图里。`existing` 是还没有 schema 时需要一起补上的字段；传入 `insertAt` 时插到指定列左侧或右侧。 */
export const addVisibleField = (
  viewName: string,
  name: string,
  type: FieldType,
  existing: { name: string; type: FieldType }[],
  insertAt?: { anchor: string; side: 'left' | 'right' },
): Change => base =>
  updateView(viewName, view => {
    const current = columnsOf(view).filter(item => !sameProperty(item, name))
    let order: string[]
    if (insertAt) {
      const index = current.findIndex(item => sameProperty(item, insertAt.anchor))
      if (index >= 0) {
        const at = insertAt.side === 'left' ? index : index + 1
        order = [...current.slice(0, at), name, ...current.slice(at)]
      } else {
        order = [...current, name]
      }
    } else {
      order = [...current, name]
    }
    return { ...view, order }
  })(addFields([...existing, { name, type }].map(field => newField(field.name, field.type)))(base))

const viewId = () => `v${Math.random().toString(36).slice(2, 10)}`
/** `.dbase` 的每个视图带一个稳定编号（手动排序的文件名）；复制出的视图换新编号。 */
export function ensureViewIds(base: Base): Base {
  const seen = new Set<string>()
  let changed = false
  const views = (base.views ?? []).map(view => {
    if (typeof view.id === 'string' && !seen.has(view.id)) { seen.add(view.id); return view }
    changed = true
    const id = viewId()
    seen.add(id)
    return { ...view, id }
  })
  return changed ? { ...base, views } : base
}

/** 视图在 `views_order` 中的标识：优先稳定 `id`，无 `id` 时退回 `name`。 */
export const viewOrderKey = (view: BaseView): string =>
  typeof view.id === 'string' && view.id ? view.id : view.name

export function readViewsOrder(base: Base): string[] {
  const raw = (base as Base & { views_order?: unknown }).views_order
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

/** 按 `.dbase` 顶层 `views_order` 排列视图（同时兼容 `id` 和 `name`）；未列出的视图保留原顺序追加在末尾。 */
export function orderedViews(base: Base): BaseView[] {
  const views = base.views ?? []
  const order = readViewsOrder(base)
  if (!order.length) return views
  const result: BaseView[] = []
  const used = new Set<BaseView>()
  for (const key of order) {
    const match = views.find(view => !used.has(view) && (view.id === key || view.name === key))
    if (match) {
      used.add(match)
      result.push(match)
    }
  }
  for (const view of views) {
    if (!used.has(view)) result.push(view)
  }
  return result
}

const withViewsOrder = (base: Base, keys: string[]): Base =>
  ({ ...base, views_order: keys } as Base)

/** 拖动排序视图，并把最新顺序写入 `.dbase` 顶层 `views_order`（保留 `views` 原始定义顺序）。 */
export function reorderViews(base: Base, dragName: string, targetName: string, place: 'before' | 'after'): Base {
  if (dragName === targetName) return base
  const withIds = ensureViewIds(base)
  const current = orderedViews(withIds)
  const fromIndex = current.findIndex(view => view.name === dragName)
  if (fromIndex < 0 || !current.some(view => view.name === targetName)) return base
  const next = [...current]
  const [moved] = next.splice(fromIndex, 1)
  const targetIndex = next.findIndex(view => view.name === targetName)
  next.splice(place === 'after' ? targetIndex + 1 : targetIndex, 0, moved)
  if (next.every((view, index) => view === current[index]) && readViewsOrder(withIds).length === next.length) return base
  return withViewsOrder(withIds, next.map(viewOrderKey))
}

export function setDefaultViewOrdered(base: Base, name: string): Base {
  const withIds = ensureViewIds(base)
  const next = setDefaultView(withIds, name)
  if (!Array.isArray((base as Base & { views_order?: unknown }).views_order)) return next
  const ordered = orderedViews(withIds)
  const target = ordered.find(view => view.name === name)
  if (!target) return next
  return withViewsOrder(next, [viewOrderKey(target), ...ordered.filter(view => view !== target).map(viewOrderKey)])
}

export function duplicateViewOrdered(base: Base, name: string): Base {
  const withIds = ensureViewIds(base)
  const hasOrder = Array.isArray((base as Base & { views_order?: unknown }).views_order)
  const prevIds = new Set((withIds.views ?? []).map(viewOrderKey))
  const next = ensureViewIds(duplicateView(withIds, name))
  if (!hasOrder) return next
  const created = (next.views ?? []).find(view => !prevIds.has(viewOrderKey(view)))
  const ordered = orderedViews(withIds).map(viewOrderKey)
  const original = (withIds.views ?? []).find(view => view.name === name)
  if (!created || !original) return next
  const at = ordered.indexOf(viewOrderKey(original))
  const nextOrder = at >= 0
    ? [...ordered.slice(0, at + 1), viewOrderKey(created), ...ordered.slice(at + 1)]
    : [...ordered, viewOrderKey(created)]
  return withViewsOrder(next, nextOrder)
}

export function deleteViewOrdered(base: Base, name: string): Base {
  const withIds = ensureViewIds(base)
  const hasOrder = Array.isArray((base as Base & { views_order?: unknown }).views_order)
  const target = (withIds.views ?? []).find(view => view.name === name)
  const next = deleteView(withIds, name)
  if (!hasOrder || !target) return next
  const remaining = new Set((next.views ?? []).flatMap(view => [view.name, ...(typeof view.id === 'string' && view.id ? [view.id] : [])]))
  const nextOrder = readViewsOrder(withIds).filter(key => key !== target.id && key !== target.name && remaining.has(key))
  return withViewsOrder(next, nextOrder)
}

export function renameViewOrdered(base: Base, oldName: string, newName: string): Base {
  const next = renameView(base, oldName, newName)
  if (!Array.isArray((base as Base & { views_order?: unknown }).views_order)) return next
  const target = (base.views ?? []).find(view => view.name === oldName)
  const order = readViewsOrder(base)
  const updated = order.map(key => (!target?.id || key !== target.id) && key === oldName ? newName : key)
  return updated.some((key, index) => key !== order[index]) ? withViewsOrder(next, updated) : next
}

export function appendViewToOrder(base: Base, addedName: string): Base {
  if (!Array.isArray((base as Base & { views_order?: unknown }).views_order)) return base
  const withIds = ensureViewIds(base)
  const added = (withIds.views ?? []).find(view => view.name === addedName)
  if (!added) return withIds
  const key = viewOrderKey(added)
  const order = readViewsOrder(withIds)
  if (order.includes(key) || order.includes(added.name)) return withIds
  return withViewsOrder(withIds, [...order, key])
}

export const setOptions = (view: string, options: Record<string, unknown>): Change =>
  base => Object.entries(options).reduce((current, [key, value]) => setViewOption(current, view, key, value ?? null), base)

export const DEFAULT_MAX_LINES = 2
export const MAX_LINE_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10] as const

const fullColumnKey = (property: string) => /^(file|formula|note)\./.test(property) ? property : `note.${property}`

/** 视图默认的单元格最大行数；0 表示不限制，未设置时默认 2 行。 */
export function defaultMaxLinesOf(view: BaseView): number {
  const raw = view.maxLinesDefault
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.floor(raw)
  return DEFAULT_MAX_LINES
}

/** 某一列的单元格最大行数（列级覆盖视图默认）；0 表示不限制。 */
export function maxLinesOf(view: BaseView, property: string): number {
  const map = view.maxLines as Record<string, unknown> | undefined
  const raw = map?.[property] ?? map?.[bare(property)] ?? map?.[fullColumnKey(property)]
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.floor(raw)
  return defaultMaxLinesOf(view)
}

/** 读取某一列是否单独覆盖了行数上限。 */
export function ownMaxLinesOf(view: BaseView, property: string): number | undefined {
  const map = view.maxLines as Record<string, unknown> | undefined
  const raw = map?.[property] ?? map?.[bare(property)] ?? map?.[fullColumnKey(property)]
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.floor(raw)
  return undefined
}

/** 设置或清除某一列的显示行数上限（传 `null` 恢复跟随视图默认，传 `0` 表示不限制）。 */
export function setColumnMaxLines(viewName: string, property: string, lines: number | null): Change {
  const key = fullColumnKey(property)
  return updateView(viewName, view => {
    const current = { ...(view.maxLines as Record<string, number> | undefined) }
    delete current[property]
    delete current[bare(property)]
    delete current[key]
    if (lines !== null && Number.isFinite(lines) && lines >= 0) current[key] = Math.floor(lines)
    const next = { ...view }
    if (Object.keys(current).length) next.maxLines = current
    else delete next.maxLines
    return next
  })
}

export type CardFieldLayout = 'auto' | 'inline' | 'stack'
export type CardFieldOption = {
  showLabel?: boolean
  layout?: CardFieldLayout
  wrap?: boolean
}

const INLINE_CARD_KINDS = new Set([
  'number',
  'select',
  'status',
  'checkbox',
  'date',
  'datetime',
  'created_time',
  'updated_time',
  'id',
  'person',
])

/** 卡片视图默认是否显示字段名（未配置时默认显示）。 */
export const cardShowLabelsDefault = (view: BaseView): boolean => view.cardShowLabels !== false

/** 按字段类型给出卡片默认排布：数字、单选、状态、日期、复选框等默认左右同行（放不下自动换行），长文本/多选/链接/关联等默认上下结构。 */
export const defaultCardFieldLayout = (kind: string): 'inline' | 'stack' =>
  INLINE_CARD_KINDS.has(kind) ? 'inline' : 'stack'

/** 读取某一字段在卡片视图下的个性化显示设置。 */
export function cardFieldOptionOf(view: BaseView, property: string): CardFieldOption {
  const map = view.cardFieldOptions as Record<string, CardFieldOption | undefined> | undefined
  const raw = map?.[property] ?? map?.[bare(property)] ?? map?.[fullColumnKey(property)]
  if (!raw || typeof raw !== 'object') return {}
  return {
    ...(typeof raw.showLabel === 'boolean' ? { showLabel: raw.showLabel } : {}),
    ...(raw.layout === 'auto' || raw.layout === 'inline' || raw.layout === 'stack' ? { layout: raw.layout } : {}),
    ...(typeof raw.wrap === 'boolean' ? { wrap: raw.wrap } : {}),
  }
}

export function resolveCardShowLabel(view: BaseView, property: string): boolean {
  const option = cardFieldOptionOf(view, property)
  return option.showLabel ?? cardShowLabelsDefault(view)
}

export function resolveCardFieldLayout(view: BaseView, property: string, kind: string): 'inline' | 'stack' {
  const option = cardFieldOptionOf(view, property)
  return option.layout === 'inline' || option.layout === 'stack' ? option.layout : defaultCardFieldLayout(kind)
}

export function resolveCardFieldWrap(view: BaseView, property: string): boolean {
  const option = cardFieldOptionOf(view, property)
  return option.wrap ?? true
}

/** 更新某一字段的卡片显示设置（传入 `null` 恢复跟随默认；全空时自动清理键）。 */
export function setCardFieldOption(
  viewName: string,
  property: string,
  patch: {
    showLabel?: boolean | null
    layout?: CardFieldLayout | null
    wrap?: boolean | null
  },
): Change {
  const key = fullColumnKey(property)
  return updateView(viewName, view => {
    const currentMap = { ...(view.cardFieldOptions as Record<string, CardFieldOption> | undefined) }
    const existing = cardFieldOptionOf(view, property)
    delete currentMap[property]
    delete currentMap[bare(property)]
    delete currentMap[key]
    const nextOption: CardFieldOption = { ...existing }
    if (patch.showLabel === null) delete nextOption.showLabel
    else if (patch.showLabel !== undefined) nextOption.showLabel = patch.showLabel
    if (patch.layout === null || patch.layout === 'auto') delete nextOption.layout
    else if (patch.layout !== undefined) nextOption.layout = patch.layout
    if (patch.wrap === null || patch.wrap === true) delete nextOption.wrap
    else if (patch.wrap !== undefined) nextOption.wrap = patch.wrap
    if (Object.keys(nextOption).length) currentMap[key] = nextOption
    const next = { ...view }
    if (Object.keys(currentMap).length) next.cardFieldOptions = currentMap
    else delete next.cardFieldOptions
    return next
  })
}

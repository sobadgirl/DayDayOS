/* 条件着色：视图的 `colorRules`，第一条匹配的规则决定整行或整张卡片的底色。 */
import { toText, type BaseView, type RowScope } from '@type32/obsidian-bases-parser'
import type { Catalog } from './properties'
import { COLORS, type Color } from './schema'

export type ColorRule = { property: string; value: string; color: Color }

export function colorRules(view: BaseView): ColorRule[] {
  return (Array.isArray(view.colorRules) ? view.colorRules as Partial<ColorRule>[] : []).flatMap(rule => typeof rule?.property === 'string'
    ? [{ property: rule.property, value: String(rule.value ?? ''), color: COLORS.includes(rule.color as Color) ? rule.color as Color : 'blue' }]
    : [])
}

export function rowTone(view: BaseView, row: RowScope): number | undefined {
  const match = colorRules(view).find(rule => {
    const value = row.property(rule.property)
    const texts = (value.type === 'List' ? value.items : [value]).map(item => item.type === 'Null' ? '' : toText(item).replace(/^#/, ''))
    return rule.value ? texts.includes(rule.value) : texts.every(text => !text)
  })
  return match ? COLORS.indexOf(match.color) : undefined
}

/** 日历事件的颜色来源属性：显式 `colorBy` 优先；否则取视图 `order` 里第一个 `select`（没有再取 `status`）。 */
export function calendarColorProperty(view: BaseView, catalog: Catalog): string | undefined {
  if (typeof view.colorBy === 'string' && view.colorBy.trim()) return view.colorBy.trim()
  const candidates = Array.isArray(view.order) && view.order.length ? view.order : catalog.keys
  return candidates.find(property => catalog.kind(property) === 'select')
    ?? candidates.find(property => catalog.kind(property) === 'status')
}

/** 日历事件色调：① `colorRules` ② `colorBy` 或自动匹配选项属性（按 schema 选项颜色，与 OptionChip 一致）③ 无可用属性时回退。 */
export function eventTone(
  view: BaseView,
  row: RowScope,
  catalog: Catalog,
  fallbackText: string,
  fallbackTone: (text: string) => number,
): number {
  const ruled = rowTone(view, row)
  if (ruled !== undefined) return ruled
  const property = calendarColorProperty(view, catalog)
  if (!property) return fallbackTone(fallbackText)
  const options = catalog.options(property)
  const value = row.property(property)
  const texts = (value.type === 'List' ? value.items : [value])
    .filter(item => item.type !== 'Null')
    .map(item => toText(item).replace(/^#/, '').trim())
    .filter(Boolean)
  if (!texts.length) return 0
  for (const text of texts) {
    const option = options.find(item => item.name === text)
    if (option) return COLORS.indexOf(option.color)
  }
  return options.length > 0 ? 0 : fallbackTone(texts[0])
}

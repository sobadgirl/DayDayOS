/* 条件着色：视图的 `colorRules`，第一条匹配的规则决定整行或整张卡片的底色。 */
import { toText, type BaseView, type RowScope } from '@type32/obsidian-bases-parser'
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

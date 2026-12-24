import { toText, type BaseView, type QueryGroup, type RowScope } from '@type32/obsidian-bases-parser'
import { noteName } from '../components/ValueView'
import { formatDate } from '../model/dates'
import { isEmptyValue, type Value } from '../model/properties'

export function groupName(key: Value | null, label: string) {
  if (!key || isEmptyValue(key)) return `无${label}`
  if (key.type === 'Date') return formatDate(key.ms, key.time)
  if (key.type === 'Boolean') return key.value ? '是' : '否'
  if (key.type === 'File') return noteName(key.path)
  if (key.type === 'Link') return key.display ?? noteName(key.path)
  return toText(key).replace(/^#/, '')
}

const list = (value: unknown) => Array.isArray(value) ? value.map(String) : []
/** 视图里手动调整过的分组顺序和隐藏的分组（按分组名）。 */
export const groupSortOf = (view: BaseView) => list(view.groupSort)
export const hiddenGroupsOf = (view: BaseView) => list(view.hiddenGroups)

/**
 * 分组的最终顺序：手动调整过的在前；没调整过的按字段定义的选项顺序，其余保持查询结果的顺序。隐藏的分组去掉。
 */
export function arrangeGroups<T extends { name: string }>(view: BaseView, groups: T[], options: string[]): T[] {
  const hidden = new Set(hiddenGroupsOf(view))
  const manual = groupSortOf(view)
  const descending = view.groupBy?.direction === 'DESC'
  const rank = ({ name }: T) => {
    if (manual.length) { const at = manual.indexOf(name); return at < 0 ? manual.length : at }
    const at = options.indexOf(name)
    return at < 0 ? options.length : descending ? options.length - 1 - at : at
  }
  return groups.map((group, index) => ({ group, index })).filter(({ group }) => !hidden.has(group.name))
    .sort((a, b) => rank(a.group) - rank(b.group) || a.index - b.index).map(({ group }) => group)
}

export const namedGroups = (groups: QueryGroup[], label: string) => groups.map(group => ({ ...group, name: groupName(group.key, label) }))

/** 二级分组：按值把一组记录再分开。 */
export function subGroups(rows: RowScope[], property: string, label: string) {
  const buckets = new Map<string, RowScope[]>()
  for (const row of rows) {
    const name = groupName(row.property(property), label)
    buckets.set(name, [...buckets.get(name) ?? [], row])
  }
  return [...buckets]
}

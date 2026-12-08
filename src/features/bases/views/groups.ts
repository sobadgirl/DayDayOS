import { toText, type RowScope } from '@type32/obsidian-bases-parser'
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

/** 二级分组：按值把一组记录再分开。 */
export function subGroups(rows: RowScope[], property: string, label: string) {
  const buckets = new Map<string, RowScope[]>()
  for (const row of rows) {
    const name = groupName(row.property(property), label)
    buckets.set(name, [...buckets.get(name) ?? [], row])
  }
  return [...buckets]
}

/* 新记录放在哪个目录、带哪些属性，让它能出现在当前视图里。只认“且”条件里能确定的部分。 */
import { toFilterGroup, type Base, type BaseView, type FilterGroup } from '@type32/obsidian-bases-parser'
import type { Changes } from '../data/notes'
import { isMultiple } from './schema'
import { bare, filterKind, isNoteProperty, type Catalog } from './properties'

const folderIn = (expression: string) => /^file\.(?:inFolder\(\s*"([^"]*)"\s*\)|folder\s*==\s*"([^"]*)")$/.exec(expression.trim())

export function recordDefaults(base: Base, view: BaseView, catalog: Catalog, baseFolder: string) {
  let folder = baseFolder
  const changes: Changes = {}
  const tags: string[] = []
  const walk = (group: FilterGroup) => {
    if (group.conjunction !== 'and') return
    for (const item of group.items) {
      if ('conjunction' in item) { walk(item); continue }
      const expression = 'expression' in item ? item.expression : item.text ?? ''
      const match = folderIn(expression)
      if (match) { folder = (match[1] ?? match[2]).replace(/^\/+|\/+$/g, ''); continue }
      if ('expression' in item) continue
      const [value] = item.values
      if (item.operator === 'inFolder' && typeof value === 'string') folder = value.replace(/^\/+|\/+$/g, '')
      else if (item.operator === 'hasTag' && typeof value === 'string') tags.push(value.replace(/^#/, ''))
      else if (isNoteProperty(item.property) && (item.operator === 'equals' || item.operator === 'contains') && value !== undefined) {
        const written = typeof value === 'object' ? `[[${value.link}]]` : value
        changes[bare(item.property)] = isMultiple(catalog.kind(item.property)) ? item.values.map(String) : written
      }
    }
  }
  for (const filters of [base.filters, view.filters]) if (filters) walk(toFilterGroup(filters, property => filterKind(catalog, property)))
  if (tags.length) changes.tags = tags
  return { folder, changes }
}

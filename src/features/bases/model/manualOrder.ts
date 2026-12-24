/* 手动排序：按保存的编号清单排记录；清单里没有的保持原有相对顺序排在后面。 */
import type { QueryResult, RowScope } from '@type32/obsidian-bases-parser'
import type { OrderGroup } from '../../doc-store/service'
import type { Vault } from '../data/vault'

export const recordId = (vault: Vault, path: string) => {
  const id = vault.file(path)?.values._id
  return typeof id === 'string' ? id : undefined
}

export function sortByIds(rows: RowScope[], ids: string[] | undefined, vault: Vault) {
  if (!ids?.length) return rows
  const rank = new Map(ids.map((id, index) => [id, index]))
  const position = (row: RowScope) => rank.get(recordId(vault, row.path) ?? '') ?? ids.length
  return [...rows].sort((a, b) => position(a) - position(b))
}

export function applyOrder(result: QueryResult, groups: OrderGroup[], vault: Vault, nameOf: (group: QueryResult['groups'][number]) => string): QueryResult {
  if (!groups.length) return result
  const saved = new Map(groups.map(group => [group.组, group.顺序]))
  const ordered = result.groups.map(group => ({ ...group, rows: sortByIds(group.rows, saved.get(nameOf(group)), vault) }))
  return { ...result, groups: ordered, rows: ordered.length === 1 ? ordered[0].rows : sortByIds(result.rows, groups.flatMap(group => group.顺序), vault) }
}

/** 没排过序时按数据库所在文件夹保存的顺序（清单里是编号或文件名）；清单外的保持原顺序排在后面。 */
export function applyFolderOrder(result: QueryResult, order: string[], vault: Vault): QueryResult {
  if (!order.length) return result
  const rank = new Map(order.map((key, index) => [key, index]))
  const position = (row: RowScope) => rank.get(recordId(vault, row.path) ?? '') ?? rank.get(row.path.slice(row.path.lastIndexOf('/') + 1)) ?? order.length
  const sort = (rows: RowScope[]) => [...rows].sort((a, b) => position(a) - position(b))
  return { ...result, rows: sort(result.rows), groups: result.groups.map(group => ({ ...group, rows: sort(group.rows) })) }
}

/** 把 `moved` 放到 `before` 之前（`before` 为空放末尾）后的整组路径。 */
export function movedPaths(paths: string[], moved: string, before: string | null) {
  const rest = paths.filter(path => path !== moved)
  const at = before === null ? rest.length : rest.indexOf(before)
  rest.splice(at < 0 ? rest.length : at, 0, moved)
  return rest
}

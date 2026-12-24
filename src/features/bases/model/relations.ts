/*
 * 子项与依赖（对应 Notion 的 Sub-items 与 Dependencies）。视图的 `parent` / `depends` 指向一个关联字段：
 * 值写在子项（或后续任务）上，指向它的上级（或前置任务）。
 */
import { runQuery, type Base, type FilterNode } from '@type32/obsidian-bases-parser'
import type { Vault } from '../data/vault'
import { derive, expandFilters } from './derive'
import type { Field } from './schema'
import { matchSourcePaths, resolveDbaseRef, resolveSources, type DbLookup } from './sources'

/** 一条记录的关联字段指向哪些记录。 */
export function linkedRecords(vault: Vault, path: string, field: string): string[] {
  const value = vault.file(path)?.values[field]
  return (Array.isArray(value) ? value : [value]).flatMap(item => {
    const target = vault.resolveRef(item, path)
    return target && target !== path ? [target] : []
  })
}

export type TreeRow<T> = { row: T; depth: number; children: number }

/** 按上级关系排成树的前序列表；上级不在结果里的算顶层，成环的记录也当顶层显示。 */
export function treeRows<T extends { path: string }>(vault: Vault, rows: T[], parentField: string, closed: Set<string>): TreeRow<T>[] {
  const present = new Set(rows.map(row => row.path))
  const children = new Map<string, T[]>()
  const roots: T[] = []
  for (const row of rows) {
    const parent = linkedRecords(vault, row.path, parentField).find(path => present.has(path))
    if (parent) children.set(parent, [...children.get(parent) ?? [], row])
    else roots.push(row)
  }
  const out: TreeRow<T>[] = []
  const seen = new Set<string>()
  const walk = (row: T, depth: number, hidden: boolean) => {
    if (seen.has(row.path)) return
    seen.add(row.path)
    const nested = children.get(row.path) ?? []
    if (!hidden) out.push({ row, depth, children: nested.length })
    for (const child of nested) walk(child, depth + 1, hidden || closed.has(row.path))
  }
  for (const row of roots) walk(row, 0, false)
  for (const row of rows) if (!seen.has(row.path)) walk(row, 0, false)
  return out
}

type Span = { path: string; start: Date; end: Date }

/** 对应 Notion 的两种自动顺延：仅在重叠时后移；或保持间隔（跟着前置一起移，含往前）。 */
export type ShiftMode = 'overlap' | 'keep'
export const shiftModeOf = (value: unknown): ShiftMode | undefined => value === 'keep' ? 'keep' : value === 'overlap' || value === true ? 'overlap' : undefined

const plus = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
const between = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000)
const weekend = (date: Date) => date.getDay() === 0 || date.getDay() === 6

/** 沿移动方向继续挪，直到开始和结束都不落在周末。 */
function offWeekends(span: Span, days: number) {
  const step = days < 0 ? -1 : 1
  let result = days
  for (let tries = 0; tries < 14 && (weekend(plus(span.start, result)) || weekend(plus(span.end, result))); tries++) result += step
  return result
}

/**
 * 前置任务从结束于 `before` 改到 `after` 后，后续任务各移多少天，逐级传递；成环时每条只处理有限次。
 */
export function shiftSuccessors(vault: Vault, spans: Span[], dependsField: string, changed: string,
  { before, after, mode, avoidWeekends }: { before: Date; after: Date; mode: ShiftMode; avoidWeekends: boolean }) {
  const successors = new Map<string, Span[]>()
  for (const span of spans) for (const from of linkedRecords(vault, span.path, dependsField)) successors.set(from, [...successors.get(from) ?? [], span])
  const shifts = new Map<string, number>()
  const queue: { path: string; moved: number; end: Date }[] = [{ path: changed, moved: between(before, after), end: after }]
  for (let steps = 0; queue.length && steps < spans.length * spans.length + 1; steps++) {
    const current = queue.shift()!
    for (const next of successors.get(current.path) ?? []) {
      if (next.path === changed) continue
      let days = mode === 'keep' ? current.moved : between(next.start, current.end) + 1
      if (mode === 'overlap' ? days <= 0 : !days) continue
      if (avoidWeekends) days = offWeekends(next, days)
      const planned = shifts.get(next.path)
      // 多个前置时取移得最远的；保持间隔模式下以第一个为准，避免来回跳。
      if (planned !== undefined && (mode === 'keep' || days <= planned)) continue
      shifts.set(next.path, days)
      queue.push({ path: next.path, moved: days, end: plus(next.end, days) })
    }
  }
  return shifts
}

function folderCandidatePaths(vault: Vault, folder: string | undefined, self: string | undefined, attachments: boolean): string[] {
  const selfDir = self && self.includes('/') ? self.slice(0, self.lastIndexOf('/')) : ''
  const resolved = folder?.startsWith('./') ? (selfDir ? `${selfDir}/${folder.slice(2)}` : folder.slice(2)) : folder
  const prefix = resolved?.replace(/^\/+|\/+$/g, '')
  return vault.paths.filter(path =>
    path !== self
    && (attachments ? !/\.(md|dbase)$/i.test(path) : path.toLowerCase().endsWith('.md'))
    && (!prefix || path.startsWith(`${prefix}/`)),
  )
}

/**
 * 关联字段的候选记录路径：
 * - 当 `field.database` 已设置且目标 `.dbase` 可解析、已加载且无错误时，严格按目标 `.dbase`
 *   （及其 `schema.sources` / 库级 `filters` / 可选 `field.view` 筛选）返回命中记录。
 * - 当 `field.database` 未设置、指向自身、目标 `.dbase` 缺失/加载中/出错时，回退到 `field.folder`（不崩溃）。
 */
export function relationCandidatePaths(
  vault: Vault,
  field: Pick<Field, 'type' | 'database' | 'view' | 'folder'>,
  dbPath: string,
  dbSource: ReadonlyMap<string, { base?: Base; error?: string }> | DbLookup,
  expand: (filters: FilterNode, now: Date) => FilterNode = expandFilters,
  self?: string,
  now: Date = new Date(),
): string[] {
  const fallback = () => folderCandidatePaths(vault, field.folder, self, field.type === 'files')
  if (field.type !== 'relation' || !field.database) return fallback()
  const targetDb = resolveDbaseRef(field.database, dbPath, vault)
  if (!targetDb || targetDb === dbPath) return fallback()
  const lookup: DbLookup = typeof dbSource === 'function' ? dbSource : rel => dbSource.get(rel)
  const loaded = lookup(targetDb)
  if (!loaded || loaded.error || !loaded.base) return fallback()
  try {
    const resolved = resolveSources(loaded.base, targetDb, vault, lookup)
    const sourcePaths = resolved.configured
      ? matchSourcePaths(resolved, vault, now, targetDb, expand).paths
      : vault.paths
    const targetView = field.view
      ? (loaded.base.views ?? []).find(item => item.id === field.view || item.name === field.view)
      : undefined
    const targetDerived = derive(loaded.base, vault, targetView, now)
    const viewName = targetView ? targetView.name : '__relation_target__'
    const synthetic: Base = targetView
      ? loaded.base
      : { ...loaded.base, views: [{ type: 'table', name: viewName }] }
    const expanded: Base = {
      ...synthetic,
      ...synthetic.filters ? { filters: expand(synthetic.filters as FilterNode, now) } : {},
      views: (synthetic.views ?? []).map(item => item.name !== viewName ? item : {
        ...item,
        ...item.filters ? { filters: expand(item.filters as FilterNode, now) } : {},
      }),
    }
    const qResult = runQuery(expanded, viewName, {
      host: targetDerived.vault.host,
      paths: sourcePaths,
      now: now.getTime(),
      thisPath: targetDb,
    })
    return qResult.rows
      .map(row => row.path)
      .filter(path => path !== self && path.toLowerCase().endsWith('.md'))
  } catch {
    return fallback()
  }
}

/*
 * 后端 `.dbase` 结构化查询接口客户端（`POST /api/plugins/daydayos/projects/{id}/dbase/query`）。
 * 公式计算、类型强转、fieldErrors 与关联 JOIN 统一由后端派生 SQLite 引擎产出，前端不再执行旧公式引擎。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { BaseScopeValue } from '../context'

export type DbaseQueryRelationItem = {
  id: string | null
  path: string | null
  title: string
  raw: string
}

export type DbaseQueryRow = {
  id: string | null
  path: string
  folder: string
  name: string
  ext: string
  mtime: number
  size: number
  tags: string[]
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  relations: Record<string, DbaseQueryRelationItem[]>
}

export type DbaseQueryFieldError = {
  path: string
  field: string
  raw: unknown
  reason: string
}

export type DbaseQueryResponse = {
  rows: DbaseQueryRow[]
  total: number
  offset: number
  limit: number
  hasMore: boolean
  nextOffset: number | null
  groups: { key: string; count: number }[]
  aggregates: {
    count: number
    fields: Record<string, { count: number; sum: number; avg: number; min: number; max: number }>
  }
  fieldErrors: DbaseQueryFieldError[]
  formulaExprs?: Record<string, string>
  signature: string
  mode: string
}

export type EvalFormulaColumnResponse = {
  field: string
  formula: string
  values: Record<string, unknown>
  errors: Record<string, string>
  syntaxError?: string | null
  line?: number
  column?: number
  hint?: string | null
}

/** 仅计算新增或修改的单个公式列（直接读 SQLite 已索引行与内存公式，不重扫目录、不刷整表）。 */
export async function evalFormulaColumn(
  projectId: string,
  owner: string,
  path: string,
  payload: {
    field: string
    formula: string
    paths?: string[]
    extraComputed?: Record<string, Record<string, unknown>>
  },
  signal?: AbortSignal,
): Promise<EvalFormulaColumnResponse> {
  const response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/dbase/formula/eval-column`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      owner,
      path,
      field: payload.field,
      formula: payload.formula,
      paths: payload.paths,
      extraComputed: payload.extraComputed,
    }),
    signal,
  })
  const data = await response.json().catch(() => null) as (EvalFormulaColumnResponse & { detail?: unknown }) | null
  if (response.ok && data && typeof data.field === 'string') return data
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  throw new Error(detail || `计算公式列「${payload.field}」失败（HTTP ${response.status}）。`)
}

const MAX_PAGES = 10
const PAGE_LIMIT = 1000

async function fetchDbaseQueryPage(
  projectId: string,
  owner: string,
  path: string,
  options: { view?: string; offset: number; limit: number; refresh?: boolean },
  signal?: AbortSignal,
): Promise<DbaseQueryResponse> {
  const response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/dbase/query`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      owner,
      path,
      view: options.view,
      offset: options.offset,
      limit: options.limit,
      includeAggregates: true,
      refresh: Boolean(options.refresh),
    }),
    signal,
  })
  const data = await response.json().catch(() => null) as (DbaseQueryResponse & { detail?: unknown }) | null
  if (response.ok && data && Array.isArray(data.rows)) return data
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  if (response.status === 405 || /^(Not Found|Plugin not found|No such API endpoint.*)$/i.test(detail) || (response.status === 404 && !detail)) {
    throw new Error('这台 Hermes 的 daydayos 插件没有后端查询接口。请更新并启用插件后重启 Hermes。')
  }
  throw new Error(detail || `执行数据库查询失败（HTTP ${response.status}）。`)
}

export async function queryDbaseAll(
  projectId: string,
  owner: string,
  path: string,
  options: { view?: string; refresh?: boolean } = {},
  signal?: AbortSignal,
): Promise<DbaseQueryResponse> {
  const first = await fetchDbaseQueryPage(projectId, owner, path, { view: options.view, offset: 0, limit: PAGE_LIMIT, refresh: options.refresh }, signal)
  if (!first.hasMore || first.nextOffset === null) return first
  const rows = [...first.rows]
  let pageCount = 1
  let cursor: number | null = first.nextOffset
  let latest = first
  while (cursor !== null && pageCount < MAX_PAGES) {
    const next = await fetchDbaseQueryPage(projectId, owner, path, { view: options.view, offset: cursor, limit: PAGE_LIMIT, refresh: false }, signal)
    rows.push(...next.rows)
    latest = next
    pageCount++
    cursor = next.hasMore ? next.nextOffset : null
  }
  return { ...latest, rows, offset: 0, limit: rows.length }
}

type QueryCacheEntry = {
  data?: DbaseQueryResponse
  version: string
  error: string
  inFlight?: { controller: AbortController; version: string }
  listeners: Set<() => void>
}

const queryCache = new Map<string, QueryCacheEntry>()

function cacheKey(projectId: string, owner: string, path: string): string {
  return JSON.stringify([projectId, owner, path])
}

function getQueryEntry(key: string): QueryCacheEntry {
  let entry = queryCache.get(key)
  if (!entry) {
    entry = { version: '', error: '', listeners: new Set() }
    queryCache.set(key, entry)
  }
  return entry
}

function notifyQuery(entry: QueryCacheEntry) {
  for (const listener of [...entry.listeners]) listener()
}

function startQueryFetch(
  key: string,
  entry: QueryCacheEntry,
  target: { projectId: string; owner: string; path: string },
  version: string,
  refresh: boolean,
) {
  if (entry.inFlight && entry.inFlight.version === version && !refresh) return
  if (entry.inFlight) entry.inFlight.controller.abort()
  const controller = new AbortController()
  const req = { controller, version }
  entry.inFlight = req
  entry.error = ''
  notifyQuery(entry)

  void queryDbaseAll(target.projectId, target.owner, target.path, { refresh }, controller.signal)
    .then(data => {
      if (controller.signal.aborted || queryCache.get(key) !== entry || entry.inFlight !== req) return
      entry.inFlight = undefined
      entry.version = version
      entry.data = data
      entry.error = ''
      notifyQuery(entry)
    })
    .catch(cause => {
      if (controller.signal.aborted || queryCache.get(key) !== entry || entry.inFlight !== req) return
      entry.inFlight = undefined
      entry.error = cause instanceof Error ? cause.message : '执行数据库查询失败。'
      notifyQuery(entry)
    })
}

/** 供测试清理后端查询缓存与在途请求。 */
export function resetDbaseQueryCache() {
  for (const entry of queryCache.values()) {
    entry.inFlight?.controller.abort()
    entry.inFlight = undefined
    entry.listeners.clear()
  }
  queryCache.clear()
}

/** 为项目内 `.dbase` 拉取后端 SQLite 派生查询结果（公式、强转、fieldErrors），跨 StrictMode 双挂载共享单飞。 */
export function useDbaseQuery(
  scope: BaseScopeValue | undefined,
  path: string,
  active: boolean,
  version: string,
  shouldRefresh: boolean,
) {
  const projectId = scope?.projectId
  const owner = scope?.owner
  const key = projectId && owner ? cacheKey(projectId, owner, path) : null
  const [, bump] = useState(0)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!key) return
    const entry = getQueryEntry(key)
    const listener = () => { if (mountedRef.current) bump(value => value + 1) }
    entry.listeners.add(listener)
    return () => { entry.listeners.delete(listener) }
  }, [key])

  useEffect(() => {
    if (!active || !key || !projectId || !owner) return
    const entry = getQueryEntry(key)
    if (entry.data && entry.version === version) return
    if (entry.inFlight && entry.inFlight.version === version) return
    startQueryFetch(key, entry, { projectId, owner, path }, version, shouldRefresh)
  }, [active, key, projectId, owner, path, version, shouldRefresh])

  const refetch = useCallback((forceRefresh = true) => {
    if (!key || !projectId || !owner) return
    const entry = getQueryEntry(key)
    startQueryFetch(key, entry, { projectId, owner, path }, `${version}:manual:${Date.now()}`, forceRefresh)
  }, [key, projectId, owner, path, version])

  const cached = key ? queryCache.get(key) : undefined
  return {
    data: cached?.data,
    error: cached?.error ?? '',
    loading: Boolean(active && key && (cached?.inFlight || (!cached?.data && !cached?.error))),
    refetch,
  }
}

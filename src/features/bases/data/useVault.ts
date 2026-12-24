import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BaseScopeValue } from '../context'
import { scanNative } from './nativeScan'
import { buildVault, scanVault, type Scan } from './vault'

const FOCUS_THROTTLE_MS = 30_000
const normalizeFrontmatter = (value: string | null | undefined) => value ? value.replace(/\r\n/g, '\n').replace(/\n+$/, '') : null

type InFlight = {
  promise: Promise<void>
  controller: AbortController
  startedWrites: number
  bypass: boolean
}

type CacheEntry = {
  scan?: Scan
  signature: string
  fallbackSignature: string
  lastLoadedAt: number
  writes: number
  syncSeq: number
  error: string
  inFlight?: InFlight
  listeners: Set<() => void>
}

type FetchTarget = {
  projectId?: string
  owner: string
  root?: string
  path: string
}

const vaultCache = new Map<string, CacheEntry>()

function makeKey(projectId: string | undefined, owner: string | undefined, root: string | undefined, path: string): string | null {
  if (!owner || (!projectId && !root)) return null
  return projectId ? `project:${JSON.stringify([projectId, owner, path])}` : `native:${JSON.stringify([owner, root])}`
}

function getEntry(key: string): CacheEntry {
  let entry = vaultCache.get(key)
  if (!entry) {
    entry = { signature: '', fallbackSignature: '', lastLoadedAt: 0, writes: 0, syncSeq: 0, error: '', listeners: new Set() }
    vaultCache.set(key, entry)
  }
  return entry
}

function notify(entry: CacheEntry) {
  for (const listener of [...entry.listeners]) listener()
}

function startFetch(
  key: string,
  entry: CacheEntry,
  target: FetchTarget,
  options: { useKnownSignature: boolean; force: boolean },
) {
  const existing = entry.inFlight
  if (existing) {
    // 复用同一并发请求（StrictMode 双挂载、重复嵌入、快速切换）；强制刷新或写入后需绕过旧请求。
    if (!options.force && existing.startedWrites === entry.writes) return
    if (options.force && existing.bypass && existing.startedWrites === entry.writes) return
  }

  const controller = new AbortController()
  const startedWrites = entry.writes
  const knownSignature = options.useKnownSignature && entry.signature ? entry.signature : undefined
  entry.error = ''
  const req: InFlight = {
    promise: Promise.resolve(),
    controller,
    startedWrites,
    bypass: options.force,
  }
  entry.inFlight = req
  notify(entry)

  const request = target.projectId
    ? scanVault(target.projectId, target.owner, target.path, controller.signal, knownSignature)
    : scanNative(target.root!, target.owner, controller.signal)

  req.promise = request.then(scan => {
    if (controller.signal.aborted) return
    if (vaultCache.get(key) !== entry) return
    if (entry.inFlight !== req) return
    entry.inFlight = undefined

    if (startedWrites !== entry.writes) {
      startFetch(key, entry, target, { useKnownSignature: false, force: true })
      return
    }

    entry.lastLoadedAt = Date.now()
    entry.error = ''
    if (scan.unchanged) {
      if (scan.signature) entry.signature = scan.signature
      notify(entry)
      return
    }

    if (scan.signature) {
      const changed = !entry.scan || scan.signature !== entry.signature
      entry.signature = scan.signature
      entry.fallbackSignature = ''
      if (changed) entry.scan = scan
    } else {
      const nextFallback = JSON.stringify(scan)
      const changed = !entry.scan || nextFallback !== entry.fallbackSignature
      entry.signature = ''
      entry.fallbackSignature = nextFallback
      if (changed) entry.scan = scan
    }
    notify(entry)
  }).catch(cause => {
    if (controller.signal.aborted) return
    if (vaultCache.get(key) !== entry) return
    if (entry.inFlight !== req) return
    entry.inFlight = undefined
    entry.error = cause instanceof Error ? cause.message : '读取笔记清单失败。'
    notify(entry)
  })
}

/** 供测试清理模块级清单缓存与在途请求。 */
export function resetVaultCache() {
  for (const entry of vaultCache.values()) {
    entry.inFlight?.controller.abort()
    entry.inFlight = undefined
    entry.listeners.clear()
  }
  vaultCache.clear()
}

/** 读取并持有笔记清单（跨挂载共享缓存与并发单飞）。写入成功后先改本地副本，再重新扫描核对。 */
export function useVault(scope: BaseScopeValue | undefined, path: string, active = true) {
  const projectId = scope?.projectId, owner = scope?.owner, root = scope?.root
  const key = makeKey(projectId, owner, root, path)
  const [, bump] = useState(0)
  const mountedRef = useRef(true)
  const renderedEntryRef = useRef<{ key: string | null; scan?: Scan; error: string; inFlight?: InFlight }>({ key: null, error: '' })
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // 订阅对应缓存槽位；卸载时只摘除订阅，不中止共享的在途请求，避免 StrictMode 双发。
  useEffect(() => {
    if (!key) return
    const entry = getEntry(key)
    const listener = () => { if (mountedRef.current) bump(value => value + 1) }
    entry.listeners.add(listener)
    const prev = renderedEntryRef.current
    if (prev.key !== key || prev.scan !== entry.scan || prev.error !== entry.error || prev.inFlight !== entry.inFlight) {
      bump(value => value + 1)
    }
    return () => { entry.listeners.delete(listener) }
  }, [key])

  useEffect(() => {
    if (!active || !key || !owner) return
    const entry = getEntry(key)
    if (entry.inFlight) return
    const isFresh = Boolean(entry.scan && entry.lastLoadedAt > 0 && Date.now() - entry.lastLoadedAt < FOCUS_THROTTLE_MS)
    if (isFresh) return
    startFetch(key, entry, { projectId, owner, root, path }, { useKnownSignature: true, force: false })
  }, [active, key, projectId, owner, root, path])

  useEffect(() => {
    if (!active || !key || !owner) return
    const wake = () => {
      const entry = vaultCache.get(key)
      if (!entry) return
      if (
        document.visibilityState === 'visible'
        && !entry.inFlight
        && entry.lastLoadedAt > 0
        && Date.now() - entry.lastLoadedAt >= FOCUS_THROTTLE_MS
      ) {
        startFetch(key, entry, { projectId, owner, root, path }, { useKnownSignature: true, force: false })
      }
    }
    window.addEventListener('focus', wake)
    return () => window.removeEventListener('focus', wake)
  }, [active, key, projectId, owner, root, path])

  const refresh = useCallback(() => {
    if (!key || !owner) return
    const entry = getEntry(key)
    startFetch(key, entry, { projectId, owner, root, path }, { useKnownSignature: false, force: true })
  }, [key, projectId, owner, root, path])

  const patch = useCallback((change: (files: Scan['files']) => Scan['files']) => {
    if (!key || !owner) return
    const entry = getEntry(key)
    entry.writes++
    entry.signature = ''
    entry.fallbackSignature = ''
    if (entry.scan) entry.scan = { ...entry.scan, files: change(entry.scan.files) }
    notify(entry)
    startFetch(key, entry, { projectId, owner, root, path }, { useKnownSignature: false, force: true })
  }, [key, projectId, owner, root, path])

  /** 读取单篇最新原文后同步其 frontmatter 到内存清单；内容未变或期间发生写入则跳过，不触发全库重扫。 */
  const syncFile = useCallback((filePath: string, frontmatter: string | null, startedAt?: number) => {
    if (!key) return
    const entry = vaultCache.get(key)
    if (!entry?.scan) return
    if (startedAt !== undefined && startedAt !== entry.writes) return
    const index = entry.scan.files.findIndex(item => item.path === filePath)
    if (index < 0) return
    const target = entry.scan.files[index]
    if (normalizeFrontmatter(target.frontmatter) === normalizeFrontmatter(frontmatter)) return
    const files = entry.scan.files.slice()
    files[index] = { ...target, frontmatter }
    const scan = { ...entry.scan, files }
    entry.scan = scan
    entry.syncSeq++
    if (!entry.signature) entry.fallbackSignature = JSON.stringify(scan)
    notify(entry)
  }, [key])

  const getWriteVersion = useCallback(() => key ? (vaultCache.get(key)?.writes ?? 0) : 0, [key])

  const cached = key ? vaultCache.get(key) : undefined
  const scan = cached?.scan
  const error = cached?.error ?? ''
  renderedEntryRef.current = { key, scan, error, inFlight: cached?.inFlight }
  const loading = Boolean(active && key && (cached?.inFlight || (!scan && !error)))
  const vault = useMemo(() => scan && buildVault(scan), [scan])
  return { vault, error, loading, refresh, patch, syncFile, getWriteVersion, syncSeq: cached?.syncSeq ?? 0 }
}

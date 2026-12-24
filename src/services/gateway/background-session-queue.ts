import type { SessionPage } from './domain-api'

export const BACKGROUND_SESSION_MAX_CONCURRENCY = 2
export const BACKGROUND_SLOT_LEASE_MS = 15_000
export const DIRECTORY_SESSION_CACHE_TTL_MS = 60_000

function createAbortError() {
  return typeof DOMException !== 'undefined'
    ? new DOMException('The operation was aborted.', 'AbortError')
    : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })
}

type QueueEntry<T> = {
  run: (signal: AbortSignal) => Promise<T>
  priority: number
  seq: number
  signal?: AbortSignal
  started: boolean
  released: boolean
  settled: boolean
  resolve: (value: T) => void
  reject: (reason: unknown) => void
  onAbort?: () => void
  leaseTimer?: ReturnType<typeof setTimeout>
}

export type EnqueuedTask<T> = {
  promise: Promise<T>
  promote: (priority: number) => void
}

/**
 * 共享后台会话查询队列：限制多个后台会话/目录查询合计占用的并发连接数，
 * 优先执行当前正在查看的项目/BOT，避免占满浏览器同域连接或拖垮首屏文件与数据库加载。
 */
export class BackgroundRequestQueue {
  private pending: QueueEntry<unknown>[] = []
  private running = 0
  private seq = 0
  private pumpScheduled = false

  constructor(
    readonly maxConcurrency = BACKGROUND_SESSION_MAX_CONCURRENCY,
    readonly slotLeaseMs = BACKGROUND_SLOT_LEASE_MS,
  ) {}

  get activeCount() { return this.running }
  get pendingCount() { return this.pending.length }

  enqueueTask<T>(run: (signal: AbortSignal) => Promise<T>, options: { signal?: AbortSignal; priority?: number } = {}): EnqueuedTask<T> {
    const { signal, priority = 0 } = options
    if (signal?.aborted) {
      return { promise: Promise.reject(createAbortError()), promote: () => {} }
    }
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    const entry: QueueEntry<T> = {
      run,
      priority,
      seq: ++this.seq,
      signal,
      started: false,
      released: false,
      settled: false,
      resolve,
      reject,
    }
    if (signal) {
      const onAbort = () => {
        signal.removeEventListener('abort', onAbort)
        if (entry.leaseTimer !== undefined) {
          clearTimeout(entry.leaseTimer)
          entry.leaseTimer = undefined
        }
        if (!entry.started) {
          const idx = this.pending.indexOf(entry as QueueEntry<unknown>)
          if (idx >= 0) this.pending.splice(idx, 1)
          if (!entry.settled) {
            entry.settled = true
            entry.reject(createAbortError())
          }
          return
        }
        if (!entry.released) {
          entry.released = true
          this.running = Math.max(0, this.running - 1)
        }
        if (!entry.settled) {
          entry.settled = true
          entry.reject(createAbortError())
        }
        // 推迟到当前同步取消批次全部完成后再 pump，避免逐个 abort 时连环误发后续排队任务。
        this.schedulePump()
      }
      entry.onAbort = onAbort
      signal.addEventListener('abort', onAbort, { once: true })
    }
    this.pending.push(entry as QueueEntry<unknown>)
    this.pump()
    return {
      promise,
      promote: nextPriority => {
        if (!entry.started && nextPriority > entry.priority) entry.priority = nextPriority
      },
    }
  }

  enqueue<T>(run: (signal: AbortSignal) => Promise<T>, options?: { signal?: AbortSignal; priority?: number }): Promise<T> {
    return this.enqueueTask(run, options).promise
  }

  private schedulePump() {
    if (this.pumpScheduled) return
    this.pumpScheduled = true
    queueMicrotask(() => {
      this.pumpScheduled = false
      this.pump()
    })
  }

  private pickNext(): QueueEntry<unknown> | undefined {
    if (!this.pending.length) return undefined
    let bestIndex = 0
    for (let i = 1; i < this.pending.length; i++) {
      const current = this.pending[i]
      const best = this.pending[bestIndex]
      if (current.priority > best.priority || (current.priority === best.priority && current.seq < best.seq)) {
        bestIndex = i
      }
    }
    return this.pending.splice(bestIndex, 1)[0]
  }

  private pump() {
    while (this.running < this.maxConcurrency && this.pending.length > 0) {
      const entry = this.pickNext()
      if (!entry) break
      if (entry.signal?.aborted) {
        if (entry.onAbort) entry.signal.removeEventListener('abort', entry.onAbort)
        if (!entry.settled) {
          entry.settled = true
          entry.reject(createAbortError())
        }
        continue
      }
      entry.started = true
      this.running++
      const cleanup = () => {
        if (entry.signal && entry.onAbort) entry.signal.removeEventListener('abort', entry.onAbort)
        if (entry.leaseTimer !== undefined) {
          clearTimeout(entry.leaseTimer)
          entry.leaseTimer = undefined
        }
      }
      const finish = () => {
        cleanup()
        if (!entry.released) {
          entry.released = true
          this.running = Math.max(0, this.running - 1)
          this.pump()
        }
      }
      // 单请求卡死超过租期时仅释放并发名额，避免长期阻塞后续 BOT/项目；原请求继续等待，返回后照常交付。
      if (this.slotLeaseMs > 0 && Number.isFinite(this.slotLeaseMs)) {
        entry.leaseTimer = setTimeout(() => {
          entry.leaseTimer = undefined
          if (!entry.released) {
            entry.released = true
            this.running = Math.max(0, this.running - 1)
            this.pump()
          }
        }, this.slotLeaseMs)
      }
      let result: Promise<unknown>
      try {
        result = entry.run(entry.signal ?? new AbortController().signal)
      } catch (cause) {
        finish()
        if (!entry.settled) {
          entry.settled = true
          entry.reject(cause)
        }
        continue
      }
      result.then(
        value => {
          finish()
          if (!entry.settled) {
            entry.settled = true
            entry.resolve(value)
          }
        },
        cause => {
          finish()
          if (!entry.settled) {
            entry.settled = true
            entry.reject(cause)
          }
        },
      )
    }
  }
}

/** 固定项目补查、全局会话索引、项目目录对话共用同一条 2 并发后台队列。 */
export const sharedBackgroundSessionQueue = new BackgroundRequestQueue(BACKGROUND_SESSION_MAX_CONCURRENCY)

type DirectoryApiLike = {
  listDirectorySessionsPage: (profile: string, root: string, offset?: number, signal?: AbortSignal) => Promise<SessionPage>
}

type Waiter = {
  resolve: (page: SessionPage) => void
  reject: (cause: unknown) => void
  cleanup: () => void
}

type InFlightRecord = {
  controller: AbortController
  waiters: Set<Waiter>
  promote: (priority: number) => void
}

type DirectoryCacheRecord = {
  identity: string | number
  profile: string
  value?: SessionPage
  expiresAt: number
  inFlight?: InFlightRecord
}

const directoryCacheByApi = new WeakMap<object, Map<string, DirectoryCacheRecord>>()

function getApiCache(api: object): Map<string, DirectoryCacheRecord> {
  let map = directoryCacheByApi.get(api)
  if (!map) {
    map = new Map()
    directoryCacheByApi.set(api, map)
  }
  return map
}

/**
 * 使目录会话短时缓存失效（会话删除、改名、归档或新建后调用）。
 * 删除旧记录本身，确保变更前已在途的旧请求回包后也不会把过期数据写回缓存。
 */
export function invalidateDirectorySessionCache(
  api: object,
  filter?: { identity?: string | number; profile?: string },
) {
  const cache = directoryCacheByApi.get(api)
  if (!cache) return
  for (const [key, record] of cache) {
    if (filter?.identity !== undefined && record.identity !== filter.identity) continue
    if (filter?.profile !== undefined && record.profile !== filter.profile) continue
    cache.delete(key)
  }
}

function isCacheableDirectoryPage(page: SessionPage | null | undefined, profile: string, offset: number): page is SessionPage {
  if (!page || !Array.isArray(page.sessions) || page.notice) return false
  if (page.nextOffset !== undefined && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset)) return false
  return page.sessions.every(row => Boolean(row && row.id && row.profile === profile))
}

export type CachedDirectoryReadOptions = {
  identity?: string | number
  signal?: AbortSignal
  priority?: number
  bypassCache?: boolean
  queue?: BackgroundRequestQueue
  ttlMs?: number
  now?: () => number
}

/**
 * 经共享后台队列读取目录会话，并在同一 (api, identity, profile, root, offset) 维度做短时缓存与在途合并。
 * 切换账号（identity 变化）时完全隔离；显式刷新/重试时传 `bypassCache: true`。
 */
export function readDirectorySessionsCached(
  api: DirectoryApiLike,
  profile: string,
  root: string,
  offset = 0,
  options: CachedDirectoryReadOptions = {},
): Promise<SessionPage> {
  const {
    identity = '',
    signal,
    priority = 0,
    bypassCache = false,
    queue = sharedBackgroundSessionQueue,
    ttlMs = DIRECTORY_SESSION_CACHE_TTL_MS,
    now = Date.now,
  } = options

  if (signal?.aborted) return Promise.reject(createAbortError())

  const cache = getApiCache(api)
  const key = JSON.stringify([identity, profile, root, offset])
  let record = cache.get(key)
  if (!record) {
    record = { identity, profile, expiresAt: 0 }
    cache.set(key, record)
  }

  if (!bypassCache && record.value && now() < record.expiresAt) {
    return Promise.resolve(record.value)
  }

  const attachWaiter = (flight: InFlightRecord, detachOnEmpty: boolean): Promise<SessionPage> => {
    return new Promise<SessionPage>((resolve, reject) => {
      const waiter: Waiter = {
        resolve,
        reject,
        cleanup: () => {
          if (signal) signal.removeEventListener('abort', onAbort)
        },
      }
      const onAbort = () => {
        waiter.cleanup()
        flight.waiters.delete(waiter)
        reject(createAbortError())
        if (flight.waiters.size === 0) {
          if (detachOnEmpty && record.inFlight === flight) record.inFlight = undefined
          flight.controller.abort()
        }
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      flight.waiters.add(waiter)
    })
  }

  if (!bypassCache && record.inFlight) {
    record.inFlight.promote(priority)
    return attachWaiter(record.inFlight, true)
  }

  const controller = new AbortController()
  const waiters = new Set<Waiter>()
  const flight: InFlightRecord = {
    controller,
    waiters,
    promote: () => {},
  }
  const shared = !bypassCache
  if (shared) record.inFlight = flight

  const waiterPromise = attachWaiter(flight, shared)
  const task = queue.enqueueTask(
    taskSignal => api.listDirectorySessionsPage(profile, root, offset, taskSignal),
    { signal: controller.signal, priority },
  )
  flight.promote = task.promote

  task.promise.then(
    page => {
      if (shared && record.inFlight === flight) record.inFlight = undefined
      if (cache.get(key) === record && !controller.signal.aborted && isCacheableDirectoryPage(page, profile, offset)) {
        record.value = page
        record.expiresAt = now() + ttlMs
      }
      const snapshot = [...waiters]
      waiters.clear()
      for (const waiter of snapshot) {
        waiter.cleanup()
        waiter.resolve(page)
      }
    },
    cause => {
      if (shared && record.inFlight === flight) record.inFlight = undefined
      const snapshot = [...waiters]
      waiters.clear()
      for (const waiter of snapshot) {
        waiter.cleanup()
        waiter.reject(cause)
      }
    },
  )

  return waiterPromise
}

export type ShadowEntry = {
  text: string
  hash: string
  updatedAt: number
  docId?: string
}

export type ShadowStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const FILE_SHADOW_STORAGE_KEY = 'daydayos.fileShadows.v1'
const MAX_SHADOW_ENTRIES = 120
const DEFAULT_ECHO_TTL_MS = 10_000

/**
 * 确定性的快速内容指纹（双通道 FNV-1a，64 位十六进制字符串，无外部依赖）。
 * 仅用于本机 shadow 基线比对和防回声环，不作为密码学摘要。
 */
export function contentHash(text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

/**
 * 防回声环：本端主动写盘后记录内容指纹，短时间内文件监听或轮询读到相同指纹时视为自身写入回声。
 */
export class EchoGuard {
  private readonly records = new Map<string, Array<{ hash: string; at: number }>>()

  constructor(private readonly ttlMs = DEFAULT_ECHO_TTL_MS) {}

  record(key: string, hash: string, now = Date.now()): void {
    this.prune(now)
    const list = this.records.get(key) ?? []
    list.push({ hash, at: now })
    if (list.length > 16) list.splice(0, list.length - 16)
    this.records.set(key, list)
  }

  recordText(key: string, text: string, now = Date.now()): string {
    const hash = contentHash(text)
    this.record(key, hash, now)
    return hash
  }

  isEcho(key: string, hash: string, now = Date.now()): boolean {
    const list = this.records.get(key)
    if (!list?.length) return false
    const kept = list.filter(item => now - item.at <= this.ttlMs)
    if (kept.length) this.records.set(key, kept)
    else this.records.delete(key)
    return kept.some(item => item.hash === hash)
  }

  move(oldKey: string, newKey: string): void {
    if (oldKey === newKey) return
    const existing = this.records.get(oldKey)
    if (!existing) return
    this.records.set(newKey, existing)
    this.records.delete(oldKey)
  }

  clear(key?: string): void {
    if (key === undefined) this.records.clear()
    else this.records.delete(key)
  }

  private prune(now: number): void {
    for (const [key, list] of this.records) {
      const kept = list.filter(item => now - item.at <= this.ttlMs)
      if (kept.length) this.records.set(key, kept)
      else this.records.delete(key)
    }
  }
}

function defaultStorage(): ShadowStorage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/**
 * 本机 shadow 基线存储：记录每个文档“上次与磁盘达成一致的精确全文”。
 * 它只属于可丢弃的本地同步缓存（建议以 doc:<_id> 为键），不是另一套业务记录库。
 */
export class ShadowBaselineStore {
  private readonly storageKey: string
  private readonly storage: ShadowStorage | undefined
  private readonly memory = new Map<string, ShadowEntry>()
  private loaded = false

  constructor(options: { storage?: ShadowStorage; storageKey?: string } = {}) {
    this.storage = options.storage ?? defaultStorage()
    this.storageKey = options.storageKey ?? FILE_SHADOW_STORAGE_KEY
  }

  get(key: string): ShadowEntry | undefined {
    this.ensureLoaded()
    return this.memory.get(key)
  }

  set(key: string, text: string, docId?: string, now = Date.now()): ShadowEntry {
    this.ensureLoaded()
    const entry: ShadowEntry = {
      text,
      hash: contentHash(text),
      updatedAt: now,
      ...(docId ? { docId } : {}),
    }
    this.memory.set(key, entry)
    this.trim()
    this.persist()
    return entry
  }

  move(oldKey: string, newKey: string): void {
    if (oldKey === newKey) return
    this.ensureLoaded()
    const entry = this.memory.get(oldKey)
    if (!entry) return
    this.memory.set(newKey, entry)
    this.memory.delete(oldKey)
    this.persist()
  }

  delete(key: string): void {
    this.ensureLoaded()
    if (!this.memory.delete(key)) return
    this.persist()
  }

  keys(): string[] {
    this.ensureLoaded()
    return Array.from(this.memory.keys())
  }

  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    if (!this.storage) return
    try {
      const raw = this.storage.getItem(this.storageKey)
      if (!raw) return
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
      for (const [key, value] of Object.entries(parsed)) {
        if (!value || typeof value !== 'object') continue
        const item = value as Partial<ShadowEntry>
        if (typeof item.text !== 'string' || typeof item.hash !== 'string' || typeof item.updatedAt !== 'number') continue
        this.memory.set(key, {
          text: item.text,
          hash: item.hash,
          updatedAt: item.updatedAt,
          ...(typeof item.docId === 'string' ? { docId: item.docId } : {}),
        })
      }
    } catch {
      // Ignore corrupt cache; shadow baseline can always be rebuilt from disk.
    }
  }

  private trim(): void {
    if (this.memory.size <= MAX_SHADOW_ENTRIES) return
    const sorted = Array.from(this.memory.entries()).sort((a, b) => a[1].updatedAt - b[1].updatedAt)
    const drop = sorted.length - MAX_SHADOW_ENTRIES
    for (let i = 0; i < drop; i++) this.memory.delete(sorted[i][0])
  }

  private persist(): void {
    if (!this.storage) return
    try {
      if (this.memory.size === 0) {
        this.storage.removeItem(this.storageKey)
      } else {
        this.storage.setItem(this.storageKey, JSON.stringify(Object.fromEntries(this.memory)))
      }
    } catch {
      // Storage quota or private mode must never block editing.
    }
  }
}

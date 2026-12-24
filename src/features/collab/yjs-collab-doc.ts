/**
 * 基于真实 Y.js + y-indexeddb + @hocuspocus/provider 的 `CollabDocAdapter` 实现。
 *
 * 设计原则：
 * - 离线优先：无网络或无 Hub 权限时完全可用；浏览器环境可自动启用 `IndexeddbPersistence`。
 * - 房间结构与 `collab-protocol.ts` 及 `daydayos-hub/collab` 对齐：`Y.Map('properties')` + `Y.Text('body')`。
 * - 按 `origin` 独立 `Y.UndoManager`，确保撤回 `local` 不会回滚 AI (`agent:*`) 或外部磁盘写入。
 * - 在线同步使用插件代换的短期 `sync-ticket` 连接 Hocuspocus `/ws`，断线/登出绝不删除本地数据。
 */

import { HocuspocusProvider } from '@hocuspocus/provider'
import { IndexeddbPersistence } from 'y-indexeddb'
import * as Y from 'yjs'
import type { TextOp } from '../live-file/text-diff'
import type {
  CollabCursorRange,
  CollabDocAdapter,
  CollabDocUpdate,
  CollabOrigin,
  CollabPeer,
  CollabTransaction,
  CollabUpdateEvent,
  PropOp,
} from './collab-protocol'

export type { CollabCursorRange, CollabPeer }

/** Minimal structural type matching `y-protocols/awareness` without adding a direct package dependency. */
export interface CollabAwarenessLike {
  readonly clientID?: number
  getLocalState(): Record<string, unknown> | null
  setLocalState(state: Record<string, unknown> | null): void
  setLocalStateField(field: string, value: unknown): void
  getStates(): Map<number, Record<string, unknown>>
  on(event: 'change' | 'update', listener: (...args: unknown[]) => void): void
  off(event: 'change' | 'update', listener: (...args: unknown[]) => void): void
}

export type SeedRemoteResult = 'seeded' | 'exists' | 'fallback'

export type SeedIfEmptyOptions = {
  httpBaseUrl?: string
  ticket?: string
  seedRemote?: () => Promise<SeedRemoteResult>
}

export type SeedIfEmptyResult = 'seeded-remote' | 'seeded-local' | 'not-empty' | 'skipped'

const PEER_COLORS = [
  '#2563eb',
  '#059669',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#4f46e5',
]

export function pickPeerColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0
  }
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length]
}

function resolveAwarenessOffset(
  ydoc: Y.Doc,
  ybody: Y.Text,
  rel: unknown,
  fallback: unknown,
): number | null {
  if (rel && typeof rel === 'object') {
    try {
      const abs = Y.createAbsolutePositionFromRelativePosition(
        Y.createRelativePositionFromJSON(rel),
        ydoc,
      )
      if (abs && abs.type === ybody) {
        return Math.max(0, Math.min(abs.index, ybody.length))
      }
    } catch {
      // Ignore malformed relative position from remote peer.
    }
  }
  if (typeof fallback === 'number' && Number.isFinite(fallback)) {
    return Math.max(0, Math.min(Math.round(fallback), ybody.length))
  }
  return null
}

export type CollabSyncStatus =
  | 'offline'
  | 'connecting'
  | 'connected'
  | 'synced'
  | 'readonly'
  | 'auth-failed'
  | 'error'

export type RemoteSyncTicket = {
  ticket: string
  ws_url: string
  room_id: string
  mode: 'read' | 'write'
  role: string
  expires_at: number
}

export type YjsCollabDocOptions = {
  initial?: { body?: string; properties?: Record<string, string> }
  /** 是否在浏览器有 IndexedDB 时自动启用离线缓存（默认 true）。 */
  persistOffline?: boolean
  /** IndexedDB 数据库前缀。 */
  idbPrefix?: string
  /** 同步状态变化回调。 */
  onStatusChange?: (status: CollabSyncStatus, detail?: string) => void
  /** 可选的自定义 awareness 实例（离线单测/本地桥接用）。 */
  awareness?: CollabAwarenessLike | null
}

function applyTextOpsToYText(ytext: Y.Text, ops: TextOp[]): void {
  for (const op of ops) {
    if (op.type === 'delete') {
      if (op.length > 0 && op.pos < ytext.length) {
        const clamped = Math.min(op.length, ytext.length - op.pos)
        if (clamped > 0) ytext.delete(op.pos, clamped)
      }
    } else if (op.text) {
      const pos = Math.max(0, Math.min(op.pos, ytext.length))
      ytext.insert(pos, op.text)
    }
  }
}

export class YjsCollabDoc implements CollabDocAdapter {
  readonly roomId: string
  readonly ydoc: Y.Doc
  readonly ybody: Y.Text
  readonly yprops: Y.Map<string>

  private readonly listeners = new Set<(event: CollabUpdateEvent) => void>()
  private readonly yjsChangeListeners = new Set<(origin: unknown) => void>()
  private readonly undoManagers = new Map<CollabOrigin, Y.UndoManager>()
  private readonly onStatusChange?: (status: CollabSyncStatus, detail?: string) => void
  private readonly customAwareness: CollabAwarenessLike | null
  private readonly syncWaiters = new Set<(synced: boolean) => void>()
  private idb: IndexeddbPersistence | null = null
  private provider: HocuspocusProvider | null = null
  private status: CollabSyncStatus = 'offline'
  private _authorizedMode: 'read' | 'write' | null = null
  private _synced = false
  private _connecting = false
  private destroyed = false
  private readonly onAfterTransaction: (tx: Y.Transaction) => void

  constructor(roomId: string, options: YjsCollabDocOptions = {}) {
    this.roomId = roomId
    this.onStatusChange = options.onStatusChange
    this.customAwareness = options.awareness ?? null
    this.ydoc = new Y.Doc()
    this.ybody = this.ydoc.getText('body')
    this.yprops = this.ydoc.getMap<string>('properties')

    this.onAfterTransaction = tx => {
      if (this.destroyed || this.yjsChangeListeners.size === 0) return
      const changed = tx.changed as unknown as Map<unknown, Set<string | null>>
      if (changed.has(this.ybody) || changed.has(this.yprops)) {
        for (const listener of this.yjsChangeListeners) listener(tx.origin)
      }
    }
    this.ydoc.on('afterTransaction', this.onAfterTransaction)

    if (options.initial) {
      const initProps = options.initial.properties ?? {}
      const initBody = options.initial.body ?? ''
      if (initBody || Object.keys(initProps).length > 0) {
        this.ydoc.transact(() => {
          for (const [k, v] of Object.entries(initProps)) {
            this.yprops.set(k, v)
          }
          if (initBody) this.ybody.insert(0, initBody)
        }, 'disk-flush')
      }
    }

    if (options.persistOffline !== false && typeof indexedDB !== 'undefined') {
      const dbName = `${options.idbPrefix ?? 'daydayos-collab'}:${roomId}`
      this.idb = new IndexeddbPersistence(dbName, this.ydoc)
    }
  }

  get syncStatus(): CollabSyncStatus {
    return this.status
  }

  get awareness(): CollabAwarenessLike | null {
    return (this.provider?.awareness as unknown as CollabAwarenessLike | undefined) ?? this.customAwareness
  }

  get authorizedMode(): 'read' | 'write' | null {
    return this._authorizedMode
  }

  get isSynced(): boolean {
    return this._synced || Boolean(this.provider?.isSynced)
  }

  get hasRemoteProvider(): boolean {
    return Boolean(this.provider) || this._connecting
  }

  private resolveSyncWaiters(ok: boolean): void {
    if (this.syncWaiters.size === 0) return
    const waiters = Array.from(this.syncWaiters)
    this.syncWaiters.clear()
    for (const resolve of waiters) resolve(ok)
  }

  private waitForSync(): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(false)
    if (this.isSynced) return Promise.resolve(true)
    if (!this.hasRemoteProvider) return Promise.resolve(false)
    return new Promise(resolve => {
      this.syncWaiters.add(resolve)
    })
  }

  private setStatus(next: CollabSyncStatus, detail?: string): void {
    this.status = next
    this.onStatusChange?.(next, detail)
  }

  getPeers(): CollabPeer[] {
    const awareness = this.awareness
    if (!awareness) return []
    const localId = awareness.clientID ?? this.ydoc.clientID
    const peers: CollabPeer[] = []
    awareness.getStates().forEach((state, clientId) => {
      if (clientId === localId || !state || typeof state !== 'object') return
      const userRaw = (state as { user?: unknown }).user
      const userObj = userRaw && typeof userRaw === 'object' ? userRaw as { name?: unknown; color?: unknown } : {}
      const name = typeof userObj.name === 'string' && userObj.name.trim() ? userObj.name.trim() : `成员 ${clientId}`
      const color = typeof userObj.color === 'string' && userObj.color.trim() ? userObj.color.trim() : pickPeerColor(name)
      const cursorRaw = (state as { cursor?: unknown }).cursor
      let cursor: CollabCursorRange | null | undefined
      if (cursorRaw === null) {
        cursor = null
      } else if (cursorRaw && typeof cursorRaw === 'object') {
        const c = cursorRaw as { anchor?: unknown; head?: unknown; anchorRel?: unknown; headRel?: unknown }
        const anchor = resolveAwarenessOffset(this.ydoc, this.ybody, c.anchorRel, c.anchor)
        const head = resolveAwarenessOffset(this.ydoc, this.ybody, c.headRel, c.head)
        if (anchor !== null && head !== null) {
          cursor = { anchor, head }
        }
      }
      peers.push({ clientId, name, color, ...(cursor !== undefined ? { cursor } : {}) })
    })
    return peers
  }

  setLocalAwareness(user: { name: string; color?: string }, cursor?: CollabCursorRange | null): void {
    const awareness = this.awareness
    if (!awareness || this.destroyed) return
    const name = user.name.trim() || '成员'
    const color = user.color?.trim() || pickPeerColor(name)
    awareness.setLocalStateField('user', { name, color })
    if (cursor === null) {
      awareness.setLocalStateField('cursor', null)
    } else if (cursor !== undefined) {
      const anchor = Math.max(0, Math.min(Math.round(cursor.anchor), this.ybody.length))
      const head = Math.max(0, Math.min(Math.round(cursor.head), this.ybody.length))
      awareness.setLocalStateField('cursor', {
        anchor,
        head,
        anchorRel: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(this.ybody, anchor)),
        headRel: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(this.ybody, head)),
      })
    }
  }

  observePeers(listener: (peers: CollabPeer[]) => void): () => void {
    const awareness = this.awareness
    if (!awareness) return () => undefined
    const handle = () => {
      if (this.destroyed) return
      listener(this.getPeers())
    }
    awareness.on('change', handle)
    return () => {
      awareness.off('change', handle)
    }
  }

  /**
   * 监听所有真正修改了 `ybody` 或 `yprops` 的 Y.js 事务（含 `Y.applyUpdate` 与 Hocuspocus 远端同步），
   * 每个事务仅回调一次并携带真实 `origin`。
   */
  observeYjsChanges(listener: (origin: unknown) => void): () => void {
    this.yjsChangeListeners.add(listener)
    return () => { this.yjsChangeListeners.delete(listener) }
  }

  /**
   * 在完成首次服务端同步后，若房间仍为空且当前权限为 `write`，才用本地磁盘 `.md` 初始化房间。
   * 严禁在同步完成前写入，避免两名成员同时打开文档时重复插入正文。
   */
  async seedIfEmpty(
    initial: { body?: string; properties?: Record<string, string>; markdown?: string },
    options?: SeedIfEmptyOptions,
  ): Promise<SeedIfEmptyResult> {
    if (this.destroyed) return 'skipped'
    const synced = await this.waitForSync()
    if (!synced || this.destroyed) return 'skipped'
    if (this._authorizedMode !== 'write') return 'skipped'
    if (this.ybody.length > 0 || this.yprops.size > 0) return 'not-empty'

    const body = initial.body ?? ''
    const props = initial.properties ?? {}
    if (!body && Object.keys(props).length === 0) return 'skipped'

    if (options?.seedRemote) {
      try {
        const remote = await options.seedRemote()
        if (remote === 'seeded') return 'seeded-remote'
        if (remote === 'exists') return 'not-empty'
      } catch {
        // Fall through to guarded local seed after re-checking emptiness.
      }
    } else if (options?.httpBaseUrl && options?.ticket) {
      const endpoint = `${options.httpBaseUrl.replace(/\/+$/, '')}/rooms/seed`
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${options.ticket}`,
          },
          body: JSON.stringify({
            room_id: this.roomId,
            body,
            properties: props,
            ...(initial.markdown !== undefined ? { markdown: initial.markdown } : {}),
          }),
        })
        if (res.ok) {
          const data = await res.json().catch(() => null) as { seeded?: boolean; exists?: boolean; reason?: string } | null
          if (data?.seeded === false || data?.exists === true || data?.reason === 'already_initialized') {
            return 'not-empty'
          }
          return 'seeded-remote'
        }
        if (res.status === 409) return 'not-empty'
        if (res.status === 401 || res.status === 403) return 'skipped'
        // 404/405/5xx -> fall back to guarded local seed below.
      } catch {
        // Network or CORS issue -> fall back to guarded local seed below.
      }
    }

    if (this.destroyed || this._authorizedMode !== 'write') return 'skipped'
    if (this.ybody.length > 0 || this.yprops.size > 0) return 'not-empty'
    this.ydoc.transact(() => {
      for (const [k, v] of Object.entries(props)) {
        this.yprops.set(k, v)
      }
      if (body) this.ybody.insert(0, body)
    }, 'disk-flush')
    return 'seeded-local'
  }

  getBody(): string {
    return this.ybody.toString()
  }

  getProperty(key: string): string | undefined {
    return this.yprops.get(key)
  }

  getProperties(): Record<string, string> {
    const out: Record<string, string> = {}
    this.yprops.forEach((value, key) => {
      out[key] = value
    })
    return out
  }

  getPropertyKeys(): string[] {
    return Array.from(this.yprops.keys())
  }

  private getOrCreateUndoManager(origin: CollabOrigin): Y.UndoManager {
    let mgr = this.undoManagers.get(origin)
    if (!mgr) {
      mgr = new Y.UndoManager([this.ybody, this.yprops], {
        trackedOrigins: new Set([origin]),
        captureTimeout: 0,
      })
      this.undoManagers.set(origin, mgr)
    }
    return mgr
  }

  transact(fn: (tx: CollabTransaction) => void, origin: CollabOrigin): void {
    if (origin !== 'remote-peer' && origin !== 'disk-flush') {
      this.getOrCreateUndoManager(origin)
    }
    const textOps: TextOp[] = []
    const propOps: PropOp[] = []

    this.ydoc.transact(() => {
      const tx: CollabTransaction = {
        applyTextOps: ops => {
          if (!ops.length) return
          applyTextOpsToYText(this.ybody, ops)
          textOps.push(...ops)
        },
        setProperty: (key, value) => {
          if (this.yprops.get(key) === value) return
          this.yprops.set(key, value)
          propOps.push({ type: 'set_prop', key, value })
        },
        deleteProperty: key => {
          if (!this.yprops.has(key)) return
          this.yprops.delete(key)
          propOps.push({ type: 'delete_prop', key })
        },
      }
      fn(tx)
    }, origin)

    if (!textOps.length && !propOps.length) return
    const event: CollabUpdateEvent = { origin, textOps, propOps, timestamp: Date.now() }
    for (const listener of this.listeners) listener(event)
  }

  observe(listener: (event: CollabUpdateEvent) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  undoOrigin(origin: CollabOrigin): boolean {
    const mgr = this.undoManagers.get(origin)
    if (!mgr || mgr.undoStack.length === 0) return false
    const beforeBody = this.getBody()
    const beforeProps = this.getProperties()
    mgr.undo()
    const afterBody = this.getBody()
    const afterProps = this.getProperties()
    const changed = beforeBody !== afterBody || JSON.stringify(beforeProps) !== JSON.stringify(afterProps)
    if (changed) {
      const event: CollabUpdateEvent = { origin, textOps: [], propOps: [], timestamp: Date.now() }
      for (const listener of this.listeners) listener(event)
    }
    return changed
  }

  /** 原生 Y.js 状态向量编码（用于跨 YjsCollabDoc 离线增量同步）。 */
  encodeYjsStateVector(): Uint8Array {
    return Y.encodeStateVector(this.ydoc)
  }

  encodeYjsUpdate(stateVector?: Uint8Array): Uint8Array {
    return Y.encodeStateAsUpdate(this.ydoc, stateVector)
  }

  applyYjsUpdate(update: Uint8Array, origin: CollabOrigin = 'remote-peer'): void {
    Y.applyUpdate(this.ydoc, update, origin)
    const event: CollabUpdateEvent = { origin, textOps: [], propOps: [], timestamp: Date.now() }
    for (const listener of this.listeners) listener(event)
  }

  // CollabDocAdapter 的轻量兼容方法（真实 Y.js 同步应走 encodeYjsUpdate / HocuspocusProvider）。
  getStateVector(): Record<string, number> {
    const map = Y.decodeStateVector(Y.encodeStateVector(this.ydoc))
    const out: Record<string, number> = {}
    map.forEach((clock, clientId) => { out[String(clientId)] = clock })
    return out
  }

  getUpdatesSince(_stateVector: Record<string, number>): CollabDocUpdate[] {
    return []
  }

  applyRemoteUpdate(update: CollabDocUpdate): boolean {
    this.transact(tx => {
      tx.applyTextOps(update.textOps)
      for (const op of update.propOps) {
        if (op.type === 'set_prop') tx.setProperty(op.key, op.value)
        else tx.deleteProperty(op.key)
      }
    }, 'remote-peer')
    return true
  }

  /**
   * 接入远端 Hocuspocus 实时协同网关。断线或鉴权失败时仅切换状态，不丢弃本地内容。
   */
  async connectRemote(options: {
    wsUrl?: string
    roomId?: string
    getTicket: () => Promise<RemoteSyncTicket>
    WebSocketPolyfill?: unknown
  }): Promise<HocuspocusProvider> {
    this.disconnectRemote()
    this._connecting = true
    this._synced = false
    this.setStatus('connecting')
    let initialTicket: RemoteSyncTicket
    try {
      initialTicket = await options.getTicket()
    } catch (error) {
      this._connecting = false
      this.resolveSyncWaiters(false)
      this.setStatus('error', error instanceof Error ? error.message : String(error))
      throw error
    }
    if (this.destroyed) {
      this._connecting = false
      this.resolveSyncWaiters(false)
      throw new Error('Collab doc destroyed before connect completed')
    }
    this._authorizedMode = initialTicket.mode
    const targetUrl = options.wsUrl ?? initialTicket.ws_url
    const targetRoom = options.roomId ?? initialTicket.room_id

    const provider = new HocuspocusProvider({
      url: targetUrl,
      name: targetRoom,
      document: this.ydoc,
      token: async () => (await options.getTicket()).ticket,
      ...(options.WebSocketPolyfill ? { WebSocketPolyfill: options.WebSocketPolyfill } : {}),
      onStatus: ({ status }) => {
        if (this.destroyed) return
        if (status === 'connecting') this.setStatus('connecting')
        else if (status === 'connected') this.setStatus(provider.authorizedScope === 'readonly' ? 'readonly' : 'connected')
        else {
          this._synced = false
          this.setStatus('offline')
        }
      },
      onAuthenticated: ({ scope }) => {
        if (this.destroyed) return
        this._authorizedMode = scope === 'readonly' ? 'read' : 'write'
        this.setStatus(scope === 'readonly' ? 'readonly' : 'connected')
      },
      onAuthenticationFailed: ({ reason }) => {
        if (this.destroyed) return
        this._authorizedMode = null
        this._synced = false
        this.resolveSyncWaiters(false)
        this.setStatus('auth-failed', reason)
      },
      onSynced: ({ state }) => {
        if (this.destroyed) return
        if (state) {
          this._synced = true
          this.setStatus(provider.authorizedScope === 'readonly' ? 'readonly' : 'synced')
          this.resolveSyncWaiters(true)
        }
      },
      onDisconnect: () => {
        if (this.destroyed) return
        this._synced = false
        this.resolveSyncWaiters(false)
        this.setStatus('offline')
      },
    })
    this.provider = provider
    this._connecting = false
    return provider
  }

  disconnectRemote(): void {
    this._connecting = false
    this._synced = false
    this._authorizedMode = null
    this.resolveSyncWaiters(false)
    if (this.provider) {
      this.provider.destroy()
      this.provider = null
    }
    if (this.status !== 'offline') {
      this.setStatus('offline')
    }
  }

  destroy(): void {
    this.destroyed = true
    this.ydoc.off('afterTransaction', this.onAfterTransaction)
    this.disconnectRemote()
    if (this.idb) {
      void this.idb.destroy()
      this.idb = null
    }
    for (const mgr of this.undoManagers.values()) mgr.destroy()
    this.undoManagers.clear()
    this.ydoc.destroy()
    this.listeners.clear()
    this.yjsChangeListeners.clear()
  }
}

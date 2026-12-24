/**
 * Y.js 协同文档协议与本地桥接层（零外部依赖）。
 *
 * 设计目标：
 * - 房间 ID 绑定文档 `_id`（`doc:<_id>`），改名或移动文件不断房；无 `_id` 的标准文件退回 `path:<规范化路径>`。
 * - 将 Markdown 拆为 `properties`（对应 `Y.Map`）与 `body`（对应 `Y.Text`），复用 split-body 语义。
 * - 所有变更携带 `origin`（local / agent:<botId> / external-disk / disk-flush / remote-peer），支持按来源独立撤销。
 * - 外部磁盘修改必须先经 `EchoGuard` 与 `shadow` + `mergeStructuredMarkdown`（diff3），干净合并后再转增量 op 注入。
 * - 后续接入真实 `yjs` + `y-codemirror.next` + `Hocuspocus` sidecar 时，只需实现 `CollabDocAdapter`。
 */

import { EchoGuard, ShadowBaselineStore, contentHash } from '../live-file/shadow-store'
import { mergeStructuredMarkdown, splitLosslessFrontMatter } from '../live-file/structured-merge'
import { applyTextOps, computeTextDiff, type TextOp } from '../live-file/text-diff'

export type CollabCursorRange = {
  anchor: number
  head: number
}

export type CollabPeer = {
  clientId: number
  name: string
  color: string
  cursor?: CollabCursorRange | null
}

export type CollabOrigin =
  | 'local'
  | `agent:${string}`
  | 'external-disk'
  | 'disk-flush'
  | 'remote-peer'

export type PropOp =
  | { type: 'set_prop'; key: string; value: string }
  | { type: 'delete_prop'; key: string }

export type DocPatchOp =
  | { op: 'replace_text'; target: string; replacement: string; all?: boolean }
  | { op: 'append'; text: string }
  | { op: 'set_prop'; key: string; value: string }
  | { op: 'delete_prop'; key: string }

export type CollabUpdateEvent = {
  origin: CollabOrigin
  textOps: TextOp[]
  propOps: PropOp[]
  timestamp: number
}

export type CollabSnapshot = {
  roomId: string
  properties: Record<string, string>
  body: string
  bom: string
  newline: string
  closing: string
  trailing: string
  leadingComments: string
}

export type CollabDocUpdate = {
  clientId: string
  clock: number
  origin: CollabOrigin
  textOps: TextOp[]
  propOps: PropOp[]
  timestamp: number
}

/**
 * 可插拔的协同文档内核接口（Y.js `Y.Doc` 或测试/本地离线用的 `InMemoryCollabDoc`）。
 */
export interface CollabDocAdapter {
  readonly roomId: string
  getBody(): string
  getProperty(key: string): string | undefined
  getProperties(): Record<string, string>
  getPropertyKeys(): string[]
  transact(fn: (tx: CollabTransaction) => void, origin: CollabOrigin): void
  observe(listener: (event: CollabUpdateEvent) => void): () => void
  /** 按指定来源（例如只撤回 `local` 或某个 `agent:bot`）撤销最近一步变更。 */
  undoOrigin(origin: CollabOrigin): boolean
  /** 导出自上次向量以来的增量更新（对齐 Y.encodeStateAsUpdate / state vector）。 */
  getUpdatesSince(stateVector: Record<string, number>): CollabDocUpdate[]
  getStateVector(): Record<string, number>
  applyRemoteUpdate(update: CollabDocUpdate): boolean
}

export interface CollabTransaction {
  applyTextOps(ops: TextOp[]): void
  setProperty(key: string, value: string): void
  deleteProperty(key: string): void
}

/** 稳定房间 ID：优先用文档 `_id`，避免改名/移动导致房间断裂。 */
export function roomIdForDoc(docId: string | undefined, fallbackPath: string): string {
  const cleanId = docId?.trim()
  if (cleanId) return `doc:${cleanId}`
  return `path:${fallbackPath.replace(/\\/g, '/').replace(/\/+/g, '/')}`
}

type DocMeta = {
  bom: string
  newline: string
  closing: string
  trailing: string
  leadingComments: string
}

const DEFAULT_META: DocMeta = {
  bom: '',
  newline: '\n',
  closing: '---',
  trailing: '\n',
  leadingComments: '',
}

function parseMarkdownForCollab(text: string): { meta: DocMeta; props: Record<string, string>; propOrder: string[]; body: string } {
  const parsed = splitLosslessFrontMatter(text)
  if (!parsed) {
    return {
      meta: {
        ...DEFAULT_META,
        bom: text.startsWith('\uFEFF') ? '\uFEFF' : '',
        newline: text.includes('\r\n') ? '\r\n' : '\n',
      },
      props: {},
      propOrder: [],
      body: text.startsWith('\uFEFF') ? text.slice(1) : text,
    }
  }
  const props: Record<string, string> = {}
  const propOrder: string[] = []
  for (const entry of parsed.entries) {
    props[entry.key] = entry.raw
    propOrder.push(entry.key)
  }
  return {
    meta: {
      bom: parsed.bom,
      newline: parsed.newline,
      closing: parsed.closing,
      trailing: parsed.trailing,
      leadingComments: parsed.leadingComments,
    },
    props,
    propOrder,
    body: parsed.body,
  }
}

function serializeCollabMarkdown(meta: DocMeta, props: Record<string, string>, order: string[], body: string): string {
  const keys = [
    ...order.filter(key => Object.prototype.hasOwnProperty.call(props, key)),
    ...Object.keys(props).filter(key => !order.includes(key)),
  ]
  if (!keys.length && !meta.leadingComments) {
    return meta.bom + body
  }
  const block = meta.leadingComments + keys.map(key => {
    const raw = props[key]
    return raw.endsWith('\n') ? raw : `${raw}${meta.newline}`
  }).join('')
  return `${meta.bom}---${meta.newline}${block}${meta.closing}${meta.trailing || meta.newline}${body}`
}

function propLine(key: string, value: string, newline: string): string {
  return `${key}: ${value}${newline}`
}

function computePropDiff(before: Record<string, string>, after: Record<string, string>): PropOp[] {
  const ops: PropOp[] = []
  for (const key of Object.keys(before)) {
    if (!Object.prototype.hasOwnProperty.call(after, key)) {
      ops.push({ type: 'delete_prop', key })
    }
  }
  for (const [key, value] of Object.entries(after)) {
    if (before[key] !== value) {
      ops.push({ type: 'set_prop', key, value })
    }
  }
  return ops
}

type UndoRecord = {
  origin: CollabOrigin
  beforeBody: string
  beforeProps: Record<string, string>
}

/**
 * 零依赖内存协同文档参考实现（模拟 Y.Map + Y.Text + origin 撤销隔离 + 离线增量同步向量）。
 */
export class InMemoryCollabDoc implements CollabDocAdapter {
  readonly roomId: string
  private readonly clientId: string
  private body: string
  private props: Record<string, string>
  private readonly listeners = new Set<(event: CollabUpdateEvent) => void>()
  private readonly undoStack: UndoRecord[] = []
  private readonly updateLog: CollabDocUpdate[] = []
  private readonly vector: Record<string, number> = {}
  private clock = 0

  constructor(
    roomId: string,
    initial: { body?: string; properties?: Record<string, string> } = {},
    clientId = `client_${Math.random().toString(36).slice(2, 8)}`,
  ) {
    this.roomId = roomId
    this.clientId = clientId
    this.body = initial.body ?? ''
    this.props = { ...(initial.properties ?? {}) }
  }

  getBody(): string { return this.body }
  getProperty(key: string): string | undefined { return this.props[key] }
  getProperties(): Record<string, string> { return { ...this.props } }
  getPropertyKeys(): string[] { return Object.keys(this.props) }

  transact(fn: (tx: CollabTransaction) => void, origin: CollabOrigin): void {
    const beforeBody = this.body
    const beforeProps = { ...this.props }
    const textOps: TextOp[] = []
    const propOps: PropOp[] = []

    const tx: CollabTransaction = {
      applyTextOps: ops => {
        if (!ops.length) return
        this.body = applyTextOps(this.body, ops)
        textOps.push(...ops)
      },
      setProperty: (key, value) => {
        if (this.props[key] === value) return
        this.props[key] = value
        propOps.push({ type: 'set_prop', key, value })
      },
      deleteProperty: key => {
        if (!Object.prototype.hasOwnProperty.call(this.props, key)) return
        delete this.props[key]
        propOps.push({ type: 'delete_prop', key })
      },
    }

    fn(tx)
    if (!textOps.length && !propOps.length) return

    const timestamp = Date.now()
    if (origin !== 'remote-peer' && origin !== 'disk-flush') {
      this.undoStack.push({ origin, beforeBody, beforeProps })
      if (this.undoStack.length > 200) this.undoStack.shift()
    }
    this.clock += 1
    this.vector[this.clientId] = this.clock
    this.updateLog.push({
      clientId: this.clientId,
      clock: this.clock,
      origin,
      textOps,
      propOps,
      timestamp,
    })
    const event: CollabUpdateEvent = { origin, textOps, propOps, timestamp }
    for (const listener of this.listeners) listener(event)
  }

  observe(listener: (event: CollabUpdateEvent) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  undoOrigin(origin: CollabOrigin): boolean {
    let idx = -1
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      if (this.undoStack[i].origin === origin) { idx = i; break }
    }
    if (idx < 0) return false
    const record = this.undoStack.splice(idx, 1)[0]
    const textOps = computeTextDiff(this.body, record.beforeBody)
    const propOps = computePropDiff(this.props, record.beforeProps)
    if (!textOps.length && !propOps.length) return false
    this.body = record.beforeBody
    this.props = { ...record.beforeProps }
    const event: CollabUpdateEvent = { origin, textOps, propOps, timestamp: Date.now() }
    for (const listener of this.listeners) listener(event)
    return true
  }

  getStateVector(): Record<string, number> {
    return { ...this.vector }
  }

  getUpdatesSince(stateVector: Record<string, number>): CollabDocUpdate[] {
    return this.updateLog.filter(update => update.clock > (stateVector[update.clientId] ?? 0))
  }

  applyRemoteUpdate(update: CollabDocUpdate): boolean {
    const seen = this.vector[update.clientId] ?? 0
    if (update.clock <= seen) return false
    this.body = applyTextOps(this.body, update.textOps)
    for (const op of update.propOps) {
      if (op.type === 'set_prop') this.props[op.key] = op.value
      else delete this.props[op.key]
    }
    this.vector[update.clientId] = update.clock
    this.updateLog.push(update)
    const event: CollabUpdateEvent = {
      origin: 'remote-peer',
      textOps: update.textOps,
      propOps: update.propOps,
      timestamp: update.timestamp,
    }
    for (const listener of this.listeners) listener(event)
    return true
  }
}

export type ExternalIngestResult =
  | { status: 'ignored-echo' | 'unchanged' }
  | { status: 'merged' | 'reloaded'; text: string; textOps: TextOp[]; propOps: PropOp[] }
  | { status: 'conflict'; mine: string; theirs: string; conflicts: number; frontmatterConflicts?: string[]; bodyConflicts?: number }

/**
 * 协调「人 / AI Agent / 外部磁盘软件 / Y.js 房间」的单文档桥接器。
 */
export class CollabRoomBridge {
  readonly doc: CollabDocAdapter
  readonly shadow: ShadowBaselineStore
  readonly echoGuard: EchoGuard
  private meta: DocMeta
  private propOrder: string[]

  constructor(options: {
    docId?: string
    path: string
    initialText: string
    adapter?: CollabDocAdapter
    shadow?: ShadowBaselineStore
    echoGuard?: EchoGuard
  }) {
    const roomId = roomIdForDoc(options.docId, options.path)
    const parsed = parseMarkdownForCollab(options.initialText)
    this.meta = parsed.meta
    this.propOrder = parsed.propOrder
    this.doc = options.adapter ?? new InMemoryCollabDoc(roomId, { body: parsed.body, properties: parsed.props })
    this.shadow = options.shadow ?? new ShadowBaselineStore()
    this.echoGuard = options.echoGuard ?? new EchoGuard()
    if (!this.shadow.get(roomId)) {
      this.shadow.set(roomId, options.initialText, options.docId)
    }
  }

  get roomId(): string { return this.doc.roomId }

  /** 当前协同文档序列化为标准磁盘 `.md` 文本。 */
  toMarkdown(): string {
    return serializeCollabMarkdown(this.meta, this.doc.getProperties(), this.propOrder, this.doc.getBody())
  }

  /** 本端用户编辑正文（计算最小 diff 后提交 `origin='local'` 事务）。 */
  applyLocalBodyEdit(nextBody: string): TextOp[] {
    const ops = computeTextDiff(this.doc.getBody(), nextBody)
    if (!ops.length) return []
    this.doc.transact(tx => tx.applyTextOps(ops), 'local')
    return ops
  }

  /** AI Agent 结构化补丁（直接复用阶段 3 操作语义，提交 `origin='agent:<botId>'` 事务）。 */
  applyAgentPatch(botId: string, ops: DocPatchOp[]): { ok: true; applied: number } | { ok: false; error: string } {
    const origin: CollabOrigin = `agent:${botId}`
    let draftBody = this.doc.getBody()
    const draftProps = this.doc.getProperties()

    for (const op of ops) {
      if (op.op === 'replace_text') {
        if (!op.target) return { ok: false, error: 'replace_text 必须提供非空 target。' }
        const count = draftBody.split(op.target).length - 1
        if (count === 0) return { ok: false, error: 'replace_text 未找到匹配文本。' }
        if (count > 1 && !op.all) return { ok: false, error: `replace_text 匹配到 ${count} 处，存在歧义。` }
        draftBody = op.all ? draftBody.split(op.target).join(op.replacement) : draftBody.replace(op.target, op.replacement)
      } else if (op.op === 'append') {
        const normalized = op.text.replace(/\r\n/g, '\n').replace(/\n/g, this.meta.newline)
        const sep = !draftBody || draftBody.endsWith('\n') || !normalized || normalized.startsWith('\n') ? '' : this.meta.newline
        draftBody += sep + normalized
      } else if (op.op === 'set_prop') {
        if (!op.key || op.key === '_id') return { ok: false, error: '不允许通过协同补丁修改系统 _id。' }
        draftProps[op.key] = propLine(op.key, op.value, this.meta.newline)
        if (!this.propOrder.includes(op.key)) this.propOrder.push(op.key)
      } else if (op.op === 'delete_prop') {
        if (!op.key || op.key === '_id') return { ok: false, error: '不允许通过协同补丁删除系统 _id。' }
        delete draftProps[op.key]
      }
    }

    const textOps = computeTextDiff(this.doc.getBody(), draftBody)
    const propOps = computePropDiff(this.doc.getProperties(), draftProps)
    this.doc.transact(tx => {
      tx.applyTextOps(textOps)
      for (const p of propOps) {
        if (p.type === 'set_prop') tx.setProperty(p.key, p.value)
        else tx.deleteProperty(p.key)
      }
    }, origin)
    return { ok: true, applied: ops.length }
  }

  /** 将当前协同态单点刷回磁盘（记录 shadow 与 EchoGuard，阻断回声环）。 */
  async flushToDisk(writeDisk: (text: string) => Promise<void>): Promise<string> {
    const markdown = this.toMarkdown()
    await writeDisk(markdown)
    this.shadow.set(this.roomId, markdown)
    this.echoGuard.recordText(this.roomId, markdown)
    return markdown
  }

  /** 吸收外部软件（Obsidian / VS Code / Finder）对磁盘 `.md` 的修改。 */
  ingestExternalDisk(diskText: string): ExternalIngestResult {
    const hash = contentHash(diskText)
    if (this.echoGuard.isEcho(this.roomId, hash)) {
      return { status: 'ignored-echo' }
    }
    const localText = this.toMarkdown()
    if (diskText === localText) {
      this.shadow.set(this.roomId, diskText)
      return { status: 'unchanged' }
    }
    const baseText = this.shadow.get(this.roomId)?.text ?? localText
    if (localText === baseText) {
      const parsed = parseMarkdownForCollab(diskText)
      const textOps = computeTextDiff(this.doc.getBody(), parsed.body)
      const propOps = computePropDiff(this.doc.getProperties(), parsed.props)
      this.meta = parsed.meta
      this.propOrder = parsed.propOrder
      this.doc.transact(tx => {
        tx.applyTextOps(textOps)
        for (const p of propOps) {
          if (p.type === 'set_prop') tx.setProperty(p.key, p.value)
          else tx.deleteProperty(p.key)
        }
      }, 'external-disk')
      this.shadow.set(this.roomId, diskText)
      return { status: 'reloaded', text: diskText, textOps, propOps }
    }

    const merged = mergeStructuredMarkdown(baseText, localText, diskText)
    if (!merged.clean) {
      return {
        status: 'conflict',
        mine: merged.mine,
        theirs: merged.theirs,
        conflicts: merged.conflicts,
        frontmatterConflicts: merged.frontmatterConflicts,
        bodyConflicts: merged.bodyConflicts,
      }
    }

    const parsedMerged = parseMarkdownForCollab(merged.text)
    const textOps = computeTextDiff(this.doc.getBody(), parsedMerged.body)
    const propOps = computePropDiff(this.doc.getProperties(), parsedMerged.props)
    this.meta = parsedMerged.meta
    this.propOrder = parsedMerged.propOrder
    this.doc.transact(tx => {
      tx.applyTextOps(textOps)
      for (const p of propOps) {
        if (p.type === 'set_prop') tx.setProperty(p.key, p.value)
        else tx.deleteProperty(p.key)
      }
    }, 'external-disk')
    this.shadow.set(this.roomId, diskText)
    return { status: 'merged', text: merged.text, textOps, propOps }
  }
}

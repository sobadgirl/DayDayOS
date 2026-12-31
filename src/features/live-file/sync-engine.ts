import { type LiveFileDraftStore, type PendingFileDraft } from './draft-store'
import { mergeThreeWay } from './merge'
import { contentHash, type EchoGuard, type ShadowBaselineStore } from './shadow-store'
import { mergeStructuredMarkdown } from './structured-merge'
import { previewTooLarge, textExceedsWriteLimit, textWriteTooLarge } from '../../domain/file-limits'
import { hasDecodeLoss } from './text-format'
import { FileReadError } from '../../services/file-read'
import { FileWriteError } from '../../services/write-text'

/**
 * 实时编辑的同步引擎（与界面无关）。
 *
 * 三份内容：base 为上次与磁盘一致的版本，local 为编辑器内容，disk 为最近读到的磁盘内容。
 * - 自动保存：停止输入 debounce 后保存，连续输入最多 maxWait 保存一次。
 * - 每次写入前重读磁盘；磁盘不等于 base 时先合并，不盲目覆盖。
 * - 外部修改：本地未改则直接载入；改的不是同一处则自动合并；改到同一处进入冲突，暂停自动保存。
 * - 写入回执未知（断网、超时）时先读磁盘核对，不直接重发。
 *
 * Hermes write-text 不支持“磁盘未变才写入”，重读与写入之间仍有极短窗口，不能宣称原子事务。
 */

export type DiskSnapshot = { text: string; path?: string; byteSize?: number; localScope?: string; truncated?: boolean; binary?: boolean }
export type DiskStat = { stamp?: string; mtimeMs?: number; size?: number }
export type LiveFileIo = {
  /** 读取磁盘最新内容；文件不存在时返回 null。临时失败直接抛错。 */
  read: () => Promise<DiskSnapshot | null>
  /** 轻量检查文件元信息；返回 null 表示已删除，返回 undefined 表示不支持、回退到 read。 */
  stat?: () => Promise<DiskStat | null | undefined>
  /** 整体写入。带数字 status 的错误表示服务端明确拒绝；不带 status 表示结果未知。 */
  write: (text: string) => Promise<void>
}

export type LiveFileStatus = 'saved' | 'pending' | 'saving' | 'conflict' | 'error' | 'missing' | 'readonly'
export type LiveFileConflict = {
  /** 非冲突部分已合并，冲突处取本地。 */
  mine: string
  /** 非冲突部分已合并，冲突处取磁盘。 */
  theirs: string
  /** 发现冲突时的磁盘全文，作为解决后的新基线。 */
  disk: string
  count: number
}
export type LiveFileState = {
  status: LiveFileStatus
  /** 编辑器当前内容（磁盘格式）。 */
  text: string
  notice?: { kind: 'reloaded' | 'merged'; at: number }
  conflict?: LiveFileConflict
  error?: string
  /** 自动重试的时间点；为空表示需要手动重试。 */
  retryAt?: number
  readonlyReason?: string
  savedAt?: number
}
export type LiveFileOptions = {
  localScope?: string
  debounceMs?: number
  maxWaitMs?: number
  retryDelaysMs?: number[]
  /** Markdown 文件开启结构化三方合并（YAML 按字段合并，正文按行 diff3）。 */
  structured?: boolean
  /** 可选的本机 shadow 基线存储，配合 shadowKey 使用。 */
  shadow?: ShadowBaselineStore
  shadowKey?: string
  /** 可选的防回声环记录器。 */
  echoGuard?: EchoGuard
  /** 可选的未完成写入临时恢复草稿存储（通常为 sessionStorage），配合 draftKey 使用。 */
  draftStore?: LiveFileDraftStore
  draftKey?: string
  /** 构造时是否从 draftStore 恢复未完成写入（默认当提供 draftStore 与 draftKey 时开启）。 */
  restoreDraft?: boolean
}

export const httpStatusOf = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' ? status : undefined
}

function describeFailure(error: unknown, status: number | undefined) {
  if (error instanceof FileReadError || error instanceof FileWriteError) return error.message
  if (status === undefined) return '暂时无法确认保存结果，请保留当前编辑内容。'
  if (status === 401) return '身份验证失败，请重新连接 Hermes 后再保存。（HTTP 401）'
  if (status === 403) return 'Hermes 拒绝了本次操作，请核对当前账号的访问权限。（HTTP 403）'
  if (status === 413) return textWriteTooLarge
  if (status >= 500) return `Hermes 暂时无法完成保存。（HTTP ${status}）`
  return error instanceof Error && error.message ? error.message : '保存失败。'
}

export class LiveFileSync {
  private base: string
  private local: string
  private state: LiveFileState
  private readonly listeners = new Set<() => void>()
  private readonly remoteListeners = new Set<(text: string) => void>()
  private chain: Promise<void> = Promise.resolve()
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private pendingSince: number | undefined
  private composing = false
  private recheckAfterCompose = false
  private flushAfterCompose = false
  private checkQueued = false
  private saveQueued = false
  private retries = 0
  private closed = false
  /** 回执未知、核对时也没读到的那次写入；之后在磁盘上看到它就当作自己的写入。 */
  private unconfirmed: string | undefined
  /** 上次确认与磁盘一致时的元信息指纹，供轮询先走 stat 短路。 */
  private lastStatStamp: string | undefined
  private readonly localScope?: string
  private readonly debounceMs: number
  private readonly maxWaitMs: number
  private readonly retryDelaysMs: number[]
  private readonly structured: boolean
  private readonly shadow: ShadowBaselineStore | undefined
  private readonly shadowKey: string | undefined
  private readonly echoGuard: EchoGuard | undefined
  private readonly draftStore: LiveFileDraftStore | undefined
  private readonly draftKey: string | undefined
  /** 尚未完成恢复的临时草稿；恢复完成前任何路径都不得清理或覆盖它。 */
  private pendingDraft: PendingFileDraft | undefined

  constructor(initial: string, private readonly io: LiveFileIo, options: LiveFileOptions = {}) {
    this.localScope = options.localScope
    this.base = initial
    this.local = initial
    this.state = { status: 'saved', text: initial }
    this.debounceMs = options.debounceMs ?? 800
    this.maxWaitMs = options.maxWaitMs ?? 5000
    this.retryDelaysMs = options.retryDelaysMs ?? [2000, 5000, 10000, 30000]
    this.structured = Boolean(options.structured)
    this.shadow = options.shadow
    this.shadowKey = options.shadowKey
    this.echoGuard = options.echoGuard
    this.draftStore = options.draftStore
    this.draftKey = options.draftKey
    if (this.shadow && this.shadowKey) this.shadow.set(this.shadowKey, initial)
    if (this.draftStore && this.draftKey && options.restoreDraft !== false) {
      const pending = this.draftStore.get(this.draftKey)
      if (pending && (pending.local !== pending.base || pending.staged !== undefined)) {
        this.pendingDraft = pending
        void this.enqueue(() => this.recoverDraft())
      }
    }
  }

  private mergeTexts(base: string, mine: string, theirs: string) {
    return this.structured
      ? mergeStructuredMarkdown(base, mine, theirs)
      : mergeThreeWay(base, mine, theirs)
  }

  private recordDiskSync(text: string, withEcho = false) {
    if (this.shadow && this.shadowKey) this.shadow.set(this.shadowKey, text)
    if (withEcho && this.echoGuard && this.shadowKey) this.echoGuard.recordText(this.shadowKey, text)
  }

  private persistDraft() {
    if (!this.draftStore || !this.draftKey) return
    const { status } = this.state
    if (status === 'missing' || status === 'readonly') return
    if (this.pendingDraft) {
      const draft = this.pendingDraft
      if (this.local === this.base) {
        this.draftStore.set(this.draftKey, draft)
        return
      }
      const combined = this.mergeTexts(draft.base, this.local, draft.local)
      if (combined.clean) {
        this.draftStore.set(this.draftKey, { base: draft.base, local: combined.text, savedAt: Date.now() })
      } else {
        this.draftStore.set(this.draftKey, { base: draft.base, local: draft.local, staged: this.local, savedAt: Date.now() })
      }
      return
    }
    if (status === 'conflict') return
    if (this.local === this.base) {
      this.draftStore.remove(this.draftKey)
      return
    }
    this.draftStore.set(this.draftKey, { base: this.base, local: this.local, savedAt: Date.now() })
  }

  private clearDraft() {
    if (!this.draftStore || !this.draftKey || this.pendingDraft) return
    this.draftStore.remove(this.draftKey)
  }

  /** 同步把当前未落盘内容暂存到 sessionStorage（如 pagehide / beforeunload 时调用）。 */
  saveDraftNow() {
    if (this.closed) return
    this.persistDraft()
  }

  getState = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  /** 引擎替换了内容（载入外部修改、合并、冲突处理），编辑器需要同步显示。 */
  onRemote(listener: (text: string) => void) {
    this.remoteListeners.add(listener)
    return () => { this.remoteListeners.delete(listener) }
  }
  /** 有内容还没写进磁盘（含尚未完成恢复的临时草稿）。 */
  hasUnsavedText() { return this.local !== this.base || Boolean(this.pendingDraft) }

  /** 写入期间用户可能撤销到原文。仍须等写入或回执核对结束，才能释放同步引擎。 */
  needsRetention() {
    const { status } = this.state
    return this.hasUnsavedText() || status === 'pending' || status === 'saving' || status === 'conflict'
      || (status === 'error' && this.unconfirmed !== undefined)
  }

  /** 编辑器内容变化（磁盘格式）。 */
  edit(text: string) {
    if (text === this.local) return
    this.local = text
    const { status } = this.state
    if (status === 'conflict' || status === 'missing' || status === 'readonly' || status === 'error') {
      this.set({ text })
      if (this.pendingDraft) this.persistDraft()
      return
    }
    this.pendingSince ??= Date.now()
    this.set({ text, status: status === 'saving' ? 'saving' : 'pending' })
    this.scheduleSave()
  }

  /** 能否由界面直接改内容；冲突、出错、删除或只读时不能。 */
  canReplace() { const { status } = this.state; return status === 'saved' || status === 'pending' || status === 'saving' }

  /** 编辑器之外的一次性修改（例如数据库视图设置、属性面板、复选框）：同步暂存草稿并立即开始保存，连续多次合并。 */
  replace(text: string) {
    if (!this.canReplace() || text === this.local) return
    this.local = text
    const { status } = this.state
    this.pendingSince ??= Date.now()
    this.set({ text, status: status === 'saving' ? 'saving' : 'pending' })
    this.emitRemote(text)
    this.persistDraft()
    if (this.composing) {
      this.flushAfterCompose = true
      return
    }
    void this.flush()
  }

  /** 输入法组字期间不保存、不载入外部修改。 */
  setComposing(value: boolean) {
    this.composing = value
    if (value) return
    const shouldFlush = this.flushAfterCompose
    this.flushAfterCompose = false
    if (this.recheckAfterCompose) {
      this.recheckAfterCompose = false
      void this.check()
    }
    if (this.state.status === 'pending' || (shouldFlush && this.pendingDraft)) {
      if (shouldFlush) void this.flush()
      else this.scheduleSave()
    }
  }

  /** 立即保存：⌘S、失焦、切换文件、离开页面、自动重试。 */
  flush(): Promise<void> {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    if (this.saveQueued) return this.chain
    this.saveQueued = true
    return this.enqueue(async () => {
      this.saveQueued = false
      await this.save()
    })
  }

  /** 读一次磁盘并同步外部修改：轮询、窗口切回、Agent 工具结束时调用。 */
  check(): Promise<void> {
    if (this.closed || this.state.status === 'conflict') return this.chain
    if (this.composing) {
      this.recheckAfterCompose = true
      return this.chain
    }
    if (this.checkQueued || this.saveQueued) return this.chain
    this.checkQueued = true
    return this.enqueue(async () => {
      this.checkQueued = false
      await this.inspect()
    })
  }

  /** 冲突处理完毕：text 为用户确认后的全文，以发现冲突时的磁盘内容为新基线保存。 */
  resolveConflict(text: string) {
    const conflict = this.state.conflict
    if (!conflict) return
    this.base = conflict.disk
    this.local = text
    this.emitRemote(text)
    if (text === this.base) {
      this.markSaved({ conflict: undefined, text })
      return
    }
    this.pendingSince = Date.now()
    this.set({ status: 'pending', conflict: undefined, text })
    this.persistDraft()
    void this.flush()
  }
  /** 保留编辑器里现在的内容（冲突处默认是我的）。 */
  keepMine() { this.resolveConflict(this.local) }
  /** 放弃本地修改，改用冲突时的磁盘版本。 */
  takeDisk() { if (this.state.conflict) this.resolveConflict(this.state.conflict.disk) }

  /** 文件被删除或移动后，按原路径用编辑器内容重新创建。 */
  recreate(): Promise<void> {
    if (this.state.status !== 'missing' || this.localScope) return this.chain
    return this.enqueue(async () => {
      if (this.state.status !== 'missing') return
      const snapshot = this.local
      this.set({ status: 'saving' })
      let disk: DiskSnapshot | null
      try { disk = await this.io.read() } catch (error) { this.fail(error); return }
      if (disk !== null) {
        this.set({ status: 'missing' })
        await this.absorb(disk)
        return
      }
      try { await this.io.write(snapshot) } catch (error) { this.fail(error); return }
      this.base = snapshot
      this.afterWrite()
    })
  }

  retry() { return this.flush() }
  /** 等待已排队的读写全部结束。 */
  idle() { return this.chain }

  /** 关闭前把还没写入的内容写完；之后不再轮询或安排保存。 */
  dispose(): Promise<void> {
    if (this.closed) return this.chain
    this.closed = true
    this.composing = false
    clearTimeout(this.saveTimer)
    clearTimeout(this.retryTimer)
    this.listeners.clear()
    this.remoteListeners.clear()
    if (this.pendingDraft) {
      // 恢复尚未完成：把待恢复草稿（含期间新输入）保留在 sessionStorage，交由下次打开继续恢复。
      this.persistDraft()
      return this.chain
    }
    return this.enqueue(async () => {
      const { status } = this.state
      if (this.local !== this.base && (status === 'pending' || status === 'saving' || status === 'error')) await this.save()
    })
  }

  private set(patch: Partial<LiveFileState>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private emitRemote(text: string) {
    for (const listener of this.remoteListeners) listener(text)
  }

  private enqueue(task: () => Promise<void>) {
    const run = this.chain.then(task).catch(() => undefined)
    this.chain = run
    return run
  }

  private scheduleSave(delay?: number) {
    if (this.closed) return
    clearTimeout(this.saveTimer)
    const sinceFirstEdit = this.pendingSince === undefined ? 0 : Date.now() - this.pendingSince
    const wait = delay ?? Math.max(0, Math.min(this.debounceMs, this.maxWaitMs - sinceFirstEdit))
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.flush()
    }, wait)
  }

  private markSaved(patch: Partial<LiveFileState> = {}) {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    this.pendingSince = undefined
    this.flushAfterCompose = false
    this.retries = 0
    this.clearDraft()
    this.set({ status: 'saved', error: undefined, retryAt: undefined, ...patch })
  }

  private afterWrite() {
    this.retries = 0
    this.unconfirmed = undefined
    const savedAt = Date.now()
    if (this.local === this.base) {
      this.markSaved({ savedAt })
      return
    }
    this.pendingSince = Date.now()
    this.persistDraft()
    this.set({ status: 'pending', savedAt, error: undefined, retryAt: undefined })
    if (!this.saveQueued) this.scheduleSave()
  }

  private fail(error: unknown) {
    this.persistDraft()
    const status = httpStatusOf(error)
    const message = describeFailure(error, status)
    const automatic = status === undefined || status >= 500 || status === 408 || status === 429
    if (!automatic || this.closed) {
      this.set({ status: 'error', error: message, retryAt: undefined })
      return
    }
    const delay = this.retryDelaysMs[Math.min(this.retries, this.retryDelaysMs.length - 1)]
    this.retries++
    this.set({ status: 'error', error: message, retryAt: Date.now() + delay })
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      void this.flush()
    }, delay)
  }

  private readOnlyReason(disk: DiskSnapshot) {
    if (disk.localScope !== this.localScope) return '文件或连接已切换，请重新打开。'
    if (disk.binary) return '文件在外部变成了二进制内容，已停止编辑。'
    if (disk.truncated) return previewTooLarge
    if ((disk.path || disk.byteSize !== undefined) && textExceedsWriteLimit(disk)) return textWriteTooLarge
    if (hasDecodeLoss(disk.text)) return '文件在外部被改成了非 UTF-8 编码，为避免写坏已停止编辑。'
  }

  /** 磁盘内容能否继续编辑；不能时切换到对应状态。 */
  private usable(disk: DiskSnapshot | null): disk is DiskSnapshot {
    if (disk === null) {
      clearTimeout(this.saveTimer)
      this.clearDraft()
      this.set(this.localScope ? { status: 'readonly', readonlyReason: '原位置找不到文件，请刷新目录后重新打开。' } : { status: 'missing' })
      return false
    }
    const readonlyReason = this.readOnlyReason(disk)
    if (readonlyReason) {
      clearTimeout(this.saveTimer)
      this.clearDraft()
      this.set({ status: 'readonly', readonlyReason })
      return false
    }
    return true
  }

  /** 重新打开文件时恢复 sessionStorage 里尚未落盘的修改：先读磁盘再用三方合并，绝不盲目覆盖外部修改或重建已删/已移动文件。 */
  private async recoverDraft() {
    const draft = this.pendingDraft
    if (!draft || this.closed) return
    if (this.composing) {
      this.flushAfterCompose = true
      return
    }
    let disk: DiskSnapshot | null
    try { disk = await this.io.read() } catch (error) { this.fail(error); return }
    if (this.closed || this.pendingDraft !== draft) return
    if (!disk || this.readOnlyReason(disk)) {
      this.pendingDraft = undefined
      this.usable(disk)
      return
    }

    const userLocal = this.local !== this.base ? this.local : draft.staged
    if (userLocal !== undefined && userLocal !== draft.local) {
      const combined = this.mergeTexts(draft.base, userLocal, draft.local)
      if (!combined.clean) {
        if (this.draftStore && this.draftKey) {
          this.draftStore.set(this.draftKey, { base: draft.base, local: draft.local, staged: userLocal, savedAt: Date.now() })
        }
        this.pendingDraft = undefined
        clearTimeout(this.saveTimer)
        this.saveTimer = undefined
        let theirs = combined.theirs
        if (disk.text !== draft.base) {
          const withDisk = this.mergeTexts(draft.base, combined.theirs, disk.text)
          theirs = withDisk.clean ? withDisk.text : disk.text
        }
        this.local = combined.mine
        this.emitRemote(combined.mine)
        this.set({
          status: 'conflict', text: combined.mine, error: undefined, retryAt: undefined,
          conflict: { mine: combined.mine, theirs, disk: disk.text, count: combined.conflicts },
        })
        return
      }
      const mergedLocal = combined.text
      this.pendingDraft = undefined
      if (disk.text === mergedLocal) {
        this.base = disk.text
        this.local = disk.text
        if (this.state.text !== disk.text) this.emitRemote(disk.text)
        this.recordDiskSync(disk.text)
        this.markSaved({ text: disk.text })
        return
      }
      if (disk.text === draft.base) {
        this.base = draft.base
        this.local = mergedLocal
        this.emitRemote(mergedLocal)
        this.pendingSince = Date.now()
        this.set({ status: 'pending', text: mergedLocal, notice: { kind: 'merged', at: Date.now() }, error: undefined, retryAt: undefined })
        this.persistDraft()
        await this.save()
        return
      }
      this.base = draft.base
      this.local = mergedLocal
      this.persistDraft()
      this.reconcile(disk.text)
      if (this.state.status === 'pending' && this.local !== this.base) {
        clearTimeout(this.saveTimer)
        this.saveTimer = undefined
        await this.save()
      }
      return
    }

    this.pendingDraft = undefined
    if (disk.text === draft.local) {
      this.base = disk.text
      this.local = disk.text
      if (this.state.text !== disk.text) this.emitRemote(disk.text)
      this.recordDiskSync(disk.text)
      this.markSaved({ text: disk.text })
      return
    }
    if (disk.text === draft.base) {
      this.base = draft.base
      this.local = draft.local
      this.emitRemote(draft.local)
      this.pendingSince = Date.now()
      this.set({ status: 'pending', text: draft.local, error: undefined, retryAt: undefined })
      this.persistDraft()
      await this.save()
      return
    }
    this.base = draft.base
    this.local = draft.local
    this.reconcile(disk.text)
    if (this.state.status === 'pending' && this.local !== this.base) {
      clearTimeout(this.saveTimer)
      this.saveTimer = undefined
      await this.save()
    }
  }

  private async save() {
    const { status } = this.state
    if (status === 'conflict' || status === 'missing' || status === 'readonly') return
    if (this.pendingDraft) {
      await this.recoverDraft()
      return
    }
    if (this.local === this.base) {
      this.markSaved()
      return
    }
    if (this.composing) {
      this.scheduleSave()
      return
    }
    const snapshot = this.local
    this.set({ status: 'saving' })
    let disk: DiskSnapshot | null
    try { disk = await this.io.read() } catch (error) { this.fail(error); return }
    if (!this.usable(disk)) return
    if (disk.text === this.unconfirmed) {
      this.base = disk.text
      this.unconfirmed = undefined
    }
    if (disk.text !== this.base) {
      this.reconcile(disk.text)
      return
    }
    try {
      await this.io.write(snapshot)
    } catch (error) {
      if (httpStatusOf(error) !== undefined) { this.fail(error); return }
      // 回执未知：先核对磁盘，不直接重发。
      let verify: DiskSnapshot | null = null
      try { verify = await this.io.read() } catch { /* 仍然未知 */ }
      if (!verify || verify.text !== snapshot || this.readOnlyReason(verify)) {
        this.unconfirmed = snapshot
        this.fail(error)
        return
      }
    }
    this.base = snapshot
    this.lastStatStamp = undefined
    this.recordDiskSync(snapshot, true)
    this.afterWrite()
  }

  private async inspect() {
    if (this.pendingDraft) return
    let observedStamp: string | undefined
    if (this.io.stat && this.state.status === 'saved' && this.local === this.base) {
      let info: DiskStat | null | undefined
      try { info = await this.io.stat() } catch { return }
      if (info === null) {
        this.lastStatStamp = undefined
        await this.absorb(null)
        return
      }
      const stamp = info?.stamp ?? (typeof info?.mtimeMs === 'number' && typeof info?.size === 'number' ? `${info.mtimeMs}:${info.size}` : undefined)
      if (stamp) {
        if (this.lastStatStamp === stamp) return
        observedStamp = stamp
      }
    }
    let disk: DiskSnapshot | null
    try { disk = await this.io.read() } catch { return }
    if (observedStamp) this.lastStatStamp = observedStamp
    if (
      disk !== null
      && this.echoGuard
      && this.shadowKey
      && disk.text === this.base
      && this.echoGuard.isEcho(this.shadowKey, contentHash(disk.text))
    ) {
      return
    }
    await this.absorb(disk)
  }

  private async absorb(disk: DiskSnapshot | null) {
    if (this.composing) {
      this.recheckAfterCompose = true
      return
    }
    const { status } = this.state
    if (status === 'conflict') return
    const blocked = status === 'missing' || status === 'readonly'
    if (!this.usable(disk)) return
    if (disk.text === this.unconfirmed) {
      this.base = disk.text
      this.unconfirmed = undefined
    }
    if (disk.text !== this.base) {
      this.reconcile(disk.text)
      return
    }
    if (!blocked) {
      if (this.local !== this.base && status === 'saved') this.set({ status: 'pending' })
      return
    }
    if (this.local === this.base) {
      this.markSaved()
      return
    }
    this.pendingSince = Date.now()
    this.set({ status: 'pending' })
    this.scheduleSave()
  }

  private reconcile(disk: string) {
    if (this.local === this.base) {
      this.base = disk
      this.local = disk
      this.recordDiskSync(disk)
      this.emitRemote(disk)
      this.markSaved({ text: disk, notice: { kind: 'reloaded', at: Date.now() } })
      return
    }
    if (this.local === disk) {
      this.base = disk
      this.recordDiskSync(disk)
      this.markSaved()
      return
    }
    const outcome = this.mergeTexts(this.base, this.local, disk)
    if (outcome.clean) {
      this.base = disk
      this.local = outcome.text
      this.recordDiskSync(disk)
      this.emitRemote(outcome.text)
      this.pendingSince = Date.now()
      this.set({ status: 'pending', text: outcome.text, notice: { kind: 'merged', at: Date.now() }, error: undefined, retryAt: undefined })
      this.persistDraft()
      this.scheduleSave(0)
      return
    }
    clearTimeout(this.saveTimer)
    this.local = outcome.mine
    this.emitRemote(outcome.mine)
    this.set({
      status: 'conflict', text: outcome.mine, error: undefined, retryAt: undefined,
      conflict: { mine: outcome.mine, theirs: outcome.theirs, disk, count: outcome.conflicts },
    })
  }
}

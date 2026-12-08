import { mergeThreeWay } from './merge'
import { hasDecodeLoss } from './text-format'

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

export type DiskSnapshot = { text: string; truncated?: boolean; binary?: boolean }
export type LiveFileIo = {
  /** 读取磁盘最新内容；文件不存在时返回 null。临时失败直接抛错。 */
  read: () => Promise<DiskSnapshot | null>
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
export type LiveFileOptions = { debounceMs?: number; maxWaitMs?: number; retryDelaysMs?: number[] }

export const httpStatusOf = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' ? status : undefined
}

function describeFailure(error: unknown, status: number | undefined) {
  if (status === undefined) return '网络中断或 Hermes 没有响应，稍后自动重试。'
  if (status === 401) return 'Hermes 登录已失效，请重新登录后再保存。'
  if (status === 403) return '没有写入权限：文件可能是只读的，或正被其他程序占用。'
  if (status === 413) return '文件超过 8MB，Hermes 不接受这么大的写入。'
  if (status >= 500) return 'Hermes 暂时无法写入，稍后自动重试。'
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
  private checkQueued = false
  private saveQueued = false
  private retries = 0
  private closed = false
  /** 回执未知、核对时也没读到的那次写入；之后在磁盘上看到它就当作自己的写入。 */
  private unconfirmed: string | undefined
  private readonly debounceMs: number
  private readonly maxWaitMs: number
  private readonly retryDelaysMs: number[]

  constructor(initial: string, private readonly io: LiveFileIo, options: LiveFileOptions = {}) {
    this.base = initial
    this.local = initial
    this.state = { status: 'saved', text: initial }
    this.debounceMs = options.debounceMs ?? 800
    this.maxWaitMs = options.maxWaitMs ?? 5000
    this.retryDelaysMs = options.retryDelaysMs ?? [2000, 5000, 10000, 30000]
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
  /** 有内容还没写进磁盘（不含正在自动保存的短暂间隔以外的情况由界面自行判断）。 */
  hasUnsavedText() { return this.local !== this.base }

  /** 编辑器内容变化（磁盘格式）。 */
  edit(text: string) {
    if (text === this.local) return
    this.local = text
    const { status } = this.state
    if (status === 'conflict' || status === 'missing' || status === 'readonly' || status === 'error') {
      this.set({ text })
      return
    }
    this.pendingSince ??= Date.now()
    this.set({ text, status: status === 'saving' ? 'saving' : 'pending' })
    this.scheduleSave()
  }

  /** 能否由界面直接改内容；冲突、出错、删除或只读时不能。 */
  canReplace() { const { status } = this.state; return status === 'saved' || status === 'pending' || status === 'saving' }

  /** 编辑器之外的修改（例如数据库视图改配置）：照常保存，并让编辑器显示新内容。 */
  replace(text: string) {
    if (!this.canReplace() || text === this.local) return
    this.edit(text)
    this.emitRemote(text)
  }

  /** 输入法组字期间不保存、不载入外部修改。 */
  setComposing(value: boolean) {
    this.composing = value
    if (value) return
    if (this.recheckAfterCompose) {
      this.recheckAfterCompose = false
      void this.check()
    }
    if (this.state.status === 'pending') this.scheduleSave()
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
      this.pendingSince = undefined
      this.set({ status: 'saved', conflict: undefined, text })
      return
    }
    this.pendingSince = Date.now()
    this.set({ status: 'pending', conflict: undefined, text })
    void this.flush()
  }
  /** 保留编辑器里现在的内容（冲突处默认是我的）。 */
  keepMine() { this.resolveConflict(this.local) }
  /** 放弃本地修改，改用冲突时的磁盘版本。 */
  takeDisk() { if (this.state.conflict) this.resolveConflict(this.state.conflict.disk) }

  /** 文件被删除或移动后，按原路径用编辑器内容重新创建。 */
  recreate(): Promise<void> {
    if (this.state.status !== 'missing') return this.chain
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
    this.pendingSince = undefined
    this.retries = 0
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
    this.set({ status: 'pending', savedAt, error: undefined, retryAt: undefined })
    this.scheduleSave()
  }

  private fail(error: unknown) {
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

  /** 磁盘内容能否继续编辑；不能时切换到对应状态。 */
  private usable(disk: DiskSnapshot | null): disk is DiskSnapshot {
    if (disk === null) {
      clearTimeout(this.saveTimer)
      this.set({ status: 'missing' })
      return false
    }
    if (disk.binary || disk.truncated || hasDecodeLoss(disk.text)) {
      clearTimeout(this.saveTimer)
      this.set({
        status: 'readonly',
        readonlyReason: disk.binary ? '文件在外部变成了二进制内容，已停止编辑。'
          : disk.truncated ? '文件在外部变得超过 512KB，已停止编辑。'
          : '文件在外部被改成了非 UTF-8 编码，为避免写坏已停止编辑。',
      })
      return false
    }
    return true
  }

  private async save() {
    const { status } = this.state
    if (status === 'conflict' || status === 'missing' || status === 'readonly') return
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
      if (verify?.text !== snapshot) {
        this.unconfirmed = snapshot
        this.fail(error)
        return
      }
    }
    this.base = snapshot
    this.afterWrite()
  }

  private async inspect() {
    let disk: DiskSnapshot | null
    try { disk = await this.io.read() } catch { return }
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
      this.emitRemote(disk)
      this.markSaved({ text: disk, notice: { kind: 'reloaded', at: Date.now() } })
      return
    }
    if (this.local === disk) {
      this.base = disk
      this.markSaved()
      return
    }
    const outcome = mergeThreeWay(this.base, this.local, disk)
    if (outcome.clean) {
      this.base = disk
      this.local = outcome.text
      this.emitRemote(outcome.text)
      this.pendingSince = Date.now()
      this.set({ status: 'pending', text: outcome.text, notice: { kind: 'merged', at: Date.now() }, error: undefined, retryAt: undefined })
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

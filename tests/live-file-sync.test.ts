import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllLiveFileDrafts,
  createSessionDraftStore,
  LIVE_FILE_DRAFT_TTL_MS,
  liveFileDraftKey,
} from '../src/features/live-file/draft-store'
import { mergeThreeWay } from '../src/features/live-file/merge'
import { LiveFileSync, type DiskSnapshot } from '../src/features/live-file/sync-engine'
import { detectTextFormat, hasDecodeLoss, toDiskText, toEditorText } from '../src/features/live-file/text-format'

/** 一个可编程的“磁盘”：外部修改直接改 disk.text，读写都可注入失败。 */
function fakeDisk(initial: string | null) {
  const disk = { text: initial as string | null, reads: 0, writes: [] as string[] }
  let failRead: (() => unknown) | null = null
  let failWrite: ((text: string) => unknown) | null = null
  const io = {
    read: vi.fn(async (): Promise<DiskSnapshot | null> => {
      disk.reads++
      if (failRead) throw failRead()
      return disk.text === null ? null : { text: disk.text }
    }),
    write: vi.fn(async (text: string) => {
      if (failWrite) throw failWrite(text)
      disk.text = text
      disk.writes.push(text)
    }),
  }
  return {
    disk, io,
    failReadWith: (make: (() => unknown) | null) => { failRead = make },
    failWriteWith: (make: ((text: string) => unknown) | null) => { failWrite = make },
  }
}
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status })

describe('live file sync engine', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('autosaves after the user stops typing, after a disk preflight', async () => {
    const { disk, io } = fakeDisk('a\n')
    const sync = new LiveFileSync('a\n', io)
    sync.edit('ab\n')
    expect(sync.getState().status).toBe('pending')
    await vi.advanceTimersByTimeAsync(799)
    expect(io.write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(disk.writes).toEqual(['ab\n'])
    expect(io.read).toHaveBeenCalledTimes(1)
    expect(sync.getState().status).toBe('saved')
  })

  it('saves at least every maxWait while typing continuously', async () => {
    const { disk, io } = fakeDisk('')
    const sync = new LiveFileSync('', io)
    for (let index = 1; index <= 20; index++) {
      sync.edit('x'.repeat(index))
      await vi.advanceTimersByTimeAsync(300)
    }
    expect(disk.writes.length).toBeGreaterThanOrEqual(1)
  })

  it('loads an external change when there are no local edits', async () => {
    const { disk, io } = fakeDisk('one\n')
    const sync = new LiveFileSync('one\n', io)
    const remote = vi.fn()
    sync.onRemote(remote)
    disk.text = 'one\ntwo\n'
    await sync.check()
    expect(remote).toHaveBeenCalledWith('one\ntwo\n')
    expect(sync.getState()).toMatchObject({ status: 'saved', text: 'one\ntwo\n', notice: { kind: 'reloaded' } })
    expect(io.write).not.toHaveBeenCalled()
  })

  it('merges non-overlapping external and local edits, then writes the merge', async () => {
    const { disk, io } = fakeDisk('a\nb\nc\n')
    const sync = new LiveFileSync('a\nb\nc\n', io)
    const remote = vi.fn()
    sync.onRemote(remote)
    sync.edit('A\nb\nc\n')
    disk.text = 'a\nb\nC\n'
    await vi.advanceTimersByTimeAsync(800)
    expect(remote).toHaveBeenCalledWith('A\nb\nC\n')
    // 合并后立即保存（假时钟在回调中把 0ms 定时器算作 1ms）。
    await vi.advanceTimersByTimeAsync(10)
    await sync.idle()
    expect(disk.text).toBe('A\nb\nC\n')
    expect(sync.getState().status).toBe('saved')
  })

  it('never overwrites an overlapping external edit; it pauses for the user', async () => {
    const { disk, io } = fakeDisk('a\nb\nc\n')
    const sync = new LiveFileSync('a\nb\nc\n', io)
    sync.edit('a\nmine\nc\n')
    disk.text = 'a\ntheirs\nc\n'
    await vi.advanceTimersByTimeAsync(800)
    expect(io.write).not.toHaveBeenCalled()
    expect(sync.getState()).toMatchObject({ status: 'conflict', conflict: { mine: 'a\nmine\nc\n', theirs: 'a\ntheirs\nc\n', count: 1 } })
    await vi.advanceTimersByTimeAsync(10000)
    expect(io.write).not.toHaveBeenCalled()

    sync.keepMine()
    await sync.idle()
    expect(disk.text).toBe('a\nmine\nc\n')
    expect(sync.getState().status).toBe('saved')
  })

  it('can discard local edits in favour of the disk version', async () => {
    const { disk, io } = fakeDisk('a\n')
    const sync = new LiveFileSync('a\n', io)
    sync.edit('mine\n')
    disk.text = 'theirs\n'
    await vi.advanceTimersByTimeAsync(800)
    sync.takeDisk()
    await vi.advanceTimersByTimeAsync(0)
    expect(io.write).not.toHaveBeenCalled()
    expect(sync.getState()).toMatchObject({ status: 'saved', text: 'theirs\n' })
  })

  it('verifies an unknown write receipt instead of resending', async () => {
    const { disk, io, failWriteWith } = fakeDisk('a')
    const sync = new LiveFileSync('a', io)
    // 写入实际成功但回执丢失。
    failWriteWith(text => { disk.text = text; failWriteWith(null); return new TypeError('Failed to fetch') })
    sync.edit('ab')
    await vi.advanceTimersByTimeAsync(800)
    expect(io.write).toHaveBeenCalledTimes(1)
    expect(sync.getState().status).toBe('saved')
  })

  it('retries automatically when a write never reached disk', async () => {
    const { disk, io, failWriteWith } = fakeDisk('a')
    const sync = new LiveFileSync('a', io)
    failWriteWith(() => new TypeError('Failed to fetch'))
    sync.edit('ab')
    await vi.advanceTimersByTimeAsync(800)
    expect(sync.getState()).toMatchObject({ status: 'error' })
    expect(sync.getState().retryAt).toBeDefined()
    failWriteWith(null)
    await vi.advanceTimersByTimeAsync(2000)
    expect(disk.text).toBe('ab')
    expect(sync.getState().status).toBe('saved')
  })

  it('treats a late-arriving unconfirmed write as its own, not as a conflict', async () => {
    const { disk, io, failWriteWith } = fakeDisk('a\n')
    const sync = new LiveFileSync('a\n', io)
    // 写入成功但回执丢失，核对时网络也断了。
    failWriteWith(text => { disk.text = text; failWriteWith(null); return new TypeError('Failed to fetch') })
    const realRead = io.read.getMockImplementation()!
    let call = 0
    io.read.mockImplementation(async () => {
      if (++call === 2) throw new TypeError('offline')
      return realRead()
    })
    sync.edit('b\n')
    await vi.advanceTimersByTimeAsync(800)
    expect(sync.getState().status).toBe('error')
    sync.edit('bc\n')
    await vi.advanceTimersByTimeAsync(2000)
    expect(sync.getState().status).toBe('saved')
    expect(disk.text).toBe('bc\n')
  })

  it('stops on a definite rejection and waits for a manual retry', async () => {
    const { io, failWriteWith } = fakeDisk('a')
    const sync = new LiveFileSync('a', io)
    failWriteWith(() => httpError(403))
    sync.edit('ab')
    await vi.advanceTimersByTimeAsync(800)
    expect(sync.getState()).toMatchObject({ status: 'error', retryAt: undefined })
    await vi.advanceTimersByTimeAsync(60000)
    expect(io.write).toHaveBeenCalledTimes(1)
  })

  it('reports a deleted file and can recreate it at the same path', async () => {
    const { disk, io } = fakeDisk('a')
    const sync = new LiveFileSync('a', io)
    disk.text = null
    await sync.check()
    expect(sync.getState().status).toBe('missing')
    sync.edit('kept')
    await sync.recreate()
    expect(disk.text).toBe('kept')
    expect(sync.getState().status).toBe('saved')
  })

  it('does not save or reload during IME composition', async () => {
    const { disk, io } = fakeDisk('')
    const sync = new LiveFileSync('', io)
    sync.setComposing(true)
    sync.edit('中')
    await vi.advanceTimersByTimeAsync(3000)
    expect(io.write).not.toHaveBeenCalled()
    disk.text = 'outside'
    await sync.check()
    expect(io.read).not.toHaveBeenCalled()
    sync.setComposing(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(sync.getState().status).toBe('conflict')
  })

  it('writes pending edits when disposed', async () => {
    const { disk, io } = fakeDisk('a')
    const sync = new LiveFileSync('a', io)
    sync.edit('abc')
    await sync.dispose()
    expect(disk.text).toBe('abc')
    await vi.advanceTimersByTimeAsync(10000)
    expect(io.write).toHaveBeenCalledTimes(1)
  })

  it('stops editing when the file becomes unreadable as text', async () => {
    const { io } = fakeDisk('a')
    const sync = new LiveFileSync('a', io)
    io.read.mockResolvedValueOnce({ text: 'x', truncated: true })
    await sync.check()
    expect(sync.getState().status).toBe('readonly')
  })

  it('skips full read when stat stamp is unchanged and reads again once stamp changes or disappears', async () => {
    const { disk, io } = fakeDisk('a\n')
    let stamp: string | null | undefined = '100:2'
    const stat = vi.fn(async () => stamp === null ? null : stamp === undefined ? undefined : { stamp })
    const sync = new LiveFileSync('a\n', { ...io, stat })
    await sync.check()
    expect(stat).toHaveBeenCalledTimes(1)
    expect(io.read).toHaveBeenCalledTimes(1)
    await sync.check()
    expect(stat).toHaveBeenCalledTimes(2)
    expect(io.read).toHaveBeenCalledTimes(1)
    disk.text = 'b\n'
    stamp = '200:2'
    await sync.check()
    expect(io.read).toHaveBeenCalledTimes(2)
    expect(sync.getState().text).toBe('b\n')
    stamp = undefined
    await sync.check()
    expect(io.read).toHaveBeenCalledTimes(3)
    stamp = null
    await sync.check()
    expect(sync.getState().status).toBe('missing')
  })

  it('saves replace() immediately without 800ms debounce, coalesces consecutive calls, and chains edits during write', async () => {
    const { disk, io } = fakeDisk('v0\n')
    const sync = new LiveFileSync('v0\n', io)

    // 连续同步多次 replace 合并成一次写入，不等待 800ms 防抖。
    sync.replace('v1\n')
    sync.replace('v2\n')
    await sync.idle()
    expect(disk.writes).toEqual(['v2\n'])
    expect(sync.getState().status).toBe('saved')

    // 写入期间发生新的 replace，当前写完后紧接着再写新值。
    let releaseFirstWrite!: () => void
    const origWrite = io.write.getMockImplementation()!
    io.write.mockImplementationOnce(async text => {
      await new Promise<void>(resolve => { releaseFirstWrite = resolve })
      await origWrite(text)
    })
    sync.replace('v3\n')
    await Promise.resolve()
    await Promise.resolve()
    sync.replace('v4\n')
    releaseFirstWrite()
    await sync.idle()
    expect(disk.writes).toEqual(['v2\n', 'v3\n', 'v4\n'])
    expect(sync.getState().status).toBe('saved')

    // 打字 edit() 仍保持 800ms 防抖。
    sync.edit('v5\n')
    await vi.advanceTimersByTimeAsync(799)
    expect(disk.writes).toEqual(['v2\n', 'v3\n', 'v4\n'])
    await vi.advanceTimersByTimeAsync(1)
    expect(disk.writes).toEqual(['v2\n', 'v3\n', 'v4\n', 'v5\n'])
  })

  it('does not save replace() during IME composition and flushes right after composition ends', async () => {
    const { disk, io } = fakeDisk('a\n')
    const sync = new LiveFileSync('a\n', io)
    sync.setComposing(true)
    sync.replace('b\n')
    await vi.advanceTimersByTimeAsync(3000)
    expect(io.write).not.toHaveBeenCalled()
    expect(sync.getState().status).toBe('pending')

    sync.setComposing(false)
    await sync.idle()
    expect(disk.writes).toEqual(['b\n'])
    expect(sync.getState().status).toBe('saved')
  })
})

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    removeItem: (key: string) => { map.delete(key) },
    clear: () => { map.clear() },
  } as Storage
}

describe('live file temporary recovery drafts', () => {
  it('restores and saves draft when disk matches base, and clears draft once saved', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)
    const key = liveFileDraftKey('bot-a', '/proj/表.dbase')
    draftStore.set(key, { base: 'old\n', local: 'new\n', savedAt: Date.now() })

    const { disk, io } = fakeDisk('old\n')
    const remote = vi.fn()
    const sync = new LiveFileSync('old\n', io, { draftStore, draftKey: key })
    sync.onRemote(remote)
    await sync.idle()

    expect(disk.text).toBe('new\n')
    expect(disk.writes).toEqual(['new\n'])
    expect(sync.getState()).toMatchObject({ status: 'saved', text: 'new\n' })
    expect(draftStore.get(key)).toBeNull()
  })

  it('only clears draft without rewriting when disk already equals local', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)
    const key = liveFileDraftKey('bot-a', '/proj/表.dbase')
    draftStore.set(key, { base: 'old\n', local: 'new\n', savedAt: Date.now() })

    const { io } = fakeDisk('new\n')
    const sync = new LiveFileSync('new\n', io, { draftStore, draftKey: key })
    await sync.idle()

    expect(io.write).not.toHaveBeenCalled()
    expect(sync.getState()).toMatchObject({ status: 'saved', text: 'new\n' })
    expect(draftStore.get(key)).toBeNull()
  })

  it('merges draft cleanly when disk has non-overlapping external changes, and enters conflict on overlap', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)
    const cleanKey = liveFileDraftKey('bot-a', '/proj/clean.md')
    draftStore.set(cleanKey, { base: 'a\nb\nc\n', local: 'A\nb\nc\n', savedAt: Date.now() })

    const clean = fakeDisk('a\nb\nC\n')
    const syncClean = new LiveFileSync('a\nb\nC\n', clean.io, { draftStore, draftKey: cleanKey })
    await syncClean.idle()
    expect(clean.disk.text).toBe('A\nb\nC\n')
    expect(syncClean.getState().status).toBe('saved')
    expect(draftStore.get(cleanKey)).toBeNull()

    const conflictKey = liveFileDraftKey('bot-a', '/proj/conflict.md')
    draftStore.set(conflictKey, { base: 'a\nb\nc\n', local: 'a\nmine\nc\n', savedAt: Date.now() })
    const conflictDisk = fakeDisk('a\ntheirs\nc\n')
    const syncConflict = new LiveFileSync('a\ntheirs\nc\n', conflictDisk.io, { draftStore, draftKey: conflictKey })
    await syncConflict.idle()

    expect(conflictDisk.io.write).not.toHaveBeenCalled()
    expect(syncConflict.getState()).toMatchObject({
      status: 'conflict',
      conflict: { mine: 'a\nmine\nc\n', theirs: 'a\ntheirs\nc\n', count: 1 },
    })
    // 放弃修改立即清草稿。
    syncConflict.takeDisk()
    expect(draftStore.get(conflictKey)).toBeNull()
    expect(syncConflict.getState().status).toBe('saved')
  })

  it('isolates drafts across profiles, clears all on logout, discards expired drafts, and degrades silently on storage failure', () => {
    let clock = 1_000_000
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage, () => clock)
    const keyA = liveFileDraftKey('bot-a', '/proj/same.md')
    const keyB = liveFileDraftKey('bot-b', '/proj/same.md')

    draftStore.set(keyA, { base: '0', local: 'from-a', savedAt: clock })
    draftStore.set(keyB, { base: '0', local: 'from-b', savedAt: clock })
    storage.setItem('unrelated.key', 'keep')

    expect(draftStore.get(keyA)?.local).toBe('from-a')
    expect(draftStore.get(keyB)?.local).toBe('from-b')

    // 超过 24 小时自动丢弃。
    clock += LIVE_FILE_DRAFT_TTL_MS + 1
    expect(draftStore.get(keyA)).toBeNull()
    expect(storage.getItem(keyA)).toBeNull()

    // 退出登录清理全部草稿但不影响无关 sessionStorage 键。
    draftStore.set(keyB, { base: '0', local: 'fresh', savedAt: clock })
    clearAllLiveFileDrafts(storage)
    expect(draftStore.get(keyB)).toBeNull()
    expect(storage.getItem('unrelated.key')).toBe('keep')

    // sessionStorage 写满/抛错时静默退回原行为。
    const broken = {
      ...storage,
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('SecurityError') },
    } as Storage
    const brokenStore = createSessionDraftStore(() => broken)
    expect(() => brokenStore.set(keyA, { base: '0', local: '1', savedAt: clock })).not.toThrow()
    expect(brokenStore.get(keyA)).toBeNull()
    expect(() => brokenStore.remove(keyA)).not.toThrow()
    expect(() => clearAllLiveFileDrafts(broken)).not.toThrow()
  })

  it('does not recreate a moved or deleted file from a stale draft', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)
    const key = liveFileDraftKey('bot-a', '/proj/moved.md')
    draftStore.set(key, { base: 'old\n', local: 'unsaved\n', savedAt: Date.now() })

    const { io } = fakeDisk(null)
    const sync = new LiveFileSync('old\n', io, { draftStore, draftKey: key })
    await sync.idle()

    expect(io.write).not.toHaveBeenCalled()
    expect(sync.getState().status).toBe('missing')
    expect(draftStore.get(key)).toBeNull()
  })

  it('keeps draft and retries recovery on transient read failure, and preserves draft on 401/403 until manual retry', async () => {
    vi.useFakeTimers()
    try {
      const storage = memoryStorage()
      const draftStore = createSessionDraftStore(() => storage)
      const key = liveFileDraftKey('bot-a', '/proj/retry.dbase')
      draftStore.set(key, { base: 'old\n', local: 'recovered\n', savedAt: Date.now() })

      const { disk, io, failReadWith } = fakeDisk('old\n')
      failReadWith(() => new TypeError('Failed to fetch'))
      const sync = new LiveFileSync('old\n', io, { draftStore, draftKey: key })
      await sync.idle()

      // 首次读失败：草稿绝不被清除，check()/saveDraftNow() 也不得清掉它。
      expect(sync.getState().status).toBe('error')
      expect(sync.getState().retryAt).toBeDefined()
      expect(sync.hasUnsavedText()).toBe(true)
      expect(draftStore.get(key)).toMatchObject({ base: 'old\n', local: 'recovered\n' })
      await sync.check()
      sync.saveDraftNow()
      expect(draftStore.get(key)).toMatchObject({ base: 'old\n', local: 'recovered\n' })

      // 自动重试（沿用 retryDelaysMs=2000ms）后读盘恢复成功并写入磁盘。
      failReadWith(null)
      await vi.advanceTimersByTimeAsync(2000)
      await sync.idle()
      expect(disk.text).toBe('recovered\n')
      expect(sync.getState()).toMatchObject({ status: 'saved', text: 'recovered\n' })
      expect(draftStore.get(key)).toBeNull()

      // 401/403 不自动重试，但草稿保留；手动 retry() 后继续恢复。
      const authKey = liveFileDraftKey('bot-a', '/proj/auth.dbase')
      draftStore.set(authKey, { base: 'v0\n', local: 'v1\n', savedAt: Date.now() })
      const auth = fakeDisk('v0\n')
      auth.failReadWith(() => httpError(401))
      const authSync = new LiveFileSync('v0\n', auth.io, { draftStore, draftKey: authKey })
      await authSync.idle()
      expect(authSync.getState()).toMatchObject({ status: 'error', retryAt: undefined })
      expect(draftStore.get(authKey)).toMatchObject({ base: 'v0\n', local: 'v1\n' })
      await vi.advanceTimersByTimeAsync(60000)
      expect(auth.io.write).not.toHaveBeenCalled()
      expect(draftStore.get(authKey)).toMatchObject({ base: 'v0\n', local: 'v1\n' })

      auth.failReadWith(null)
      await authSync.retry()
      expect(auth.disk.text).toBe('v1\n')
      expect(authSync.getState()).toMatchObject({ status: 'saved', text: 'v1\n' })
      expect(draftStore.get(authKey)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserves draft across dispose during read failure so a subsequent mount recovers and writes to disk', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)
    const key = liveFileDraftKey('bot-a', '/proj/remount.dbase')
    draftStore.set(key, { base: 'v0\n', local: 'v1\n', savedAt: Date.now() })

    const first = fakeDisk('v0\n')
    first.failReadWith(() => new TypeError('offline'))
    const sync1 = new LiveFileSync('v0\n', first.io, { draftStore, draftKey: key })
    await sync1.idle()
    expect(sync1.getState().status).toBe('error')

    await sync1.dispose()
    expect(draftStore.get(key)).toMatchObject({ base: 'v0\n', local: 'v1\n' })

    const second = fakeDisk('v0\n')
    const sync2 = new LiveFileSync('v0\n', second.io, { draftStore, draftKey: key })
    await sync2.idle()
    expect(second.disk.text).toBe('v1\n')
    expect(sync2.getState()).toMatchObject({ status: 'saved', text: 'v1\n' })
    expect(draftStore.get(key)).toBeNull()
  })

  it('merges user typing during recovery when non-overlapping, enters conflict when overlapping, and preserves both on reload', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)

    // 1. 恢复读盘期间在不同位置打字 -> 干净合并并写盘。
    const keyClean = liveFileDraftKey('bot-a', '/proj/during-clean.md')
    draftStore.set(keyClean, { base: 'a\nb\nc\n', local: 'A\nb\nc\n', savedAt: Date.now() })
    let releaseCleanRead!: () => void
    const cleanDisk = fakeDisk('a\nb\nc\n')
    const origCleanRead = cleanDisk.io.read.getMockImplementation()!
    cleanDisk.io.read.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { releaseCleanRead = resolve })
      return origCleanRead()
    })
    const syncClean = new LiveFileSync('a\nb\nc\n', cleanDisk.io, { draftStore, draftKey: keyClean })
    await Promise.resolve()
    syncClean.edit('a\nb\nC\n')
    // 期间如果立刻刷新（saveDraftNow），sessionStorage 同时包含两份修改。
    syncClean.saveDraftNow()
    expect(draftStore.get(keyClean)).toMatchObject({ base: 'a\nb\nc\n', local: 'A\nb\nC\n' })

    releaseCleanRead()
    await syncClean.idle()
    expect(cleanDisk.disk.text).toBe('A\nb\nC\n')
    expect(syncClean.getState()).toMatchObject({ status: 'saved', text: 'A\nb\nC\n' })
    expect(draftStore.get(keyClean)).toBeNull()

    // 2. 恢复读盘期间在同一处打字 -> 进入冲突界面且刷新不丢任一方。
    const keyConflict = liveFileDraftKey('bot-a', '/proj/during-conflict.md')
    draftStore.set(keyConflict, { base: 'a\nb\nc\n', local: 'a\ndraft\nc\n', savedAt: Date.now() })
    let releaseConflictRead!: () => void
    const conflictDisk = fakeDisk('a\nb\nc\n')
    const origConflictRead = conflictDisk.io.read.getMockImplementation()!
    conflictDisk.io.read.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { releaseConflictRead = resolve })
      return origConflictRead()
    })
    const syncConflict = new LiveFileSync('a\nb\nc\n', conflictDisk.io, { draftStore, draftKey: keyConflict })
    await Promise.resolve()
    syncConflict.edit('a\ntyped\nc\n')
    syncConflict.saveDraftNow()
    expect(draftStore.get(keyConflict)).toMatchObject({ base: 'a\nb\nc\n', local: 'a\ndraft\nc\n', staged: 'a\ntyped\nc\n' })

    releaseConflictRead()
    await syncConflict.idle()
    expect(conflictDisk.io.write).not.toHaveBeenCalled()
    expect(syncConflict.getState()).toMatchObject({
      status: 'conflict',
      conflict: { mine: 'a\ntyped\nc\n', theirs: 'a\ndraft\nc\n', disk: 'a\nb\nc\n', count: 1 },
    })
    // 若冲突未解决又刷新，重新挂载后仍能看到两边冲突而不丢任一方。
    const remountConflict = new LiveFileSync('a\nb\nc\n', conflictDisk.io, { draftStore, draftKey: keyConflict })
    await remountConflict.idle()
    expect(remountConflict.getState()).toMatchObject({
      status: 'conflict',
      conflict: { mine: 'a\ntyped\nc\n', theirs: 'a\ndraft\nc\n', disk: 'a\nb\nc\n', count: 1 },
    })
    remountConflict.takeDisk()
    expect(draftStore.get(keyConflict)).toBeNull()
  })

  it('merges replace() made during pending draft recovery without dropping the prior draft', async () => {
    const storage = memoryStorage()
    const draftStore = createSessionDraftStore(() => storage)
    const key = liveFileDraftKey('bot-a', '/proj/during-replace.dbase')
    const base = 'views:\n  - name: 周课表\n    start: 上课时间\n    end: 结束时间\n'
    const draftLocal = 'views:\n  - name: 周课表\n    colorBy: 科目\n    start: 上课时间\n    end: 结束时间\n'
    const replacedLocal = 'views:\n  - name: 周课表\n    start: 上课时间\n    end: 结束时间\n    hideWeekends: true\n'
    draftStore.set(key, { base, local: draftLocal, savedAt: Date.now() })

    let releaseRead!: () => void
    const { disk, io } = fakeDisk(base)
    const origRead = io.read.getMockImplementation()!
    io.read.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { releaseRead = resolve })
      return origRead()
    })

    const sync = new LiveFileSync(base, io, { draftStore, draftKey: key })
    await Promise.resolve()
    sync.replace(replacedLocal)

    // 读盘尚未返回时草稿已合并两份修改，绝不覆写丢掉 colorBy。
    const saved = draftStore.get(key)
    expect(saved?.local).toContain('colorBy: 科目')
    expect(saved?.local).toContain('hideWeekends: true')

    releaseRead()
    await sync.idle()
    expect(disk.text).toContain('colorBy: 科目')
    expect(disk.text).toContain('hideWeekends: true')
    expect(sync.getState().status).toBe('saved')
    expect(draftStore.get(key)).toBeNull()
  })
})

describe('three-way merge', () => {
  it('keeps both sides when they touch different lines', () => {
    expect(mergeThreeWay('1\n2\n3\n', '1!\n2\n3\n', '1\n2\n3!\n')).toEqual({ clean: true, text: '1!\n2\n3!\n' })
  })
  it('returns both versions of the overlapping region', () => {
    const outcome = mergeThreeWay('1\n2\n3\n4\n5\n', '1\nmine\n3\n4\n5\n', '1\ntheirs\n3\n4\n5!\n')
    expect(outcome).toMatchObject({ clean: false, conflicts: 1 })
    if (!outcome.clean) {
      expect(outcome.mine).toBe('1\nmine\n3\n4\n5!\n')
      expect(outcome.theirs).toBe('1\ntheirs\n3\n4\n5!\n')
    }
  })
  it('preserves CRLF line endings byte for byte', () => {
    expect(mergeThreeWay('a\r\nb\r\nc\r\n', 'A\r\nb\r\nc\r\n', 'a\r\nb\r\nC\r\n')).toEqual({ clean: true, text: 'A\r\nb\r\nC\r\n' })
  })
})

describe('text format', () => {
  it('round-trips CRLF, mixed endings and a BOM exactly', () => {
    for (const text of ['a\r\nb\r\n', 'a\nb\r\nc\rd', '﻿x\r\ny', 'plain\n', '']) {
      const format = detectTextFormat(text)
      expect(toDiskText(toEditorText(text, format), format)).toBe(text)
    }
    expect(detectTextFormat('a\r\nb').lineEnding).toBe('crlf')
    expect(detectTextFormat('a\nb\r\n').lineEnding).toBe('mixed')
  })
  it('writes new lines back as CRLF in a CRLF file', () => {
    const format = detectTextFormat('a\r\nb\r\n')
    expect(toDiskText('a\nnew\nb\n', format)).toBe('a\r\nnew\r\nb\r\n')
  })
  it('flags text that lost bytes in UTF-8 decoding', () => {
    expect(hasDecodeLoss('ok')).toBe(false)
    expect(hasDecodeLoss('bad �')).toBe(true)
  })
})

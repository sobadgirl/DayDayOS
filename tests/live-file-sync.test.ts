import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

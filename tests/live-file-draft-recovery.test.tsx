// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllLiveFileDrafts,
  liveFileDraftKey,
  sessionDraftStore,
} from '../src/features/live-file/draft-store'
import { useLiveFile, type LiveFileSource } from '../src/features/live-file/useLiveFile'

beforeEach(() => {
  window.sessionStorage.clear()
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('useLiveFile 刷新草稿恢复与离开保护', () => {
  it('修改后在页面卸载前触发 pagehide，重新挂载后自动写盘并清理 sessionStorage（不写 localStorage）', async () => {
    const path = '/proj/总课表.dbase'
    const draftKey = liveFileDraftKey('writer', path)
    let diskText = 'views:\n  - type: calendar\n    name: 周课表\n'

    // 第一次挂载：模拟写入尚未完成时用户立刻刷新（write 挂起不返回）。
    const stalledSource: LiveFileSource = {
      io: {
        read: vi.fn(async () => ({ text: diskText })),
        write: vi.fn(() => new Promise<void>(() => {})),
      },
    }
    const first = renderHook(() => useLiveFile(path, diskText, stalledSource, { draftKey }))
    await waitFor(() => expect(first.result.current.engine).not.toBeNull())

    const updated = 'views:\n  - type: calendar\n    name: 周课表\n    colorBy: 状态\n'
    act(() => {
      first.result.current.engine!.replace(updated)
    })

    // beforeunload 仍保留离开确认，并同步暂存草稿。
    const unloadEvent = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent
    act(() => { window.dispatchEvent(unloadEvent) })
    expect(unloadEvent.defaultPrevented).toBe(true)

    // 触发 pagehide 并卸载页面（模拟刷新中断未完成的写入）。
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(sessionDraftStore.get(draftKey)).toMatchObject({ base: diskText, local: updated })
    expect(window.localStorage.length).toBe(0)
    first.unmount()

    // 模拟刷新后重新挂载：磁盘仍是旧内容，恢复后自动写入磁盘并清除草稿。
    const writes: string[] = []
    const reloadedSource: LiveFileSource = {
      io: {
        read: vi.fn(async () => ({ text: diskText })),
        write: vi.fn(async text => { diskText = text; writes.push(text) }),
      },
    }
    const second = renderHook(() => useLiveFile(path, diskText, reloadedSource, { draftKey }))

    await waitFor(() => expect(writes).toEqual([updated]))
    await waitFor(() => expect(second.result.current.state).toMatchObject({ status: 'saved', text: updated }))
    expect(diskText).toBe(updated)
    expect(sessionDraftStore.get(draftKey)).toBeNull()
    expect(window.localStorage.length).toBe(0)
  })

  it('常驻后台标签页（active: false）里的正文打字在 pagehide 时同样落盘暂存并在重载后恢复', async () => {
    const path = '/proj/笔记.md'
    const draftKey = liveFileDraftKey('writer', path)
    let diskText = '# 标题\n原内容\n'

    const stalledSource: LiveFileSource = {
      active: false,
      io: {
        read: vi.fn(async () => ({ text: diskText })),
        write: vi.fn(() => new Promise<void>(() => {})),
      },
    }
    const first = renderHook(() => useLiveFile(path, diskText, stalledSource, { structured: true, draftKey }))
    await waitFor(() => expect(first.result.current.engine).not.toBeNull())

    const edited = '# 标题\n原内容\n新打的一行\n'
    act(() => {
      first.result.current.engine!.edit(edited)
    })
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(sessionDraftStore.get(draftKey)).toMatchObject({ base: diskText, local: edited })
    first.unmount()

    const reloadedSource: LiveFileSource = {
      active: true,
      io: {
        read: vi.fn(async () => ({ text: diskText })),
        write: vi.fn(async text => { diskText = text }),
      },
    }
    const second = renderHook(() => useLiveFile(path, diskText, reloadedSource, { structured: true, draftKey }))
    await waitFor(() => expect(diskText).toBe(edited))
    await waitFor(() => expect(second.result.current.state?.status).toBe('saved'))
    expect(sessionDraftStore.get(draftKey)).toBeNull()

    clearAllLiveFileDrafts()
  })
})

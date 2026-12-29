// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useFileWorkspace } from '../src/app/hooks/useFileWorkspace'
import { useProjectSessions } from '../src/app/hooks/useProjectSessions'
import type { FileContent, ProjectBoard } from '../src/domain/types'

afterEach(cleanup)
const content = (path = '/work/a.md', text = 'original'): FileContent => ({ path, text, binary: false, truncated: false })
const makeApi = () => ({ getWorkspacePath: vi.fn(async () => ({ cwd: '/work' })), listFiles: vi.fn(async () => []), readFileContent: vi.fn(async (path: string) => content(path)), writeFile: vi.fn(async (path: string) => ({ path })) })
const initial = { enabled: true, scope: 'files', profile: 'default', file: '/work/a.md' }

describe('file workspace state and native writes', () => {
  it('resolves the selected profile workspace and reads/writes through the target-scoped live channel', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, initial))
    await waitFor(() => expect(result.current.fileContent?.text).toBe('original'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.getWorkspacePath).toHaveBeenCalledWith('default')
    expect(api.listFiles).toHaveBeenCalledWith('default', '/work')
    await expect(result.current.live!.read()).resolves.toEqual(content('/work/a.md', 'original'))
    await act(() => result.current.live!.write('new'))
    expect(api.readFileContent).toHaveBeenCalledTimes(2)
    expect(api.writeFile).toHaveBeenCalledExactlyOnceWith('/work/a.md', 'new', 'default')
    expect(result.current.fileContent?.text).toBe('new')
  })

  it('maps missing disk files to null in live.read and skips text reads for binary preview formats', async () => {
    const api = makeApi()
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: initial })
    await waitFor(() => expect(result.current.live).not.toBeNull())
    api.readFileContent.mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 }))
    await expect(result.current.live!.read()).resolves.toBeNull()
    api.readFileContent.mockRejectedValueOnce(Object.assign(new Error('denied'), { status: 403 }))
    await expect(result.current.live!.read()).rejects.toThrow('denied')
    const readsBeforeBinary = api.readFileContent.mock.calls.length
    for (const file of ['/work/diagram.png', '/work/旧版.PPT', '/work/新版.pptx']) {
      rerender({ ...initial, file })
      await waitFor(() => expect(result.current.fileContent).toMatchObject({ path: file, binary: true }))
    }
    expect(api.readFileContent).toHaveBeenCalledTimes(readsBeforeBinary)
    expect(api.writeFile).not.toHaveBeenCalled()
  })

  it('keeps same-file preview available when a retry fails', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, initial))
    await waitFor(() => expect(result.current.fileContent).not.toBeNull())
    api.readFileContent.mockRejectedValue(new Error('read denied'))
    act(() => result.current.retryFile())
    expect(result.current.fileContent?.text).toBe('original')
    await waitFor(() => expect(result.current.fileError).toBe('read denied'))
    expect(result.current.fileContent?.text).toBe('original')
  })

  it('does not show an old profile read in a new profile, or apply its late save', async () => {
    const api = makeApi()
    let finish!: (value: { path: string }) => void
    api.writeFile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: initial })
    await waitFor(() => expect(result.current.fileContent).not.toBeNull())
    const oldLive = result.current.live!
    let saving!: Promise<void>
    act(() => { saving = oldLive.write('owner draft') })
    await waitFor(() => expect(api.writeFile).toHaveBeenCalled())
    api.readFileContent.mockResolvedValue(content('/work/a.md', 'designer version'))
    rerender({ ...initial, profile: 'designer' })
    expect(result.current.fileContent).toBeNull()
    await waitFor(() => expect(result.current.fileContent?.text).toBe('designer version'))
    const readsBeforeLateClose = api.readFileContent.mock.calls.length
    await act(async () => { finish({ path: '/work/a.md' }); await saving; oldLive.close() })
    expect(api.writeFile).toHaveBeenCalledWith('/work/a.md', 'owner draft', 'default')
    expect(result.current.fileContent?.text).toBe('designer version')
    expect(api.readFileContent).toHaveBeenCalledTimes(readsBeforeLateClose)
  })

  it.each(['account', 'file', 'disabled'] as const)('isolates captured live writes and close hooks after a change of %s, even if the same file opens again', async change => {
    const api = makeApi()
    const original = { ...initial, identity: 1 }
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: original })
    await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    const captured = result.current.live!
    if (change === 'account') {
      rerender({ ...original, identity: 2 })
      await waitFor(() => expect(api.readFileContent).toHaveBeenCalledTimes(2))
      await expect(captured.read()).rejects.toMatchObject({ status: 401 })
      await expect(captured.write('old draft')).rejects.toMatchObject({ status: 401 })
      expect(api.writeFile).not.toHaveBeenCalled()
    } else {
      rerender(change === 'file' ? { ...original, file: '/work/b.md' } : { ...original, enabled: false })
      rerender(original)
      await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    }
    const readsBeforeClose = api.readFileContent.mock.calls.length
    act(() => captured.close())
    expect(api.readFileContent).toHaveBeenCalledTimes(readsBeforeClose)
  })

  it('ignores a write receipt and close reload from another login at the same profile and path', async () => {
    const api = makeApi()
    const original = { ...initial, identity: 1 }
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: original })
    await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    const oldLive = result.current.live!
    let finish!: (value: { path: string }) => void
    api.writeFile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const saving = oldLive.write('first account')
    await waitFor(() => expect(api.writeFile).toHaveBeenCalledOnce())
    api.readFileContent.mockResolvedValue(content(initial.file, 'second account'))
    rerender({ ...original, identity: 2 })
    await waitFor(() => expect(result.current.fileContent?.text).toBe('second account'))
    const reads = api.readFileContent.mock.calls.length
    await act(async () => { finish({ path: initial.file }); await saving; oldLive.close() })
    expect(result.current.fileContent?.text).toBe('second account')
    expect(api.readFileContent).toHaveBeenCalledTimes(reads)
  })

  it('discards stale pre-write retry reads and rereads disk when live.close runs on the active target', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, initial))
    await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    let finishRead!: (value: FileContent) => void
    api.readFileContent.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve }))
    act(() => result.current.retryFile())
    await act(() => result.current.live!.write('submitted draft'))
    await act(async () => finishRead(content(initial.file, 'stale before write')))
    expect(result.current.fileContent?.text).toBe('submitted draft')
    api.readFileContent.mockResolvedValueOnce(content(initial.file, 'latest on disk'))
    act(() => result.current.live!.close())
    await waitFor(() => expect(result.current.fileContent?.text).toBe('latest on disk'))
    expect(api.writeFile).toHaveBeenCalledOnce()
  })

  it('does not silently open the default workspace for a project without folders', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, { ...initial, scope: 'project', file: undefined, requireRoot: true }))
    await waitFor(() => expect(result.current.error).toContain('没有配置文件目录'))
    expect(api.listFiles).not.toHaveBeenCalled()
  })

  it('auto-refreshes directory listings on poll and window focus and bumps treeRefreshSignal', async () => {
    const api = makeApi()
    api.listFiles.mockResolvedValueOnce([{ name: 'a.md', path: '/work/a.md', kind: 'file', meta: '1 KB', color: '#6655cc' }])
    vi.useFakeTimers()
    try {
      const { result, unmount } = renderHook(() => useFileWorkspace(api, { ...initial, file: undefined }))
      await act(async () => {})
      expect(result.current.files.map(item => item.name)).toEqual(['a.md'])
      const initialSignal = result.current.treeRefreshSignal

      // 5s 内不再轮询；15s 后未变化轮询不递增 treeRefreshSignal，避免无意义触发整棵目录树重拉。
      const callsAfterInit = api.listFiles.mock.calls.length
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(api.listFiles).toHaveBeenCalledTimes(callsAfterInit)

      api.listFiles.mockResolvedValueOnce([{ name: 'a.md', path: '/work/a.md', kind: 'file', meta: '1 KB', color: '#6655cc' }])
      await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
      expect(api.listFiles).toHaveBeenCalledTimes(callsAfterInit + 1)
      expect(result.current.treeRefreshSignal).toBe(initialSignal)

      api.listFiles.mockResolvedValueOnce([
        { name: 'a.md', path: '/work/a.md', kind: 'file', meta: '1 KB', color: '#6655cc' },
        { name: 'b.md', path: '/work/b.md', kind: 'file', meta: '2 KB', color: '#6655cc' },
      ])
      await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
      expect(result.current.files.map(item => item.name)).toEqual(['a.md', 'b.md'])
      expect(result.current.treeRefreshSignal).toBeGreaterThan(initialSignal)

      const signalBeforeFocus = result.current.treeRefreshSignal
      api.listFiles.mockResolvedValueOnce([
        { name: 'a.md', path: '/work/a.md', kind: 'file', meta: '1 KB', color: '#6655cc' },
        { name: 'b.md', path: '/work/b.md', kind: 'file', meta: '2 KB', color: '#6655cc' },
        { name: 'c.md', path: '/work/c.md', kind: 'file', meta: '3 KB', color: '#6655cc' },
      ])
      await act(async () => { window.dispatchEvent(new Event('focus')) })
      expect(result.current.files.map(item => item.name)).toEqual(['a.md', 'b.md', 'c.md'])
      expect(result.current.treeRefreshSignal).toBeGreaterThan(signalBeforeFocus)

      // 连续切换窗口/DevTools（30s 内）不再触发 listFiles 或递增 treeRefreshSignal。
      const callsAfterFocus = api.listFiles.mock.calls.length
      const signalAfterFocus = result.current.treeRefreshSignal
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); window.dispatchEvent(new Event('focus')) })
      expect(api.listFiles).toHaveBeenCalledTimes(callsAfterFocus)
      expect(result.current.treeRefreshSignal).toBe(signalAfterFocus)
      unmount()
    } finally { vi.useRealTimers() }
  })
})

describe('native project session projection', () => {
  it('uses native lanes, preserves profile identity and keeps externally attributed sessions', async () => {
    const row = { id: 'same', title: 'worktree conversation', preview: '', cwd: '/native/worktree/outside/project' }
    const api = { getProjectBoard: vi.fn(async () => ({ id: 'p', label: 'p', sessionCount: 2, previewSessions: [row], lanes: [{ id: 'l', label: 'l', sessions: [row, { ...row, profile: 'designer' }] }] })) }
    const { result } = renderHook(() => useProjectSessions(api, true, 'default', 'p', 6000))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.getProjectBoard).toHaveBeenCalledWith('default', 'p', 6001)
    expect(result.current.sessions.map(row => row.profile)).toEqual(['default', 'designer'])
    expect(result.current.sessions[0].cwd).toBe('/native/worktree/outside/project')
  })
  it('retains same-identity rows offline, stops polling and refreshes immediately on reconnect', async () => {
    const previous = { id: 's', title: 'before reconnect', preview: '' }
    const project = { id: 'p', label: 'p', sessionCount: 1, previewSessions: [previous], lanes: [] }
    const api = { getProjectBoard: vi.fn(async () => project) }
    const options = { identity: 1, connected: true }
    vi.useFakeTimers()
    try {
      const { result, rerender, unmount } = renderHook(props => useProjectSessions(api, true, 'default', 'p', 0, props), { initialProps: options })
      await act(async () => {})
      expect(result.current.sessions[0]?.title).toBe(previous.title)
      rerender({ ...options, connected: false })
      expect(result.current.sessions[0]?.title).toBe(previous.title)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30000)
        window.dispatchEvent(new Event('focus'))
        result.current.retry()
      })
      expect(api.getProjectBoard).toHaveBeenCalledTimes(1)
      api.getProjectBoard.mockResolvedValue({ ...project, previewSessions: [{ ...previous, title: 'fresh' }] })
      await act(async () => rerender(options))
      expect(result.current.sessions[0]?.title).toBe('fresh')
      expect(api.getProjectBoard).toHaveBeenCalledTimes(2)
      unmount()
    } finally { vi.useRealTimers() }
  })

  it('clears selected group rows on identity change, even for identical native IDs, and ignores late reads', async () => {
    const previous = { id: 's', title: 'private title', preview: '' }
    const project: ProjectBoard = { id: 'p', label: 'p', sessionCount: 1, previewSessions: [previous], lanes: [] }
    const api = { getProjectBoard: vi.fn(async () => project) }
    const options = { identity: 1, connected: true }
    const { result, rerender } = renderHook(props => useProjectSessions(api, true, 'default', 'p', 0, props), { initialProps: options })
    await waitFor(() => expect(result.current.sessions[0]?.title).toBe(previous.title))
    let finish!: (board: ProjectBoard) => void
    api.getProjectBoard.mockImplementationOnce(() => new Promise<ProjectBoard>(resolve => { finish = resolve }))
    act(() => result.current.retry())
    rerender({ identity: 2, connected: false })
    expect(result.current.sessions).toEqual([])
    await act(async () => finish(project))
    expect(result.current.sessions).toEqual([])
    api.getProjectBoard.mockRejectedValueOnce(new Error('offline'))
    rerender({ identity: 2, connected: true })
    await waitFor(() => expect(result.current.error).toBe('offline'))
    expect(result.current.sessions).toEqual([])
  })
})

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
  it('resolves the selected profile workspace and verifies content before saving', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, initial))
    await waitFor(() => expect(result.current.fileContent?.text).toBe('original'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.getWorkspacePath).toHaveBeenCalledWith('default')
    expect(api.listFiles).toHaveBeenCalledWith('default', '/work')
    await act(() => result.current.save('new', result.current.fileContent!))
    expect(api.readFileContent).toHaveBeenCalledTimes(2)
    expect(api.writeFile).toHaveBeenCalledExactlyOnceWith('/work/a.md', 'new', 'default')
    expect(result.current.fileContent?.text).toBe('new')
  })

  it('rejects external changes, incomplete previews and mismatched targets without writing', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, initial))
    await waitFor(() => expect(result.current.fileContent).not.toBeNull())
    const original = result.current.fileContent!
    api.readFileContent.mockResolvedValue(content('/work/a.md', 'external change'))
    await expect(result.current.save('draft', original)).rejects.toThrow('其它窗口或 Agent')
    await expect(result.current.save('draft', { ...original, truncated: true })).rejects.toThrow('不完整预览')
    await expect(result.current.save('draft', { ...original, binary: true })).rejects.toThrow('二进制')
    await expect(result.current.save('draft', content('/other.md'))).rejects.toThrow('不一致')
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
    let saving!: Promise<void>
    act(() => { saving = result.current.save('owner draft', result.current.fileContent!) })
    await waitFor(() => expect(api.writeFile).toHaveBeenCalled())
    api.readFileContent.mockResolvedValue(content('/work/a.md', 'designer version'))
    rerender({ ...initial, profile: 'designer' })
    expect(result.current.fileContent).toBeNull()
    await waitFor(() => expect(result.current.fileContent?.text).toBe('designer version'))
    await act(async () => { finish({ path: '/work/a.md' }); await saving })
    expect(api.writeFile).toHaveBeenCalledWith('/work/a.md', 'owner draft', 'default')
    expect(result.current.fileContent?.text).toBe('designer version')
  })

  it.each(['account', 'file', 'disabled'] as const)('cancels preflight writes after a change of %s, even if the same file opens again', async change => {
    const api = makeApi()
    const original = { ...initial, identity: 1 }
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: original })
    await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    let finish!: (value: FileContent) => void
    api.readFileContent.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const saving = result.current.save('old draft', result.current.fileContent!)
    if (change === 'account') rerender({ ...original, identity: 2 })
    else {
      rerender(change === 'file' ? { ...original, file: '/work/b.md' } : { ...original, enabled: false })
      rerender(original)
    }
    finish(content())
    await expect(saving).rejects.toThrow('已取消本次保存')
    expect(api.writeFile).not.toHaveBeenCalled()
  })

  it('ignores a write receipt from another login at the same profile and path', async () => {
    const api = makeApi()
    const original = { ...initial, identity: 1 }
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: original })
    await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    let finish!: (value: { path: string }) => void
    api.writeFile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const saving = result.current.save('first account', result.current.fileContent!)
    await waitFor(() => expect(api.writeFile).toHaveBeenCalledOnce())
    api.readFileContent.mockResolvedValue(content(initial.file, 'second account'))
    rerender({ ...original, identity: 2 })
    await waitFor(() => expect(result.current.fileContent?.text).toBe('second account'))
    const reads = api.readFileContent.mock.calls.length
    await act(async () => { finish({ path: initial.file }); await saving })
    expect(result.current.fileContent?.text).toBe('second account')
    expect(api.readFileContent).toHaveBeenCalledTimes(reads)
  })

  it('rereads disk when an earlier write finishes after reopening the same target', async () => {
    const api = makeApi()
    const { result, rerender } = renderHook(props => useFileWorkspace(api, props), { initialProps: initial })
    await waitFor(() => expect(result.current.fileContent).toBeTruthy())
    let finish!: (value: { path: string }) => void
    api.writeFile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const saving = result.current.save('submitted draft', result.current.fileContent!)
    await waitFor(() => expect(api.writeFile).toHaveBeenCalledOnce())
    rerender({ ...initial, file: '/work/b.md' })
    rerender(initial)
    await waitFor(() => expect(result.current.fileContent?.text).toBe('original'))
    api.readFileContent.mockResolvedValue(content(initial.file, 'latest on disk'))
    await act(async () => { finish({ path: initial.file }); await saving })
    await waitFor(() => expect(result.current.fileContent?.text).toBe('latest on disk'))
    expect(api.writeFile).toHaveBeenCalledOnce()
  })

  it('does not silently open the default workspace for a project without folders', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useFileWorkspace(api, { ...initial, scope: 'project', file: undefined, requireRoot: true }))
    await waitFor(() => expect(result.current.error).toContain('没有配置文件目录'))
    expect(api.listFiles).not.toHaveBeenCalled()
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

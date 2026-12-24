// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProjectDirectoryConversations } from '../src/app/hooks/useProjectDirectoryConversations'
import { useSessionIndex } from '../src/app/hooks/useSessionIndex'
import { PINNED_FOCUS_MIN_INTERVAL_MS, usePinnedProjectSessions } from '../src/features/project-pins/usePinnedProjectSessions'
import {
  BACKGROUND_SLOT_LEASE_MS,
  BackgroundRequestQueue,
  DIRECTORY_SESSION_CACHE_TTL_MS,
  readDirectorySessionsCached,
} from '../src/services/gateway/background-session-queue'
import type { Bot, ProjectItem } from '../src/domain/types'
import type { SessionPage } from '../src/services/gateway/domain-api'

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const botOf = (id: string): Bot => ({
  id, name: id, group: '', subtitle: '', description: '', emoji: 'B', accent: '', online: true, lastSeen: '',
})

const projOf = (id: string, ownerProfile: string, root: string): ProjectItem => ({
  id, ownerProfile, name: id, description: '', color: '', folders: 1, sessions: 0, primaryPath: root, folderPaths: [root],
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('共享后台会话查询队列与目录缓存', () => {
  it('按优先级调度、限制最大并发为 2，排队中被取消的任务不再发出', async () => {
    const queue = new BackgroundRequestQueue(2)
    const started: string[] = []
    const tasks = new Map<string, ReturnType<typeof deferred<string>>>()
    const run = (name: string) => () => {
      started.push(name)
      const d = deferred<string>()
      tasks.set(name, d)
      return d.promise
    }

    const p1 = queue.enqueue(run('low-1'), { priority: 0 })
    const p2 = queue.enqueue(run('low-2'), { priority: 0 })
    const cancelMe = new AbortController()
    const pCanceled = queue.enqueue(run('canceled-queued'), { priority: 5, signal: cancelMe.signal })
    const pLow3 = queue.enqueue(run('low-3'), { priority: 0 })
    const pHigh = queue.enqueue(run('high-active'), { priority: 10 })

    expect(started).toEqual(['low-1', 'low-2'])
    expect(queue.activeCount).toBe(2)

    cancelMe.abort()
    await expect(pCanceled).rejects.toMatchObject({ name: 'AbortError' })

    tasks.get('low-1')!.resolve('ok-1')
    expect(await p1).toBe('ok-1')
    // 优先级高的排在普通任务前面，已取消的 never started。
    expect(started).toEqual(['low-1', 'low-2', 'high-active'])

    tasks.get('low-2')!.resolve('ok-2')
    tasks.get('high-active')!.resolve('ok-high')
    expect(await Promise.all([p2, pHigh])).toEqual(['ok-2', 'ok-high'])
    expect(started).toEqual(['low-1', 'low-2', 'high-active', 'low-3'])
    tasks.get('low-3')!.resolve('ok-3')
    expect(await pLow3).toBe('ok-3')
    expect(started).not.toContain('canceled-queued')
  })

  it('批量同步取消运行中与排队中的 10 个任务时不会连环误发未开始任务', async () => {
    const queue = new BackgroundRequestQueue(2)
    const started: number[] = []
    const controllers: AbortController[] = []
    const promises: Promise<string>[] = []

    for (let i = 0; i < 10; i++) {
      const controller = new AbortController()
      controllers.push(controller)
      promises.push(queue.enqueue(() => {
        started.push(i)
        return deferred<string>().promise
      }, { signal: controller.signal }))
    }

    expect(started).toEqual([0, 1])
    expect(queue.activeCount).toBe(2)
    expect(queue.pendingCount).toBe(8)

    // 同步逐个取消全部任务：只有最初已经启动的 2 个发出过，后面 8 个绝不被连环启动。
    for (const controller of controllers) controller.abort()

    const settled = await Promise.allSettled(promises)
    expect(settled.every(item => item.status === 'rejected')).toBe(true)
    expect(started).toEqual([0, 1])
    expect(queue.activeCount).toBe(0)
    expect(queue.pendingCount).toBe(0)
  })

  it('单任务占用名额超过 15 秒租期时自动释放名额让后续任务推进，且原请求随后返回仍正常交付', async () => {
    vi.useFakeTimers()
    const queue = new BackgroundRequestQueue(2)
    const hung1 = deferred<string>()
    const hung2 = deferred<string>()
    const third = deferred<string>()
    const started: string[] = []

    const p1 = queue.enqueue(() => { started.push('hung-1'); return hung1.promise })
    const p2 = queue.enqueue(() => { started.push('hung-2'); return hung2.promise })
    const p3 = queue.enqueue(() => { started.push('third'); return third.promise })

    expect(started).toEqual(['hung-1', 'hung-2'])
    expect(queue.activeCount).toBe(2)

    // 14 秒时仍未到租期，third 仍在排队。
    vi.advanceTimersByTime(BACKGROUND_SLOT_LEASE_MS - 1_000)
    expect(started).toEqual(['hung-1', 'hung-2'])

    // 超过 15 秒后释放卡住的名额，third 开始执行，但 hung-1/hung-2 不被取消。
    vi.advanceTimersByTime(1_000)
    expect(started).toEqual(['hung-1', 'hung-2', 'third'])
    expect(queue.activeCount).toBe(1)

    third.resolve('ok-3')
    expect(await p3).toBe('ok-3')
    expect(queue.activeCount).toBe(0)

    // 迟到的卡住请求最终返回时仍正常交付，且不把 activeCount 扣成负数。
    hung1.resolve('late-1')
    hung2.resolve('late-2')
    expect(await Promise.all([p1, p2])).toEqual(['late-1', 'late-2'])
    expect(queue.activeCount).toBe(0)
  })

  it('三处后台查询合计最多占 2 条连接，并优先执行当前查看的 BOT 与项目', async () => {
    let active = 0
    let maxActive = 0
    const pending: Array<ReturnType<typeof deferred<SessionPage>>> = []
    const called: string[] = []
    const track = (tag: string) => {
      called.push(tag)
      active++
      maxActive = Math.max(maxActive, active)
      const d = deferred<SessionPage>()
      pending.push(d)
      return d.promise.finally(() => { active-- })
    }

    const api = {
      listSessionPage: vi.fn((profile: string) => track(`index:${profile}`)),
      listDirectorySessionsPage: vi.fn((profile: string, root: string) => track(`dir:${profile}:${root}`)),
      getProjectBoard: vi.fn(),
      getProjectSessionsPage: vi.fn(async () => ({
        sessions: [{ id: 'own-1', title: '原生先出', preview: '', lastActive: 500, messageCount: 2, profile: 'b1' }],
        hasMore: false,
        sessionCount: 1,
      })),
    }

    const bots = [botOf('b1'), botOf('b2'), botOf('b3'), botOf('b4')]
    const projects = [projOf('p1', 'b1', '/work/p1')]
    const pins = new Set(['b1:p1'])

    const { result } = renderHook(() => {
      const idx = useSessionIndex(api, { profiles: bots.map(b => b.id), enabled: true, identityKey: 1, priorityProfiles: ['b3'] })
      const pinned = usePinnedProjectSessions(api, { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1, priorityProjectKey: 'b1:p1' })
      const dir = useProjectDirectoryConversations(api, { enabled: true, connected: true, identity: 1, projectKey: 'b1/p1', profiles: bots.map(b => b.id), roots: ['/work/p1'], priorityProfiles: ['b1'] })
      return { idx, pinned, dir }
    })

    // 固定项目原生结果不等目录补查就立即展示。
    await waitFor(() => expect(result.current.pinned.byKey.get('b1:p1')?.items.map(item => item.session.id)).toEqual(['own-1']))
    expect(result.current.pinned.byKey.get('b1:p1')?.loading).toBe(false)

    act(() => result.current.dir.start())
    expect(maxActive).toBeLessThanOrEqual(2)
    // 当前优先 BOT b3 排在第一位。
    expect(called[0]).toBe('index:b3')

    // 依次完成所有挂起请求，全程并发严格 <= 2，且相同 (profile, root) 在 pinned 与 dir 间复用结果不重复请求。
    while (pending.length) {
      const batch = pending.splice(0)
      await act(async () => {
        for (const task of batch) task.resolve({ sessions: [], total: 0 })
      })
    }

    expect(maxActive).toBe(2)
    // 4 个 BOT × 1 个目录，在 pinned 和 dir 两处共享缓存/在途请求，总共只发 4 次而非 8 次。
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(4)
  })

  it('目录缓存在 60 秒内复用结果、跨账号 identity 完全隔离', async () => {
    let clock = 1_000_000
    const api = {
      listDirectorySessionsPage: vi.fn(async (profile: string): Promise<SessionPage> => ({
        sessions: [{ id: `s-${clock}`, profile, title: 't', preview: '', lastActive: clock }],
        total: 1,
      })),
    }

    const first = await readDirectorySessionsCached(api, 'bot', '/work', 0, { identity: 1, now: () => clock })
    clock += 30_000
    const second = await readDirectorySessionsCached(api, 'bot', '/work', 0, { identity: 1, now: () => clock })
    expect(second).toBe(first)
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(1)

    // 切换账号 identity 后绝不串用旧缓存。
    const otherAccount = await readDirectorySessionsCached(api, 'bot', '/work', 0, { identity: 2, now: () => clock })
    expect(otherAccount).not.toBe(first)
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)

    // 超过 60 秒 TTL 后重新拉取。
    clock += DIRECTORY_SESSION_CACHE_TTL_MS + 1
    await readDirectorySessionsCached(api, 'bot', '/work', 0, { identity: 1, now: () => clock })
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(3)
  })

  it('固定项目在上一批未完成或最短间隔内 focus 不重发', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'))
    const dirDeferred = deferred<SessionPage>()
    const api = {
      getProjectBoard: vi.fn(),
      getProjectSessionsPage: vi.fn(async () => ({
        sessions: [{ id: 'own-1', title: '原生', preview: '', lastActive: 500, messageCount: 2, profile: 'owner' }],
        hasMore: false,
        sessionCount: 1,
      })),
      listDirectorySessionsPage: vi.fn(() => dirDeferred.promise),
    }

    const bots = [botOf('owner')]
    const projects = [projOf('p1', 'owner', '/work/p1')]
    const pins = new Set(['owner:p1'])
    renderHook(() => usePinnedProjectSessions(api, { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1 }))

    await act(async () => {})
    expect(api.getProjectSessionsPage).toHaveBeenCalledTimes(1)
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(1)

    // 上一批目录补查还在进行时触发 focus：不重发。
    act(() => window.dispatchEvent(new Event('focus')))
    await act(async () => {})
    expect(api.getProjectSessionsPage).toHaveBeenCalledTimes(1)

    // 完成后但仍在最短间隔内触发 focus：不重发。
    await act(async () => { dirDeferred.resolve({ sessions: [], total: 0 }) })
    vi.advanceTimersByTime(PINNED_FOCUS_MIN_INTERVAL_MS - 1_000)
    act(() => window.dispatchEvent(new Event('focus')))
    await act(async () => {})
    expect(api.getProjectSessionsPage).toHaveBeenCalledTimes(1)

    // 超过最短间隔后再 focus：允许刷新原生会话（目录仍在 60s 缓存内复用）。
    vi.advanceTimersByTime(2_000)
    act(() => window.dispatchEvent(new Event('focus')))
    await act(async () => {})
    expect(api.getProjectSessionsPage).toHaveBeenCalledTimes(2)
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(1)
  })

  it('固定项目在 revision 变化时绕过并失效 60 秒目录缓存，避免显示刚删除或改名的旧会话', async () => {
    let dirRows = [
      { id: 'dir-1', title: '旧标题', preview: '', lastActive: 900, messageCount: 2, profile: 'helper' },
      { id: 'dir-2', title: '将被删除', preview: '', lastActive: 800, messageCount: 2, profile: 'helper' },
    ]
    const api = {
      getProjectBoard: vi.fn(),
      getProjectSessionsPage: vi.fn(async () => ({ sessions: [], hasMore: false, sessionCount: 0 })),
      listDirectorySessionsPage: vi.fn(async (profile: string): Promise<SessionPage> => ({
        sessions: profile === 'helper' ? dirRows : [],
        total: profile === 'helper' ? dirRows.length : 0,
      })),
    }

    const bots = [botOf('owner'), botOf('helper')]
    const projects = [projOf('p1', 'owner', '/work/p1')]
    const pins = new Set(['owner:p1'])
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) => usePinnedProjectSessions(api, { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1, revision }),
      { initialProps: { revision: 0 } },
    )

    await waitFor(() => expect(result.current.byKey.get('owner:p1')?.items.map(i => [i.session.id, i.session.title])).toEqual([
      ['dir-1', '旧标题'],
      ['dir-2', '将被删除'],
    ]))
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)

    // 模拟用户改名 dir-1 并删除 dir-2 后 revision 递增：必须绕过 60 秒缓存读到最新列表。
    dirRows = [{ id: 'dir-1', title: '新标题', preview: '', lastActive: 900, messageCount: 2, profile: 'helper' }]
    rerender({ revision: 1 })

    await waitFor(() => expect(result.current.byKey.get('owner:p1')?.items.map(i => [i.session.id, i.session.title])).toEqual([
      ['dir-1', '新标题'],
    ]))
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(4)
  })

  it('项目目录对话在删除或改名后重新进入同一项目时，不会从 60 秒缓存读回已删除或旧标题会话', async () => {
    let remoteRows = [
      { id: 's-keep', profile: 'assistant', title: '旧标题', preview: '', cwd: '/work', lastActive: 20 },
      { id: 's-del', profile: 'assistant', title: '待删对话', preview: '', cwd: '/work', lastActive: 10 },
    ]
    const api = {
      listDirectorySessionsPage: vi.fn(async (): Promise<SessionPage> => ({
        sessions: remoteRows,
        total: remoteRows.length,
      })),
    }
    const baseOpts = { enabled: true, connected: true, identity: 1, projectKey: 'default/p1', profiles: ['assistant'], roots: ['/work'] }
    const { result, rerender } = renderHook(props => useProjectDirectoryConversations(api, props), { initialProps: baseOpts })

    act(() => result.current.start())
    await waitFor(() => expect(result.current.sessions.map(s => s.id)).toEqual(['s-keep', 's-del']))
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(1)

    // 删除 s-del 并改名 s-keep（同时模拟后端已同步更新），然后切走再重新进入该项目。
    remoteRows = [{ id: 's-keep', profile: 'assistant', title: '新标题', preview: '', cwd: '/work', lastActive: 20 }]
    act(() => {
      result.current.removeSessions('assistant', ['s-del'])
      result.current.updateTitle('assistant', 's-keep', '新标题')
    })
    rerender({ ...baseOpts, projectKey: 'default/other' })
    rerender(baseOpts)

    act(() => result.current.start())
    await waitFor(() => expect(result.current.sessions.map(s => [s.id, s.title])).toEqual([['s-keep', '新标题']]))
    expect(api.listDirectorySessionsPage).toHaveBeenCalledTimes(2)
  })
})

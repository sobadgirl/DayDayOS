// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { belongsToOtherChildProject, quickAccessGroups, usePinnedProjectSessions, useProjectPins } from '../src/features/project-pins'
import type { Bot, ProjectItem } from '../src/domain/types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const proj = (id: string, ownerProfile = 'default'): ProjectItem => ({
  id, ownerProfile, name: id, description: '', color: '', folders: 1, sessions: 0
})

it('sorts pinned quick-access projects by saved order and appends newly pinned ones', () => {
  const projects = [proj('a'), proj('b'), proj('c')]
  const pins = new Set(['default:a', 'default:b', 'default:c'])
  const bot = { id: 'default', name: 'default', group: '', subtitle: '', description: '', emoji: 'A', accent: '', online: true, lastSeen: '' }
  const result = quickAccessGroups(
    [
      { key: 'pinned', label: '已置顶', pinned: true, items: [] },
      { key: 'other', label: '其他对话', items: [{ kind: 'session', bot, session: { id: 's1', title: 't', profile: 'default', preview: '' } }] }
    ],
    projects,
    pins,
    ['default:c', 'default:a']
  )
  expect(result.map(g => g.label)).toEqual(['已置顶', 'c', 'a', 'b', '其他对话'])
})

it('loads and persists pinned project order via domain api', async () => {
  const api = {
    listPinnedProjects: vi.fn(async () => new Set(['default:a', 'default:b'])),
    listPinnedProjectState: vi.fn(async () => ({ pins: new Set(['default:a', 'default:b']), order: ['default:b', 'default:a'] })),
    setProjectPinned: vi.fn(async () => new Set(['default:a', 'default:b'])),
    setPinnedProjectOrder: vi.fn(async (order: string[]) => order)
  }
  const { result } = renderHook(() => useProjectPins(api, { enabled: true, identity: 1 }))
  await waitFor(() => expect(result.current.order).toEqual(['default:b', 'default:a']))

  await act(async () => { await result.current.reorder(['default:a', 'default:b']) })
  expect(api.setPinnedProjectOrder).toHaveBeenCalledWith(['default:a', 'default:b'])
  expect(result.current.order).toEqual(['default:a', 'default:b'])
})

it('loads each pinned project own first 5 sessions and paginates more independently', async () => {
  const bots: Bot[] = [{ id: 'default', name: 'default', group: '', subtitle: '', description: '', emoji: 'A', accent: '', online: true, lastSeen: '' }]
  const projects = [proj('alpha'), proj('beta')]
  const pins = new Set(['default:alpha', 'default:beta'])
  const makeSessions = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i + 1}`,
    title: `${prefix} 对话 ${i + 1}`,
    preview: '',
    lastActive: 1000 - i,
    messageCount: 2,
    profile: 'default'
  }))
  const getProjectBoard = vi.fn(async (_profile: string | undefined, projectId: string, sessionLimit = 5000) => {
    const all = projectId === 'alpha' ? makeSessions('alpha', 7) : makeSessions('beta', 2)
    return { id: projectId, label: projectId, sessionCount: all.length, previewSessions: all.slice(0, sessionLimit), lanes: [] }
  })
  const { result } = renderHook(() => usePinnedProjectSessions(
    { getProjectBoard },
    { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1 }
  ))
  await waitFor(() => expect(result.current.byKey.get('default:alpha')?.items).toHaveLength(5))
  expect(getProjectBoard).toHaveBeenCalledWith('default', 'alpha', 6)
  expect(getProjectBoard).toHaveBeenCalledWith('default', 'beta', 6)
  expect(result.current.byKey.get('default:alpha')?.hasMore).toBe(true)
  expect(result.current.byKey.get('default:beta')?.items).toHaveLength(2)
  expect(result.current.byKey.get('default:beta')?.hasMore).toBe(false)

  act(() => { result.current.loadMore('default:alpha') })
  await waitFor(() => expect(result.current.byKey.get('default:alpha')?.items).toHaveLength(7))
  expect(getProjectBoard).toHaveBeenCalledWith('default', 'alpha', 11)
  expect(result.current.byKey.get('default:alpha')?.hasMore).toBe(false)
})

it('prefers paged getProjectSessionsPage when available and respects remote hasMore', async () => {
  const bots: Bot[] = [{ id: 'default', name: 'default', group: '', subtitle: '', description: '', emoji: 'A', accent: '', online: true, lastSeen: '' }]
  const projects = [proj('alpha')]
  const pins = new Set(['default:alpha'])
  const makeSessions = (count: number) => Array.from({ length: count }, (_, i) => ({
    id: `s-${i + 1}`, title: `对话 ${i + 1}`, preview: '', lastActive: 1000 - i, messageCount: 2, profile: 'default'
  }))
  const getProjectSessionsPage = vi.fn(async (_profile: string | undefined, _projectId: string, limit = 5) => ({
    sessions: makeSessions(Math.min(limit, 8)),
    hasMore: limit < 8,
    sessionCount: 8
  }))
  const { result } = renderHook(() => usePinnedProjectSessions(
    { getProjectBoard: vi.fn(), getProjectSessionsPage },
    { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1 }
  ))
  await waitFor(() => expect(result.current.byKey.get('default:alpha')?.items).toHaveLength(5))
  expect(getProjectSessionsPage).toHaveBeenCalledWith('default', 'alpha', 5)
  expect(result.current.byKey.get('default:alpha')?.hasMore).toBe(true)

  act(() => { result.current.loadMore('default:alpha') })
  await waitFor(() => expect(result.current.byKey.get('default:alpha')?.items).toHaveLength(8))
  expect(getProjectSessionsPage).toHaveBeenCalledWith('default', 'alpha', 10)
  expect(result.current.byKey.get('default:alpha')?.hasMore).toBe(false)
})

it('merges cross-bot directory sessions with owner sessions and paginates from 5', async () => {
  const bots: Bot[] = [
    { id: 'owner', name: 'owner', group: '', subtitle: '', description: '', emoji: 'O', accent: '', online: true, lastSeen: '' },
    { id: 'helper', name: 'helper', group: '', subtitle: '', description: '', emoji: 'H', accent: '', online: true, lastSeen: '' }
  ]
  const projects: ProjectItem[] = [{ ...proj('pa', 'owner'), primaryPath: '/work/pa', folderPaths: ['/work/pa'] }]
  const pins = new Set(['owner:pa'])
  const getProjectSessionsPage = vi.fn(async () => ({
    sessions: [{ id: 'own-1', title: '定时任务支持范围', preview: '', lastActive: 500, messageCount: 2, profile: 'owner' }],
    hasMore: false,
    sessionCount: 1
  }))
  const listDirectorySessionsPage = vi.fn(async (profile: string) => ({
    sessions: profile === 'helper'
      ? Array.from({ length: 7 }, (_, i) => ({
          id: `dir-${i + 1}`, title: `目录对话 ${i + 1}`, preview: '', lastActive: 900 - i * 10, messageCount: 2, profile: 'helper'
        }))
      : [],
    total: profile === 'helper' ? 7 : 0
  }))
  const { result } = renderHook(() => usePinnedProjectSessions(
    { getProjectBoard: vi.fn(), getProjectSessionsPage, listDirectorySessionsPage },
    { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1 }
  ))
  await waitFor(() => expect(result.current.byKey.get('owner:pa')?.items).toHaveLength(5))
  expect(result.current.byKey.get('owner:pa')?.hasMore).toBe(true)

  act(() => { result.current.loadMore('owner:pa') })
  await waitFor(() => expect(result.current.byKey.get('owner:pa')?.items).toHaveLength(8))
  expect(result.current.byKey.get('owner:pa')?.hasMore).toBe(false)
})

it('skips fetching collapsed pinned projects when expandedKeys is provided and fetches on expand', async () => {
  const bots: Bot[] = [{ id: 'owner', name: 'owner', group: '', subtitle: '', description: '', emoji: 'O', accent: '', online: true, lastSeen: '' }]
  const projects = [proj('alpha', 'owner'), proj('beta', 'owner')]
  const pins = new Set(['owner:alpha', 'owner:beta'])
  const getAggregatedProjectSessionsPage = vi.fn(async (_owner: string, projectId: string) => ({
    sessions: [{ id: `${projectId}-1`, title: `${projectId} 对话`, preview: '', lastActive: 1000, messageCount: 2, profile: 'owner' }],
    total: 1,
    hasMore: false,
  }))
  const listDirectorySessionsPage = vi.fn()
  const { result, rerender } = renderHook(
    ({ expandedKeys }: { expandedKeys: Set<string> }) => usePinnedProjectSessions(
      { getProjectBoard: vi.fn(), getAggregatedProjectSessionsPage, listDirectorySessionsPage },
      { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1, expandedKeys },
    ),
    { initialProps: { expandedKeys: new Set<string>() } },
  )
  await act(async () => {})
  expect(getAggregatedProjectSessionsPage).not.toHaveBeenCalled()
  expect(listDirectorySessionsPage).not.toHaveBeenCalled()

  rerender({ expandedKeys: new Set(['owner:alpha']) })
  await waitFor(() => expect(result.current.byKey.get('owner:alpha')?.items.map(item => item.session.id)).toEqual(['alpha-1']))
  expect(getAggregatedProjectSessionsPage).toHaveBeenCalledTimes(1)
  expect(getAggregatedProjectSessionsPage).toHaveBeenCalledWith('owner', 'alpha', expect.objectContaining({ offset: 0, limit: 5, includeDirectory: true, minMessages: 1 }))
  expect(listDirectorySessionsPage).not.toHaveBeenCalled()

  // Expanding beta fetches ONLY beta (does not refetch already-loaded alpha)
  rerender({ expandedKeys: new Set(['owner:alpha', 'owner:beta']) })
  await waitFor(() => expect(result.current.byKey.get('owner:beta')?.items.map(item => item.session.id)).toEqual(['beta-1']))
  expect(getAggregatedProjectSessionsPage).toHaveBeenCalledTimes(2)
  expect(getAggregatedProjectSessionsPage).toHaveBeenLastCalledWith('owner', 'beta', expect.objectContaining({ offset: 0, limit: 5 }))
})

it('prefers getAggregatedProjectSessionsPage and only falls back to legacy when it returns null', async () => {
  const bots: Bot[] = [
    { id: 'owner', name: 'owner', group: '', subtitle: '', description: '', emoji: 'O', accent: '', online: true, lastSeen: '' },
    { id: 'helper', name: 'helper', group: '', subtitle: '', description: '', emoji: 'H', accent: '', online: true, lastSeen: '' },
  ]
  const projects: ProjectItem[] = [{ ...proj('pa', 'owner'), primaryPath: '/work/pa', folderPaths: ['/work/pa'] }]
  const pins = new Set(['owner:pa'])
  const getAggregatedProjectSessionsPage = vi.fn().mockResolvedValueOnce(null)
  const getProjectSessionsPage = vi.fn(async () => ({
    sessions: [{ id: 'legacy-1', title: '旧接口对话', preview: '', lastActive: 500, messageCount: 2, profile: 'owner' }],
    hasMore: false,
    sessionCount: 1,
  }))
  const listDirectorySessionsPage = vi.fn(async () => ({ sessions: [], total: 0 }))
  const { result } = renderHook(() => usePinnedProjectSessions(
    { getProjectBoard: vi.fn(), getAggregatedProjectSessionsPage, getProjectSessionsPage, listDirectorySessionsPage },
    { projects, pins, bots, sessionsByBot: {}, enabled: true, identity: 1, expandedKeys: new Set(['owner:pa']) },
  ))
  await waitFor(() => expect(result.current.byKey.get('owner:pa')?.items.map(item => item.session.id)).toEqual(['legacy-1']))
  expect(getAggregatedProjectSessionsPage).toHaveBeenCalledTimes(1)
  expect(getProjectSessionsPage).toHaveBeenCalledTimes(1)
})

it('groups cross-bot sessions under matching pinned project roots even when collapsed or paged past 5', () => {
  const bot = (id: string): Bot => ({ id, name: id, group: '', subtitle: '', description: '', emoji: 'B', accent: '', online: true, lastSeen: '' })
  const parent: ProjectItem = { ...proj('pa', 'default'), name: 'personal-assistant', primaryPath: '/work/personal-assistant', folderPaths: ['/work/personal-assistant'] }
  const child: ProjectItem = { ...proj('sub', 'teacher-steward'), name: '独立教师工作台', primaryPath: '/work/personal-assistant/sub', folderPaths: ['/work/personal-assistant/sub'] }
  const pins = new Set(['default:pa', 'teacher-steward:sub'])

  const exactSession = { kind: 'session' as const, bot: bot('excalidraw-master'), session: { id: 's-exact', title: '分镜', profile: 'excalidraw-master', preview: '', cwd: '/work/personal-assistant/', lastActive: 300 } }
  const nestedSession = { kind: 'session' as const, bot: bot('teacher-grading'), session: { id: 's-nested', title: '批改试卷', profile: 'teacher-grading', preview: '', cwd: '/work/personal-assistant/sub/grades', lastActive: 200 } }
  const siblingSession = { kind: 'session' as const, bot: bot('assistant'), session: { id: 's-sibling', title: '同名邻居', profile: 'assistant', preview: '', cwd: '/work/personal-assistant-other', lastActive: 150 } }
  const unrelatedSession = { kind: 'session' as const, bot: bot('default'), session: { id: 's-other', title: '闲聊', profile: 'default', preview: '', cwd: '/home/user', lastActive: 100 } }

  // Collapsed: no pinnedProjectData entries loaded yet.
  const collapsed = quickAccessGroups(
    [{ key: 'other', label: '其他对话', items: [exactSession, nestedSession, siblingSession, unrelatedSession] }],
    [parent, child],
    pins,
    ['default:pa', 'teacher-steward:sub'],
  )
  expect(collapsed.find(g => g.label === 'personal-assistant')?.items.map(item => item.session.id)).toEqual(['s-exact'])
  expect(collapsed.find(g => g.label === '独立教师工作台')?.items.map(item => item.session.id)).toEqual(['s-nested'])
  expect(collapsed.find(g => g.label === '其他对话')?.items.map(item => item.session.id)).toEqual(['s-sibling', 's-other'])

  // Expanded with hasMore=true: extra cross-bot session matching parent root must not leak into 其他对话 or overflow page 1.
  const pinnedData = new Map([
    ['default:pa', {
      items: [{ kind: 'session' as const, bot: bot('assistant'), session: { id: 's-page-1', title: '首页会话', profile: 'assistant', preview: '', cwd: '/work/personal-assistant', lastActive: 500 } }],
      hasMore: true,
      loading: false,
      error: '',
    }],
  ])
  const expanded = quickAccessGroups(
    [{ key: 'other', label: '其他对话', items: [exactSession, siblingSession, unrelatedSession] }],
    [parent, child],
    pins,
    ['default:pa', 'teacher-steward:sub'],
    pinnedData,
  )
  expect(expanded.find(g => g.label === 'personal-assistant')?.items.map(item => item.session.id)).toEqual(['s-page-1'])
  expect(expanded.find(g => g.label === '其他对话')?.items.map(item => item.session.id)).toEqual(['s-sibling', 's-other'])
})

it('does not override an explicit native project binding from an unpinned project', () => {
  const bot: Bot = { id: 'teacher-steward', name: 'teacher-steward', group: '', subtitle: '', description: '', emoji: 'T', accent: '', online: true, lastSeen: '' }
  const parent: ProjectItem = { ...proj('pa', 'default'), name: 'personal-assistant', primaryPath: '/work/personal-assistant', folderPaths: ['/work/personal-assistant'] }
  const unpinnedChild: ProjectItem = { ...proj('sub', 'teacher-steward'), name: '独立教师工作台', primaryPath: '/work/personal-assistant/sub', folderPaths: ['/work/personal-assistant/sub'] }
  const result = quickAccessGroups(
    [{
      key: JSON.stringify(['teacher-steward', 'sub']),
      label: '独立教师工作台',
      project: unpinnedChild,
      items: [{ kind: 'session', bot, session: { id: 's-native', title: '原生绑定', profile: 'teacher-steward', preview: '', cwd: '/work/personal-assistant/sub', projectId: 'sub', lastActive: 200 } }],
    }],
    [parent, unpinnedChild],
    new Set(['default:pa']),
  )
  expect(result.find(g => g.label === 'personal-assistant')?.items).toEqual([])
  expect(result.find(g => g.label === '其他对话')?.items.map(item => item.session.id)).toEqual(['s-native'])
})

it('uses official native project pages per attached BOT for shared project quick access', async () => {
  const project = { ...proj('shared','a'), nativeAgents: ['a','b'], folderPaths: ['/work'] }
  const bots = ['a','b'].map(id=>({id,name:id,group:'',subtitle:'',description:'',emoji:'A',accent:'',online:true,lastSeen:''}))
  const getProjectSessionsPage = vi.fn(async (profile: string, id: string) => ({
    sessions:[{id: profile+'-s',profile,title:profile,preview:'',lastActive:profile==='a'?1:2,messageCount:1,source:'cli'}],
    hasMore:false,sessionCount:1,
  }))
  const getAggregatedProjectSessionsPage = vi.fn()
  const { result } = renderHook(() => usePinnedProjectSessions({getProjectBoard:vi.fn(),getProjectSessionsPage,getAggregatedProjectSessionsPage},
    { projects:[project], pins:new Set(['@shared:shared']), bots, sessionsByBot:{}, enabled:true,identity:1 }))
  await waitFor(() => expect(result.current.byKey.get('@shared:shared')?.loading).toBe(false))
  expect(getProjectSessionsPage.mock.calls.map(c=>c[0]).sort()).toEqual(['a','b'])
  expect(getAggregatedProjectSessionsPage).not.toHaveBeenCalled()
  expect(result.current.byKey.get('@shared:shared')!.items.map(r=>r.kind==='session'?r.bot.id:'' )).toEqual(['b','a'])
})

it('excludes sessions whose cwd belongs to a strictly more specific child project root', () => {
  const parent: ProjectItem = { ...proj('p_parent', 'assistant'), nativeAgents: ['assistant', 'default'], primaryPath: '/workspace/personal-assistant', folderPaths: ['/workspace/personal-assistant'] }
  const child: ProjectItem = { ...proj('p_child', 'teacher-steward'), nativeAgents: ['teacher-steward', 'teacher-grading'], primaryPath: '/workspace/personal-assistant/teacher-demo', folderPaths: ['/workspace/personal-assistant/teacher-demo'] }
  const archivedChild: ProjectItem = { ...proj('p_archived', 'other'), archived: true, primaryPath: '/workspace/personal-assistant/old', folderPaths: ['/workspace/personal-assistant/old'] }
  const all = [parent, child, archivedChild]

  expect(belongsToOtherChildProject('/workspace/personal-assistant', parent, all)).toBe(false)
  expect(belongsToOtherChildProject('/workspace/personal-assistant/sub', parent, all)).toBe(false)
  expect(belongsToOtherChildProject('/workspace/personal-assistant/teacher-demo', parent, all)).toBe(true)
  expect(belongsToOtherChildProject('/workspace/personal-assistant/teacher-demo/class-1', parent, all)).toBe(true)
  expect(belongsToOtherChildProject('/workspace/personal-assistant/old', parent, all)).toBe(false)
  expect(belongsToOtherChildProject('/workspace/personal-assistant/teacher-demo', child, all)).toBe(false)
})

// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot, ProjectItem, SessionSummary } from '../src/domain/types'
import { useRecentConversations } from '../src/app/hooks/useRecentConversations'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const bot = (id: string): Bot => ({ id, name: id, group: '', subtitle: '', description: '', emoji: '', accent: '', online: true, lastSeen: '' })
const project = (ownerProfile: string, id: string, name = id): ProjectItem => ({ ownerProfile, id, name, description: '', color: '', folders: 1, sessions: 0 })
const row = (profile: string, id: string, time: number, meta?: Partial<SessionSummary>) => ({
  bot: bot(profile), session: { id, profile, title: id, preview: '', lastActive: time, ...meta },
})

describe('recent conversations grouped by native project', () => {
  it('recovers chats beyond empty rows and old pin backfills through a bounded native filter', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ sessions: [
      { id: 'older-real-chat', profile: 'a', last_active: 500, title: '原生对话', message_count: 4 },
      { id: 'different-profile', profile: 'b', last_active: 999, message_count: 1 },
    ] })))
    vi.stubGlobal('fetch', fetch)
    const api = new HermesDomainApi({} as HermesLiteGateway)
    const emptyRows = Array.from({ length: 100 }, (_, i) => row('a', String(i), 1000 - i, { messageCount: 0 }))
    const pins = Array.from({ length: 10 }, (_, i) => row('a', 'pin-' + i, 100 - i, { pinned: true }))
    const otherBot = Array.from({ length: 8 }, (_, i) => row('b', 'chat-' + i, 50 - i))
    const partial = { loaded: true, loading: false, refreshing: false, loadingMore: false, nextOffset: 100 }
    const { result } = renderHook(() => useRecentConversations(api, {
      projects: [], sessions: [...emptyRows, ...pins, ...otherBot], groups: [], sessionStates: { a: partial, b: partial },
      enabled: true, identityKey: 1,
    }))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(fetch).toHaveBeenCalledTimes(1)
    const params = new URL(String(fetch.mock.calls[0][0]), 'http://localhost').searchParams
    expect(Object.fromEntries(params)).toEqual({ profile: 'a', limit: '8', min_messages: '1', archived: 'exclude',
      order: 'recent', offset: '0', exclude_sources: 'cron,kanban,oneshot' })
    expect(result.current.groups[0].items.map(item => item.kind === 'session' && item.session.id)).toEqual([
      'older-real-chat', 'chat-0', 'chat-1', 'chat-2', 'chat-3', 'chat-4', 'chat-5', 'chat-6',
    ])
  })

  it('lifts native pins into their own section without using the recent quota or losing the project', () => {
    const sessions = [...Array.from({ length: 9 }, (_, i) => row('a', 'chat-' + i, 100 - i)), row('a', 'kept', 1, { pinned: true, projectId: 'p' })]
    const { result } = renderHook(() => useRecentConversations({} as HermesDomainApi, {
      projects: [project('a', 'p')], sessions, groups: [], enabled: false, identityKey: 1,
    }))
    expect(result.current.groups).toEqual([])
    const enabled = renderHook(() => useRecentConversations({ getRecentSessionProjects: async () => new Map(), getRecentSessionWindow: async () => [] } as unknown as HermesDomainApi, {
      projects: [project('a', 'p')], sessions: [row('a', 'kept', 1, { pinned: true, projectId: 'p' }), ...Array.from({ length: 9 }, (_, i) => row('a', 'chat-' + i, 100 - i, { projectId: 'p' }))],
      groups: [], enabled: true, identityKey: 1,
    }))
    const [pinned, owned] = enabled.result.current.groups
    expect(pinned).toMatchObject({ label: '已置顶', pinned: true, items: [{ project: { id: 'p' } }] })
    expect(owned.items).toHaveLength(8)
  })

  it('uses all claimed IDs in the bounded profile tree, with synthetic nodes treated as unregistered', async () => {
    const request = vi.fn().mockResolvedValue({ projects: [
      { id: 'declared', sessionIds: ['latest', 'sibling-worktree'], previewSessions: [{ id: 'latest', profile: 'bot' }] },
      { id: '__no_project__', isNoProject: true, sessionIds: ['bare'] },
      { id: '/auto/repo', isAuto: true, sessionIds: ['repo'] },
      { id: 'legacy', previewSessions: [{ id: 'old', profile: 'bot' }, { id: 'other-account', profile: 'another' }] },
    ] })
    const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    expect(await api.getRecentSessionProjects('bot')).toEqual(new Map([
      ['latest', 'declared'], ['sibling-worktree', 'declared'], ['bare', null], ['repo', null], ['old', 'legacy'],
    ]))
    expect(request).toHaveBeenCalledExactlyOnceWith('projects.tree', { profile: 'bot', session_limit: 100, preview_limit: 1 })
  })

  it('takes eight distinct conversations before grouping across bots, sessions and rooms', async () => {
    const projects = [project('a', 'shared', 'Work'), project('b', 'shared', 'Work'), project('b', 'empty')]
    const sessions = [
      row('a', 'scheduled', 99, { source: 'cron' }), row('a', 'archived', 98, { archived: true }),
      row('a', 'never-sent', 97, { messageCount: 0 }), row('a', 'foreign', 96, { profile: 'b' }),
      row('a', 'duplicate-id', 12, { projectId: 'shared' }), row('b', 'duplicate-id', 11),
      row('a', 'duplicate-id', 10), row('c', 'solo', 8),
      ...Array.from({ length: 7 }, (_, i) => row('a', String(i), 7 - i, { projectId: 'shared' })),
    ]
    const groups = [{ roomId: 'duplicate-id', name: 'Group', ownerProfile: 'a', updatedAt: 9, members: [] }]
    const api = { getRecentSessionProjects: vi.fn(async () => new Map([['duplicate-id', 'shared']])) }
    const { result } = renderHook(() => useRecentConversations(api, { projects, sessions, groups, identityKey: 1, enabled: true }))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.getRecentSessionProjects).toHaveBeenCalledExactlyOnceWith('b')
    expect(result.current.groups.map(group => [group.project?.ownerProfile, group.label, group.items.map(item =>
      item.kind === 'session' ? item.session.id : item.group.name)])).toEqual([
      ['a', 'Work', ['duplicate-id', '0', '1', '2', '3']],
      ['b', 'Work', ['duplicate-id']],
      [undefined, '其他对话', ['Group', 'solo']],
    ])
  })

  it('never guesses from the cwd or an unavailable catalog; retry recovers the project', async () => {
    const api = { getRecentSessionProjects: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(new Map([['maybe', 'work']])) }
    const sessions = [row('a', 'maybe', 10, { cwd: '/work/nested' })]
    const options = { projects: [] as ProjectItem[], sessions, groups: [], projectErrors: { a: 'unavailable' }, identityKey: 1, enabled: true }
    const { result, rerender } = renderHook(props => useRecentConversations(api, props), { initialProps: options })
    await waitFor(() => expect(result.current.error).toContain('未能读取'))
    expect(result.current.groups[0]).toMatchObject({ label: '归属待确认', items: [{ session: { id: 'maybe' } }] })
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.error).toContain('尚未确认'))
    rerender({ ...options, projects: [project('a', 'work')] })
    await waitFor(() => expect(result.current.groups[0].project?.id).toBe('work'))
    expect(result.current.error).toBe('')
  })

  it('discards a late native reply after switching identity, and skips lookups for title-only edits', async () => {
    let finish!: (value: Map<string, string | null>) => void
    const api = { getRecentSessionProjects: vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(new Map([['id', null]])) }
    const options = { projects: [project('a', 'old-work')], sessions: [row('a', 'id', 10)], groups: [], identityKey: 1, enabled: true }
    const { result, rerender } = renderHook(props => useRecentConversations(api, props), { initialProps: options })
    rerender({ ...options, identityKey: 2 })
    await waitFor(() => expect(result.current.groups[0].label).toBe('其他对话'))
    await act(async () => { finish(new Map([['id', 'old-work']])) })
    rerender({ ...options, identityKey: 2, sessions: [row('a', 'id', 10, { title: 'updated' })] })
    expect(result.current.groups[0]).toMatchObject({ label: '其他对话', items: [{ session: { title: 'updated' } }] })
    expect(api.getRecentSessionProjects).toHaveBeenCalledTimes(2)
    rerender({ ...options, enabled: false })
    expect(result.current.groups).toEqual([])
  })
})

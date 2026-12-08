// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useHashRoute } from '../src/app/routing/useHashRoute'
import { routeHref } from '../src/app/routing/routes'

beforeEach(() => {
  window.history.replaceState(null, '', '#/home')
})

afterEach(() => {
  cleanup()
})

describe('useHashRoute', () => {
  it('reads a direct session deep link on the first render', () => {
    window.history.replaceState(null, '', '#/sessions/designer/session-1?profile=designer&q=%E7%99%BB%E5%BD%95')
    const { result } = renderHook(() => useHashRoute())
    expect(result.current.route).toMatchObject({
      view: 'sessions', mode: 'single', profile: 'designer', sessionId: 'session-1',
      filter: 'designer', query: '登录',
    })
  })

  it('uses home when the browser has no hash', () => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    const { result } = renderHook(() => useHashRoute())
    expect(result.current.route).toEqual({ view: 'home' })
  })

  it('updates both the URL and mounted consumers when navigating', () => {
    const first = renderHook(() => useHashRoute())
    const second = renderHook(() => useHashRoute())
    act(() => first.result.current.navigate({ view: 'bots', botId: 'designer' }))
    expect(window.location.hash).toBe('#/bots/designer')
    expect(first.result.current.route).toMatchObject({ view: 'bots', botId: 'designer' })
    expect(second.result.current.route).toMatchObject({ view: 'bots', botId: 'designer' })
  })

  it('does not create duplicate history entries for the same URL', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'bots', botId: 'designer' }))
    const historyLength = window.history.length
    act(() => result.current.navigate({ view: 'bots', botId: 'designer' }))
    expect(window.history.length).toBe(historyLength)
  })

  it('replaces the current entry when updating a search query', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'designer' }))
    const historyLength = window.history.length
    act(() => result.current.navigate({ ...result.current.route, query: '登录 页' }, true))
    expect(window.history.length).toBe(historyLength)
    expect(result.current.route).toMatchObject({ view: 'sessions', filter: 'designer', query: '登录 页' })
    expect(new URLSearchParams(window.location.hash.split('?')[1]).get('q')).toBe('登录 页')
  })

  it('restores navigation from the URL after unmounting and mounting again', () => {
    const first = renderHook(() => useHashRoute())
    act(() => first.result.current.navigate({
      view: 'projects', profile: 'default', projectId: 'project-1', path: '/work/项目',
      file: '/work/项目/brief.md', immersive: true, chatProfile: 'designer', chatSession: 'session-2',
    }))
    const beforeReload = first.result.current.route
    first.unmount()
    const restored = renderHook(() => useHashRoute())
    expect(restored.result.current.route).toEqual(beforeReload)
  })

  it('responds to a browser hash change made outside navigate', async () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => { window.location.hash = '#/groups/default/planning?profile=designer' })
    await waitFor(() => expect(result.current.route).toMatchObject({
      view: 'sessions', mode: 'group', profile: 'default', groupId: 'planning', filter: 'designer',
    }))
  })

  it('responds to popstate even when no hashchange event is emitted', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => {
      window.history.replaceState(null, '', '#/boards/product-board')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(result.current.route).toMatchObject({ view: 'boards', boardId: 'product-board' })
  })

  it('restores the BOT profile, filtered list, and selected conversation through back and forward', async () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'bots', botId: 'designer' }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'designer', query: '登录' }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'designer', query: '登录', profile: 'designer', sessionId: 'session-1' }))

    act(() => window.history.back())
    await waitFor(() => {
      expect(result.current.route).toMatchObject({ view: 'sessions', filter: 'designer', query: '登录' })
      expect(result.current.route.sessionId).toBeUndefined()
    })
    act(() => window.history.back())
    await waitFor(() => expect(result.current.route).toMatchObject({ view: 'bots', botId: 'designer' }))

    act(() => window.history.forward())
    await waitFor(() => {
      expect(result.current.route).toMatchObject({ view: 'sessions', filter: 'designer', query: '登录' })
      expect(result.current.route.sessionId).toBeUndefined()
    })
    act(() => window.history.forward())
    await waitFor(() => expect(result.current.route).toMatchObject({
      view: 'sessions', filter: 'designer', query: '登录', profile: 'designer', sessionId: 'session-1',
    }))
  })

  it('replaces a newly created session route so Back does not reopen the blank composer', async () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'developer' }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'developer', profile: 'developer', newSession: true }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'developer', profile: 'developer', sessionId: 'created-session' }, true))
    act(() => window.history.back())
    await waitFor(() => {
      expect(window.location.hash).toBe('#/sessions?profile=developer')
      expect(result.current.route.sessionId).toBeUndefined()
      expect(result.current.route.newSession).not.toBe(true)
    })
  })
})


describe('unsaved file route guard', () => {
  it('keeps the current URL and editor when a navigation is declined', () => {
    const guard = vi.fn(() => false)
    const { result } = renderHook(() => useHashRoute(guard))
    act(() => result.current.navigate({ view: 'files', file: '/draft.md' }))
    expect(result.current.route.view).toBe('home')
    expect(window.location.hash).toBe('#/home')
    expect(guard).toHaveBeenCalledOnce()
  })
  it('restores the current history entry when browser Back is declined', async () => {
    let dirty = false
    const guard = vi.fn(() => !dirty)
    const { result } = renderHook(() => useHashRoute(guard))
    act(() => result.current.navigate({ view: 'files', file: '/draft.md' }))
    dirty = true; guard.mockClear()
    act(() => window.history.back())
    await waitFor(() => expect(guard).toHaveBeenCalledOnce())
    await waitFor(() => expect(window.location.hash).toBe('#/files?file=%2Fdraft.md'))
    expect(result.current.route).toMatchObject({ view: 'files', file: '/draft.md' })
    dirty = false
    act(() => window.history.back())
    await waitFor(() => expect(result.current.route.view).toBe('home'))
  })
  it('rejects direct hash navigation without discarding an unsaved editor', async () => {
    const guard = vi.fn(() => false)
    const { result } = renderHook(() => useHashRoute(guard))
    act(() => { window.location.hash = '#/bots' })
    await waitFor(() => expect(guard).toHaveBeenCalledOnce())
    expect(result.current.route.view).toBe('home')
    expect(window.location.hash).toBe('#/home')
  })
})

describe('last accepted location per navigation section', () => {
  it('restores complete section routes and keeps an active section click out of browser history', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'projects', profile: 'default', projectId: 'work', path: '/work/sub', file: '/work/sub/brief.md', chatProfile: 'designer', chatSession: 'thread' }))
    const projectHash = window.location.hash
    act(() => result.current.navigate({ view: 'bots', botId: 'designer', botTab: 'workspace' }))
    const botHash = window.location.hash
    act(() => result.current.resumeSection('projects'))
    expect(window.location.hash).toBe(projectHash)
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe(botHash)
    const length = window.history.length
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe(botHash)
    expect(window.history.length).toBe(length)
  })

  it('remembers a replaced session search and an explicit section index as the next sidebar destination', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'sessions', mode: 'group', profile: 'default', groupId: 'planning', filter: 'designer' }))
    act(() => result.current.navigate({ ...result.current.route, query: 'review' }, true))
    const groupHash = window.location.hash
    act(() => result.current.navigate({ view: 'home' }))
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe(groupHash)
    act(() => result.current.navigate({ view: 'bots', botId: 'designer' }))
    act(() => result.current.navigate({ view: 'bots' }))
    act(() => result.current.navigate({ view: 'home' }))
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots')
  })

  it('updates section positions after Back and Forward without rolling other sections back to stale history-state maps', async () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'bots', botId: 'first', botTab: 'skills' }))
    act(() => result.current.navigate({ view: 'projects', profile: 'default', projectId: 'work' }))
    act(() => result.current.navigate({ view: 'bots', botId: 'second' }))
    act(() => result.current.navigate({ view: 'files', profile: 'designer', path: '/design', file: '/design/a.md' }))
    const fileHash = window.location.hash
    act(() => window.history.back())
    await waitFor(() => expect(result.current.route.botId).toBe('second'))
    act(() => window.history.back())
    await waitFor(() => expect(result.current.route.projectId).toBe('work'))
    act(() => window.history.back())
    await waitFor(() => expect(result.current.route.botId).toBe('first'))
    act(() => window.history.forward())
    await waitFor(() => expect(result.current.route.projectId).toBe('work'))
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots/first?tab=skills')
    act(() => result.current.resumeSection('files'))
    expect(window.location.hash).toBe(fileHash)
  })

  it('does not remember an explicitly rejected destination as the last location', () => {
    let dirty = false
    const { result } = renderHook(() => useHashRoute(() => !dirty))
    act(() => result.current.navigate({ view: 'bots', botId: 'accepted', botTab: 'workspace' }))
    act(() => result.current.navigate({ view: 'files', profile: 'default', file: '/draft.md' }))
    dirty = true
    act(() => result.current.navigate({ view: 'bots', botId: 'rejected' }))
    expect(result.current.route.view).toBe('files')
    dirty = false
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots/accepted?tab=workspace')
  })

  it('does not remember a browser-history destination when the dirty guard restores the current entry', async () => {
    let dirty = false
    const guard = vi.fn(() => !dirty)
    const { result } = renderHook(() => useHashRoute(guard))
    act(() => result.current.navigate({ view: 'bots', botId: 'older' }))
    act(() => result.current.navigate({ view: 'projects', profile: 'default', projectId: 'work' }))
    act(() => result.current.navigate({ view: 'bots', botId: 'latest' }))
    act(() => result.current.navigate({ view: 'files', profile: 'default', file: '/draft.md' }))
    const accepted = window.location.hash
    dirty = true; guard.mockClear()
    act(() => window.history.go(-3))
    await waitFor(() => expect(guard).toHaveBeenCalled())
    await waitFor(() => expect(window.location.hash).toBe(accepted))
    expect(result.current.route.view).toBe('files')
    dirty = false
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots/latest')
  })

  it('retains visited route locations through remount without persisting form contents', () => {
    const first = renderHook(() => useHashRoute())
    act(() => first.result.current.navigate({ view: 'bots', botId: 'designer', botTab: 'mcp', connectionTab: 'catalog' }))
    const botHash = window.location.hash
    act(() => first.result.current.navigate({ view: 'projects', profile: 'default', projectId: 'work', file: '/work/brief.md' }))
    const projectHash = window.location.hash
    first.unmount()
    const restored = renderHook(() => useHashRoute())
    expect(routeHref(restored.result.current.route)).toBe(projectHash)
    act(() => restored.result.current.resumeSection('bots'))
    expect(window.location.hash).toBe(botHash)
  })

  it('clears all remembered destinations at an authentication boundary without reseeding the departed section', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'bots', botId: 'previous-account' }))
    act(() => result.current.navigate({ view: 'projects', profile: 'previous-account', projectId: 'private-project' }))
    act(() => result.current.clearSectionHistory())
    act(() => result.current.navigate({ view: 'home' }))
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots')
    act(() => result.current.resumeSection('projects'))
    expect(window.location.hash).toBe('#/projects')
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe('#/sessions')
    expect(result.current.route.mode).toBe('single')
  })

  it('keeps cleared section memory empty across a remount at the old URL', () => {
    const first = renderHook(() => useHashRoute())
    act(() => first.result.current.navigate({ view: 'projects', profile: 'old-account', projectId: 'private-project' }))
    act(() => first.result.current.clearSectionHistory())
    first.unmount()
    const restored = renderHook(() => useHashRoute())
    act(() => restored.result.current.navigate({ view: 'home' }))
    act(() => restored.result.current.resumeSection('projects'))
    expect(window.location.hash).toBe('#/projects')
  })

  it('ignores saved section destinations from an older authentication epoch when mounting an old history entry', () => {
    const first = renderHook(() => useHashRoute())
    act(() => first.result.current.navigate({ view: 'bots', botId: 'old-account', botTab: 'mcp' }))
    act(() => first.result.current.navigate({ view: 'projects', profile: 'old-account', projectId: 'private-project' }))
    const oldState = window.history.state, oldHash = window.location.hash
    act(() => first.result.current.clearSectionHistory())
    first.unmount()
    window.history.replaceState(oldState, '', oldHash)
    const restored = renderHook(() => useHashRoute())
    act(() => restored.result.current.navigate({ view: 'home' }))
    act(() => restored.result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots')
    act(() => restored.result.current.resumeSection('projects'))
    expect(window.location.hash).toBe('#/projects')
  })

  it('prevents a second mounted route consumer from resurrecting section memory cleared for authentication', () => {
    const first = renderHook(() => useHashRoute())
    act(() => first.result.current.navigate({ view: 'bots', botId: 'old-account' }))
    act(() => first.result.current.navigate({ view: 'projects', profile: 'old-account', projectId: 'private-project' }))
    const second = renderHook(() => useHashRoute())
    act(() => first.result.current.clearSectionHistory())
    act(() => second.result.current.navigate({ view: 'home' }))
    act(() => second.result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots')
    expect(first.result.current.route).toMatchObject({ view: 'bots', botId: undefined })
    act(() => first.result.current.resumeSection('projects'))
    expect(window.location.hash).toBe('#/projects')
    expect(second.result.current.route).toMatchObject({ view: 'projects', projectId: undefined })
  })

  it('explicitly remembers only the authenticated current deep link after clearing old section history', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'bots', botId: 'old-account' }))
    act(() => result.current.navigate({ view: 'projects', profile: 'default', projectId: 'requested-project', file: '/workspace/brief.md' }))
    const currentDeepLink = window.location.hash
    act(() => result.current.clearSectionHistory())
    act(() => result.current.rememberCurrentSection())
    act(() => result.current.navigate({ view: 'home' }))
    act(() => result.current.resumeSection('projects'))
    expect(window.location.hash).toBe(currentDeepLink)
    act(() => result.current.resumeSection('bots'))
    expect(window.location.hash).toBe('#/bots')
  })
})


describe('focused conversations and browse memory', () => {
  it('restores the exact previous browse filters and selected chat after detail remount', () => {
    const first = renderHook(() => useHashRoute())
    const browse = { view: 'sessions' as const, mode: 'single' as const, profile: 'designer', sessionId: 'saved', filter: 'designer', query: '审查', archived: true }
    act(() => first.result.current.navigate(browse))
    act(() => first.result.current.navigate({ view: 'bots' }))
    act(() => first.result.current.navigate({ view: 'sessions', mode: 'group', layout: 'detail', profile: 'default', groupId: 'room' }))
    first.unmount()
    const restored = renderHook(() => useHashRoute())
    expect(restored.result.current.route).toMatchObject({ mode: 'group', layout: 'detail', groupId: 'room' })
    act(() => restored.result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe(routeHref(browse))
    expect(restored.result.current.route.layout).toBeUndefined()
  })

  it('takes a fresh group detail deep link to its group list', () => {
    window.history.replaceState(null, '', '#/groups/default/room?layout=detail')
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe('#/groups')
    expect(result.current.route.groupId).toBeUndefined()
  })

  it('keeps focused layout through browser back and forward without replacing browse memory', async () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'designer', query: 'draft' }))
    const browse = window.location.hash
    act(() => result.current.navigate({ view: 'projects' }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', layout: 'detail', profile: 'default', sessionId: 'stored' }))
    act(() => window.history.back())
    await waitFor(() => expect(result.current.route.view).toBe('projects'))
    act(() => window.history.forward())
    await waitFor(() => expect(result.current.route).toMatchObject({ layout: 'detail', profile: 'default', sessionId: 'stored' }))
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe(browse)
  })

  it('guards returning to browse without losing its saved destination', () => {
    let dirty = false
    const { result } = renderHook(() => useHashRoute(() => !dirty))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'designer' }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', layout: 'detail', profile: 'default', sessionId: 'stored', file: '/work/a.md' }))
    const detail = window.location.hash
    dirty = true
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe(detail)
    dirty = false
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe('#/sessions?profile=designer')
  })

  it('clears browse history across identities while staying on a detail deep link', () => {
    const { result } = renderHook(() => useHashRoute())
    act(() => result.current.navigate({ view: 'sessions', mode: 'single', filter: 'old-owner', query: 'private' }))
    act(() => result.current.navigate({ view: 'sessions', mode: 'group', layout: 'detail', profile: 'new-owner', groupId: 'room' }))
    act(() => result.current.clearSectionHistory())
    act(() => result.current.rememberCurrentSection())
    act(() => result.current.resumeSection('sessions'))
    expect(window.location.hash).toBe('#/groups')
  })
})

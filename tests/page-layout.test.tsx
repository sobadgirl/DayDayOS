// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { Sidebar } from '../src/components/Sidebar'
import { BoardsView } from '../src/components/BoardsView'
import { BotProfileView } from '../src/components/BotProfileView'
import { useWorkspacePanels } from '../src/components/WorkspacePanels'
import type { BoardItem, Bot } from '../src/domain/types'

const bot: Bot = { id: 'owner', name: '产品 BOT', group: '产品部', description: '产品的完整介绍', subtitle: '', emoji: '✦', accent: '#7155bb', online: true, lastSeen: '' }
const boards: BoardItem[] = [
  { id: 'owner:one', name: '产品任务', description: '产品迭代', color: '#7155bb', projectCount: 1, projectId: 'project', projectName: '应用项目', total: 1 },
  { id: 'owner:two', name: '个人任务', description: '', color: '#7155bb', projectCount: 0 }
]
const snapshot = { columns: [{ name: '进行中', tasks: [{ id: 'task', title: '设计首页', assignee: '产品 BOT' }] }, { name: '已完成', tasks: [] }] }
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('secondary-page layout behavior', () => {
  it('keeps global navigation and logout available in the collapsed desktop rail', () => {
    const navigate = vi.fn(); const logout = vi.fn()
    render(<Sidebar activeView="projects" recentGroups={[]} recentsLoading={false} recentsError=""
      onRetryRecents={vi.fn()} onViewChange={navigate} onOpenRecent={vi.fn()} onLogout={logout} connected />)
    fireEvent.click(screen.getByRole('button', { name: '收起主导航' }))
    expect(screen.getByRole('button', { name: '展开主导航' }).getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '对话', exact: true }))
    expect(navigate).toHaveBeenCalledExactlyOnceWith('sessions')
    fireEvent.click(screen.getByRole('button', { name: 'BOT', exact: true }))
    expect(navigate).toHaveBeenLastCalledWith('bots')
    fireEvent.click(screen.getByRole('button', { name: '已连接 Hermes' }))
    fireEvent.click(screen.getByRole('button', { name: '退出后端认证' }))
    expect(logout).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '展开主导航' }))
    expect(screen.getByRole('button', { name: '收起主导航' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps selected BOT tab unchanged during arrow navigation, and only requests route navigation on activation', () => {
    const navigate = vi.fn()
    render(<BotProfileView bot={bot} onChat={vi.fn()} activeTab="automation" onTabChange={navigate} extraTabs={[{ id: 'automation', label: '定时任务', content: <div>任务内容</div> }, { id: 'connections', label: '连接', content: <div>连接内容</div> }]} />)
    const automation = screen.getByRole('tab', { name: '定时任务' })
    act(() => automation.focus())
    fireEvent.keyDown(automation, { key: 'ArrowRight' })
    const connections = screen.getByRole('tab', { name: '连接' })
    expect(document.activeElement).toBe(connections)
    expect(connections.tabIndex).toBe(0)
    expect(automation.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('任务内容')).toBeTruthy()
    expect(navigate).not.toHaveBeenCalled()
    fireEvent.keyDown(connections, { key: 'End' })
    expect(document.activeElement).toBe(connections)
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement).toBe(automation)
    fireEvent.keyDown(automation, { key: 'ArrowLeft' })
    fireEvent.click(document.activeElement!)
    expect(navigate).toHaveBeenCalledExactlyOnceWith('connections')
    expect(automation.getAttribute('aria-selected')).toBe('true')
  })

  it('shows the selected native board relationship and real task states without implying task mutations', () => {
    const select = vi.fn(); const refresh = vi.fn()
    const view = render(<BoardsView boards={boards} selectedBoard={boards[0].id} snapshot={snapshot} onSelectBoard={select} onRefresh={refresh} />)
    const content = within(screen.getByRole('region', { name: '任务看板' }))
    expect(content.getByRole('heading', { name: '产品任务' })).toBeTruthy()
    expect(content.getByText('应用项目')).toBeTruthy()
    expect(content.getByText('设计首页')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /个人任务/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith(boards[1])
    view.rerender(<BoardsView boards={boards} selectedBoard={boards[1].id} snapshot={{ columns: [] }} onSelectBoard={select} onRefresh={refresh} />)
    expect(content.getByText('独立看板')).toBeTruthy()
    expect(content.queryByText('应用项目')).toBeNull()
    expect(content.queryByText('设计首页')).toBeNull()
    expect(screen.getByText('任务数未提供')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '刷新看板' }))
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('uses one compact board pane and keeps native errors retriable', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
    const select = vi.fn(); const retry = vi.fn()
    const view = render(<BoardsView boards={boards} onSelectBoard={select} onRefresh={retry} />)
    expect(screen.getByRole('button', { name: '看板清单', exact: true }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /产品任务/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith(boards[0])
    view.rerender(<BoardsView boards={boards} selectedBoard={boards[0].id} snapshot={null} error="读取失败" onSelectBoard={select} onRefresh={retry} />)
    expect(screen.getByRole('button', { name: '任务看板', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('alert').textContent).toContain('读取失败')
    fireEvent.click(screen.getByRole('button', { name: '重试', exact: true }))
    expect(retry).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '看板清单', exact: true }))
    expect(screen.getByRole('button', { name: /个人任务/ })).toBeTruthy()
  })
})


it('keeps workspace action identities stable for effects that react to routed selections', () => {
  const hook = renderHook(() => useWorkspacePanels('list'))
  const initial = hook.result.current
  act(() => initial.show('board'))
  expect(hook.result.current.active).toBe('board')
  expect(hook.result.current.show).toBe(initial.show)
  expect(hook.result.current.toggle).toBe(initial.toggle)
  expect(hook.result.current.panelId).toBe(initial.panelId)
  hook.rerender()
  expect(hook.result.current.show).toBe(initial.show)
})

it('uses the native project boardSlug in both the board list and selected heading when reverse metadata is absent', () => {
  const nativeBoard = { ...boards[0], slug: 'product', projectId: null, projectName: null, projectCount: 0 }
  const nativeProject = { id: 'p', ownerProfile: 'default', name: '真实关联项目', boardSlug: 'product', description: '', color: '', folders: 1, sessions: 0 }
  const view = render(<BoardsView boards={[nativeBoard]} projects={[nativeProject]} selectedBoard={nativeBoard.id} snapshot={snapshot} onSelectBoard={vi.fn()} onRefresh={vi.fn()} />)
  expect(within(screen.getByRole('region', { name: '看板清单' })).getByText('真实关联项目')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: '任务看板' })).getByText('真实关联项目')).toBeTruthy()
  expect(screen.queryByText('独立看板')).toBeNull()
  view.rerender(<BoardsView boards={[nativeBoard]} projects={[nativeProject, { ...nativeProject, ownerProfile: 'another-owner' }]} selectedBoard={nativeBoard.id} snapshot={snapshot} onSelectBoard={vi.fn()} onRefresh={vi.fn()} />)
  expect(within(screen.getByRole('region', { name: '任务看板' })).getByText('关联项目待确认')).toBeTruthy()
  expect(screen.getByRole('note').textContent).toContain('another-owner')
})

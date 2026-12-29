// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Sidebar } from '../src/components/Sidebar'
import type { RecentConversation, RecentConversationGroup } from '../src/app/hooks/useRecentConversations'
import type { ProjectItem } from '../src/domain/types'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

function project(id: string, ownerProfile = 'default', name = id): ProjectItem {
  return { id, ownerProfile, name, description: '', color: '', folders: 1, sessions: 0 }
}

function session(id: string, title = id, profile = 'default'): RecentConversation {
  const bot = { id: profile, name: profile, group: '', subtitle: '', description: '', emoji: 'A', accent: '', online: true, lastSeen: '' }
  return { kind: 'session', bot, session: { id, title, profile, preview: '' } }
}

function props() {
  const recentGroups: RecentConversationGroup[] = [
    { key: 'p1', label: '小程序', project: project('p1'), items: [session('s1', '上线文案'), session('s2', '登录问题')] },
    { key: 'other', label: '其他对话', items: [session('s3', '一个问题')] }
  ]
  return {
    activeView: 'projects' as const, recentGroups, recentsLoading: false, recentsError: '', connected: true,
    onRetryRecents: vi.fn(), onViewChange: vi.fn(), onNewSession: vi.fn(), onOpenRecent: vi.fn(),
    onProjectAction: vi.fn(), onSessionAction: vi.fn(), onOpenInNewTab: vi.fn()
  }
}

const button = (name: string) => screen.getByRole('button', { name, exact: true })

it('keeps the primary navigation accessible and returns focus on Escape', () => {
  const p = props()
  render(<Sidebar {...p} />)
  const toggle = button('打开导航菜单')
  expect(button('项目').getAttribute('aria-current')).toBe('page')
  fireEvent.click(toggle)
  fireEvent.click(button('对话'))
  expect(p.onViewChange).toHaveBeenCalledExactlyOnceWith('sessions')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: '文件', exact: true })).toBeNull()
  expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: '看板', exact: true })).toBeNull()
  expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: 'Hub', exact: true })).toBeNull()
  const projects = button('项目')
  projects.focus()
  fireEvent.keyDown(projects, { key: 'Escape' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(toggle)
})

it('hides Hub entry by default and shows it when VITE_DAYDAYOS_ENABLE_HUB is enabled', () => {
  const p = props()
  const view = render(<Sidebar {...p} />)
  expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: 'Hub', exact: true })).toBeNull()
  vi.stubEnv('VITE_DAYDAYOS_ENABLE_HUB', 'true')
  view.rerender(<Sidebar {...p} />)
  fireEvent.click(button('Hub'))
  expect(p.onViewChange).toHaveBeenCalledExactlyOnceWith('hubs')
})

it('opens recent conversations directly while project headings still only disclose', () => {
  const p = props()
  p.recentGroups.push({ key: 'empty', label: '新项目', project: project('empty'), items: [] })
  render(<Sidebar {...p} />)
  const recent = within(screen.getByRole('region', { name: '快速访问' }))
  expect(recent.queryByText('新项目')).toBeNull()
  fireEvent.click(button('上线文案'))
  expect(p.onOpenRecent).toHaveBeenCalledExactlyOnceWith(p.recentGroups[0].items[0], p.recentGroups[0].project)
  fireEvent.click(button('小程序'))
  expect(button('小程序').getAttribute('aria-expanded')).toBe('false')
  expect(recent.queryByRole('button', { name: '上线文案' })).toBeNull()
  expect(button('一个问题')).toBeTruthy()
  fireEvent.click(button('小程序'))
  expect(button('登录问题')).toBeTruthy()
  expect(p.onOpenRecent).toHaveBeenCalledTimes(1)
  expect(p.onViewChange).not.toHaveBeenCalled()
  fireEvent.click(button('一个问题'))
  expect(p.onOpenRecent).toHaveBeenLastCalledWith(p.recentGroups[1].items[0], undefined)
})

it('distinguishes same-named projects and resumes a session by profile and id', () => {
  const p = props()
  const first = project('same', 'one', '同名项目')
  const second = project('same', 'two', '同名项目')
  const firstThread = session('same-id', '同一标题', 'one')
  const secondThread = session('same-id', '同一标题', 'two')
  const newerThread = session('next', '同一标题', 'two')
  p.recentGroups = [
    { key: 'first', label: first.name, project: first, items: [firstThread] },
    { key: 'second', label: second.name, project: second, items: [secondThread, newerThread] }
  ]
  render(<Sidebar {...p} activeConversation={{ kind: 'session', profile: 'two', id: 'same-id' }} />)
  expect(button('同名项目 · one')).toBeTruthy()
  expect(button('同名项目 · two')).toBeTruthy()
  expect(button('同一标题').hasAttribute('aria-current')).toBe(false)
  expect(button('同一标题 · two · two / same-id').getAttribute('aria-current')).toBe('page')
  fireEvent.click(button('同一标题 · two · two / next'))
  expect(p.onOpenRecent).toHaveBeenCalledExactlyOnceWith(newerThread, second)
})

it('keeps native groups and single chats distinct when their raw ids coincide', () => {
  const p = props()
  const group: RecentConversation = { kind: 'group', group: { roomId: 's', name: '排期讨论', ownerProfile: 'default', members: [] } }
  p.recentGroups = [{ key: 'other', label: '其他对话', items: [session('s', '个人排期'), group] }]
  render(<Sidebar {...p} activeConversation={{ kind: 'group', profile: 'default', id: 's' }} />)
  expect(button('个人排期').hasAttribute('aria-current')).toBe(false)
  const groupButton = screen.getByRole('button', { name: /排期讨论/ })
  expect(groupButton.getAttribute('aria-current')).toBe('page')
  fireEvent.click(groupButton)
  expect(p.onOpenRecent).toHaveBeenCalledExactlyOnceWith(group, undefined)
})

it('keeps the mobile drawer open for a disclosure or cancelled navigation and closes after a successful selection', () => {
  const p = props()
  p.onOpenRecent.mockReturnValueOnce(false).mockReturnValueOnce(true)
  render(<Sidebar {...p} />)
  fireEvent.click(button('打开导航菜单'))
  fireEvent.click(button('其他对话'))
  expect(screen.getByRole('dialog', { name: '导航菜单' })).toBeTruthy()
  fireEvent.click(button('上线文案'))
  expect(screen.getByRole('dialog', { name: '导航菜单' })).toBeTruthy()
  fireEvent.click(button('上线文案'))
  expect(screen.queryByRole('dialog', { name: '导航菜单' })).toBeNull()
})

it('distinguishes loading, empty, and partial failure and retains available recent rows', () => {
  const p = props()
  const page = render(<Sidebar {...p} recentGroups={[]} recentsLoading />)
  expect(screen.getByText('正在读取快速访问…')).toBeTruthy()
  expect(screen.queryByText('暂无快速访问')).toBeNull()
  page.rerender(<Sidebar {...p} recentGroups={[]} />)
  expect(screen.getByText('暂无快速访问')).toBeTruthy()
  page.rerender(<Sidebar {...p} recentsError="无法读取部分会话" />)
  expect(screen.getByRole('alert').textContent).toContain('无法读取部分会话')
  expect(button('上线文案')).toBeTruthy()
  fireEvent.click(button('重试'))
  expect(p.onRetryRecents).toHaveBeenCalledOnce()
})

const menu = (title: string) => fireEvent.keyDown(screen.getByTitle(title), { key: 'Enter' })
const item = (name: string) => screen.getByRole('menuitem', { name })

it('has no in-progress section, even while a conversation is running', () => {
  const p = props()
  const running = session('r', '正在跑')
  if (running.kind === 'session') running.session.running = true
  p.recentGroups[1].items.push(running)
  render(<Sidebar {...p} />)
  expect(screen.queryByRole('region', { name: '进行中' })).toBeNull()
  expect(screen.getAllByRole('button', { name: '正在跑' })).toHaveLength(1)
})

it('offers new conversation on projects and 其他对话 while keeping project actions on project headings only', () => {
  const p = props()
  p.recentGroups.push({ key: 'pinned', label: '已置顶', pinned: true, items: [session('s9', '置顶会话')] })
  render(<Sidebar {...p} />)
  expect(screen.queryByRole('button', { name: '在 已置顶 中新建对话' })).toBeNull()
  expect(screen.queryByRole('button', { name: '进入 其他对话 沉浸式工作' })).toBeNull()
  expect(screen.queryByTitle('其他对话 的项目操作')).toBeNull()
  fireEvent.click(button('在 其他对话 中新建对话'))
  expect(p.onNewSession).toHaveBeenCalledOnce()
  fireEvent.click(button('进入 小程序 沉浸式工作'))
  expect(p.onProjectAction).toHaveBeenLastCalledWith(p.recentGroups[0].project, 'immersive')
  fireEvent.click(button('在 小程序 中新建对话'))
  expect(p.onProjectAction).toHaveBeenLastCalledWith(p.recentGroups[0].project, 'new')
  menu('小程序 的项目操作')
  expect(screen.getAllByRole('menuitem').map(node => node.textContent)).toEqual(['重命名', '项目设置', '打开项目文件', '复制项目名称', '复制路径', '删除项目…'])
  expect(item('复制路径').getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(item('删除项目…'))
  expect(p.onProjectAction).toHaveBeenLastCalledWith(p.recentGroups[0].project, 'delete')
  expect(button('小程序').getAttribute('aria-expanded')).toBe('true')
})

it('runs conversation actions from the kebab and the right-click menu without opening the conversation', () => {
  const p = props()
  const target = p.recentGroups[0].items[0]
  render(<Sidebar {...p} />)
  menu('上线文案 的对话操作')
  fireEvent.click(item('置顶'))
  expect(p.onSessionAction).toHaveBeenLastCalledWith(target, 'pin')
  fireEvent.contextMenu(button('上线文案'))
  fireEvent.click(item('归档'))
  expect(p.onSessionAction).toHaveBeenLastCalledWith(target, 'archive')
  expect(p.onOpenRecent).not.toHaveBeenCalled()
})

it('reflects native pinned and unread flags and copies the stored id', async () => {
  const p = props()
  const flagged = p.recentGroups[0].items[0]
  if (flagged.kind === 'session') Object.assign(flagged.session, { pinned: true, unread: true })
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } })
  render(<Sidebar {...p} />)
  expect(screen.getByRole('img', { name: '未读' })).toBeTruthy()
  menu('上线文案 的对话操作')
  expect(item('取消置顶')).toBeTruthy()
  expect(item('标记为已读')).toBeTruthy()
  fireEvent.click(item('复制 ID'))
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('s1'))
})

it('keeps the sidebar expanded when entering 对话 while preserving manual toggle', () => {
  const p = props()
  const { container, rerender } = render(<Sidebar {...p} activeView="home" />)
  const aside = () => container.querySelector('aside.project-sidebar')!

  expect(aside().classList.contains('ps-collapsed')).toBe(false)
  rerender(<Sidebar {...p} activeView="sessions" />)
  expect(aside().classList.contains('ps-collapsed')).toBe(false)
  expect(button('对话').getAttribute('aria-current')).toBe('page')

  fireEvent.click(screen.getByRole('button', { name: '收起主导航' }))
  expect(aside().classList.contains('ps-collapsed')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '展开主导航' }))
  expect(aside().classList.contains('ps-collapsed')).toBe(false)
})

it('reorders quick-access pinned projects via drag-and-drop and Alt+Arrow keys without dragging non-project groups', () => {
  const onReorderQuickAccess = vi.fn()
  const p = props()
  p.recentGroups = [
    { key: 'pinned', label: '已置顶', pinned: true, items: [session('s0', '置顶会话')] },
    { key: 'p1', label: '项目甲', project: project('p1', 'default', '项目甲'), quickAccess: true, items: [session('s1', '甲对话')] },
    { key: 'p2', label: '项目乙', project: project('p2', 'default', '项目乙'), quickAccess: true, items: [] },
    { key: 'p3', label: '项目丙', project: project('p3', 'default', '项目丙'), quickAccess: true, items: [] },
    { key: 'other', label: '其他对话', items: [session('s2', '其他')] }
  ]
  render(<Sidebar {...p} onReorderQuickAccess={onReorderQuickAccess} />)
  const row1 = button('项目甲').closest('.ps-project-row')!
  const group3 = button('项目丙').closest('.ps-project')!
  expect(row1.getAttribute('draggable')).toBe('true')
  expect(button('已置顶').closest('.ps-project-row')).toBeNull()

  fireEvent.dragStart(row1)
  fireEvent.dragOver(group3)
  fireEvent.drop(group3)
  expect(onReorderQuickAccess).toHaveBeenLastCalledWith(['default:p2', 'default:p3', 'default:p1'])

  fireEvent.keyDown(button('项目乙'), { key: 'ArrowUp', altKey: true })
  expect(onReorderQuickAccess).toHaveBeenLastCalledWith(['default:p2', 'default:p1', 'default:p3'])
})

it('renders 加载更多 for pinned project groups with hasMore and calls onLoadMoreGroup', () => {
  const onLoadMoreGroup = vi.fn()
  const p = props()
  p.recentGroups = [
    { key: 'p1', label: '项目甲', project: project('p1', 'default', '项目甲'), quickAccess: true, hasMore: true, items: [session('s1', '对话 1')] }
  ]
  render(<Sidebar {...p} onLoadMoreGroup={onLoadMoreGroup} />)
  fireEvent.click(button('加载更多'))
  expect(onLoadMoreGroup).toHaveBeenCalledExactlyOnceWith('default:p1')
})

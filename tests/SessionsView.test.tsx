// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SessionsView, type SessionsViewProps } from '../src/components/SessionsView'
import type { Bot, BotGroup, SessionSummary } from '../src/domain/types'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Fixtures are confined to tests; the application continues to use Hermes data.
const bots: Bot[] = [
  { id: 'developer', name: '开发', group: '产品部', subtitle: '', description: '', emoji: 'D', accent: '#336699', online: true, lastSeen: '' },
  { id: 'designer', name: '设计', group: '产品部', subtitle: '', description: '', emoji: 'A', accent: '#996633', online: true, lastSeen: '' },
]
const sessions: SessionsViewProps['sessions'] = [
  { bot: bots[0], session: { id: 'shared-id', title: '实现登录页', preview: '登录表单的实现', lastActive: 1_700_000_000 } },
  { bot: bots[1], session: { id: 'shared-id', title: '设计登录页', preview: '视觉方案与颜色', lastActive: 1_700_000_000, recentlyActive: true } },
  { bot: bots[0], session: { id: 'review', title: '检查 API', preview: 'Review request handling' } },
]
const groups: BotGroup[] = [
  { roomId: 'planning', name: '产品规划群', ownerProfile: 'default', members: [{ profile: 'developer', displayName: '开发' }, { profile: 'designer', displayName: '设计' }] },
  { roomId: 'design', name: '设计评审群', ownerProfile: 'designer', members: [{ profile: 'default', displayName: '协调员' }] },
  { roomId: 'engineering', name: '代码评审群', ownerProfile: 'developer', members: [{ profile: 'developer', displayName: '开发' }] },
]

function makeProps(overrides: Partial<SessionsViewProps> = {}): SessionsViewProps {
  return {
    bots, sessions, groups, mode: 'single', profileFilter: '', query: '', children: null,
    onModeChange: vi.fn(), onProfileFilterChange: vi.fn(), onQueryChange: vi.fn(),
    onOpenSession: vi.fn(), onOpenGroup: vi.fn(), onNewSession: vi.fn(), ...overrides,
  }
}

/** Models the controlled route boundary: the parent owns selection and filters. */
function WorkspaceHarness() {
  const [mode, setMode] = useState<'single' | 'group'>('single')
  const [profileFilter, setProfileFilter] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<{ bot: Bot; session: SessionSummary }>()
  const [group, setGroup] = useState<BotGroup>()
  return <SessionsView {...makeProps()} mode={mode} profileFilter={profileFilter} query={query}
    selectedSession={selected && { profile: selected.bot.id, id: selected.session.id }} selectedGroupId={group?.roomId} selectedGroupProfile={group?.ownerProfile}
    onOpenSession={(bot, session) => setSelected({ bot, session })} onOpenGroup={setGroup}
    onQueryChange={setQuery}
    onProfileFilterChange={profile => { setProfileFilter(profile); setSelected(undefined); setGroup(undefined) }}
    onModeChange={next => { setMode(next); setSelected(undefined); setGroup(undefined) }}>
    {selected ? <article aria-label="当前会话">{selected.bot.name}：{selected.session.title}</article>
      : group ? <article aria-label="当前群聊">{group.name}</article> : null}
  </SessionsView>
}

describe('SessionsView', () => {
  it('creates groups from both group-mode entries without ever invoking single-chat creation', () => {
    const onNewGroup = vi.fn(); const onNewSession = vi.fn()
    render(<SessionsView {...makeProps({ mode: 'group', onNewGroup, onNewSession })} />)
    expect(screen.getByRole('combobox', { name: '筛选 BOT 创建或参与的群' })).toBeTruthy()
    expect(screen.getByText('筛选 BOT 创建或参与的群聊。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '新建群聊' }))
    fireEvent.click(screen.getByRole('button', { name: '创建一个群聊' }))
    expect(onNewGroup).toHaveBeenCalledTimes(2)
    expect(onNewSession).not.toHaveBeenCalled()
  })

  it('retains mounted conversation content when switching mobile panes and hides desktop list collapse', () => {
    let mounts = 0
    function Content() { const [value] = useState(() => ++mounts); return <article aria-label="未发送草稿">draft-{value}</article> }
    const view = render(<SessionsView {...makeProps({ children: <Content /> })} />)
    expect(screen.queryByRole('button', { name: '收起会话列表' })).toBeNull()
    expect(screen.getByRole('article', { name: '未发送草稿' }).textContent).toBe('draft-1')
    view.unmount()
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(<SessionsView {...makeProps({ children: <Content />, selectedSession: { profile: 'designer', id: 'shared-id' } })} />)
    expect(screen.queryByRole('complementary', { name: '会话列表与筛选' })).toBeNull()
    expect(screen.getByRole('article', { name: '未发送草稿' }).textContent).toBe('draft-2')
    fireEvent.click(screen.getByRole('button', { name: '会话列表' }))
    expect(screen.getByRole('complementary', { name: '会话列表与筛选' })).toBeTruthy()
    expect(screen.queryByRole('article', { name: '未发送草稿' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '当前会话', exact: true }))
    expect(screen.getByRole('article', { name: '未发送草稿' }).textContent).toBe('draft-2')
    expect(mounts).toBe(2)
  })

  it('indicates archived conversations in the heading when archived filter is active', () => {
    render(<SessionsView {...makeProps({ archived: true, onArchiveFilterChange: vi.fn() })} />)
    expect(screen.getByRole('heading', { name: '已归档对话' })).toBeTruthy()
  })

  it('does not claim empty groups during read failure and offers a group-specific retry', () => {
    const retry = vi.fn()
    render(<SessionsView {...makeProps({ mode: 'group', groups: [], groupError: '群聊读取失败', onRetryGroups: retry })} />)
    expect(screen.getByRole('alert').textContent).toContain('群聊读取失败')
    expect(screen.queryByText('还没有可用的群聊。')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试群聊列表' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('returns to the compact list when an external route clears selection, and opens a new-session deep link', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const p = makeProps({ selectedSession: { profile: 'designer', id: 'shared-id' } })
    const view = render(<SessionsView {...p} />)
    expect(screen.queryByRole('complementary', { name: '会话列表与筛选' })).toBeNull()
    view.rerender(<SessionsView {...p} selectedSession={undefined} profileFilter="designer" />)
    expect(screen.getByRole('complementary', { name: '会话列表与筛选' })).toBeTruthy()
    view.rerender(<SessionsView {...p} selectedSession={undefined} creatingSession />)
    expect(screen.queryByRole('complementary', { name: '会话列表与筛选' })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: '工作区面板' })).getByRole('button', { name: '新建会话', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('region', { name: '对话内容' })).toBeTruthy()
  })

  it('opens with a persistent filter/list panel and a selection prompt', () => {
    render(<SessionsView {...makeProps()} />)
    expect(screen.getByRole('complementary', { name: '会话列表与筛选' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: '筛选 BOT' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '打开会话搜索' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '继续一段对话' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /实现登录页/ }).getAttribute('aria-current')).toBeNull()
  })

  it('keeps the list visible while switching between sessions with the same ID in different profiles', () => {
    render(<WorkspaceHarness />)
    fireEvent.click(screen.getByRole('button', { name: /实现登录页/ }))
    expect(screen.getByRole('article', { name: '当前会话' }).textContent).toBe('开发：实现登录页')
    expect(screen.getByRole('button', { name: /实现登录页/ }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: /设计登录页/ }).getAttribute('aria-current')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /设计登录页/ }))
    expect(screen.getByRole('article', { name: '当前会话' }).textContent).toBe('设计：设计登录页')
    expect(screen.getByRole('button', { name: /实现登录页/ }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('button', { name: /设计登录页/ }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('complementary', { name: '会话列表与筛选' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '打开会话搜索' })).toBeTruthy()
  })

  it('honors the parent clearing selection when the BOT filter changes', () => {
    render(<WorkspaceHarness />)
    fireEvent.click(screen.getByRole('button', { name: /实现登录页/ }))
    fireEvent.click(screen.getByRole('combobox', { name: '筛选 BOT' }))
    fireEvent.click(screen.getByRole('option', { name: '设计' }))
    expect(screen.queryByRole('article', { name: '当前会话' })).toBeNull()
    expect(screen.getByRole('heading', { name: '继续一段对话' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /实现登录页/ })).toBeNull()
    expect(screen.getByRole('button', { name: /设计登录页/ }).getAttribute('aria-current')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /设计登录页/ }))
    expect(screen.getByRole('article', { name: '当前会话' }).textContent).toBe('设计：设计登录页')
    expect(screen.getByRole('combobox', { name: '筛选 BOT' }).textContent).toBe('设计')
  })

  it('keeps controlled search and profile filters when opening a matching session', () => {
    render(<WorkspaceHarness />)
    fireEvent.click(screen.getByRole('combobox', { name: '筛选 BOT' }))
    fireEvent.click(screen.getByRole('option', { name: '开发' }))
    fireEvent.click(screen.getByRole('button', { name: '打开会话搜索' }))
    fireEvent.change(screen.getByRole('textbox', { name: '搜索会话' }), { target: { value: '  REVIEW  ' } })
    expect(screen.queryByRole('button', { name: /实现登录页/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /检查 API/ }))
    expect(screen.getByRole('article', { name: '当前会话' }).textContent).toBe('开发：检查 API')
    expect((screen.getByRole('textbox', { name: '搜索会话' }) as HTMLInputElement).value).toBe('  REVIEW  ')
    expect(screen.getByRole('combobox', { name: '筛选 BOT' }).textContent).toBe('开发')
  })

  it('filters native groups by owner or member and keeps the list beside group content', () => {
    render(<WorkspaceHarness />)
    fireEvent.click(screen.getByRole('combobox', { name: '筛选 BOT' }))
    fireEvent.click(screen.getByRole('option', { name: '设计' }))
    fireEvent.click(screen.getByRole('button', { name: '群聊' }))
    expect(screen.getByRole('button', { name: /产品规划群/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /设计评审群/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /代码评审群/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /产品规划群/ }))
    expect(screen.getByRole('article', { name: '当前群聊' }).textContent).toBe('产品规划群')
    expect(screen.getByRole('button', { name: /设计评审群/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /产品规划群/ }).getAttribute('aria-current')).toBe('true')
  })

  it('scopes running, sending and error badges to the corresponding profile/session key', () => {
    const props = makeProps({ runtimeStates: { 'developer:shared-id': 'running', 'designer:shared-id': 'sending', 'developer:review': 'error' } })
    const { rerender } = render(<SessionsView {...props} />)
    expect(within(screen.getByRole('button', { name: /实现登录页/ })).getByText('回复中')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /设计登录页/ })).getByText('发送中')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /检查 API/ })).getByText('出错')).toBeTruthy()

    rerender(<SessionsView {...props} runtimeStates={{ 'developer:shared-id': 'idle', 'designer:shared-id': 'running' }} />)
    expect(within(screen.getByRole('button', { name: /实现登录页/ })).queryByText('回复中')).toBeNull()
    expect(within(screen.getByRole('button', { name: /设计登录页/ })).getByText('回复中')).toBeTruthy()
    expect(screen.queryByText('出错')).toBeNull()
  })

  it('does not present recently active sessions as currently running', () => {
    render(<SessionsView {...makeProps()} />)
    expect(screen.getByRole('button', { name: /设计登录页/ })).toBeTruthy()
    expect(screen.queryByText('回复中')).toBeNull()
    expect(screen.queryByText('发送中')).toBeNull()
  })

  it('shows a native group runtime badge only on its own room', () => {
    render(<SessionsView {...makeProps({ mode: 'group', runtimeStates: { 'group:default:planning': 'running' } })} />)
    expect(within(screen.getByRole('button', { name: /产品规划群/ })).getByText('回复中')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /设计评审群/ })).queryByText('回复中')).toBeNull()
  })

  it('distinguishes groups with the same room ID owned by different profiles', () => {
    const sameRoomGroups: BotGroup[] = [
      { ...groups[0], name: '默认的规划群' },
      { ...groups[0], name: '设计的规划群', ownerProfile: 'designer' },
    ]
    render(<SessionsView {...makeProps({ mode: 'group', groups: sameRoomGroups, selectedGroupId: 'planning', selectedGroupProfile: 'designer' })} />)
    expect(screen.getByRole('button', { name: /默认的规划群/ }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('button', { name: /设计的规划群/ }).getAttribute('aria-current')).toBe('true')
  })

  it('shows native running, unread, pinned and ended states without inferring them from recent activity', () => {
    const nativeSessions = sessions.map((item, index) => ({ ...item, session: { ...item.session,
      ...(index === 0 ? { running: true, unread: true, pinned: true } : index === 1 ? { endedAt: 1_700_000_005 } : {}),
    } }))
    render(<SessionsView {...makeProps({ sessions: nativeSessions })} />)
    const running = within(screen.getByRole('button', { name: /实现登录页/ }))
    expect(running.getByText('回复中')).toBeTruthy()
    expect(running.getByText('未读')).toBeTruthy()
    expect(running.getByText('置顶')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /设计登录页/ })).getByText('已结束')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /检查 API/ })).getByText('可继续')).toBeTruthy()
  })

  it('renders an explicit empty filter result and forwards the new-session action', () => {
    const onNewSession = vi.fn()
    render(<SessionsView {...makeProps({ query: 'unmatched query', onNewSession })} />)
    expect(screen.getByText('没有符合筛选条件的会话。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '新建单聊' }))
    expect(onNewSession).toHaveBeenCalledOnce()
  })

  it('passes the exact selected bot and session to its parent', () => {
    const onOpenSession = vi.fn()
    render(<SessionsView {...makeProps({ onOpenSession })} />)
    fireEvent.click(screen.getByRole('button', { name: /设计登录页/ }))
    expect(onOpenSession).toHaveBeenCalledWith(bots[1], sessions[1].session)
  })

  it('labels a partial index and limits search claims to loaded rows, with explicit load-more', () => {
    const loadMore = vi.fn()
    render(<SessionsView {...makeProps({ query: 'not loaded yet', pagination: { total: 11884, hasMore: true, onLoadMore: loadMore } })} />)
    expect(screen.getByText('0 / 11884')).toBeTruthy()
    expect(screen.getByText('仅搜索已加载会话，可继续加载更早记录。')).toBeTruthy()
    expect(screen.getByText('已加载的会话中没有匹配结果。')).toBeTruthy()
    expect(screen.queryByText('没有符合筛选条件的会话。')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '加载更多会话' }))
    expect(loadMore).toHaveBeenCalledOnce()
  })

  it('keeps loaded rows visible during paging and failures and exposes retry without false empty states', () => {
    const retry = vi.fn(); const more = vi.fn()
    const view = render(<SessionsView {...makeProps({ pagination: { loadingMore: true, hasMore: true, onLoadMore: more } })} />)
    expect(screen.getByRole('button', { name: /实现登录页/ })).toBeTruthy()
    expect((screen.getByRole('button', { name: '正在加载更早会话…' }) as HTMLButtonElement).disabled).toBe(true)
    view.rerender(<SessionsView {...makeProps({ pagination: { error: '目录服务暂不可用', notice: '兼容接口最多 200 条，可能还有更早记录', onRetry: retry } })} />)
    expect(screen.getByRole('button', { name: /实现登录页/ })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('目录服务暂不可用')
    expect(screen.getByText('兼容接口最多 200 条，可能还有更早记录')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试会话列表' }))
    expect(retry).toHaveBeenCalledOnce()
    view.rerender(<SessionsView {...makeProps({ sessions: [], pagination: { loading: true } })} />)
    expect(screen.getByRole('status').textContent).toContain('正在读取最近会话')
    expect(screen.queryByText('还没有会话，开始一个新的对话吧。')).toBeNull()
  })

  it('does not mix single-chat pagination controls into native group lists', () => {
    render(<SessionsView {...makeProps({ mode: 'group', pagination: { total: 11884, hasMore: true, error: '单聊读取错误', onLoadMore: vi.fn() } })} />)
    expect(screen.getByText('3 个群聊')).toBeTruthy()
    expect(screen.queryByText(/仅搜索已加载会话/)).toBeNull()
    expect(screen.queryByRole('button', { name: '加载更多会话' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('distinguishes background-process sessions from active LLM replies', () => {
    render(<SessionsView {...makeProps({
      runtimeStates: { 'developer:shared-id': 'background', 'designer:shared-id': 'running' },
    })} />)
    const bgRow = screen.getByRole('button', { name: /实现登录页/ })
    expect(within(bgRow).getByText('后台运行').className).toContain('hl-session-runtime-background')
    const runRow = screen.getByRole('button', { name: /设计登录页/ })
    expect(within(runRow).getByText('回复中').className).toContain('hl-session-runtime-running')
  })
})

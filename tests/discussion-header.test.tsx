// @vitest-environment jsdom
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { GroupChatView } from '../src/components/GroupChatView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const props = (): ChatViewProps => ({
  bot: { id: 'designer', name: '设计师', group: '设计', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' },
  session: { id: 'stored', title: '回到原来的工作，继续核实尚未完成的讨论', preview: '', messageCount: 345, startedAt: 1_700_000_123 },
  runtimeSessionId: 'runtime', cwd: '/work/完整项目路径', projectName: '设计项目',
  messages: [{ id: 'reply', role: 'assistant', text: '保留已读的讨论线索', createdAt: '' }], isStreaming: false,
  sessions: [], showSessionSwitcher: false, onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn(),
})
const trigger = () => screen.getByRole('button', { name: /^会话详情/ })
beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)

describe('discussion-first information hierarchy', () => {
  it('keeps the title, identity and file action direct; reveals full native context without changing the draft or requesting work', () => {
    const p = props(), openFiles = vi.fn(), openProject = vi.fn()
    render(<ChatView {...p} onOpenFiles={openFiles} onOpenProject={openProject} />)
    expect(screen.getByRole('heading', { name: p.session!.title })).toBeTruthy()
    expect(screen.getByText('设计师', { selector: '.discussion-bot-name' })).toBeTruthy()
    expect(trigger().textContent).toContain('设计项目')
    expect(screen.getByText(p.cwd!, { selector: 'code' }).closest('[hidden]')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '会话详情' })).toBeNull()
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '保持我的输入与选区' } })
    input.setSelectionRange(2, 5)
    fireEvent.click(screen.getByRole('button', { name: '查看文件', exact: true }))
    expect(openFiles).toHaveBeenCalledOnce()
    fireEvent.click(trigger())
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(trigger().getAttribute('aria-controls')).toBe(details.id)
    expect(within(details).getByText('345 条消息')).toBeTruthy()
    fireEvent.click(within(details).getByText(p.cwd!, { selector: 'code' }))
    expect(openFiles).toHaveBeenCalledOnce()
    fireEvent.click(within(details).getByRole('button', { name: '设计项目' }))
    expect(openProject).toHaveBeenCalledOnce()
    expect(input.value).toBe('保持我的输入与选区')
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5])
    expect(p.onSend).not.toHaveBeenCalled()
    expect(p.onNewSession).not.toHaveBeenCalled()
    expect(p.onSessionChange).not.toHaveBeenCalled()
  })

  it('closes with Escape back to its trigger and does not resume following a reader during subsequent streaming', () => {
    const p = props(), view = render(<ChatView {...p} />)
    const history = screen.getByRole('region', { name: '对话记录' })
    Object.defineProperties(history, { scrollHeight: { configurable: true, value: 1800 }, clientWidth: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: 500 }, scrollTop: { configurable: true, writable: true, value: 110 } })
    fireEvent.wheel(history, { deltaY: -120 })
    // jsdom does not apply the wheel's default scrolling after intent capture.
    history.scrollTop = 110
    fireEvent.scroll(history)
    fireEvent.click(trigger())
    const close = screen.getByRole('button', { name: '收起详情' })
    close.focus()
    const focus = vi.spyOn(trigger(), 'focus')
    vi.mocked(Element.prototype.scrollTo).mockClear()
    fireEvent.keyDown(close, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger())
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    expect(screen.queryByRole('region', { name: '会话详情' })).toBeNull()
    view.rerender(<ChatView {...p} isStreaming messages={[{ ...p.messages[0], text: '新回复不能夺走正在看的位置', streaming: true }]} />)
    expect(history.scrollTop).toBe(110)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    expect(screen.getByText('回复中')).toBeTruthy()
    expect(screen.getByRole('button', { name: '停止回复' })).toBeTruthy()
  })

  it('keeps a native management owner mounted and its unknown receipt visible while details are closed', () => {
    const mount = vi.fn(), unmount = vi.fn()
    function Management() {
      const [uncertain, setUncertain] = useState(false)
      useEffect(() => { mount(); return () => { unmount() } }, [])
      return <button onClick={() => setUncertain(true)}>{uncertain ? '核对未确认操作' : '会话操作'}</button>
    }
    const p = props()
    render(<ChatView {...p} session={{ ...p.session!, archived: true }} sessionActions={<Management />} />)
    expect(screen.getByText('已归档')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '会话操作' }))
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '取消导航时保留草稿' } })
    fireEvent.click(trigger()); fireEvent.click(screen.getByRole('button', { name: '收起详情' }))
    expect(screen.getByRole('button', { name: '核对未确认操作' })).toBeTruthy()
    expect(mount).toHaveBeenCalledOnce(); expect(unmount).not.toHaveBeenCalled()
    expect(input.value).toBe('取消导航时保留草稿')
    expect(p.onSend).not.toHaveBeenCalled()
  })

  it('keeps details open when runtime hydration arrives, but resets for another stored conversation', () => {
    const p = props(), view = render(<ChatView {...p} runtimeSessionId={undefined} />)
    fireEvent.click(trigger())
    view.rerender(<ChatView {...p} runtimeSessionId="resumed-runtime" />)
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    view.rerender(<ChatView {...p} session={{ ...p.session!, id: 'other' }} />)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    view.rerender(<ChatView {...p} />)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
  })

  it('isolates disclosure state for different unsent workspace drafts under the same BOT', () => {
    const p = props(), view = render(<ChatView {...p} session={undefined} workspace draftScope="project-A" />)
    expect(screen.queryByRole('region', { name: '会话详情' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('button', { name: '对话菜单' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '会话详情' }))
    expect(screen.getByRole('region', { name: '会话详情' })).toBeTruthy()
    view.rerender(<ChatView {...p} session={undefined} workspace draftScope="project-B" />)
    expect(screen.queryByRole('region', { name: '会话详情' })).toBeNull()
    view.rerender(<ChatView {...p} session={undefined} workspace draftScope="project-A" />)
    expect(screen.queryByRole('region', { name: '会话详情' })).toBeNull()
  })

  it('keeps unavailable context visible and does not invent a known directory or file action', () => {
    const p = props(), retry = vi.fn(), view = render(<ChatView {...p} cwd={undefined} projectName={undefined} projectLoading onOpenFiles={vi.fn()} />)
    expect(trigger().textContent).toContain('正在读取项目')
    expect(screen.queryByRole('button', { name: '查看文件' })).toBeNull()
    view.rerender(<ChatView {...p} cwd={undefined} projectName={undefined} contextError="所属项目读取失败" onRetryContext={retry} onOpenFiles={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toContain('所属项目读取失败')
    expect(trigger().textContent).toContain('工作上下文暂不可用')
    fireEvent.click(screen.getByRole('button', { name: '重试信息' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(p.onSend).not.toHaveBeenCalled()
  })

  it('shows exact group ownership and members, never falling back to default when ownership is missing', () => {
    const group = { roomId: 'shared', name: '设计讨论组', ownerProfile: 'designer', members: [{ profile: 'writer', displayName: '撰稿人' }] }
    const view = render(<GroupChatView group={group} ownerLabel="设计师" messages={[]} onSend={vi.fn()} />)
    expect(screen.getByText('所属 BOT：设计师')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^群聊详情/ }))
    const details = screen.getByRole('region', { name: '群聊详情' })
    expect(within(details).getByText('设计师 · designer')).toBeTruthy()
    expect(within(details).getByText('撰稿人 · writer')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /查看文件|新建会话|会话操作/ })).toBeNull()
    view.rerender(<GroupChatView group={{ ...group, ownerProfile: undefined }} ownerLabel="不能沿用的名字" messages={[]} onSend={vi.fn()} />)
    expect(screen.getByText('所属 BOT：未知')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '群聊详情' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^群聊详情/ }))
    expect(screen.getByText('原生未提供所属 BOT')).toBeTruthy()
    expect(screen.queryByText('不能沿用的名字')).toBeNull()
  })

  it.each(['project', 'files'] as const)('distinguishes %s owner B from chat BOT A before opening details without navigating or changing the draft', kind => {
    const p = props(), openProject = vi.fn(), openFiles = vi.fn()
    render(<ChatView {...p} workspaceOwner={{ kind, profile: 'writer', label: '撰稿人' }} onOpenProject={openProject} onOpenFiles={openFiles} />)
    const ownerLabel = kind === 'project' ? '项目所属 BOT' : '文件所属 BOT'
    const header = screen.getByRole('heading', { name: p.session!.title }).closest('header')!
    expect(within(header).getByText(`${ownerLabel}：撰稿人（writer）`)).toBeTruthy()
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '在原来的对话中继续核验材料' } })
    input.setSelectionRange(3, 7)
    fireEvent.click(trigger())
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).getByText('对话 BOT').nextElementSibling?.textContent).toBe('设计师 · designer')
    expect(within(details).getByText(ownerLabel).nextElementSibling?.textContent).toBe('撰稿人（writer）')
    expect(within(details).getByText(p.cwd!, { selector: 'code' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '收起详情' }))
    expect(input.value).toBe('在原来的对话中继续核验材料')
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 7])
    expect(openProject).not.toHaveBeenCalled(); expect(openFiles).not.toHaveBeenCalled()
    expect(p.onSessionChange).not.toHaveBeenCalled(); expect(p.onNewSession).not.toHaveBeenCalled(); expect(p.onSend).not.toHaveBeenCalled()
  })

  it('compares native profile identity rather than display labels and avoids a redundant same-owner notice', () => {
    const p = props()
    render(<ChatView {...p} workspaceOwner={{ kind: 'project', profile: p.bot.id, label: '同一 BOT 的展示名' }} />)
    const header = screen.getByRole('heading', { name: p.session!.title }).closest('header')!
    expect(within(header).queryByText(/项目所属 BOT/)).toBeNull()
    fireEvent.click(trigger())
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).getByText('项目所属 BOT').nextElementSibling?.textContent).toBe('同一 BOT 的展示名（designer）')
  })

  it('exposes explicitly unknown material ownership and does not substitute a cached label or the chat BOT', () => {
    const p = props()
    render(<ChatView {...p} workspaceOwner={{ kind: 'files', profile: null, label: '不应沿用的缓存名字' }} />)
    const header = screen.getByRole('heading', { name: p.session!.title }).closest('header')!
    expect(within(header).getByText('文件所属 BOT：未知')).toBeTruthy()
    fireEvent.click(trigger())
    expect(screen.getByRole('region', { name: '会话详情' }).textContent).not.toContain('不应沿用的缓存名字')
    expect(screen.getByText('文件所属 BOT').nextElementSibling?.textContent).toBe('未知')
  })
})

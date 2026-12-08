// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const props = (): ChatViewProps => ({
  bot: { id: 'designer', name: '设计师', group: '设计', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' },
  session: { id: 'stored', title: '当前会话', preview: '' }, runtimeSessionId: 'runtime', cwd: '/work',
  messages: [], isStreaming: false, sessions: [], showSessionSwitcher: false,
  onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn(),
})
beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)
const header = () => screen.getByRole('heading', { name: '当前会话' }).closest('header')!

describe('conversation top bar', () => {
  it('offers no new-conversation button above a conversation detail', () => {
    render(<ChatView {...props()} />)
    expect(within(header()).queryByRole('button', { name: /新建/ })).toBeNull()
  })

  it('keeps the title menu next to the title without opening the details', () => {
    render(<ChatView {...props()} />)
    const trigger = screen.getByRole('button', { name: '会话标题操作' })
    expect(trigger.closest('.discussion-title')).toBe(screen.getByRole('heading', { name: '当前会话' }).parentElement)
    expect(trigger.closest('[hidden]')).toBeNull()
    fireEvent.click(trigger)
    expect(within(trigger.closest('.session-title-action')!).getAllByRole('menuitem').map(node => node.textContent)).toEqual(['重新生成标题', '编辑'])
  })

  it('shows the immersive entry only when the host provides one, and not inside a workspace', () => {
    const p = props(), enter = vi.fn(), view = render(<ChatView {...p} />)
    expect(screen.queryByRole('button', { name: '沉浸工作' })).toBeNull()
    view.rerender(<ChatView {...p} onEnterImmersive={enter} />)
    fireEvent.click(screen.getByRole('button', { name: '沉浸工作' }))
    expect(enter).toHaveBeenCalledOnce()
    expect(p.onSend).not.toHaveBeenCalled()
    view.rerender(<ChatView {...p} onEnterImmersive={enter} workspace />)
    expect(screen.queryByRole('button', { name: '沉浸工作' })).toBeNull()
  })

  it('names the side panel toggle by its content and reflects its state', () => {
    const p = props(), toggle = vi.fn(), view = render(<ChatView {...p} sidePanel={{ open: false, onToggle: toggle }} />)
    const button = screen.getByRole('button', { name: '产物与文件' })
    expect(button.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button)
    expect(toggle).toHaveBeenCalledOnce()
    view.rerender(<ChatView {...p} sidePanel={{ open: true, onToggle: toggle }} />)
    expect(button.getAttribute('aria-pressed')).toBe('true')
  })
})

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GroupChatView, type GroupChatViewProps } from '../src/components/GroupChatView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const props = (): GroupChatViewProps => ({
  group: { roomId: 'work', ownerProfile: 'default', name: '项目讨论', members: [{ profile: 'designer' }] },
  messages: [{ id: 'first', role: 'assistant', author: '设计师', text: '初步方案', createdAt: '' }],
  onSend: vi.fn(),
})
beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)

describe('native group conversation UI', () => {
  it('does not scroll for an unchanged poll or drag a reader down when a message arrives', () => {
    const p = props()
    const { rerender } = render(<GroupChatView {...p} />)
    const history = screen.getByRole('region', { name: '群聊记录' })
    Object.defineProperties(history, {
      scrollHeight: { configurable: true, value: 1800 }, clientWidth: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: 600 },
      scrollTop: { configurable: true, writable: true, value: 0 },
    })
    vi.mocked(Element.prototype.scrollTo).mockClear()
    rerender(<GroupChatView {...p} messages={p.messages.map(message => ({ ...message }))} />)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    fireEvent.wheel(history, { deltaY: -1200 })
    history.scrollTop = 0
    fireEvent.scroll(history)
    rerender(<GroupChatView {...p} messages={[...p.messages, { id: 'next', role: 'assistant', text: '补充建议', createdAt: '' }]} />)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '回到最新消息 ↓' }))
    expect(Element.prototype.scrollTo).toHaveBeenCalledWith({ top: 1800, behavior: 'auto' })
  })

  it('protects Chinese composition and retains failed messages for explicit retry', async () => {
    const p = props(); p.onSend = vi.fn().mockRejectedValueOnce(new Error('暂时无法发送')).mockResolvedValue(undefined)
    render(<GroupChatView {...p} />)
    const input = screen.getByRole('textbox', { name: '发送群聊消息' }) as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '请大家讨论方案' } })
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(p.onSend).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByRole('alert')
    expect(input.value).toBe('请大家讨论方案')
    fireEvent.click(screen.getByRole('button', { name: '重试发送' }))
    await waitFor(() => expect(input.value).toBe(''))
    expect(p.onSend).toHaveBeenCalledTimes(2)
  })
})

it('opens the native group history in focused mode and sends into that group', async () => {
  const p = props()
  render(<GroupChatView {...p} focused />)
  expect(screen.getByRole('heading', { name: '项目讨论' })).toBeTruthy()
  expect(screen.getByText('1 个 BOT')).toBeTruthy()
  expect(screen.getByText('初步方案')).toBeTruthy()
  const input = screen.getByRole('textbox', { name: '发送群聊消息' })
  fireEvent.change(input, { target: { value: '请大家继续讨论' } })
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await waitFor(() => expect(p.onSend).toHaveBeenCalledExactlyOnceWith('请大家继续讨论'))
})

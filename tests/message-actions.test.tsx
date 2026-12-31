// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearConversationDrafts, useConversationDraft } from '../src/app/hooks/useConversationDraft'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import type { ChatMessage } from '../src/domain/types'
import { MessageList } from '../src/features/chat-messages/MessageList'

const question = '请重新整理这份报告。'
const text = question + '\n\n--- Attached Context ---\n\n发送时附加的材料'
const user: ChatMessage = {
  id: 'u1', role: 'user', text, createdAt: '',
  contextReferences: {
    producer: 'hermes.context_references', version: 1, messageLength: text.length,
    questionStart: 0, questionEnd: question.length, warnings: [], injectedTokens: 10, expanded: true, blocked: false,
    items: [{ raw: '@file:report.md', kind: 'file', target: 'report.md', status: 'attached',
      contentStart: text.indexOf('发送时附加的材料'), contentEnd: text.length, tokenEstimate: 10 }]
  }
}
const reply: ChatMessage = { id: 'a1', role: 'assistant', text: '**整理结果**', createdAt: '' }
const props = (): ChatViewProps => ({
  bot: { id: 'designer', name: '设计师', group: '', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' },
  messages: [user, reply], sessions: [], isStreaming: false,
  onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn()
})
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const writeText = vi.fn<(text: string) => Promise<void>>()

beforeEach(() => {
  clearConversationDrafts()
  Element.prototype.scrollTo = vi.fn()
  writeText.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('copies and edits only the original question, keeping the conversation until explicit send', async () => {
  const p = props()
  render(<ChatView {...p} />)
  fireEvent.click(button('复制消息'))
  await screen.findByText('已复制')
  expect(writeText).toHaveBeenCalledWith(question)
  fireEvent.click(button('编辑消息'))
  const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
  expect(input.value).toBe(question)
  await waitFor(() => expect(document.activeElement).toBe(input))
  expect(p.onSend).not.toHaveBeenCalled()
  expect(button('编辑消息').disabled).toBe(true)
  fireEvent.change(input, { target: { value: '请精简这份报告。' } })
  fireEvent.click(button('发送'))
  await waitFor(() => expect(input.value).toBe(''))
  expect(p.onSend).toHaveBeenCalledExactlyOnceWith('请精简这份报告。')
  expect(screen.getByText(question)).toBeTruthy()
  expect(screen.getByText('整理结果')).toBeTruthy()
})

it('protects both unsent text and attachment-only drafts', () => {
  const draft = renderHook(() => useConversationDraft({ kind: 'session', profile: 'designer' }))
  render(<ChatView {...props()} />)
  act(() => draft.result.current.setDraft('我的草稿'))
  expect(button('编辑消息').disabled).toBe(true)
  fireEvent.click(button('编辑消息'))
  expect(draft.result.current.draft).toBe('我的草稿')
  const file = new File(['abc'], 'notes.txt')
  act(() => {
    draft.result.current.setDraft('')
    draft.result.current.setFiles([{ id: '1', kind: 'file', file, name: file.name, size: file.size }])
  })
  expect(button('编辑消息').disabled).toBe(true)
  fireEvent.click(button('编辑消息'))
  expect(draft.result.current.draft).toBe('')
  expect(draft.result.current.files[0].file).toBe(file)
  act(() => draft.result.current.setFiles([]))
  expect(button('编辑消息').disabled).toBe(false)
})

it('copies a completed assistant turn as Markdown without intermediate reasoning and tool data', async () => {
  const messages: ChatMessage[] = [
    { ...reply, reasoning: '私有推理', toolCalls: [{ id: 't1', name: 'read', result: '工具输出', status: 'complete' }] },
    { ...reply, id: 'a2', text: '第二段' }
  ]
  const view = render(<MessageList messages={[messages[0], { ...messages[1], streaming: true }]} running />)
  expect(screen.queryByRole('button', { name: '复制回复' })).toBeNull()
  view.rerender(<MessageList messages={messages} />)
  expect(screen.queryByRole('button', { name: '编辑消息' })).toBeNull()
  fireEvent.click(button('复制回复'))
  await screen.findByText('已复制')
  expect(writeText).toHaveBeenCalledExactlyOnceWith('**整理结果**\n\n第二段')
})

it('reports clipboard rejection and lets the user retry without an edit or send', async () => {
  writeText.mockRejectedValueOnce(new Error('denied'))
  render(<MessageList messages={[{ ...user, text: '普通提问', contextReferences: undefined }]} />)
  expect(screen.queryByRole('button', { name: '编辑消息' })).toBeNull()
  fireEvent.click(button('复制消息'))
  expect((await screen.findByRole('alert')).textContent).toContain('复制失败')
  fireEvent.click(button('复制消息'))
  await screen.findByText('已复制')
  expect(writeText).toHaveBeenLastCalledWith('普通提问')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('branches at the last saved assistant reply in a bubble, never at a tool call, user row, or page index', async () => {
  const open = vi.fn(() => true)
  const onBranch = vi.fn(async () => open)
  const messages: ChatMessage[] = [
    { ...user, rowId: 6 },
    { ...reply, rowId: 12, text: '查找材料' },
    { ...reply, id: 'tool', text: '', rowId: 19, toolCalls: [{ id: 'x', name: 'read', status: 'complete' }] },
    { ...reply, id: 'final', text: '报告已整理', rowId: 27 },
    { ...user, id: 'next', rowId: 42 },
    { ...reply, id: 'live', streaming: true, text: '新回复' }
  ]
  const p = { ...props(), session: { id: 'parent', title: '原对话', preview: '' }, messages, onBranch }
  const view = render(<ChatView {...p} />)
  fireEvent.click(button('在新对话中分支'))
  expect(onBranch).toHaveBeenCalledExactlyOnceWith(p.bot.id, 'parent', 27)
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  expect(p.onSend).not.toHaveBeenCalled()
  view.rerender(<ChatView {...p} isStreaming />)
  expect(screen.queryByRole('button', { name: '在新对话中分支' })).toBeNull()
  view.rerender(<MessageList messages={[reply, { ...reply, id: 'live' }]} onBranch={onBranch} />)
  expect(screen.queryByRole('button', { name: '在新对话中分支' })).toBeNull()
  view.rerender(<MessageList messages={messages} author={() => '成员'} onBranch={onBranch} />)
  expect(screen.queryByRole('button', { name: '在新对话中分支' })).toBeNull()
})

it('locks a pending branch, reports a refusal and reopens an acknowledged child without creating another one', async () => {
  const open = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
  const create = vi.fn().mockRejectedValueOnce(new Error('对话已变化，请刷新后再试。')).mockResolvedValue(open)
  render(<MessageList messages={[{ ...reply, rowId: 11 }]} onBranch={create} />)
  const action = button('在新对话中分支')
  fireEvent.click(action)
  expect(action.disabled).toBe(true)
  fireEvent.click(action)
  expect((await screen.findByRole('alert')).textContent).toContain('对话已变化')
  expect(create).toHaveBeenCalledTimes(1)
  fireEvent.click(action)
  fireEvent.click(await screen.findByRole('button', { name: '打开已创建的分支' }))
  expect(open).toHaveBeenCalledTimes(2)
  expect(create).toHaveBeenCalledTimes(2)
})

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ChatMessage, MessageContextReferences } from '../src/domain/types'
import { MessageList, type MessageReadingChange } from '../src/features/chat-messages/MessageList'
import { projectTranscript } from '../src/features/chat-messages/native-transcript'

const userMessage = (text: string, id = 'history-7'): ChatMessage => ({ id, role: 'user', text, createdAt: '' })
const longText = `请核对这份材料，再解释差异。\n\n${'普通材料内容。'.repeat(100)}\n\n最后仍有我自己的问题。`
const clipboard = vi.fn<(text: string) => Promise<void>>()

function structuredMessage() {
  const question = '请比较 🧭 这两份记录，并指出不能确认的地方。'
  const attached = '发送时文件正文\n\n```text\nSNAPSHOT-NOTES\n```'
  const missing = '@file:missing.md: file not found'
  const text = `${question}\n\n--- Context Warnings ---\n- ${missing}\n\n--- Attached Context ---\n\n${attached}`
  const contextReferences: MessageContextReferences = {
    producer: 'hermes.context_references', version: 1, messageLength: text.length,
    questionStart: 0, questionEnd: question.length,
    warnings: [`${missing}`],
    items: [
      {
        raw: '@file:notes.txt', kind: 'file', target: 'notes.txt', status: 'attached',
        contentStart: text.indexOf(attached), contentEnd: text.length, tokenEstimate: 18
      },
      { raw: '@file:missing.md', kind: 'file', target: 'missing.md', status: 'warning', warning: missing }
    ],
    injectedTokens: 18, expanded: true, blocked: false
  }
  return { text, question, attached, missing, message: { ...userMessage(text), contextReferences } }
}

beforeEach(() => {
  clipboard.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); clipboard.mockReset() })

describe('long user message reading', () => {
  it('keeps ordinary requests and long assistant/system content fully rendered', () => {
    render(<MessageList messages={[
      userMessage(`**普通需求** ${'a'.repeat(400)}`),
      { id: 'assistant', role: 'assistant', text: `# 完整回答\n\n${longText}`, createdAt: '' },
      { id: 'system', role: 'system', text: `# 原生提示\n\n${longText}`, createdAt: '' }
    ]} />)
    expect(screen.getByText('普通需求').getAttribute('data-streamdown')).toBe('strong')
    expect(screen.getByRole('heading', { name: '完整回答' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '原生提示' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '展开完整消息' })).toBeNull()
  })

  it('bounds a many-line user message even when it contains fewer than 600 characters', () => {
    render(<MessageList messages={[userMessage(Array.from({ length: 13 }, (_, i) => `第 ${i + 1} 行`).join('\n'))]} />)
    const toggle = screen.getByRole('button', { name: '展开完整消息' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(/第 13 行/)).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByText(/第 13 行/)).toBeTruthy()
  })

  it('uses a literal opening preview and preserves fences, typed markers, warnings and tables in the full message', () => {
    const text = `# 我的消息\n\n这是手写内容：\n--- Attached Context ---\n\n\`\`\`\`markdown\n\`\`\`js\nconst marker = '--- Context Warnings ---'\n\`\`\`\n\`\`\`\`\n\n${longText}\n\n--- Context Warnings ---\n预算限制：文件只展开了一部分。\n\n| 名称 | 状态 |\n| --- | --- |\n| @file:manual.md | 正文里的文字 |`
    const { container } = render(<MessageList messages={[userMessage(text), { id: 'answer', role: 'assistant', text: '下面是原顺序的回复。', createdAt: '' }]} />)
    expect(screen.queryByRole('heading', { name: '我的消息' })).toBeNull()
    expect(container.querySelector('.user-message-opening')?.textContent).toContain('```js')
    expect(screen.queryByText('最后仍有我自己的问题。')).toBeNull()
    expect(screen.getByText('下面是原顺序的回复。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '展开完整消息' }))
    expect(screen.getByText(/# 我的消息/)).toBeTruthy()
    expect(screen.getByText(/最后仍有我自己的问题。/)).toBeTruthy()
    expect(container.querySelector('pre code')?.textContent).toContain("const marker = '--- Context Warnings ---'")
    expect(screen.getByText(/预算限制：文件只展开了一部分/)).toBeTruthy()
    expect(screen.getByText(/\| 名称 \| 状态 \|/)).toBeTruthy()
    expect(screen.getByText('manual.md', { selector: '[data-ref="file"]' })).toBeTruthy()
    cleanup()
    render(<MessageList messages={[userMessage(text.replace('@file:manual.md', 'manual.md')), { id: 'answer', role: 'assistant', text: '下面是原顺序的回复。', createdAt: '' }]} />)
    fireEvent.click(screen.getByRole('button', { name: '展开完整消息' }))
    expect(screen.getByRole('heading', { name: '我的消息' })).toBeTruthy()
    expect(screen.getByText('最后仍有我自己的问题。')).toBeTruthy()
    expect(screen.getByRole('table')).toBeTruthy()
  })

  it('uses the same top anchor before and after expansion and restores focus when collapsing from the end', () => {
    const events: { phase: string; anchor: HTMLElement; expanded: string | null }[] = []
    const onReadingChange = ({ phase, anchor }: MessageReadingChange) => events.push({ phase, anchor, expanded: anchor.getAttribute('aria-expanded') })
    render(<MessageList messages={[userMessage(longText)]} onReadingChange={onReadingChange} />)
    const top = screen.getByRole('button', { name: '展开完整消息' })
    const focus = vi.spyOn(top, 'focus')
    expect(events).toEqual([])
    fireEvent.click(top)
    const bottom = screen.getAllByRole('button', { name: '收起完整消息' }).at(-1)!
    bottom.focus()
    fireEvent.click(bottom)
    expect(document.activeElement).toBe(top)
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    expect(events.map(event => [event.phase, event.expanded])).toEqual([['before', 'false'], ['after', 'true'], ['before', 'true'], ['after', 'false']])
    expect(events.every(event => event.anchor === top)).toBe(true)
    expect(screen.queryByText('最后仍有我自己的问题。')).toBeNull()
  })

  it('copies the exact complete public source while the opening preview remains folded', async () => {
    const text = `  原始问题 🧭\r\n--- Attached Context ---\r\n${longText}\r\n\`\`\`txt\r\n@file:literal.md\r\n\`\`\`\r\n--- Context Warnings ---\r\n拒绝读取某文件。  `
    render(<MessageList messages={[userMessage(text)]} />)
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('已复制完整原文'))
    expect(clipboard).toHaveBeenCalledExactlyOnceWith(text)
    expect(screen.getByRole('button', { name: '展开完整消息' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('offers selectable complete source on clipboard failure, then closes it with focus and paired layout notifications', async () => {
    clipboard.mockRejectedValueOnce(new Error('denied'))
    const onReadingChange = vi.fn()
    render(<MessageList messages={[userMessage(longText)]} onReadingChange={onReadingChange} />)
    const top = screen.getByRole('button', { name: '展开完整消息' })
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    const source = await screen.findByRole('textbox', { name: '完整公开原文' }) as HTMLTextAreaElement
    expect(source.value).toBe(longText)
    expect(source.readOnly).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('无法自动复制')
    fireEvent.click(screen.getByRole('button', { name: '选择全部原文' }))
    expect(document.activeElement).toBe(source)
    expect([source.selectionStart, source.selectionEnd]).toEqual([0, longText.length])
    fireEvent.click(screen.getByRole('button', { name: '关闭原文' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(top)
    expect(onReadingChange.mock.calls.map(([event]) => event.phase)).toEqual(['before', 'after', 'before', 'after'])
    expect(onReadingChange.mock.calls.every(([event]) => event.anchor === top)).toBe(true)
  })

  it('allows retrying a failed copy and notifies the timeline when recovery source disappears', async () => {
    clipboard.mockRejectedValueOnce(new Error('denied'))
    const onReadingChange = vi.fn()
    render(<MessageList messages={[userMessage(longText)]} onReadingChange={onReadingChange} />)
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    await screen.findByRole('textbox', { name: '完整公开原文' })
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(screen.getByRole('status').textContent).toBe('已复制完整原文')
    expect(clipboard).toHaveBeenNthCalledWith(2, longText)
    expect(onReadingChange.mock.calls.map(([event]) => event.phase)).toEqual(['before', 'after', 'before', 'after'])
  })

  it('keeps manual source recovery available when the browser has no clipboard API', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    render(<MessageList messages={[userMessage(longText)]} />)
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    const source = await screen.findByRole('textbox', { name: '完整公开原文' }) as HTMLTextAreaElement
    expect(source.value).toBe(longText)
    expect(clipboard).not.toHaveBeenCalled()
  })

  it.each(['success', 'failure'] as const)('ignores a late clipboard %s after the public source changes', async outcome => {
    let resolve!: () => void
    let reject!: (error: Error) => void
    clipboard.mockImplementationOnce(() => new Promise<void>((yes, no) => { resolve = yes; reject = no }))
    const onReadingChange = vi.fn()
    const { rerender } = render(<MessageList messages={[userMessage(longText)]} onReadingChange={onReadingChange} />)
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    rerender(<MessageList messages={[userMessage(`${longText}\n新的公开投影。`)]} onReadingChange={onReadingChange} />)
    await act(async () => {
      if (outcome === 'success') resolve()
      else reject(new Error('old request'))
    })
    expect(screen.getByRole('button', { name: '复制完整原文' }).textContent).toBe('复制')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('')
    expect(onReadingChange).not.toHaveBeenCalled()
  })

  it('does not open a late copy recovery in another native scope with the same row ID', async () => {
    let reject!: (error: Error) => void
    clipboard.mockImplementationOnce(() => new Promise<void>((_yes, no) => { reject = no }))
    const onReadingChange = vi.fn()
    const message = userMessage(longText)
    const { rerender } = render(<MessageList key="owner:session1" messages={[message]} onReadingChange={onReadingChange} />)
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    rerender(<MessageList key="other:session1" messages={[message]} onReadingChange={onReadingChange} />)
    await act(async () => reject(new Error('old native scope')))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('button', { name: '复制完整原文' }).textContent).toBe('复制')
    expect(onReadingChange).not.toHaveBeenCalled()
  })

  it('preserves an expanded row when older messages are prepended, but remounts at another native scope', () => {
    const message = userMessage(longText)
    const { rerender } = render(<MessageList key="owner:session1" messages={[message]} />)
    fireEvent.click(screen.getByRole('button', { name: '展开完整消息' }))
    rerender(<MessageList key="owner:session1" messages={[userMessage('较早的消息', 'history-1'), message]} />)
    expect(screen.getAllByRole('button', { name: '收起完整消息' })).toHaveLength(2)
    rerender(<MessageList key="other:session1" messages={[message]} />)
    expect(screen.getByRole('button', { name: '展开完整消息' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('never exposes a hidden or explicitly suppressed native payload through preview or copy', async () => {
    const text = `${longText}\n公开内容结束。`
    render(<MessageList messages={projectTranscript([
      { id: 1, role: 'user', content: 'SECRET-HIDDEN', display_kind: 'hidden' },
      { id: 2, role: 'user', content: 'SECRET-EMPTY', display_content: '' },
      { id: 3, role: 'user', content: 'SECRET-RAW', api_content: 'SECRET-API', display_content: text }
    ])} />)
    expect(screen.getAllByRole('button', { name: '复制完整原文' })).toHaveLength(1)
    expect(screen.queryByText(/SECRET-/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    await waitFor(() => expect(clipboard).toHaveBeenCalledExactlyOnceWith(text))
  })

  it('puts the verified question first and keeps large snapshot material disclosed behind a labeled material region', async () => {
    const fixture = structuredMessage()
    render(<MessageList messages={[fixture.message, { id: 'answer', role: 'assistant', text: '结论可见', createdAt: '' }]} />)

    expect(screen.getByText('请比较 🧭 这两份记录，并指出不能确认的地方。')).toBeTruthy()
    expect(screen.getByText('结论可见')).toBeTruthy()
    expect(screen.queryByText(/SNAPSHOT-NOTES/)).toBeNull()
    const summary = screen.getByRole('button', { name: /发送时材料 · 2 项/ })
    expect(summary.textContent).toContain('已附加 1')
    expect(summary.textContent).toContain('提示 1')
    expect(screen.queryByRole('button', { name: '展开完整消息' })).toBeNull()

    fireEvent.click(summary)
    expect(screen.getByRole('list', { name: '发送时材料提示' }).textContent).toContain('file not found')
    fireEvent.click(screen.getByText('notes.txt').closest('summary')!)
    expect(screen.getByText(/SNAPSHOT-NOTES/)).toBeTruthy()
    expect(screen.getByText('这里是发送时记录，不代表磁盘文件的当前版本。')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    await waitFor(() => expect(clipboard).toHaveBeenCalledExactlyOnceWith(fixture.text))
  })

  it('shows warnings even when nothing could be attached and exposes the complete source only on request', () => {
    const fixture = structuredMessage()
    const onlyWarning = {
      ...fixture.message,
      contextReferences: {
        ...fixture.message.contextReferences!,
        items: fixture.message.contextReferences!.items.slice(1),
        warnings: [fixture.missing]
      }
    }
    render(<MessageList messages={[onlyWarning]} />)

    expect(screen.getByRole('list', { name: '发送时材料提示' }).textContent).toContain('file not found')
    expect(screen.getByRole('button', { name: /未附加正文/ }).textContent).toContain('提示 1')
    expect(screen.queryByText(/Attached Context/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '查看完整公开原文' }))
    expect(screen.getAllByText(/SNAPSHOT-NOTES/).length).toBeGreaterThan(0)
  })

  it('keeps copy recovery usable in structured mode and returns focus to the complete-copy action', async () => {
    clipboard.mockRejectedValueOnce(new Error('denied'))
    render(<MessageList messages={[structuredMessage().message]} />)
    const copy = screen.getByRole('button', { name: '复制完整原文' })
    fireEvent.click(copy)
    const source = await screen.findByRole('textbox', { name: '完整公开原文' }) as HTMLTextAreaElement
    expect(source.value).toBe(structuredMessage().text)
    fireEvent.click(screen.getByRole('button', { name: '关闭原文' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(copy)
  })

  it('strips upstream Hermes Attached Context blocks and renders them as a normal user message bubble with inline chips', () => {
    const filePath = '05 班级管理/第四期 初三秋季数学二次函数班/课程表/期中测试/答卷/沈知远.md'
    const text = `@file:\`${filePath}\` 这个，重新批改一下。\n\n--- Attached Context ---\n\n📄 @file:\`${filePath}\` (1604 tokens)\n\`\`\`markdown\n# 沈知远答卷\n${'答题过程。'.repeat(160)}\n\`\`\``
    render(<MessageList messages={[userMessage(text)]} />)

    expect(screen.queryByText(/Attached Context/)).toBeNull()
    expect(screen.queryByRole('button', { name: '展开完整消息' })).toBeNull()
    expect(screen.queryByRole('button', { name: /发送时材料/ })).toBeNull()
    expect(screen.queryByRole('button', { name: '查看完整公开原文' })).toBeNull()
    expect(screen.queryByRole('button', { name: '复制完整原文' })).toBeNull()
    expect(screen.getByText(filePath, { selector: '[data-ref="file"]' })).toBeTruthy()
    expect(screen.getByText(/这个，重新批改一下/)).toBeTruthy()
  })

  it('hoists an attached ref when older persisted user prose omitted the inline token', () => {
    const text = `请看这个文件\n\n--- Attached Context ---\n\n📄 @file:\`notes/todo.md\` (42 tokens)\n\`\`\`markdown\n- item\n\`\`\``
    render(<MessageList messages={[userMessage(text)]} />)

    expect(screen.queryByText(/Attached Context/)).toBeNull()
    expect(screen.getByText('notes/todo.md', { selector: '[data-ref="file"]' })).toBeTruthy()
    expect(screen.getByText('请看这个文件')).toBeTruthy()
  })
})

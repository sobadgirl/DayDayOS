// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MessageList } from '../src/features/chat-messages/MessageList'
afterEach(cleanup)
describe('shared message renderer', () => {
  it('renders Markdown with one folded process block without empty assistant bubbles or executable HTML', () => {
    const { container } = render(<MessageList messages={[
      { id: 'empty', role: 'assistant', text: '', createdAt: '' },
      { id: 'body', role: 'assistant', text: '# Result\n\n**bold** and [site](https://example.com)\n\n<script>bad()</script>', createdAt: '', reasoning: 'visible thought', toolCalls: [{ id: 't', name: 'terminal', status: 'complete', args: { command: 'pwd' }, result: '/work' }] }
    ]} />)
    expect(container.querySelectorAll('.message-bubble')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Result' })).toBeTruthy()
    expect(container.querySelector('.message-markdown [data-streamdown="strong"]')?.textContent).toBe('bold')
    expect(screen.getByRole('button', { name: /思考过程/ }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('visible thought')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByRole('link', { name: 'site' }).getAttribute('rel')).toContain('noopener')
  })
  it('keeps the live thinking line mounted while it grows and replaces it only on a new line', () => {
    const list = (reasoning: string) => <MessageList running messages={[{ id: 'a', role: 'assistant', text: '', reasoning, streaming: true }]} />
    const { container, rerender } = render(list('先看'))
    const first = container.querySelector('.process-ticker')
    rerender(list('先看一下问题'))
    expect(container.querySelector('.process-ticker')).toBe(first)
    expect(first?.textContent).toBe('先看一下问题')
    rerender(list('先看一下问题\n再查文件'))
    expect(container.querySelector('.process-ticker')).not.toBe(first)
  })

  it('keeps group authors and a single waiting status without a blank bubble', () => {
    const { container } = render(<MessageList author={() => '设计师'} running messages={[
      { id: 'body', role: 'assistant', text: '**Hi**', createdAt: '' },
      { id: 'pending1', role: 'assistant', text: '', streaming: true, createdAt: '' },
      { id: 'pending2', role: 'assistant', text: '', streaming: true, createdAt: '' }
    ]} />)
    expect(screen.getByText('设计师')).toBeTruthy()
    expect(container.querySelectorAll('.message-bubble')).toHaveLength(1)
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
  it('does not parse or mount folded reasoning and tool results until the native disclosure opens', async () => {
    const { container } = render(<MessageList messages={[{ id: 'rich', role: 'assistant', text: '', createdAt: '', reasoning: '**Lazy thought**', toolCalls: [{ id: 'call', name: 'terminal', args: { command: 'pwd' }, result: 'Large result', status: 'complete' }] }]} />)
    expect(screen.queryByText('Lazy thought')).toBeNull()
    expect(screen.queryByText('Large result')).toBeNull()
    expect(container.querySelectorAll('.disclosure-content')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: /思考过程/ }))
    await waitFor(() => expect(screen.getByText('Lazy thought')).toBeTruthy())
    expect(screen.queryByText('Large result')).toBeNull()
    const tool = container.querySelector<HTMLDetailsElement>('details.process-tool')!
    expect(tool.open).toBe(false)
    tool.open = true; fireEvent(tool, new Event('toggle'))
    await waitFor(() => expect(screen.getByText('Large result')).toBeTruthy())
    tool.open = false; fireEvent(tool, new Event('toggle'))
    await waitFor(() => expect(screen.queryByText('Large result')).toBeNull())
  })

})

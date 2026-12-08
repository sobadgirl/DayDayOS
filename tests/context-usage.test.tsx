// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ComposerSettings } from '../src/features/chat-composer/ComposerSettings'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

afterEach(cleanup)

const command = { busy: false, uncertain: false, confirmation: '', applied: 0 } as never
const stats = { context_tokens: 50_000, context_length: 200_000, compression_count: 2 }
const breakdown = {
  categories: [
    { id: 'system_prompt', label: 'System prompt', color: 'var(--context-usage-system)', tokens: 12_400 },
    { id: 'conversation', label: 'Conversation', color: 'var(--context-usage-conversation)', tokens: 140_400 }
  ],
  context_max: 1_000_000, context_used: 449_600, context_percent: 45, estimated_total: 152_800, context_estimated: false
}

function mount(reply: () => unknown, running = false) {
  const request = vi.fn(async (method: string) => {
    if (method === 'session.context_breakdown') return reply()
    if (method === 'session.stats') return stats
    return method === 'model.options' ? { providers: [] } : {}
  })
  const view = render(<ComposerSettings request={request as unknown as NativeModelRequest} profile="designer" sessionId="runtime-1" command={command} running={running} />)
  const trigger = () => screen.getByRole('button', { name: '上下文用量' })
  return { request, view, trigger }
}

describe('composer context usage', () => {
  it('shows the native category breakdown over the measured window', async () => {
    const { request, trigger } = mount(() => breakdown)
    await waitFor(() => expect(trigger().textContent).toContain('45%'))
    expect(request).toHaveBeenCalledWith('session.context_breakdown', { profile: 'designer', session_id: 'runtime-1' })
    fireEvent.click(trigger())
    const panel = screen.getByRole('dialog', { name: '上下文用量' })
    await waitFor(() => expect(panel.textContent).toContain('449.6k / 1M Tokens'))
    expect(panel.textContent).toContain('系统提示词~12.4k')
    expect(panel.textContent).toContain('对话~140.4k')
    expect(panel.textContent).toContain('剩余空间~847.2k')
    expect(panel.textContent).toContain('已压缩 2 次')
  })

  it('keeps the session counters when the breakdown cannot be read', async () => {
    const { trigger } = mount(() => { throw new Error('unknown method') })
    await waitFor(() => expect(trigger().textContent).toContain('25%'))
    fireEvent.click(trigger())
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('暂无分类明细'))
    expect(screen.getByRole('dialog').textContent).toContain('50k / 200k Tokens')
  })

  it('takes the window from the session counters when no agent is resident', async () => {
    const { trigger } = mount(() => ({ ...breakdown, context_max: 0, context_used: 0 }))
    fireEvent.click(trigger())
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('系统提示词'))
    expect(screen.getByRole('dialog').textContent).toContain('50k / 200k Tokens')
  })

  it('does not read the estimate while a reply is running', async () => {
    const { request, trigger } = mount(() => breakdown, true)
    await waitFor(() => expect(trigger().textContent).toContain('25%'))
    fireEvent.click(trigger())
    expect(screen.getByRole('dialog').textContent).toContain('回复进行中')
    expect(request.mock.calls.some(([method]) => method === 'session.context_breakdown')).toBe(false)
  })
})

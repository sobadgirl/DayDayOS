// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PendingRequestsPanel } from '../src/components/PendingRequestsPanel'
import type { PendingRequest } from '../src/app/hooks/usePendingRequests'

afterEach(cleanup)
const clarify = (): PendingRequest => ({
  key: 'native:q', id: 'q', sessionId: 'session', kind: 'clarify', canonical: false, choices: [], sending: false,
  questions: [{ qid: 'q1', question: '选择环境', choices: ['测试', '生产'], multiSelect: true }]
})

describe('native clarification answers', () => {
  it('does not reuse an unsent answer when a canonical prompt advances to a new execution generation', () => {
    const item: PendingRequest = { ...clarify(), key: '["default","session","q"]', canonical: true, profile: 'default', generation: 3 }
    const view = render(<PendingRequestsPanel prompts={[item]} onRespond={vi.fn()} />)
    fireEvent.click(screen.getByRole('checkbox', { name: '生产' }))
    expect((screen.getByRole('button', { name: '提交回答' }) as HTMLButtonElement).disabled).toBe(false)
    view.rerender(<PendingRequestsPanel prompts={[{ ...item, generation: 4 }]} onRespond={vi.fn()} />)
    expect((screen.getByRole('checkbox', { name: '生产' }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('button', { name: '提交回答' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('encodes multi-select as the native JSON array string and keeps typed answers distinct', async () => {
    const onRespond = vi.fn().mockResolvedValue(undefined)
    render(<PendingRequestsPanel prompts={[clarify()]} onRespond={onRespond} />)
    fireEvent.click(screen.getByRole('checkbox', { name: '测试' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '生产' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '另一环境\n需要备注' } })
    fireEvent.click(screen.getByRole('button', { name: '提交回答' }))
    await waitFor(() => expect(onRespond).toHaveBeenCalledWith('native:q', { answers: { q1: JSON.stringify(['测试', '生产', '另一环境\n需要备注']) } }))
  })

  it('keeps submit disabled after all multi-select choices have been removed', () => {
    render(<PendingRequestsPanel prompts={[clarify()]} onRespond={vi.fn()} />)
    const choice = screen.getByRole('checkbox', { name: '测试' })
    fireEvent.click(choice); fireEvent.click(choice)
    expect((screen.getByRole('button', { name: '提交回答' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('restores immutable answers locked on another native client without discarding an unsent answer', async () => {
    const onRespond = vi.fn().mockResolvedValue(undefined)
    const item = clarify()
    item.questions.push({ qid: 'q2', question: '补充说明', choices: [], multiSelect: false })
    const view = render(<PendingRequestsPanel prompts={[item]} onRespond={onRespond} />)
    fireEvent.change(screen.getByRole('textbox', { name: '补充回答：补充说明' }), { target: { value: '本地草稿' } })
    view.rerender(<PendingRequestsPanel prompts={[{ ...item, answers: { q1: JSON.stringify(['生产']) } }]} onRespond={onRespond} />)
    await waitFor(() => expect((screen.getByRole('checkbox', { name: '生产' }) as HTMLInputElement).checked).toBe(true))
    expect(screen.getByRole('checkbox', { name: '生产' }).closest('fieldset')?.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '提交回答' }))
    await waitFor(() => expect(onRespond).toHaveBeenCalledWith('native:q', { answers: { q1: JSON.stringify(['生产']), q2: '本地草稿' } }))
  })
})

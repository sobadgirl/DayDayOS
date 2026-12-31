// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackgroundWorkController } from '../src/app/hooks/useBackgroundWork'
import { conversationKey, type ConversationThread } from '../src/app/hooks/useConversations'
import { ComposerStatusStack } from '../src/features/chat-composer/ComposerStatusStack'
import type { GatewayEvent } from '@hermes/shared'

afterEach(cleanup)
const active = { status: 'active', title: 'ping', turns_used: 0, max_turns: 250, created_at: 15, subgoals: ['确认结果'] }
const paused = { ...active, status: 'paused', paused_reason: '用户暂停' }
const snapshot = (goal: typeof active | null) => ({ control: { goal } })

function setup() {
  let event!: (event: GatewayEvent) => void
  const request = vi.fn().mockResolvedValue(snapshot(null))
  const send = vi.fn().mockResolvedValue(undefined)
  const controller = new BackgroundWorkController({
    listProcesses: vi.fn().mockResolvedValue([]), killProcess: vi.fn(), liveWorkRoster: vi.fn().mockResolvedValue([]),
  }, {
    request,
    onEvent: listener => { event = listener; return vi.fn() },
    onState: () => vi.fn(),
  }, send)
  controller.start()
  const key = conversationKey('mini', 'stored')
  const bind = (runtimeSessionId: string, running = false) => controller.syncThreads({
    [key]: { profile: 'mini', storedId: 'stored', ready: true, loading: false, messages: [], error: '', running, runtimeSessionId } as ConversationThread,
  })
  const read = () => controller.getSnapshot().sessions[key]?.goalControl
  const update = (goal: typeof active | null, profile = 'mini', session_id = 'live') =>
    event({ type: 'session.control.update', profile, session_id, payload: snapshot(goal) } as GatewayEvent)
  return { controller, bind, request, send, read, update }
}

describe('native session goal', () => {
  it('hydrates the live owner and accepts only matching updates, even if an older read arrives late', async () => {
    const { request, read, bind, update, controller } = setup()
    let resolve!: (data: unknown) => void
    request.mockReturnValueOnce(new Promise(done => { resolve = done }))
    bind('live')
    expect(request).toHaveBeenCalledExactlyOnceWith('session.control.read', { profile: 'mini', session_id: 'live' })
    update(active, 'other')
    expect(read()).toBeUndefined()
    update({ ...active, turns_used: 8 })
    resolve(snapshot(null))
    await Promise.resolve()
    expect(read()?.goal.turns_used).toBe(8)
    bind('new-live')
    update(active)
    expect(read()).toBeUndefined()
    update(paused, 'mini', 'new-live')
    expect(read()?.goal.status).toBe('paused')
    controller.reset()
    expect(read()).toBeUndefined()
  })

  it('runs the backend continuation once with its resume token, ignores duplicates and never sends control commands as text', async () => {
    const { request, read, bind, update, send } = setup()
    bind('live')
    update(active)
    request.mockResolvedValueOnce({ ...snapshot(paused), dispatch: { type: 'exec', output: 'ok' } })
    await read()!.onAction('goal.pause')
    expect(request).toHaveBeenLastCalledWith('session.control', { profile: 'mini', session_id: 'live', action: 'goal.pause' })
    expect(read()?.goal.status).toBe('paused')
    expect(send).not.toHaveBeenCalled()
    request.mockResolvedValueOnce({ ...snapshot(active), dispatch: { type: 'send', message: 'native continuation' }, goal_resume: 'round-1' })
    bind('live', true)
    await read()!.onAction('goal.resume')
    expect(send).not.toHaveBeenCalled()
    bind('live')
    const resume = read()!.onAction('goal.resume')
    await read()!.onAction('goal.resume')
    update({ ...active, turns_used: 1 })
    await resume
    expect(read()?.goal.turns_used).toBe(1)
    expect(send).toHaveBeenCalledExactlyOnceWith('mini', 'stored', 'native continuation', { displayText: '/goal resume', goalResume: 'round-1' })
    request.mockResolvedValueOnce({ ...snapshot(null), dispatch: { type: 'exec' } })
    await read()!.onAction('goal.clear')
    expect(read()).toBeUndefined()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('does not send a late continuation to a replacement runtime', async () => {
    const { request, read, bind, update, send } = setup()
    bind('live')
    update(paused)
    request.mockResolvedValueOnce({ ...snapshot(active), dispatch: { type: 'send', message: 'late' } })
    const result = read()!.onAction('goal.resume')
    bind('next')
    await result
    expect(send).not.toHaveBeenCalled()
    expect(read()).toBeUndefined()
  })

  it('refuses a stale clear callback, ignores a malformed frame and reports an unconfirmed write without retry', async () => {
    const { request, read, bind, update } = setup()
    bind('live')
    update(active)
    const previous = read()!
    update({ ...active, created_at: 21, title: 'another goal' })
    await previous.onAction('goal.clear')
    expect(request).toHaveBeenCalledTimes(1)
    update({ ...active, turns_used: -2 })
    expect(read()?.goal.title).toBe('another goal')
    request.mockRejectedValueOnce(new Error('连接中断，请核对结果'))
    await read()!.onAction('goal.pause')
    expect(read()?.error).toContain('请核对结果')
    expect(read()?.pending).toBeUndefined()
    expect(read()?.goal.status).toBe('active')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('shows progress, expands native goal details and requires explicit clear confirmation', async () => {
    const { request, read, bind, update } = setup()
    bind('live')
    update(active)
    render(<ComposerStatusStack backgroundWork={{ goalControl: read(), processes: [], subagents: [], killingIds: [], error: '', onStop: vi.fn(), onDismiss: vi.fn() }} />)
    fireEvent.click(screen.getByRole('button', { name: '目标执行中 · 第 0/250 轮' }))
    expect(screen.getByText('ping')).toBeTruthy()
    expect(screen.getByText('确认结果')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除目标' }))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(request).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '清除目标' }))
    fireEvent.click(screen.getByRole('button', { name: '确认清除' }))
    expect(request).toHaveBeenLastCalledWith('session.control', { profile: 'mini', session_id: 'live', action: 'goal.clear' })
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { GatewayEvent } from '@hermes/shared'
import type { ChatMessage, SessionResumeState, SessionSubmitResult } from '../src/domain/types'
import { ConversationController, conversationKey } from '../src/app/hooks/useConversations'

const historyMessage = (role: ChatMessage['role'], text: string, id = text): ChatMessage => ({ id, role, text, createdAt: '2026-01-01T00:00:00Z' })
const snapshot = (id: string, messages: ChatMessage[] = []): SessionResumeState => ({ sessionId: `runtime-${id}`, storedSessionId: id, messages, running: false })
const deferred = <T,>() => {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function setup() {
  let onEvent: (event: GatewayEvent) => void = () => {}
  let onState: (state: 'open' | 'closed' | 'error') => void = () => {}
  const api = {
    resumeSession: vi.fn(async (_profile: string, id: string) => snapshot(id)),
    createSession: vi.fn(async () => ({ sessionId: 'runtime-created', storedSessionId: 'created' })),
    submit: vi.fn(async (): Promise<SessionSubmitResult | void> => {}),
    history: vi.fn(async (): Promise<ChatMessage[]> => []),
    stopProcesses: vi.fn(async (): Promise<{ killed: number; delegations?: number }> => ({ killed: 2, delegations: 1 })),
    interrupt: vi.fn(async () => ({ status: 'accepted', interrupted: true })),
  }
  const gateway = { onEvent: vi.fn(handler => { onEvent = handler; return () => {} }), onState: vi.fn(handler => { onState = handler; return () => {} }) }
  const changed = vi.fn()
  const controller = new ConversationController(api, gateway, changed)
  controller.start()
  const event = (type: GatewayEvent['type'], profile: string, id: string, payload: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => onEvent({ type, profile, session_id: `runtime-${id}`, payload, ...extra } as GatewayEvent)
  return { controller, api, event, state: (value: 'open' | 'closed' | 'error') => onState(value), changed, get: (profile: string, id: string) => controller.getSnapshot()[conversationKey(profile, id)] }
}

describe('native conversation state', () => {
  it('keeps side task answers in the originating runtime without ending its foreground reply', async () => {
    const { controller, event, get } = setup()
    await controller.ensure('design', 'a')
    await controller.ensure('other', 'a')
    event('background.complete' as GatewayEvent['type'], 'design', 'a', { task_id: 'bg1', text: 'finished job' })
    event('btw.complete' as GatewayEvent['type'], 'design', 'a', { task_id: 'b2', text: 'side answer' })
    expect(get('design', 'a').messages.map(row => row.text)).toEqual([expect.stringContaining('finished job'), expect.stringContaining('side answer')])
    expect(get('other', 'a').messages).toEqual([])
  })
  it('forgets only the deleted owner and every known stored/runtime alias, preserving another profile with identical IDs', async () => {
    const { controller, api, event, get, state } = setup()
    api.resumeSession.mockImplementation(async () => ({ ...snapshot('same', [historyMessage('user', 'cached')]), sessionId: 'runtime-shared', storedSessionId: 'canonical-stored' }))
    await controller.ensure('dev', 'listed-tip')
    await controller.ensure('dev', 'another-segment')
    await controller.ensure('other', 'listed-tip')
    controller.forget('dev', ['canonical-stored'])
    expect(get('dev', 'listed-tip')).toBeUndefined()
    expect(get('dev', 'another-segment')).toBeUndefined()
    expect(get('other', 'listed-tip').messages[0].text).toBe('cached')
    for (const id of ['listed-tip', 'another-segment', 'canonical-stored', 'runtime-shared']) await expect(controller.ensure('dev', id)).rejects.toThrow('已删除')
    controller.receive({ type: 'message.delta', session_id: 'runtime-shared', payload: { text: 'unscoped old account' } } as GatewayEvent)
    expect(get('other', 'listed-tip').messages.map(message => message.text)).toEqual(['cached'])
    event('message.delta', 'dev', 'shared', { text: 'late deleted stream' })
    event('message.delta', 'other', 'shared', { text: 'valid other BOT stream' })
    expect(get('other', 'listed-tip').messages.at(-1)?.text).toBe('valid other BOT stream')
    expect(get('dev', 'listed-tip')).toBeUndefined()
    state('closed'); state('open')
    await expect(controller.ensure('dev', 'listed-tip')).rejects.toThrow('已删除')
    controller.reset()
    await controller.ensure('dev', 'listed-tip')
    expect(get('dev', 'listed-tip').ready).toBe(true)
  })
  it('prevents a pending resume from resurrecting a deleted row without invalidating another owner pending resume', async () => {
    const { controller, api, get } = setup()
    const old = deferred<SessionResumeState>(), other = deferred<SessionResumeState>()
    api.resumeSession.mockImplementation((profile) => profile === 'dev' ? old.promise : other.promise)
    const oldRun = controller.ensure('dev', 'one'), otherRun = controller.ensure('other', 'one')
    controller.forget('dev', ['one'])
    old.resolve(snapshot('one', [historyMessage('user', 'deleted history')]))
    other.resolve(snapshot('one', [historyMessage('user', 'other history')]))
    await Promise.all([oldRun, otherRun])
    expect(get('dev', 'one')).toBeUndefined()
    expect(get('other', 'one').messages[0].text).toBe('other history')
    await expect(controller.ensure('dev', 'one')).rejects.toThrow('已删除')
    await expect(controller.send('dev', 'one', 'do not submit')).rejects.toThrow('已删除')
    await expect(controller.stop('dev', 'one')).rejects.toThrow('已删除')
    await expect(controller.loadOlder('dev', 'one')).rejects.toThrow('已删除')
    expect(api.resumeSession).toHaveBeenCalledTimes(2)
    expect(api.submit).not.toHaveBeenCalled(); expect(api.interrupt).not.toHaveBeenCalled()
  })
  it('retires a pending listed row when its late resume first reveals a deleted runtime alias', async () => {
    const { controller, api, get, event } = setup(), pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValueOnce(pending.promise)
    const run = controller.ensure('dev', 'listed-tip')
    event('message.delta', 'dev', 'root', { text: 'buffered' })
    controller.forget('dev', ['runtime-root'])
    pending.resolve({ ...snapshot('listed-tip', [historyMessage('user', 'old')]), sessionId: 'runtime-root' })
    await run
    expect(get('dev', 'listed-tip')).toBeUndefined()
    await expect(controller.ensure('dev', 'listed-tip')).rejects.toThrow('已删除')
  })
  it('does not adopt a late create receipt whose native runtime was already deleted', async () => {
    const { controller, api, get } = setup(), pending = deferred<{ sessionId: string; storedSessionId: string }>()
    api.createSession.mockReturnValueOnce(pending.promise)
    const creating = controller.create('dev')
    controller.forget('dev', ['runtime-created'])
    pending.resolve({ sessionId: 'runtime-created', storedSessionId: 'created' })
    await expect(creating).rejects.toThrow('已删除')
    expect(get('dev', 'created')).toBeUndefined()
    await expect(controller.ensure('dev', 'created')).rejects.toThrow('已删除')
    expect(api.resumeSession).not.toHaveBeenCalled()
  })
  it.each(['success', 'failure'])('does not republish a deleted thread from a late submit %s', async outcome => {
    const { controller, api, get, changed } = setup(), pending = deferred<SessionSubmitResult | void>()
    await controller.ensure('dev', 'one')
    api.submit.mockReturnValueOnce(pending.promise)
    const send = controller.send('dev', 'one', 'prompt')
    const settled = outcome === 'failure' ? expect(send).rejects.toThrow('late failure') : send
    controller.forget('dev', ['one'])
    changed.mockClear()
    if (outcome === 'failure') pending.reject(new Error('late failure'))
    else pending.resolve({ status: 'terminal', executionGeneration: 10, outcome: 'completed' })
    await settled
    expect(get('dev', 'one')).toBeUndefined()
    expect(changed).not.toHaveBeenCalled()
    expect(api.history).not.toHaveBeenCalled()
  })
  it('cannot resurrect a deleted thread through latest-history reconciliation or older-page finally handlers', async () => {
    const { controller, api, get, event } = setup()
    const row = historyMessage('assistant', 'persisted', 'history-1')
    const page = { messages: [row], rowIds: [1], rawCount: 1, nextOffset: 1 }
    const older = deferred<typeof page>(), latest = deferred<typeof page>()
    Object.assign(api, { historyPage: vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(latest.promise) })
    api.resumeSession.mockResolvedValueOnce({ ...snapshot('one', [row]), historyPage: page })
    await controller.ensure('dev', 'one')
    const loading = controller.loadOlder('dev', 'one')
    event('message.complete', 'dev', 'one', { text: 'persisted' })
    controller.forget('dev', ['one'])
    older.resolve(page); latest.resolve(page)
    await loading; await Promise.resolve(); await Promise.resolve()
    expect(get('dev', 'one')).toBeUndefined()
  })
  it('deduplicates resume and prevents sending before runtime identity is available', async () => {
    const { controller, api, get } = setup()
    const pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValue(pending.promise)
    const a = controller.ensure('dev', 'one'), b = controller.ensure('dev', 'one')
    expect(a).toBe(b)
    expect(get('dev', 'one').loading).toBe(true)
    await expect(controller.send('dev', 'one', 'hello')).rejects.toThrow('恢复完成')
    expect(api.submit).not.toHaveBeenCalled()
    pending.resolve(snapshot('one'))
    await a
    expect(api.resumeSession).toHaveBeenCalledTimes(1)
    await controller.send('dev', 'one', 'hello')
    expect(api.submit).toHaveBeenCalledWith('dev', 'runtime-one', 'hello')
  })

  it('binds the submitted prompt to its native user row after stream events advance the turn', async () => {
    const { controller, api, event, get } = setup(), receipt = deferred<SessionSubmitResult>()
    await controller.ensure('dev', 'one')
    api.submit.mockReturnValueOnce(receipt.promise)
    const sending = controller.send('dev', 'one', 'question about the selected material')
    event('message.delta', 'dev', 'one', { text: 'working', turn_id: 'turn-1' })
    receipt.resolve({ status: 'started', executionGeneration: 2, userRowId: 71 })
    await sending
    expect(get('dev', 'one').messages.find(item => item.role === 'user')).toMatchObject({
      id: 'history-71', rowId: 71, text: 'question about the selected material'
    })
  })

  it('reconciles an acknowledged prompt without duplicating the same durable user row', async () => {
    const { controller, api, event, get } = setup()
    await controller.ensure('dev', 'one')
    api.submit.mockResolvedValueOnce({ status: 'started', executionGeneration: 2, userRowId: 71 })
    await controller.send('dev', 'one', 'question about the selected material')
    api.history.mockResolvedValueOnce([
      { id: 'history-71', rowId: 71, role: 'user', text: 'question about the selected material', createdAt: '2026-01-01T00:00:00Z' },
      { id: 'history-72', rowId: 72, role: 'assistant', text: 'answer', createdAt: '2026-01-01T00:00:00Z' }
    ])
    event('message.complete', 'dev', 'one', { text: 'answer' })
    await vi.waitFor(() => expect(get('dev', 'one').messages.at(-1)?.rowId).toBe(72))
    expect(get('dev', 'one').messages.filter(item => item.role === 'user')).toHaveLength(1)
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([71, 72])
  })

  it('reconciles persisted material provenance after an execution error without losing the error state', async () => {
    const { controller, api, event, get } = setup()
    await controller.ensure('dev', 'one')
    await controller.send('dev', 'one', 'question')
    api.history.mockResolvedValueOnce([
      {
        id: 'history-81', rowId: 81, role: 'user', text: 'question\n\n--- Attached Context ---\n\npublic material', createdAt: '',
        contextReferences: {
          producer: 'hermes.context_references', version: 1, messageLength: 51,
          questionStart: 0, questionEnd: 8, warnings: [],
          items: [{ raw: '@file:x', kind: 'file', target: 'x', status: 'attached', contentStart: 36, contentEnd: 51 }],
          injectedTokens: 3, expanded: true, blocked: false
        }
      },
      { id: 'history-82', rowId: 82, role: 'assistant', text: 'Your request was not processed.', createdAt: '' }
    ])
    event('error', 'dev', 'one', { message: 'model_not_found' })

    await vi.waitFor(() => expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([81, 82]))
    expect(get('dev', 'one').error).toBe('model_not_found')
    expect(get('dev', 'one').messages[0].contextReferences?.items[0]).toMatchObject({ status: 'attached', contentStart: 36, contentEnd: 51 })
  })

  it('isolates simultaneous streams for two profiles even with the same stored ID', async () => {
    const { controller, event, get } = setup()
    await Promise.all([controller.ensure('dev', 'same'), controller.ensure('design', 'same')])
    await Promise.all([controller.send('dev', 'same', 'build'), controller.send('design', 'same', 'draw')])
    event('message.delta', 'dev', 'same', { text: 'Code' })
    event('message.delta', 'design', 'same', { text: 'Sketch' })
    event('message.complete', 'dev', 'same', { text: 'Code done' })
    expect(get('dev', 'same').running).toBe(false)
    expect(get('design', 'same').running).toBe(true)
    expect(get('dev', 'same').messages.at(-1)?.text).toBe('Code done')
    expect(get('design', 'same').messages.at(-1)?.text).toBe('Sketch')
  })

  it('buffers an unknown runtime while resume is pending and preserves its streamed suffix', async () => {
    const { controller, api, event, get } = setup()
    const pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValue(pending.promise)
    const task = controller.ensure('dev', 'one')
    event('message.start', 'dev', 'one', { turn_id: 't1' }, { seq: 1 })
    event('message.delta', 'dev', 'one', { text: 'live reply', turn_id: 't1', offset: 0, segment: 0 }, { seq: 2 })
    pending.resolve(snapshot('one', [historyMessage('user', 'old prompt')]))
    await task
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['old prompt', 'live reply'])
    expect(get('dev', 'one').running).toBe(true)
  })

  it('deduplicates chunks already represented by an in-flight resume snapshot', async () => {
    const { controller, api, event, get } = setup()
    const pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValue(pending.promise)
    const task = controller.ensure('dev', 'one')
    event('message.delta', 'dev', 'one', { text: 'hello', turn_id: 't1', segment: 0, offset: 0 })
    event('message.delta', 'dev', 'one', { text: ' world', turn_id: 't1', segment: 0, offset: 5 })
    pending.resolve({ ...snapshot('one'), running: true, inflight: { user: 'hi', assistant: 'hello', streaming: true } })
    await task
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['hi', 'hello world'])
  })

  it('preserves streamed text for empty completion and does not let stale history replace a new turn', async () => {
    const { controller, api, event, get } = setup()
    await controller.ensure('dev', 'one')
    await controller.send('dev', 'one', 'first')
    event('message.delta', 'dev', 'one', { text: 'answer one' })
    const pending = deferred<ChatMessage[]>()
    api.history.mockReturnValue(pending.promise)
    event('message.complete', 'dev', 'one', { text: '' })
    expect(get('dev', 'one').messages.at(-1)?.text).toBe('answer one')
    await controller.send('dev', 'one', 'second')
    event('message.delta', 'dev', 'one', { text: 'answer two' })
    pending.resolve([historyMessage('user', 'first'), historyMessage('assistant', 'answer one')])
    await Promise.resolve()
    expect(get('dev', 'one').messages.at(-1)?.text).toBe('answer two')
    expect(get('dev', 'one').running).toBe(true)
  })

  it('seals interim segments without ending the turn and handles response_reused without duplicate output', async () => {
    const { controller, event, get } = setup()
    await controller.ensure('dev', 'one')
    await controller.send('dev', 'one', 'work')
    event('message.delta', 'dev', 'one', { turn_id: 'turn', segment: 0, offset: 0, text: 'looking' })
    event('message.interim', 'dev', 'one', { turn_id: 'turn', segment: 0, text: 'looking', already_streamed: true })
    expect(get('dev', 'one').running).toBe(true)
    event('message.delta', 'dev', 'one', { turn_id: 'turn', segment: 1, offset: 0, text: 'done' })
    event('message.complete', 'dev', 'one', { text: 'done', response_reused: true })
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['work', 'looking', 'done'])
    expect(get('dev', 'one').running).toBe(false)
  })

  it('interrupts the runtime with its native generation and waits for the terminal event', async () => {
    const { controller, api, event, get } = setup()
    api.resumeSession.mockResolvedValue({ ...snapshot('one'), running: true, executionGeneration: 7 })
    await controller.ensure('dev', 'one')
    await controller.stop('dev', 'one')
    expect(api.interrupt).toHaveBeenCalledWith('dev', 'runtime-one', 7)
    expect(api.stopProcesses).not.toHaveBeenCalled()
    expect(get('dev', 'one').running).toBe(true)
    event('message.complete', 'dev', 'one', { text: '', status: 'interrupted' }, { execution_generation: 7 })
    expect(get('dev', 'one').running).toBe(false)
  })

  it('reports slash Stop receipts for one runtime only and waits for the turn event', async () => {
    const { controller, api, get } = setup()
    api.resumeSession.mockResolvedValue({ ...snapshot('one'), running: true, executionGeneration: 7 })
    await controller.ensure('dev', 'one')
    const { stop } = controller
    const report = await stop('dev', 'one', 'slash')
    expect(api.interrupt).toHaveBeenCalledExactlyOnceWith('dev', 'runtime-one', 7, 'slash')
    expect(api.stopProcesses).toHaveBeenCalledExactlyOnceWith('dev', 'runtime-one')
    expect(report).toMatch(/已请求.*回复。\n已停止 2 个后台进程.*1 个后台委派/)
    expect(get('dev', 'one').running).toBe(true)
  })

  it('reports partial failures separately and reaches background work even on an idle turn', async () => {
    const { controller, api } = setup()
    await controller.ensure('dev', 'one')
    api.interrupt.mockRejectedValueOnce(new Error('timeout'))
    expect(await controller.stop('dev', 'one', 'slash')).toMatch(/timeout.*\n已停止 2/)
    expect(api.interrupt).toHaveBeenCalledTimes(1)
    api.interrupt.mockResolvedValueOnce({ status: 'idle', interrupted: false })
    api.stopProcesses.mockRejectedValueOnce(new Error('denied'))
    expect(await controller.stop('dev', 'one', 'slash')).toMatch(/没有正在生成.*\n.*denied/)
    expect(api.stopProcesses).toHaveBeenCalledTimes(2)
  })

  it('recovers an explicitly missing runtime once, and scopes both writes to the recovered session', async () => {
    const { controller, api } = setup()
    await controller.ensure('dev', 'one')
    api.interrupt.mockRejectedValueOnce(new Error('session not found'))
    api.resumeSession.mockResolvedValueOnce({ ...snapshot('one'), sessionId: 'recovered', executionGeneration: 3 })
    await controller.stop('dev', 'one', 'slash')
    expect(api.interrupt).toHaveBeenCalledTimes(2)
    expect(api.interrupt).toHaveBeenLastCalledWith('dev', 'recovered', 3, 'slash')
    expect(api.stopProcesses).toHaveBeenCalledExactlyOnceWith('dev', 'recovered')
  })

  it('never follows a late slash response onto a replacement connection', async () => {
    const { controller, api, state } = setup()
    await controller.ensure('dev', 'one')
    const request = controller.stop('dev', 'one', 'slash')
    state('closed')
    expect(await request).toContain('连接已变化')
    expect(api.stopProcesses).not.toHaveBeenCalled()
  })

  it('rejects a failed submit while preserving an error on the affected session only', async () => {
    const { controller, api, get } = setup()
    await Promise.all([controller.ensure('dev', 'one'), controller.ensure('design', 'two')])
    api.submit.mockRejectedValue(new Error('network unavailable'))
    await expect(controller.send('dev', 'one', 'hello')).rejects.toThrow('network unavailable')
    expect(get('dev', 'one').error).toBe('network unavailable')
    expect(get('dev', 'one').running).toBe(false)
    expect(get('design', 'two').error).toBe('')
  })

  it('invalidates runtime IDs on disconnect and ignores a pre-disconnect resume response', async () => {
    const { controller, api, state, get } = setup()
    const pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValueOnce(pending.promise)
    const task = controller.ensure('dev', 'one')
    state('closed')
    pending.resolve(snapshot('one'))
    await task
    expect(get('dev', 'one').ready).toBe(false)
    await expect(controller.send('dev', 'one', 'hello')).rejects.toThrow('恢复完成')
    state('open')
    await controller.ensure('dev', 'one')
    expect(get('dev', 'one').ready).toBe(true)
  })

  it('does not resurrect conversations after reset while a create request is pending', async () => {
    const { controller, api } = setup()
    const pending = deferred<{ sessionId: string; storedSessionId: string }>()
    api.createSession.mockReturnValue(pending.promise)
    const creating = controller.create('dev', '/project')
    controller.reset()
    pending.resolve({ sessionId: 'runtime-created', storedSessionId: 'created' })
    await expect(creating).rejects.toThrow('连接已变化')
    expect(controller.getSnapshot()).toEqual({})
  })
  it('does not replay a completed turn already present in the resume snapshot', async () => {
    const { controller, api, event, get } = setup()
    const pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValue(pending.promise)
    const task = controller.ensure('dev', 'one')
    event('message.start', 'dev', 'one', { turn_id: 't1' })
    event('message.delta', 'dev', 'one', { turn_id: 't1', segment: 0, offset: 0, text: 'complete answer' })
    event('message.complete', 'dev', 'one', { text: 'complete answer' })
    pending.resolve(snapshot('one', [historyMessage('user', 'hello'), historyMessage('assistant', 'complete answer')]))
    await task
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['hello', 'complete answer'])
    expect(get('dev', 'one').running).toBe(false)
  })

  it('rolls back unaccepted optimistic messages so retry does not duplicate the prompt', async () => {
    const { controller, api, event, get } = setup()
    await controller.ensure('dev', 'one')
    api.submit.mockRejectedValueOnce(new Error('submit rejected'))
    await expect(controller.send('dev', 'one', 'hello')).rejects.toThrow('submit rejected')
    expect(get('dev', 'one').messages).toEqual([])
    await controller.send('dev', 'one', 'hello')
    event('message.complete', 'dev', 'one', { text: 'answer' })
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['hello', 'answer'])
  })

  it('keeps null-delimited legacy reply segments separate without duplicating a later interim seal', async () => {
    const { controller, event, get } = setup()
    await controller.ensure('dev', 'one')
    await controller.send('dev', 'one', 'hello')
    event('message.delta', 'dev', 'one', { text: 'first' })
    event('message.delta', 'dev', 'one', { text: null })
    event('message.interim', 'dev', 'one', { text: 'first', already_streamed: true })
    event('message.delta', 'dev', 'one', { text: 'second' })
    event('message.complete', 'dev', 'one', { text: 'second' })
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['hello', 'first', 'second'])
  })

  it('adopts a queued admission generation and clears queued when its turn starts', async () => {
    const { controller, api, event, get } = setup()
    await controller.ensure('dev', 'one')
    api.submit.mockResolvedValueOnce({ status: 'queued', executionGeneration: 8 })
    await controller.send('dev', 'one', 'hello')
    expect(get('dev', 'one')).toMatchObject({ running: true, queued: true, executionGeneration: 8 })
    event('message.start', 'dev', 'one', {}, { execution_generation: 8 })
    expect(get('dev', 'one').queued).toBe(false)
  })

  it('settles a native voice stop without error or a retryable phantom message', async () => {
    const { controller, api, get } = setup()
    await controller.ensure('dev', 'one')
    api.submit.mockResolvedValueOnce({ voiceStopped: true })
    await expect(controller.send('dev', 'one', 'stop')).resolves.toBeUndefined()
    expect(get('dev', 'one')).toMatchObject({ running: false, queued: false, messages: [], error: '' })
  })

  it('does not let a late terminal receipt stop a newer resumed generation', async () => {
    const { controller, api, get } = setup()
    await controller.ensure('dev', 'one')
    const receipt = deferred<SessionSubmitResult>()
    api.submit.mockReturnValueOnce(receipt.promise)
    const sending = controller.send('dev', 'one', 'first')
    api.resumeSession.mockResolvedValueOnce({ ...snapshot('one'), running: true, executionGeneration: 10, inflight: { assistant: 'new work', streaming: true } })
    await controller.ensure('dev', 'one', true)
    receipt.resolve({ status: 'terminal', executionGeneration: 9, outcome: 'cancelled' }); await sending
    expect(get('dev', 'one')).toMatchObject({ running: true, executionGeneration: 10, error: '' })
    expect(get('dev', 'one').messages.at(-1)?.text).toBe('new work')
  })

  it('does not restore old optimistic history when a submit rejects after a forced resume', async () => {
    const { controller, api, get } = setup()
    await controller.ensure('dev', 'one')
    const receipt = deferred<SessionSubmitResult>()
    api.submit.mockReturnValueOnce(receipt.promise)
    const sending = controller.send('dev', 'one', 'first')
    api.resumeSession.mockResolvedValueOnce(snapshot('one', [historyMessage('assistant', 'native history')]))
    await controller.ensure('dev', 'one', true)
    receipt.reject(new Error('late transport failure'))
    await expect(sending).rejects.toThrow('late transport failure')
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['native history'])
    expect(get('dev', 'one').error).toBe('')
  })

  it('stops waiting for a completion the owner will never emit for an unknown admission', async () => {
    const { controller, api, get } = setup()
    await controller.ensure('dev', 'one')
    api.submit.mockResolvedValueOnce({ status: 'unknown', admissionId: 'lost', executionGeneration: 3 })
    await controller.send('dev', 'one', 'accepted work')
    expect(get('dev', 'one')).toMatchObject({ running: false, queued: false })
    expect(get('dev', 'one').error).toContain('执行结果不明')
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['accepted work'])
    expect(api.submit).toHaveBeenCalledTimes(1)
  })

  it('keeps unknown native admissions visible after resume without resubmitting them', async () => {
    const { controller, api, get } = setup()
    api.resumeSession.mockResolvedValueOnce({ ...snapshot('one'), pending: [{ admissionId: 'lost', status: 'unknown', text: 'accepted work' }] })
    await controller.ensure('dev', 'one')
    expect(get('dev', 'one').error).toContain('执行结果不明')
    expect(api.submit).not.toHaveBeenCalled()
  })

  it('does not let an old terminal receipt override a newer session-info execution stamp', async () => {
    const { controller, api, event, get } = setup()
    await controller.ensure('dev', 'one')
    const receipt = deferred<SessionSubmitResult>()
    api.submit.mockReturnValueOnce(receipt.promise)
    const sending = controller.send('dev', 'one', 'first')
    event('session.info', 'dev', 'one', { running: true }, { execution_generation: 10 })
    receipt.resolve({ status: 'terminal', executionGeneration: 9 }); await sending
    expect(get('dev', 'one')).toMatchObject({ running: true, executionGeneration: 10 })
  })

})

describe('native rich streams and bounded transcript history', () => {
  it('renders reasoning and tool lifecycle, ignores spinner text, and fences duplicate events', async () => {
    const { controller, event, get } = setup()
    await controller.ensure('dev', 'one')
    await controller.send('dev', 'one', 'inspect')
    event('thinking.delta', 'dev', 'one', { text: 'provider busy' })
    event('reasoning.delta', 'dev', 'one', { text: 'partial' }, { seq: 1 })
    event('reasoning.available', 'dev', 'one', { text: 'completed thought' }, { seq: 2 })
    event('tool.start', 'dev', 'one', { tool_id: 't1', name: 'terminal', args: { command: 'pwd' } }, { seq: 3 })
    event('tool.complete', 'dev', 'one', { tool_id: 't1', name: 'terminal', result: '/work' }, { seq: 4 })
    event('tool.complete', 'dev', 'one', { tool_id: 't1', name: 'terminal', result: 'duplicate' }, { seq: 4 })
    event('message.delta', 'dev', 'one', { text: '**Done**' }, { seq: 5 })
    event('message.complete', 'dev', 'one', { text: '**Done**' }, { seq: 6 })
    const messages = get('dev', 'one').messages
    expect(messages.filter(item => item.reasoning).map(item => item.reasoning)).toEqual(['completed thought'])
    expect(messages.flatMap(item => item.toolCalls ?? [])).toEqual([expect.objectContaining({ id: 't1', name: 'terminal', result: '/work', status: 'complete' })])
    expect(messages.at(-1)?.text).toBe('**Done**')
    expect(messages.some(item => !item.text && !item.reasoning && !item.toolCalls?.length)).toBe(false)
    expect(JSON.stringify(messages)).not.toContain('provider busy')
  })
  it('uses displayText only for optimistic rendering and retains the expanded native submission', async () => {
    const { controller, api, get } = setup()
    await controller.ensure('dev', 'one')
    await controller.send('dev', 'one', 'expanded skill instructions', { displayText: '/skill arg' })
    expect(get('dev', 'one').messages[0].text).toBe('/skill arg')
    expect(api.submit).toHaveBeenCalledWith('dev', 'runtime-one', 'expanded skill instructions')
  })
  it('loads older only on demand, deduplicates shifted pages, and preserves loaded history after latest reconciliation', async () => {
    const { api, event, get, controller } = setup()
    const row = (id: number, text = String(id)): ChatMessage => ({ id: `history-${id}`, rowId: id, role: 'assistant', text, createdAt: '' })
    const page = (ids: number[], nextOffset?: number) => ({ messages: ids.map(id => row(id)), rowIds: ids, rawCount: ids.length, nextOffset })
    const pages = vi.fn(async (_profile: string, _id: string, offset = 0) => offset === 0 ? page([51, 52, 53, 54], 4) : page([49, 50, 51, 52], 8))
    Object.assign(api, { historyPage: pages })
    api.resumeSession.mockResolvedValue({ ...snapshot('one', [row(51), row(52)]), historyPage: page([51, 52], 2) })
    await controller.ensure('dev', 'one')
    expect(pages).not.toHaveBeenCalled()
    expect(get('dev', 'one').hasOlder).toBe(true)
    await controller.loadOlder('dev', 'one')
    expect(pages).toHaveBeenCalledWith('dev', 'one', 2)
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([49, 50, 51, 52])
    event('message.complete', 'dev', 'one', { text: '54' })
    await vi.waitFor(() => expect(get('dev', 'one').messages.at(-1)?.rowId).toBe(54))
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([49, 50, 51, 52, 53, 54])
    await controller.loadOlder('dev', 'one')
    expect(pages).toHaveBeenLastCalledWith('dev', 'one', 10)
    expect(api.history).not.toHaveBeenCalled()
  })
  it('does not let an invalidated older request set an error or unlock a newer load', async () => {
    const { api, controller, get } = setup()
    const page = { messages: [] as ChatMessage[], rawCount: 50, rowIds: [50], nextOffset: 50 }
    api.resumeSession.mockResolvedValue({ ...snapshot('one'), historyPage: page })
    const old = deferred<typeof page>(), fresh = deferred<typeof page>()
    const read = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    Object.assign(api, { historyPage: read })
    await controller.ensure('dev', 'one')
    const oldLoad = controller.loadOlder('dev', 'one')
    await controller.ensure('dev', 'one', true)
    const newLoad = controller.loadOlder('dev', 'one')
    old.reject(new Error('stale failure'))
    await oldLoad
    expect(get('dev', 'one').olderError).toBe('')
    expect(get('dev', 'one').loadingOlder).toBe(true)
    fresh.resolve({ ...page, rawCount: 0, rowIds: [], nextOffset: undefined as unknown as number })
    await newLoad
    expect(get('dev', 'one').loadingOlder).toBe(false)
    expect(get('dev', 'one').hasOlder).toBe(false)
  })
  it('restarts a latest cursor when a whole page arrived without overlap, retaining previously loaded rows', async () => {
    const { api, controller, get, event } = setup()
    const row = (id: number): ChatMessage => ({ id: `history-${id}`, rowId: id, role: 'assistant', text: String(id), createdAt: '' })
    api.resumeSession.mockResolvedValue({ ...snapshot('one', [row(1), row(2)]), historyPage: { messages: [row(1), row(2)], rawCount: 2, rowIds: [1, 2], nextOffset: 2 } })
    const read = vi.fn(async (_profile: string, _id: string, offset = 0) => ({ messages: offset ? [row(3), row(4)] : [row(5), row(6)], rawCount: 2, rowIds: offset ? [3, 4] : [5, 6], nextOffset: 2 + offset }))
    Object.assign(api, { historyPage: read })
    await controller.ensure('dev', 'one')
    event('message.complete', 'dev', 'one', { text: '6' })
    await vi.waitFor(() => expect(get('dev', 'one').messages.at(-1)?.rowId).toBe(6))
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([1, 2, 5, 6])
    await controller.loadOlder('dev', 'one')
    expect(read).toHaveBeenLastCalledWith('dev', 'one', 2)
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('preserves native compaction display order instead of numerically sorting representative row IDs', async () => {
    const { api, controller, get, event } = setup()
    const row = (id: number): ChatMessage => ({ id: `history-${id}`, rowId: id, role: 'assistant', text: String(id), createdAt: '' })
    api.resumeSession.mockResolvedValue({ ...snapshot('one', [row(120), row(30)]), historyPage: { messages: [row(120), row(30)], rawCount: 2, rowIds: [120, 30], nextOffset: 2 } })
    Object.assign(api, { historyPage: vi.fn(async (_profile: string, _id: string, offset = 0) => ({ messages: (offset ? [110, 20] : [120, 30, 130]).map(row), rawCount: offset ? 2 : 3, rowIds: offset ? [110, 20] : [120, 30, 130], nextOffset: offset ? undefined : 3 })) })
    await controller.ensure('dev', 'one')
    await controller.loadOlder('dev', 'one')
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([110, 20, 120, 30])
    event('message.complete', 'dev', 'one', { text: '130' })
    await vi.waitFor(() => expect(get('dev', 'one').messages.at(-1)?.rowId).toBe(130))
    expect(get('dev', 'one').messages.map(item => item.rowId)).toEqual([110, 20, 120, 30, 130])
  })

  it('settles a buffered terminal event when REST already committed it after a running resume snapshot', async () => {
    const { api, controller, event, get } = setup()
    const pending = deferred<SessionResumeState>()
    api.resumeSession.mockReturnValueOnce(pending.promise)
    const task = controller.ensure('dev', 'one')
    event('message.delta', 'dev', 'one', { text: 'done', turn_id: 't' }, { seq: 10, execution_generation: 4 })
    event('message.complete', 'dev', 'one', { text: 'done', persisted_turn: { final_assistant_row_id: 99 } }, { seq: 11, execution_generation: 4 })
    pending.resolve({ ...snapshot('one', [historyMessage('assistant', 'done', 'history-99')]), running: true, executionGeneration: 4 })
    await task
    expect(get('dev', 'one').messages.map(item => item.text)).toEqual(['done'])
    expect(get('dev', 'one').running).toBe(false)
  })

})

import { describe, expect, it, vi } from 'vitest'
import type { ServerRequest, GatewayEvent } from '@hermes/shared'
import { PendingRequestController } from '../src/app/hooks/usePendingRequests'
function setup() {
  const gateway = { request: vi.fn().mockResolvedValue({ status: 'resolved' }), onEvent: vi.fn(() => () => {}), onState: vi.fn(() => () => {}), onRequest: vi.fn(() => () => {}) }
  const controller = new PendingRequestController(gateway)
  return { controller, gateway }
}
const native = (method = 'approval'): ServerRequest => ({ id: 'request-1', method, params: { session_id: 'runtime-1', command: 'write report', choices: ['once', 'deny'] }, respond: vi.fn(), fail: vi.fn() })
const prompt = { kind: 'approval' as const, prompt_id: 'prompt-1', execution_generation: 3, choices: ['once', 'deny'], command: 'write report' }
const deferred = <T,>() => {
  let resolve!: (value: T) => void, reject!: (cause: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
describe('pending native prompts', () => {
  it('waits for an explicit choice and replies using the original request transport', async () => {
    const { controller, gateway } = setup(); const request = native()
    controller.receive(request)
    expect(request.respond).not.toHaveBeenCalled()
    await expect(controller.respond('native:request-1', { choice: 'always' })).rejects.toThrow('选项')
    expect(request.respond).not.toHaveBeenCalled()
    await controller.respond('native:request-1', { choice: 'once' })
    expect(request.respond).toHaveBeenCalledExactlyOnceWith({ choice: 'once' })
    expect(gateway.request).not.toHaveBeenCalled()
    expect(controller.getSnapshot()).toEqual([])
  })
  it('routes canonical responses with exact profile, session, prompt and generation', async () => {
    const { controller, gateway } = setup()
    controller.hydrate('designer', 'same-id', [prompt])
    await controller.respond(controller.getSnapshot()[0].key, { choice: 'deny' })
    expect(gateway.request).toHaveBeenCalledWith('approval.respond', { profile: 'designer', session_id: 'same-id', prompt_id: 'prompt-1', execution_generation: 3, choice: 'deny' })
  })
  it('keeps failed canonical answers visible and does not silently approve again', async () => {
    const { controller, gateway } = setup(); controller.hydrate('designer', 'runtime', [prompt])
    gateway.request.mockRejectedValueOnce(new Error('网络断开'))
    await expect(controller.respond(controller.getSnapshot()[0].key, { choice: 'once' })).rejects.toThrow('网络断开')
    expect(controller.getSnapshot()[0].error).toBe('网络断开')
    expect(controller.getSnapshot()[0].sending).toBe(false)
    expect(gateway.request).toHaveBeenCalledOnce()
  })
  it('keeps concurrent profiles with equal session IDs separate', async () => {
    const { controller } = setup()
    controller.hydrate('a', 'same', [prompt]); controller.hydrate('b', 'same', [prompt])
    controller.event({ type: 'approval.settled', profile: 'a', session_id: 'same', payload: { prompt_id: 'prompt-1' } } as GatewayEvent)
    expect(controller.getSnapshot().map(item => item.profile)).toEqual(['b'])
  })
  it('withdraws native cards cancelled on another client and rejects stale responses after reset', async () => {
    const { controller } = setup(); const request = native(); controller.receive(request)
    controller.event({ type: 'request.cancel', payload: { id: request.id } } as GatewayEvent)
    expect(controller.getSnapshot()).toEqual([])
    controller.receive(request); controller.reset()
    await controller.respond('native:request-1', { choice: 'once' })
    expect(request.respond).not.toHaveBeenCalled()
  })
  it('does not duplicate a canonical event when its owner becomes known on resume', () => {
    const { controller } = setup()
    controller.event({ type: 'approval.request', session_id: 's', payload: prompt } as GatewayEvent)
    controller.hydrate('default', 's', [prompt])
    expect(controller.getSnapshot()).toHaveLength(1)
    expect(controller.getSnapshot()[0].profile).toBe('default')
  })
  it('answers a native batch clarify using question IDs and preserves skipped answers', async () => {
    const { controller } = setup(); const request = native('clarify')
    request.params.questions = [{ qid: 'q1', question: '选什么', choices: ['A', 'B'] }, { qid: 'q2', question: '备注' }]
    controller.receive(request)
    await controller.respond('native:request-1', { answers: { q1: 'A', q2: null } })
    expect(request.respond).toHaveBeenCalledWith({ answers: { q1: 'A', q2: null }, outcome: 'submitted' })
  })
  it('does not unlock an in-flight answer when a repeated snapshot or event arrives', async () => {
    const { controller, gateway } = setup(); const result = deferred<unknown>()
    gateway.request.mockReturnValue(result.promise)
    controller.hydrate('a', 's', [prompt])
    const key = controller.getSnapshot()[0].key
    const sending = controller.respond(key, { choice: 'once' })
    controller.hydrate('a', 's', [{ ...prompt }])
    controller.event({ type: 'approval.request', profile: 'a', session_id: 's', payload: prompt } as GatewayEvent)
    expect(controller.getSnapshot()[0].sending).toBe(true)
    await controller.respond(key, { choice: 'once' })
    expect(gateway.request).toHaveBeenCalledTimes(1)
    result.resolve({ status: 'resolved' }); await sending
    expect(controller.getSnapshot()).toEqual([])
  })
  it('remembers settlement arriving before a stale resume response', () => {
    const { controller } = setup()
    controller.event({ type: 'approval.settled', profile: 'a', session_id: 's', payload: { prompt_id: prompt.prompt_id, execution_generation: 3 } } as GatewayEvent)
    controller.hydrate('a', 's', [prompt])
    expect(controller.getSnapshot()).toEqual([])
  })
  it('remembers unscoped settlement before the single owning route is known', () => {
    const { controller } = setup()
    controller.event({ type: 'approval.settled', session_id: 's', payload: { prompt_id: prompt.prompt_id, execution_generation: 3 } } as GatewayEvent)
    controller.hydrate('a', 's', [prompt])
    expect(controller.getSnapshot()).toEqual([])
  })
  it('does not remove a live prompt absent from an earlier snapshot', () => {
    const { controller } = setup()
    controller.event({ type: 'approval.request', profile: 'a', session_id: 's', payload: prompt } as GatewayEvent)
    controller.hydrate('a', 's', [])
    expect(controller.getSnapshot()).toHaveLength(1)
  })
  it('does not let ambiguous unscoped settlement clear two different owners', () => {
    const { controller } = setup()
    controller.hydrate('a', 'same', [prompt]); controller.hydrate('b', 'same', [prompt])
    controller.event({ type: 'approval.settled', session_id: 'same', payload: { prompt_id: prompt.prompt_id, execution_generation: 3 } } as GatewayEvent)
    expect(controller.getSnapshot().map(item => item.profile)).toEqual(['a', 'b'])
  })
  it('ignores an older generation settlement and request', () => {
    const { controller } = setup()
    controller.hydrate('a', 's', [{ ...prompt, execution_generation: 4 }])
    controller.event({ type: 'approval.settled', profile: 'a', session_id: 's', payload: { prompt_id: prompt.prompt_id, execution_generation: 3 } } as GatewayEvent)
    controller.event({ type: 'approval.request', profile: 'a', session_id: 's', payload: prompt } as GatewayEvent)
    expect(controller.getSnapshot()[0].generation).toBe(4)
  })
  it('does not let a late failed answer overwrite a newer generation card', async () => {
    const { controller, gateway } = setup(); const result = deferred<unknown>()
    gateway.request.mockReturnValue(result.promise)
    controller.hydrate('a', 's', [prompt])
    const sending = controller.respond(controller.getSnapshot()[0].key, { choice: 'once' })
    controller.hydrate('a', 's', [{ ...prompt, execution_generation: 4 }])
    result.reject(new Error('old request failed'))
    await expect(sending).rejects.toThrow('old request failed')
    expect(controller.getSnapshot()[0]).toMatchObject({ generation: 4, sending: false })
    expect(controller.getSnapshot()[0].error).toBeUndefined()
  })
  it('keeps the answer in flight while an unscoped card acquires its owner', async () => {
    const { controller, gateway } = setup(); const result = deferred<unknown>()
    gateway.request.mockReturnValue(result.promise)
    controller.event({ type: 'approval.request', session_id: 's', payload: prompt } as GatewayEvent)
    controller.hydrate('a', 's', [])
    const sending = controller.respond(controller.getSnapshot()[0].key, { choice: 'once' })
    controller.hydrate('a', 's', [prompt])
    expect(controller.getSnapshot()).toHaveLength(1)
    expect(controller.getSnapshot()[0].sending).toBe(true)
    result.resolve({ status: 'resolved' }); await sending
    expect(controller.getSnapshot()).toEqual([])
  })
})

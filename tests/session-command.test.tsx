// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSessionCommand } from '../src/features/chat-composer/useSessionCommand'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

afterEach(cleanup)
const catalog = { providers: [{ slug: 'configured', name: 'Configured', models: ['chosen'], authenticated: true }] }
const snapshot = { session_id: 'runtime', revision: 7, execution_generation: 3 }
const receipt = { session_id: 'runtime', operation: 'model', model: 'chosen', provider: 'configured', revision: 8 }
const rpc = (mutate: () => Promise<unknown> = async () => receipt) => vi.fn().mockImplementation(async (method: string) => method === 'model.options' ? catalog : method === 'session.resume' ? snapshot : mutate())
const initial = (request: NativeModelRequest, extra: Partial<Parameters<typeof useSessionCommand>[0]> = {}) => ({ request, profile: 'designer', sessionId: 'runtime', existingSession: true, scopeKey: 'stored-1', draft: '/model chosen --provider configured', onChange: vi.fn(), ...extra })
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }

describe('submit-time session command lifecycle', () => {
  it('does nothing while typing and stages a new draft model only after explicit execution', async () => {
    const request = rpc(), props = initial(request as NativeModelRequest, { sessionId: undefined, existingSession: false })
    const { result } = renderHook(() => useSessionCommand(props))
    expect(request).not.toHaveBeenCalled()
    await act(async () => result.current.runModel('chosen --provider configured'))
    expect(request.mock.calls.map(call => call[0])).toEqual(['model.options'])
    expect(result.current.draftModel).toEqual({ model: 'chosen', provider: 'configured' })
    expect(props.onChange).toHaveBeenCalledExactlyOnceWith('')
  })
  it('keeps a guarded command until explicit confirmation, with only a compact status state', async () => {
    const request = rpc(vi.fn().mockResolvedValueOnce({ session_id: 'runtime', operation: 'model', status: 'confirmation_required', confirm: 'guard', confirm_message: '原生费用提示' }).mockResolvedValueOnce(receipt))
    const props = initial(request as NativeModelRequest), { result } = renderHook(() => useSessionCommand(props))
    await act(async () => result.current.runModel('chosen --provider configured'))
    expect(result.current.confirmation).toBe('原生费用提示'); expect(props.onChange).not.toHaveBeenCalled()
    await act(async () => result.current.confirm())
    expect(result.current.confirmation).toBe(''); expect(props.onChange).toHaveBeenCalledWith('')
    expect(request.mock.calls.filter(call => call[0] === 'session.mutate')[1][1].payload).toEqual({ model: 'chosen', provider: 'configured', confirm: 'guard' })
  })
  it('withdraws an unconfirmed model command when the user starts typing reasoning', async () => {
    const request = rpc(async () => ({ session_id: 'runtime', operation: 'model', status: 'confirmation_required', confirm: 'guard', confirm_message: '原生费用提示' }))
    const props = initial(request as NativeModelRequest), { result, rerender } = renderHook(options => useSessionCommand(options), { initialProps: props })
    await act(async () => result.current.runModel('chosen --provider configured'))
    rerender({ ...props, draft: '/reasoning ultra' })
    expect(result.current.confirmation).toBe('')
    expect(props.onChange).not.toHaveBeenCalled()
    expect(request.mock.calls.filter(call => call[0] === 'session.mutate')).toHaveLength(1)
  })
  it('reuses the exact mutation on uncertain retry and does not clear a failed draft', async () => {
    const request = rpc(vi.fn().mockRejectedValueOnce(new Error('lost response')).mockResolvedValueOnce(receipt))
    const props = initial(request as NativeModelRequest), { result } = renderHook(() => useSessionCommand(props))
    await act(async () => result.current.runModel('chosen --provider configured'))
    expect(result.current.uncertain).toBe(true); expect(props.onChange).not.toHaveBeenCalled()
    await act(async () => result.current.retry())
    const writes = request.mock.calls.filter(call => call[0] === 'session.mutate')
    expect(writes[0][1]).toEqual(writes[1][1]); expect(props.onChange).toHaveBeenCalledExactlyOnceWith('')
    expect(result.current.uncertain).toBe(false)
  })
  it('dismisses a definite old failure when input changes but retains an uncertain receipt and retry identity', async () => {
    const failed = vi.fn().mockRejectedValue(new Error('catalog offline'))
    const failedProps = initial(failed as NativeModelRequest)
    const first = renderHook(options => useSessionCommand(options), { initialProps: failedProps })
    await act(async () => first.result.current.runModel('chosen'))
    expect(first.result.current.error).not.toBe('')
    first.rerender({ ...failedProps, draft: '/reasoning ultra' })
    expect(first.result.current.error).toBe(''); expect(first.result.current.uncertain).toBe(false)
    await act(async () => first.result.current.retry())
    expect(failed).toHaveBeenCalledTimes(1)
    first.unmount()

    const uncertain = rpc(vi.fn().mockRejectedValueOnce(new Error('lost response')).mockResolvedValueOnce(receipt))
    const props = initial(uncertain as NativeModelRequest)
    const second = renderHook(options => useSessionCommand(options), { initialProps: props })
    await act(async () => second.result.current.runModel('chosen --provider configured'))
    second.rerender({ ...props, draft: '/reasoning ultra' })
    expect(second.result.current.uncertain).toBe(true); expect(second.result.current.error).not.toBe('')
    await act(async () => second.result.current.retry())
    const writes = uncertain.mock.calls.filter(call => call[0] === 'session.mutate')
    expect(writes[0][1]).toEqual(writes[1][1]); expect(props.onChange).not.toHaveBeenCalled()
  })
  it('does not clear an edited-and-restored command on late success', async () => {
    const pending = deferred<unknown>(), request = rpc(() => pending.promise)
    const props = initial(request as NativeModelRequest), { result, rerender } = renderHook(options => useSessionCommand(options), { initialProps: props })
    let execution!: Promise<void>
    await act(async () => { execution = result.current.runModel('chosen --provider configured') })
    rerender({ ...props, draft: '新的文字' }); rerender(props)
    await act(async () => { pending.resolve(receipt); await execution })
    expect(props.onChange).not.toHaveBeenCalled()
  })
  it('cancels an old-profile catalog before it can mutate the new profile with the same session ID', async () => {
    const pending = deferred<unknown>(), request = vi.fn(() => pending.promise)
    const props = initial(request as NativeModelRequest), { result, rerender } = renderHook(options => useSessionCommand(options), { initialProps: props })
    let execution!: Promise<void>
    await act(async () => { execution = result.current.runModel('chosen --provider configured') })
    rerender({ ...props, profile: 'developer' })
    await act(async () => { pending.resolve(catalog); await execution })
    expect(request).toHaveBeenCalledTimes(1); expect(props.onChange).not.toHaveBeenCalled()
    expect(result.current.notice).toBe(''); expect(result.current.draftModel).toBeUndefined()
  })
  it('ignores an old-owner mutation receipt and resets old notices when identity changes', async () => {
    const pending = deferred<unknown>(), request = rpc(() => pending.promise)
    const props = initial(request as NativeModelRequest), { result, rerender } = renderHook(options => useSessionCommand(options), { initialProps: props })
    let execution!: Promise<void>
    await act(async () => { execution = result.current.runModel('chosen --provider configured') })
    rerender({ ...props, profile: 'developer', draft: '/reasoning ultra' })
    await act(async () => { pending.resolve(receipt); await execution })
    expect(props.onChange).not.toHaveBeenCalled(); expect(result.current.notice).toBe('')
  })
  it('stages ultra for a new draft without creating or changing any session', async () => {
    const request = rpc(), props = initial(request as NativeModelRequest, { sessionId: undefined, existingSession: false, draft: '/reasoning ultra' })
    const { result } = renderHook(() => useSessionCommand(props))
    await act(async () => result.current.runReasoning('ultra'))
    expect(result.current.draftReasoning).toBe('ultra'); expect(request).not.toHaveBeenCalled()
    expect(props.onChange).toHaveBeenCalledExactlyOnceWith('')
    expect(result.current.notice).toContain('按模型支持生效')
  })
  it('changes reasoning with canonical fences and reports deferred rather than immediate effect', async () => {
    const request = rpc(async () => ({ ...receipt, operation: 'reasoning', effort: 'ultra', status: 'deferred' }))
    const props = initial(request as NativeModelRequest, { draft: '/reasoning ultra' }), { result } = renderHook(() => useSessionCommand(props))
    await act(async () => result.current.runReasoning('ultra'))
    expect(request.mock.calls[1]).toEqual(['session.mutate', expect.objectContaining({ profile: 'designer', session_id: 'runtime', expected_revision: 7, expected_generation: 3, operation: 'reasoning', payload: { effort: 'ultra' } })])
    expect(result.current.notice).toContain('下一轮'); expect(props.onChange).toHaveBeenCalledWith('')
  })
  it('never treats an existing session missing its runtime as a new draft', async () => {
    const request = rpc(), props = initial(request as NativeModelRequest, { sessionId: undefined, draft: '/reasoning ultra' })
    const { result } = renderHook(() => useSessionCommand(props))
    await act(async () => result.current.runReasoning('ultra'))
    expect(result.current.error).toContain('会话尚未恢复')
    expect(result.current.draftReasoning).toBeUndefined(); expect(props.onChange).not.toHaveBeenCalled(); expect(request).not.toHaveBeenCalled()
  })
  it('deduplicates execute calls while awaiting the catalog and never writes unavailable models', async () => {
    const pending = deferred<unknown>(), request = vi.fn(() => pending.promise), props = initial(request as NativeModelRequest)
    const { result } = renderHook(() => useSessionCommand(props))
    let execution!: Promise<void>
    await act(async () => { execution = result.current.runModel('chosen'); void result.current.runModel('chosen') })
    expect(request).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve({ providers: [{ slug: 'configured', models: ['chosen'], authenticated: false }] }); await execution })
    expect(result.current.error).toContain('当前不可用'); expect(props.onChange).not.toHaveBeenCalled()
  })
})

describe('Desktop reasoning query and profile config', () => {
  it('reads live effort and display with no write and keeps display scoped to the same BOT', async () => {
    const request = vi.fn().mockResolvedValue({ value: 'medium', display: 'hide' })
    const props = initial(request as NativeModelRequest, { draft: '/reasoning' })
    const { result, rerender } = renderHook(options => useSessionCommand(options), { initialProps: props })
    await act(async () => result.current.runReasoning(''))
    expect(request).toHaveBeenCalledExactlyOnceWith('config.get', { profile: 'designer', session_id: 'runtime', key: 'reasoning' })
    expect(result.current.notice).toContain('medium')
    expect(result.current.showReasoning).toBe(false)
    expect(props.onChange).toHaveBeenCalledWith('')
    rerender({ ...props, profile: 'another' })
    expect(result.current.showReasoning).toBeUndefined()
  })
  it('persists only explicit global effort and clears an obsolete local override in a draft', async () => {
    const request = vi.fn().mockResolvedValue({ key: 'reasoning', value: 'high' })
    const props = initial(request as NativeModelRequest, { sessionId: undefined, existingSession: false })
    const { result } = renderHook(() => useSessionCommand(props))
    await act(async () => result.current.runReasoning('low'))
    expect(request).not.toHaveBeenCalled()
    await act(async () => result.current.runReasoning('--global high'))
    expect(request).toHaveBeenCalledExactlyOnceWith('config.set', { profile: 'designer', key: 'reasoning', scope: 'global', value: 'high' })
    expect(result.current.draftReasoning).toBeUndefined()
    expect(result.current.notice).toContain('默认')
  })
  it('checks receipts, preserves the command on rejection and prevents an old BOT reply changing visibility', async () => {
    const late = deferred<unknown>()
    const request = vi.fn().mockResolvedValueOnce({ key: 'reasoning', value: 'hide' })
      .mockResolvedValueOnce({ key: 'reasoning', value: 'high' }).mockReturnValueOnce(late.promise)
    const props = initial(request as NativeModelRequest, { draft: '/reasoning show' })
    const { result, rerender } = renderHook(options => useSessionCommand(options), { initialProps: props })
    await act(async () => result.current.runReasoning('show'))
    expect(result.current.error).toContain('/reasoning')
    expect(props.onChange).not.toHaveBeenCalled()
    await act(async () => result.current.runReasoning('high -g'))
    expect(request).toHaveBeenLastCalledWith('config.set', { profile: 'designer', key: 'reasoning', session_id: 'runtime', scope: 'global', value: 'high' })
    let write!: Promise<void>
    await act(async () => { write = result.current.runReasoning('hide') })
    rerender({ ...props, profile: 'mini' })
    await act(async () => { late.resolve({ key: 'reasoning', value: 'hide' }); await write })
    expect(result.current.showReasoning).toBeUndefined()
    expect(result.current.notice).toBe('')
  })
})

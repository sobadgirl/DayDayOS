import { describe, expect, it, vi } from 'vitest'
import { createModelSwitch, createReasoningSwitch, loadModelCatalog, parseReasoningCommand, resolveModelCommand, type NativeModelRequest } from '../src/features/chat-composer/model-service'

const selection = { model: 'chosen', provider: 'configured' }
const snapshot = { session_id: 'runtime', revision: 7, execution_generation: 3 }
const applied = { session_id: 'runtime', operation: 'model', model: 'chosen', revision: 8 }

describe('native model selection', () => {
  it('resolves exact native model/provider and rejects ambiguous, unavailable and partial search matches', () => {
    const option = { model: 'same', provider: 'one', providerName: 'One', current: false, unavailable: false }
    const catalog = { options: [option, { ...option, provider: 'two' }] }
    expect(resolveModelCommand('same --provider two', catalog)).toEqual({ model: 'same', provider: 'two' })
    expect(() => resolveModelCommand('same', catalog)).toThrow('多个服务商')
    expect(() => resolveModelCommand('sam --provider one', catalog)).toThrow('重新选择')
    expect(() => resolveModelCommand('same --global', catalog)).toThrow('其它参数')
    expect(() => resolveModelCommand('same', { options: [{ ...option, unavailable: true }] })).toThrow('当前不可用')
  })
  it('uses the owning profile/runtime catalog, deduplicates models and marks native unavailable options', async () => {
    const request = vi.fn().mockResolvedValue({ model: 'one', provider: 'configured', providers: [
      { slug: 'configured', name: '已配置', models: ['one', 'one', 'blocked'], unavailable_models: ['blocked'] },
      { slug: 'no-auth', name: '未登录', models: ['two'], authenticated: false }
    ] })
    const result = await loadModelCatalog(request as NativeModelRequest, 'designer', 'runtime')
    expect(request).toHaveBeenCalledWith('model.options', { profile: 'designer', session_id: 'runtime', explicit_only: true })
    expect(result.options).toHaveLength(3)
    expect(result.options.map(option => [option.model, option.current, option.unavailable])).toEqual([['one', true, false], ['blocked', false, true], ['two', false, true]])
  })
  it('uses a canonical generation/revision-fenced model mutation, never global config.set', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockResolvedValueOnce(applied)
    const outcome = await createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', selection).apply()
    expect(request.mock.calls[0]).toEqual(['session.resume', { profile: 'designer', session_id: 'runtime', source: 'desktop', omit_messages: true }])
    expect(request.mock.calls[1]).toEqual(['session.mutate', { profile: 'designer', session_id: 'runtime', request_id: expect.any(String), expected_revision: 7, expected_generation: 3, operation: 'model', payload: selection }])
    expect(outcome).toEqual({ type: 'applied', selection, result: { deferred: false } })
  })
  it('matches native custom-provider aliases for the current indicator without rewriting the selected wire slug', async () => {
    const model = 'workbuddy/deepseek-v4.1-flash'
    const request = vi.fn().mockResolvedValueOnce({ model, provider: 'custom:magpie-local', providers: [
      { slug: 'magpie-local', name: 'Magpie', aliases: ['magpie-local', 'custom:magpie-local'], models: [model, 'other-model'] },
      { slug: 'other-endpoint', name: 'Other', models: [model] }
    ] }).mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ...applied, model, provider: 'custom:magpie-local' })
    const catalog = await loadModelCatalog(request as NativeModelRequest, 'designer', 'runtime')
    expect(catalog.current).toEqual({ model, provider: 'custom:magpie-local' })
    expect(catalog.options.map(option => option.current)).toEqual([true, false, false])
    expect(catalog.options[0].provider).toBe('magpie-local')
    await createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', catalog.options[0]).apply()
    expect(request.mock.calls[2][1].payload).toEqual({ model, provider: 'magpie-local' })
  })
  it('does not write without complete fences or to a different runtime identity', async () => {
    for (const value of [{ ...snapshot, revision: undefined }, { ...snapshot, execution_generation: undefined }, { ...snapshot, session_id: 'other' }]) {
      const request = vi.fn().mockResolvedValue(value)
      await expect(createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', selection).apply()).rejects.toThrow('版本信息')
      expect(request).toHaveBeenCalledTimes(1)
    }
  })
  it('asks before presenting the owner confirmation token and keeps a lost confirmed reply as the same request', async () => {
    let writes = 0
    const request = vi.fn().mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'session.resume') return snapshot
      writes++
      if (writes === 1) return { session_id: 'runtime', operation: 'model', status: 'confirmation_required', confirm: 'owner-token', confirm_message: 'Native cost warning' }
      if (writes === 2) throw new Error('connection closed')
      return { ...applied, status: 'deferred', model: (params.payload as typeof selection).model }
    })
    const attempt = createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', selection)
    expect(await attempt.apply()).toEqual({ type: 'confirmation', message: 'Native cost warning' })
    expect(request.mock.calls.filter(call => call[0] === 'session.mutate')).toHaveLength(1)
    await expect(attempt.apply(true)).rejects.toMatchObject({ uncertain: true })
    expect(await attempt.apply()).toEqual({ type: 'applied', selection, result: { deferred: true } })
    const mutations = request.mock.calls.filter(call => call[0] === 'session.mutate').map(call => call[1])
    expect(mutations[0].payload).toEqual(selection)
    expect(mutations[1].payload).toEqual({ ...selection, confirm: 'owner-token' })
    expect(mutations[1]).toEqual(mutations[2])
    expect(mutations[1].request_id).not.toEqual(mutations[0].request_id)
  })
  it('does not silently retry a fence refusal and reads fresh fences only after explicit retry', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce({ data: { reason: 'revision_conflict' } }).mockResolvedValueOnce({ ...snapshot, revision: 9, execution_generation: 4 }).mockResolvedValueOnce({ ...applied, revision: 10 })
    const attempt = createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', selection)
    await expect(attempt.apply()).rejects.toThrow('会话已发生变化')
    expect(request).toHaveBeenCalledTimes(2)
    await attempt.apply()
    expect(request.mock.calls[3][1]).toMatchObject({ expected_revision: 9, expected_generation: 4 })
    expect(request.mock.calls[3][1].request_id).not.toEqual(request.mock.calls[1][1].request_id)
  })
  it('does not start a mutation if navigation cancels the fence read', async () => {
    const controller = new AbortController()
    const request = vi.fn().mockImplementation(async () => { controller.abort(); return snapshot })
    await expect(createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', selection).apply(false, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).toHaveBeenCalledTimes(1)
  })
  it('refuses malformed confirmation or mismatched receipts instead of claiming success', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ session_id: 'runtime', operation: 'model', status: 'confirmation_required', confirm_message: 'ask' })
    await expect(createModelSwitch(request as NativeModelRequest, 'designer', 'runtime', selection).apply()).rejects.toThrow('有效的确认信息')
    const wrong = vi.fn().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ...applied, session_id: 'other' })
    await expect(createModelSwitch(wrong as NativeModelRequest, 'designer', 'runtime', selection).apply()).rejects.toMatchObject({ uncertain: true })
  })
})

describe('native reasoning selection', () => {
  it('accepts official ultra and disabled aliases but refuses display/global controls', () => {
    expect(parseReasoningCommand(' ULTRA ')).toBe('ultra')
    expect(parseReasoningCommand('false')).toBe('none'); expect(parseReasoningCommand('disabled')).toBe('none')
    for (const value of ['show', 'hide', 'full', 'high --global', 'reset', 'arbitrary']) expect(() => parseReasoningCommand(value)).toThrow('原生推理档位')
  })
  it('uses fenced native reasoning mutation and reports the requested effort without claiming a model wire level', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ...applied, operation: 'reasoning', effort: 'ultra' })
    expect(await createReasoningSwitch(request as NativeModelRequest, 'designer', 'runtime', 'ultra').apply()).toEqual({ type: 'applied', effort: 'ultra', result: { deferred: false } })
    expect(request.mock.calls[1]).toEqual(['session.mutate', expect.objectContaining({ profile: 'designer', session_id: 'runtime', operation: 'reasoning', expected_revision: 7, expected_generation: 3, payload: { effort: 'ultra' } })])
  })
  it('retains an uncertain reasoning request for exact retry and fences owner-mismatched replies', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce({ ...applied, operation: 'reasoning', effort: 'high' })
    const attempt = createReasoningSwitch(request as NativeModelRequest, 'designer', 'runtime', 'high')
    await expect(attempt.apply()).rejects.toMatchObject({ uncertain: true }); await attempt.apply()
    expect(request.mock.calls[1][1]).toEqual(request.mock.calls[2][1])
    const wrong = vi.fn().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ...applied, session_id: 'other', operation: 'reasoning' })
    await expect(createReasoningSwitch(wrong as NativeModelRequest, 'designer', 'runtime', 'high').apply()).rejects.toMatchObject({ uncertain: true })
  })
})

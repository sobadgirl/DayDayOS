import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '../src/domain/types'
import { createTitleRegeneration, hasTitleSource, titleContext, type TitleRequest, type TitleRegenerationInput } from '../src/features/session-title/service'

const message = (text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: text, role: 'user', text, createdAt: '', ...extra })
const input = (extra: Partial<TitleRegenerationInput> = {}): TitleRegenerationInput => ({ profile: 'designer', sessionId: 'runtime-root', storedId: 'stored-tip', title: '原标题', messages: [message('设计简单的会话页'), message('可以分为列表与聊天区。', { role: 'assistant' })], ...extra })
const row = { id: 'stored-tip', profile: 'designer', title: '原标题', runtime_revision: 12, runtime_generation: 4 }
const snapshot = { session_id: 'stored-tip', exists: true, runtime_revision: 12, runtime_generation: 4 }
const receipt = { session_id: 'stored-tip', operation: 'sidebar', title: '会话页设计', revision: 13, execution_generation: 4 }
const http = (detail = row, fence = snapshot) => vi.fn(async (url: string | URL | Request) => ({ ok: true, status: 200, json: async () => String(url).includes('/mutation-snapshot?') ? fence : detail } as Response))
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }

describe('native session title regeneration', () => {
  it('borrows the runtime model but renames the exact stored row with its original native fences', async () => {
    const fetcher = http(), request = vi.fn().mockResolvedValueOnce({ text: ' 会话页设计 ' }).mockResolvedValueOnce(receipt)
    expect(await createTitleRegeneration(request as TitleRequest, input(), { fetcher: fetcher as typeof fetch }).run()).toEqual({ title: '会话页设计', storedId: 'stored-tip' })
    expect(request.mock.calls).toEqual([
      ['llm.oneshot', { profile: 'designer', session_id: 'runtime-root', task: 'title_generation', temperature: 0.2, max_tokens: 128, instructions: expect.any(String), input: '用户：设计简单的会话页\n\n助手：可以分为列表与聊天区。' }],
      ['session.mutate', { profile: 'designer', session_id: 'stored-tip', request_id: expect.any(String), expected_revision: 12, expected_generation: 4, operation: 'sidebar', payload: { title: '会话页设计' } }]
    ])
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      '/api/sessions/stored-tip?profile=designer', '/api/sessions/stored-tip/mutation-snapshot?profile=designer',
      '/api/sessions/stored-tip?profile=designer', '/api/sessions/stored-tip/mutation-snapshot?profile=designer'
    ])
    expect(fetcher.mock.calls.every(call => (call[1] as RequestInit).credentials === 'include')).toBe(true)
    expect(request.mock.calls.some(([method]) => method === 'prompt.submit' || method === 'config.set' || method === 'session.resume')).toBe(false)
  })
  it('keeps generated text and exact rename identity on unknown transport retry, then returns a cached receipt', async () => {
    const fetcher = http(), request = vi.fn().mockResolvedValueOnce({ text: '建议标题' }).mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce({ ...receipt, title: '已保存标题' })
    const attempt = createTitleRegeneration(request as TitleRequest, input(), { fetcher: fetcher as typeof fetch })
    await expect(attempt.run()).rejects.toMatchObject({ uncertain: true })
    const reads = fetcher.mock.calls.length
    expect(await attempt.run()).toEqual({ title: '已保存标题', storedId: 'stored-tip' })
    expect(fetcher).toHaveBeenCalledTimes(reads)
    expect(request.mock.calls[1]).toEqual(request.mock.calls[2])
    expect(request.mock.calls.filter(([method]) => method === 'llm.oneshot')).toHaveLength(1)
    expect(await attempt.run()).toEqual({ title: '已保存标题', storedId: 'stored-tip' })
    expect(request).toHaveBeenCalledTimes(3)
  })
  it('uses the Desktop sidebar title write for a stored-history mount that refuses the live rename verb', async () => {
    const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
      if (method === 'llm.oneshot') return { text: '会话页设计' }
      if (params.operation !== 'sidebar') throw { data: { reason: 'session_read_only' } }
      return receipt
    })
    expect(await createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch }).run()).toEqual({ title: '会话页设计', storedId: 'stored-tip' })
    expect(request.mock.calls[1][1]).toMatchObject({ session_id: 'stored-tip', operation: 'sidebar', payload: { title: '会话页设计' } })
  })
  it('does not misclassify a definite read-only refusal as an unknown saved title', async () => {
    const request = vi.fn().mockResolvedValueOnce({ text: '建议标题' }).mockRejectedValueOnce({ data: { reason: 'session_read_only' } })
    await expect(createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch }).run()).rejects.toMatchObject({ uncertain: false })
  })
  it('refuses an already changed title before spending a title generation', async () => {
    const request = vi.fn(), fetcher = http({ ...row, title: '用户已改名' })
    await expect(createTitleRegeneration(request as TitleRequest, input(), { fetcher: fetcher as typeof fetch }).run()).rejects.toMatchObject({ conflict: true, uncertain: false })
    expect(request).not.toHaveBeenCalled()
  })
  it('detects a manual rename during generation and never refreshes the fence to overwrite it', async () => {
    let generated = false
    const fetcher = vi.fn(async (url: string | URL | Request) => ({ ok: true, status: 200, json: async () => String(url).includes('/mutation-snapshot?') ? { ...snapshot, runtime_revision: generated ? 13 : 12 } : { ...row, title: generated ? '人工命名' : row.title, runtime_revision: generated ? 13 : 12 } } as Response))
    const request = vi.fn(async () => { generated = true; return { text: '新建议' } })
    const attempt = createTitleRegeneration(request as TitleRequest, input(), { fetcher: fetcher as typeof fetch })
    await expect(attempt.run()).rejects.toMatchObject({ conflict: true })
    await expect(attempt.run()).rejects.toMatchObject({ conflict: true })
    expect(request.mock.calls).toHaveLength(1)
    expect(request.mock.calls[0][0]).toBe('llm.oneshot')
  })
  it('uses native CAS rejection for a rename that races the final read and stops old-intent retries', async () => {
    const request = vi.fn().mockResolvedValueOnce({ text: '新建议' }).mockRejectedValueOnce({ data: { reason: 'revision_conflict' } })
    const attempt = createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch })
    await expect(attempt.run()).rejects.toMatchObject({ conflict: true, uncertain: false })
    await expect(attempt.run()).rejects.toMatchObject({ conflict: true })
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1][1].expected_revision).toBe(12)
  })
  it.each([
    [{ ...row, id: 'another' }, snapshot],
    [{ ...row, profile: 'other-profile' }, snapshot],
    [row, { ...snapshot, session_id: 'runtime-root' }],
    [row, { ...snapshot, exists: false }]
  ])('refuses wrong or absent stored owner identity: %j', async (detail, fence) => {
    const request = vi.fn()
    await expect(createTitleRegeneration(request as TitleRequest, input(), { fetcher: http(detail, fence) as typeof fetch }).run()).rejects.toThrow('未修改标题')
    expect(request).not.toHaveBeenCalled()
  })
  it('requires detail and mutation snapshot to describe the same stored version', async () => {
    const request = vi.fn()
    await expect(createTitleRegeneration(request as TitleRequest, input(), { fetcher: http(row, { ...snapshot, runtime_revision: 99 }) as typeof fetch }).run()).rejects.toMatchObject({ conflict: true })
    expect(request).not.toHaveBeenCalled()
  })
  it('preserves native null generation semantics and the unnamed title display placeholder', async () => {
    const fetcher = http({ ...row, title: '', runtime_generation: null } as unknown as typeof row, { ...snapshot, runtime_generation: null } as unknown as typeof snapshot)
    const request = vi.fn().mockResolvedValueOnce({ text: '新标题' }).mockResolvedValueOnce({ ...receipt, title: '新标题' })
    await createTitleRegeneration(request as TitleRequest, input({ title: '未命名会话' }), { fetcher: fetcher as typeof fetch }).run()
    expect(request.mock.calls[1][1]).not.toHaveProperty('expected_generation')
  })
  it.each(['', '第一行\n第二行', '```\n标题\n```', '很'.repeat(101), '{"title":"标题"}', null])('rejects invalid generated output without trimming it into a different title: %j', async text => {
    const request = vi.fn().mockResolvedValue({ text })
    await expect(createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch }).run()).rejects.toThrow('标题')
    expect(request).toHaveBeenCalledTimes(1)
  })
  it('cancels after an in-flight model result without starting a rename or accepting a late reply', async () => {
    const pending = deferred<unknown>(), request = vi.fn(() => pending.promise), controller = new AbortController()
    const run = createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch }).run(controller.signal)
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    controller.abort(); pending.resolve({ text: '迟到标题' })
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).toHaveBeenCalledTimes(1)
  })
  it('does not do any reads after cancellation and deduplicates concurrent clicks', async () => {
    const pending = deferred<unknown>(), request = vi.fn(() => pending.promise), fetcher = http()
    const attempt = createTitleRegeneration(request as TitleRequest, input(), { fetcher: fetcher as typeof fetch })
    const cancelled = new AbortController(); cancelled.abort()
    await expect(attempt.run(cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(fetcher).not.toHaveBeenCalled()
    const controller = new AbortController(), first = attempt.run(controller.signal)
    await expect(attempt.run()).rejects.toThrow('正在生成')
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    controller.abort(); pending.resolve({ text: '迟到标题' }); await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('treats mismatched rename receipts as unknown and retries the exact frame', async () => {
    const request = vi.fn().mockResolvedValueOnce({ text: '会话页设计' }).mockResolvedValueOnce({ ...receipt, session_id: 'runtime-root' }).mockResolvedValueOnce(receipt)
    const attempt = createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch })
    await expect(attempt.run()).rejects.toMatchObject({ uncertain: true })
    expect(await attempt.run()).toEqual({ title: '会话页设计', storedId: 'stored-tip' })
    expect(request.mock.calls[1]).toEqual(request.mock.calls[2])
  })
  it('keeps an unclassified native post-commit error uncertain and replays the same receipt', async () => {
    const request = vi.fn().mockResolvedValueOnce({ text: '会话页设计' }).mockRejectedValueOnce({ data: { reason: 'storage_unavailable' } }).mockResolvedValueOnce(receipt)
    const attempt = createTitleRegeneration(request as TitleRequest, input(), { fetcher: http() as typeof fetch })
    await expect(attempt.run()).rejects.toMatchObject({ uncertain: true })
    expect(await attempt.run()).toEqual({ title: '会话页设计', storedId: 'stored-tip' })
    expect(request.mock.calls[1]).toEqual(request.mock.calls[2])
  })
  it('does not reveal native failure bodies or write after an HTTP access failure', async () => {
    const fetcher = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ detail: 'credential=secret' }) } as Response)), request = vi.fn()
    await expect(createTitleRegeneration(request as TitleRequest, input(), { fetcher: fetcher as typeof fetch }).run()).rejects.toThrow('登录已失效或没有权限')
    expect(request).not.toHaveBeenCalled()
  })
})

describe('bounded public title source', () => {
  it('only sends loaded public user/assistant text, never tool or reasoning carriers', () => {
    const messages = [message('system secret', { role: 'system' }), message('visible', { reasoning: 'reasoning secret', commentary: ['commentary secret'], toolCalls: [{ id: 'tool', name: 'terminal', args: 'tool secret', result: 'result secret', status: 'complete' }] }), message('tool result text', { role: 'assistant', toolResultOnly: true }), message('partial answer', { role: 'assistant', streaming: true }), message('answer', { role: 'assistant' })]
    expect(titleContext(messages)).toBe('用户：visible\n\n助手：answer')
    expect(hasTitleSource(messages)).toBe(true)
    expect(hasTitleSource([messages[0], messages[2], messages[3]])).toBe(false)
  })
  it('bounds input to the latest 50 rows and at most 12000 characters', () => {
    const source = [message('very-old-marker'), ...Array.from({ length: 50 }, (_, index) => message(`${index}:` + '长'.repeat(3000)))]
    const text = titleContext(source)
    expect(text.length).toBeLessThanOrEqual(12_000)
    expect(text).not.toContain('very-old-marker'); expect(text).toContain('49:')
    expect(text).not.toContain('长'.repeat(2001))
  })
  it('captures the clicked message context and rejects empty source without native calls', async () => {
    const fetcher = http(), request = vi.fn().mockResolvedValueOnce({ text: '标题' }).mockResolvedValueOnce({ ...receipt, title: '标题' })
    const options = input(), attempt = createTitleRegeneration(request as TitleRequest, options, { fetcher: fetcher as typeof fetch })
    options.messages[0].text = 'new data arriving after click'
    await attempt.run()
    expect(request.mock.calls[0][1].input).not.toContain('new data')
    const emptyRequest = vi.fn(), emptyFetcher = http()
    await expect(createTitleRegeneration(emptyRequest as TitleRequest, input({ messages: [] }), { fetcher: emptyFetcher as typeof fetch }).run()).rejects.toThrow('已加载的对话正文')
    expect(emptyRequest).not.toHaveBeenCalled(); expect(emptyFetcher).not.toHaveBeenCalled()
  })
})

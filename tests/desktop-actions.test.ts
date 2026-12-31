// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isDesktopSessionAction, runDesktopSessionAction } from '../src/features/chat-composer/desktop-actions'
import type { ComposerRequest } from '../src/features/chat-composer/types'

const owner = { profile: 'designer', session_id: 'runtime' }
const context = { profile: owner.profile, sessionId: owner.session_id }
const snapshot = {
  session_id: 'runtime', revision: 8, execution_generation: 6, running: false,
  messages: [
    { row_id: 1, role: 'user', content: 'first' },
    { row_id: 2, role: 'assistant', content: 'answer' },
    { row_id: 3, role: 'user', content: 'last' },
    { row_id: 4, role: 'assistant', content: 'reply' }
  ]
}
const receipt = { operation: 'rewind', session_id: 'runtime', revision: 9, rewound_count: 2, target_message: { id: 3, content: 'last' } }
const run = (request: ComposerRequest, name: string, arg = '') => runDesktopSessionAction(request, context, name, arg)

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Desktop read actions', () => {
  it('reads projected history in the active runtime, preserving display-only substitutions', async () => {
    const request = vi.fn().mockResolvedValue({ ...snapshot, messages: [
      { role: 'user', display_content: '/review work', content: 'hidden prompt' },
      { role: 'assistant', content: 'draft', display_kind: 'hidden' },
      { role: 'system', content: 'system prompt' },
      { role: 'tool', content: 'tool output' },
      { role: 'assistant', content: 'visible', reasoning: 'private reasoning' }
    ] })
    const result = await run(request, '/history')
    expect(request).toHaveBeenCalledExactlyOnceWith('session.resume', { ...owner, source: 'desktop' })
    expect(result).toMatchObject({ kind: 'output', text: expect.stringContaining('/review work') })
    expect(JSON.stringify(result)).toContain('visible')
    expect(JSON.stringify(result)).not.toMatch(/hidden prompt|system prompt|draft|private reasoning|tool output/)
  })
  it('limits config output to client sections and removes nested credentials, including arrays', async () => {
    const request = vi.fn().mockResolvedValue({ config: {
      providers: [{ name: 'secret-value' }], unknown: 'secret-value',
      display: { theme: 'dark', custom: [{ token: 'secret-value', url: 'https://name:secret-value@localhost/content' }] },
      approvals: { api_key: 'secret-value', 'custom-access-token': 'secret-value', authorization: 'secret-value', mode: 'ask' },
      voice: { record_key: 'space', model: 'secret-value' }
    } })
    const result = await run(request, '/config')
    expect(request).toHaveBeenCalledExactlyOnceWith('config.get', { ...owner, key: 'full' })
    expect(result).toMatchObject({ kind: 'output', text: expect.stringContaining('https://localhost/content') })
    expect(JSON.stringify(result)).toContain('space')
    expect(JSON.stringify(result)).not.toContain('secret-value')
  })
  it('fails closed on malformed read receipts rather than claiming an empty list or a successful download', async () => {
    const request = vi.fn().mockResolvedValue({})
    for (const command of ['/agents', '/history', '/save', '/config', '/rollback']) {
      await expect(run(request, command)).rejects.toThrow()
    }
    await expect(run(request, '/rollback', 'diff 1')).rejects.toThrow()
    request.mockResolvedValueOnce({ ...snapshot, session_id: 'unrelated' })
    await expect(run(request, '/history')).rejects.toThrow()
  })
  it('lists subagents and only active processes, keeping the same owner for both reads', async () => {
    const request = vi.fn().mockResolvedValueOnce({ subagents: [{ goal: '整理计划', status: 'running' }] })
      .mockResolvedValueOnce({ processes: [{ command: 'build', status: 'running' }, { command: 'done', status: 'exited' }] })
    const result = await run(request, '/tasks')
    expect(request.mock.calls).toEqual([['subagent.list', owner], ['process.list', owner]])
    expect(JSON.stringify(result)).toMatch(/整理计划.*build/)
    expect(JSON.stringify(result)).not.toContain('done')
  })
  it('inspects checkpoints without treating an invalid argument as a restore', async () => {
    const request = vi.fn().mockResolvedValueOnce({ enabled: true, checkpoints: [{ hash: 'abcdef123', message: 'before edit' }] })
      .mockResolvedValueOnce({ stat: '1 file', diff: '+foo' })
    expect(await run(request, '/rollback')).toMatchObject({ text: expect.stringContaining('abcdef12') })
    expect(await run(request, '/rollback', 'diff 1')).toMatchObject({ text: '1 file\n+foo' })
    await expect(run(request, '/rollback', 'diff 0')).rejects.toThrow(/rollback/)
    await expect(run(request, '/rollback', 'diff --all')).rejects.toThrow(/rollback/)
    expect(request.mock.calls).toEqual([['rollback.list', owner], ['rollback.diff', { ...owner, hash: '1' }]])
  })
  it('pins the checkpoint hash, exposes the full restore risk and does not restore on cancel', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const list = { enabled: true, checkpoints: [{ hash: 'abcd9876' }] }
    const request = vi.fn().mockResolvedValueOnce(list).mockResolvedValueOnce(list)
      .mockResolvedValueOnce({ success: true, restored_to: 'abcd9876', history_removed: 2, skipped_user_edits: ['keep.js'] })
    await expect(run(request, '/rollback', '1 --all')).resolves.toMatchObject({ kind: 'output', text: expect.stringContaining('取消') })
    expect(confirm.mock.calls[0][0]).toMatch(/abcd9876[\s\S]*手动修改/)
    expect(request.mock.calls).toEqual([['rollback.list', owner]])
    expect(await run(request, '/rollback', 'abcd')).toMatchObject({ refreshHistory: true, text: expect.stringContaining('keep.js') })
    expect(request.mock.calls.at(-1)).toEqual(['rollback.restore', { ...owner, hash: 'abcd9876' }])
  })
  it('binds a file restore to the confirmed hash, and never replays an unknown outcome', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const request = vi.fn().mockResolvedValueOnce({ enabled: true, checkpoints: [{ hash: 'abcde001' }] }).mockRejectedValueOnce(new Error('timeout'))
    await expect(run(request, '/rollback', '1 目录/有 空格.txt')).rejects.toThrow(/未确认/)
    expect(request.mock.calls).toEqual([['rollback.list', owner], ['rollback.restore', { ...owner, hash: 'abcde001', file_path: '目录/有 空格.txt' }]])
  })
  it('downloads the requested rendered transcript locally and never falls back to a host write', async () => {
    const request = vi.fn().mockResolvedValueOnce({ content: '# 会话', format: 'md', filename: 'default.md' }).mockRejectedValueOnce(new Error('unsupported'))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('my.md')
      expect(this.href).toBe('blob:test')
    })
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() })
    await run(request, '/save', 'markdown my.md --redact')
    expect(request).toHaveBeenCalledWith('session.export', { ...owner, format: 'md', redact: true })
    await expect(run(request, '/save', 'json redact')).rejects.toThrow('unsupported')
    expect(click).toHaveBeenCalledTimes(1)
    expect(request.mock.calls.map(([method]) => method)).toEqual(['session.export', 'session.export'])
  })
  it('does not run with the ambient profile or a fresh draft', async () => {
    const request = vi.fn()
    await expect(runDesktopSessionAction(request, { profile: 'designer' }, '/agents', '')).rejects.toThrow()
    expect(isDesktopSessionAction('/title')).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })
})

describe('Desktop history mutations', () => {
  it('uses one owner-fenced compression and preserves native preview semantics', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({ session_id: 'runtime', operation: 'compress', status: 'preview', lines: ['preview'] })
    expect(await run(request, '/compact', '--preview here 2 notes')).toEqual({ kind: 'output', text: 'preview', refreshHistory: false })
    expect(request.mock.calls[1]).toEqual(['session.mutate', { ...owner, request_id: expect.any(String),
      expected_revision: 8, expected_generation: 6, operation: 'compress', payload: { focus: '--preview here 2 notes' } }])
  })
  it('refreshes after confirmed compression and never retries a mismatched result', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({ session_id: 'runtime', revision: 9, operation: 'compress', summary: { headline: 'done' } })
      .mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ session_id: 'other', revision: 9, operation: 'compress' })
    expect(await run(request, '/compress')).toEqual({ kind: 'output', text: 'done', refreshHistory: true })
    await expect(run(request, '/compress')).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(4)
  })
  it('rewinds to the Nth persisted user row and puts the actual receipt in the composer', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({ ...receipt, rewound_count: 4, target_message: { id: 1, content: 'first' } })
    expect(await run(request, '/undo', '2')).toMatchObject({ kind: 'prefill', message: 'first', refreshHistory: true })
    expect(request.mock.calls[1]).toEqual(['session.mutate', { ...owner, request_id: expect.any(String),
      expected_revision: 8, expected_generation: 6, operation: 'rewind', payload: { target_message_id: 1 } }])
  })
  it('skips archived turns and compaction carriers when selecting the latest human turn', async () => {
    const request = vi.fn().mockResolvedValueOnce({ ...snapshot, messages: [
      ...snapshot.messages,
      { row_id: 5, role: 'user', archived: true, content: 'archived' },
      { row_id: 6, role: 'user', content: 'prefix [CONTEXT SUMMARY]: old discussion' },
      { row_id: 7, role: 'user', display_kind: 'auto_continue', content: 'continue' }
    ] }).mockResolvedValueOnce(receipt)
    await expect(run(request, '/retry')).resolves.toMatchObject({ kind: 'send', prepared: { text: 'last' } })
    expect(request.mock.calls[1][1].payload).toEqual({ target_message_id: 3 })
  })
  it('reuses an uncertain rewind frame on explicit retry; only returns the owner-approved ask for submission', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ ...receipt, target_message: { id: 3, content: [{ type: 'input_text', text: 'restored ask' }] } })
    await expect(run(request, '/retry')).rejects.toThrow(/未确认/)
    expect(await run(request, '/retry')).toMatchObject({ kind: 'send', prepared: { text: 'restored ask', displayText: 'restored ask' }, refreshHistory: true })
    expect(request.mock.calls[1]).toEqual(request.mock.calls[2])
    expect(request.mock.calls.map(([method]) => method)).toEqual(['session.resume', 'session.mutate', 'session.mutate'])
  })
  it('reconnects response guards to the same fenced intent without deriving a new target', async () => {
    const first = vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('timeout'))
    const guarded = vi.fn().mockResolvedValueOnce(receipt)
    await expect(runDesktopSessionAction(first, context, '/undo', '', first)).rejects.toThrow()
    expect(await runDesktopSessionAction(guarded, context, '/undo', '', first)).toMatchObject({ kind: 'prefill' })
    expect(guarded.mock.calls).toEqual([first.mock.calls[1]])
  })
  it('never changes the action of a retained rewind or resends an unrelated receipt', async () => {
    const request = vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('disconnected'))
      .mockResolvedValueOnce({ ...receipt, target_message: { id: 1, content: 'never send' } })
    await expect(run(request, '/undo')).rejects.toThrow()
    await expect(run(request, '/retry')).rejects.toThrow(/undo/)
    await expect(run(request, '/undo', '2')).rejects.toThrow(/undo/)
    expect(request).toHaveBeenCalledTimes(2)
    expect(await run(request, '/undo')).toMatchObject({ kind: 'output', refreshHistory: true })
  })
  it('admits only one rewind while the snapshot is in flight and discards a definitive refusal', async () => {
    let release!: (value: typeof snapshot) => void
    const request = vi.fn().mockReturnValueOnce(new Promise(resolve => { release = resolve }))
      .mockRejectedValueOnce(Object.assign(new Error('stale'), { data: { reason: 'stale_generation' } }))
      .mockResolvedValueOnce(snapshot).mockResolvedValueOnce(receipt)
    const first = run(request, '/undo')
    await expect(run(request, '/undo')).rejects.toThrow(/稍候/)
    release(snapshot)
    await expect(first).rejects.toThrow('stale')
    expect(await run(request, '/retry')).toMatchObject({ kind: 'send' })
    expect(request.mock.calls[1][1].request_id).not.toBe(request.mock.calls[3][1].request_id)
  })
  it('keeps a multimodal turn intact and refuses a turn with a lost identity or active owner', async () => {
    const request = vi.fn()
    for (const message of [{ row_id: 7, content: [{ type: 'image_url' }] }, { content: 'no id' }, { row_id: 7, content: [{ type: 'text', text: 'ok', annotation: 'tag' }] }]) {
      request.mockResolvedValueOnce({ ...snapshot, messages: [...snapshot.messages, { role: 'user', ...message }] })
      await expect(run(request, '/retry')).rejects.toThrow()
    }
    request.mockResolvedValueOnce({ ...snapshot, running: true })
    await expect(run(request, '/undo')).rejects.toThrow()
    await expect(run(request, '/undo', '0')).rejects.toThrow()
    await expect(run(request, '/undo', '1x')).rejects.toThrow()
    expect(request.mock.calls.every(([method]) => method === 'session.resume')).toBe(true)
  })
})

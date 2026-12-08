// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readRunMessages, readScriptRunOutput, runMessageText } from '../src/features/bot-automation/run-records'
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
afterEach(() => vi.unstubAllGlobals())

describe('native read-only cron records', () => {
  it('reads chronological pages with compacted history and explicit owner, never resumes or writes', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ profile: 'owner & design', messages: [{ id: 1, role: 'user', content: 'first' }, { id: 2, role: 'assistant', content: 'second' }], pagination: { limit: 2, offset: 0, order: 'oldest' } })).mockResolvedValueOnce(response({ profile: 'owner & design', messages: [{ id: 3, role: 'tool', content: 'last' }], pagination: { limit: 2, offset: 2, order: 'oldest' } }))
    vi.stubGlobal('fetch', fetch)
    const first = await readRunMessages('owner & design', 'local/run')
    expect(first.nextOffset).toBe(2)
    const second = await readRunMessages('owner & design', 'local/run', first.nextOffset)
    expect(second.messages[0].content).toBe('last'); expect(second.nextOffset).toBeUndefined()
    for (const [path, init] of fetch.mock.calls) {
      const url = new URL(path, window.location.origin)
      expect(url.pathname).toBe('/api/sessions/local%2Frun/messages')
      expect(url.searchParams.get('profile')).toBe('owner & design')
      expect(url.searchParams.get('include_compacted')).toBe('true'); expect(url.searchParams.get('order')).toBe('oldest')
      expect(url.searchParams.get('limit')).toBe('100'); expect(init.method).toBe('GET'); expect(init.credentials).toBe('include')
    }
  })
  it('supports a complete legacy response without treating a preview as a page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ messages: [{ role: 'assistant', content: 'all' }] })))
    expect((await readRunMessages('owner', 'run')).nextOffset).toBeUndefined()
  })
  it.each([
    { profile: 'other', messages: [], pagination: { offset: 0, limit: 100, order: 'oldest' } },
    { profile: 'owner', messages: [], pagination: { offset: 0, limit: 100, order: 'latest' } },
    { profile: 'owner', messages: [], pagination: { offset: 100, limit: 100, order: 'oldest' } }
  ])('rejects wrong-owner or misrouted pages instead of displaying mixed history', async payload => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(payload)))
    await expect(readRunMessages('owner', 'run')).rejects.toThrow()
  })
  it('reads script output using the verified native job home and exposes a full native download when truncated', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ id: 'job', profile: 'design & ops', hermes_home: '/native/design home' })).mockResolvedValueOnce(response({ text: 'long output', path: '/native/design home/cron/output/job/2026-11-16_22-03-04.md', truncated: true }))
    vi.stubGlobal('fetch', fetch)
    const output = await readScriptRunOutput('design & ops', 'job', { id: 'cron_output:job:2026-11-16_22-03-04' })
    expect(output.text).toBe('long output'); expect(output.truncated).toBe(true)
    const read = new URL(fetch.mock.calls[1][0], window.location.origin)
    expect(read.pathname).toBe('/api/fs/read-text'); expect(read.searchParams.get('path')).toBe(output.path); expect(read.searchParams.get('profile')).toBe('design & ops')
    const download = new URL(output.downloadUrl!, window.location.origin)
    expect(download.pathname).toBe('/api/fs/download'); expect(download.searchParams.get('profile')).toBe('design & ops'); expect(download.searchParams.get('path')).toBe(output.path)
    expect(fetch.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
  })
  it('does not guess an output filename for ledger-only entries or fetch a synthetic session', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    for (const suffix of ['latest', 'exec:4']) {
      const result = await readScriptRunOutput('owner', 'job', { id: `cron_output:job:${suffix}`, preview: 'error summary' })
      expect(result.notice).toContain('没有可读取的完整输出文件'); expect(result.text).toBe('error summary')
    }
    await expect(readRunMessages('owner', 'cron_output:job:latest')).rejects.toThrow('没有运行对话')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('fails closed for a different job or owner and never substitutes default home', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ id: 'job', profile: 'default', hermes_home: '/default' })); vi.stubGlobal('fetch', fetch)
    await expect(readScriptRunOutput('designer', 'job', { id: 'cron_output:other:2026-11-16_22-03-04' })).rejects.toThrow('不属于')
    expect(fetch).not.toHaveBeenCalled()
    await expect(readScriptRunOutput('designer', 'job', { id: 'cron_output:job:2026-11-16_22-03-04' })).rejects.toThrow('无法确认')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('uses public display content and native text blocks without recovering hidden scaffolding', () => {
    expect(runMessageText({ role: 'assistant', display_content: '', content: 'internal' })).toBe('')
    expect(runMessageText({ role: 'assistant', display_kind: 'hidden', content: 'private' })).toBe('')
    expect(runMessageText({ role: 'assistant', codex_message_items: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '完整正文' }] }] })).toBe('完整正文')
    expect(runMessageText({ role: 'tool', content: [{ text: '结果1' }, { text: '结果2' }] })).toBe('结果1\n结果2')
  })
  it('parses native sidecar JSON but never recovers analysis or unprojected commentary as public text', () => {
    const item = (phase: unknown, text: string) => ({ type: 'message', role: 'assistant', phase, content: [{ type: 'output_text', text }] })
    const sidecar = [
      item('analysis', 'PRIVATE_ANALYSIS'), item('commentary', 'WITHHELD_COMMENTARY'), item(42, 'INVALID_PHASE'),
      { ...item('final', 'WRONG_ROLE'), role: 'user' }, { ...item('final', 'WRONG_TYPE'), type: 'reasoning' },
      item('final', '公开结果'), item(' FINAL_ANSWER ', '最终答复'), item(null, '无phase正文'),
      { type: 'message', role: 'assistant', phase: 'final', content: [{ type: 'input_text', text: 'WRONG_PART' }] }
    ]
    for (const raw of [sidecar, JSON.stringify(sidecar)]) {
      expect(runMessageText({ role: 'assistant', content: '', display_commentary: [], codex_message_items: raw })).toBe('公开结果\n最终答复\n无phase正文')
      expect(runMessageText({ role: 'assistant', display_content: '', codex_message_items: raw })).toBe('')
      expect(runMessageText({ role: 'user', content: '', codex_message_items: raw })).toBe('')
    }
    expect(runMessageText({ role: 'assistant', codex_message_items: '{invalid' })).toBe('')
    expect(runMessageText({ role: 'assistant', display_commentary: [], codex_message_items: JSON.stringify([item('commentary', 'WITHHELD_COMMENTARY')]) })).toBe('')
  })
})

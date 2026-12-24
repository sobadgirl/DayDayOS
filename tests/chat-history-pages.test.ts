import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'
afterEach(() => vi.unstubAllGlobals())
describe('native latest-first transcript pages', () => {
  it('attaches without full history and requests only 50 latest raw rows in native chronological order', async () => {
    const request = vi.fn(async () => ({ session_id: 'runtime', stored_session_id: 'canonical', running: false }))
    const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    const fetcher = vi.fn(async (value: string) => {
      const url = new URL(value, 'http://localhost')
      expect(url.pathname).toBe('/api/sessions/canonical/messages')
      expect(Object.fromEntries(url.searchParams)).toMatchObject({ profile: 'dev', order: 'latest', limit: '50', offset: '0', include_compacted: 'true' })
      return Response.json({ profile: 'dev', messages: Array.from({ length: 50 }, (_, i) => ({ id: 501 + i, role: 'assistant', content: String(i), ...(i === 0 ? { display_kind: 'hidden' } : {}) })), pagination: { limit: 50, offset: 0, order: 'latest', returned: 50 } })
    })
    vi.stubGlobal('fetch', fetcher)
    const result = await api.resumeSession('dev', 'selected')
    expect(request).toHaveBeenCalledExactlyOnceWith('session.resume', { profile: 'dev', session_id: 'selected', source: 'desktop', omit_messages: true })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(result.messages.map(item => item.rowId)).toEqual(Array.from({ length: 49 }, (_, i) => 502 + i))
    expect(result.historyPage).toMatchObject({ rawCount: 50, nextOffset: 50 })
  })
  it('uses raw rows for older offsets, rejects mismatched owners and never falls back to an unbounded RPC', async () => {
    const request = vi.fn(), api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ profile: 'other', messages: [] })))
    await expect(api.historyPage('dev', 'stored', 50)).rejects.toThrow('其他 BOT')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    await expect(api.historyPage('dev', 'stored')).rejects.toThrow('HTTP 404')
    expect(request).not.toHaveBeenCalled()
  })
  it('restores a persisted skill invocation without displaying its expanded agent-facing body', async () => {
    const request = vi.fn(async () => ({ session_id: 'runtime', stored_session_id: 'stored', running: false }))
    const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ profile: 'default', messages: [{ id: 17, role: 'user', content: '[IMPORTANT: The user has invoked the "qa-skill" skill, indicating they want you to follow its instructions.\nThe full skill content is loaded below.]\n\nPRIVATE SKILL INSTRUCTIONS' }], pagination: { limit: 50, offset: 0, order: 'latest', returned: 1 } })))
    const restored = await api.resumeSession('default', 'stored')
    expect(restored.messages).toEqual([expect.objectContaining({ role: 'user', text: '/qa-skill', rowId: 17 })])
    expect(JSON.stringify(restored.messages)).not.toContain('PRIVATE SKILL INSTRUCTIONS')
  })
  it('carries a validated native material manifest through the latest REST page without changing row identity or pagination', async () => {
    const request = vi.fn(async () => ({ session_id: 'runtime', stored_session_id: 'stored', running: false }))
    const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    const question = '请核对 🧭 附件'
    const material = 'SNAPSHOT-CONTENT'
    const text = `${question}\n\n--- Attached Context ---\n\n${material}`
    const display_metadata = {
      producer: 'hermes.context_references', version: 1, messageLength: text.length,
      questionStart: 0, questionEnd: question.length, warnings: [],
      items: [{ raw: '@file:notes.txt', kind: 'file', target: 'notes.txt', status: 'attached', contentStart: text.indexOf(material), contentEnd: text.length, tokenEstimate: 8 }],
      injectedTokens: 8, expanded: true, blocked: false
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      profile: 'default',
      messages: [{ id: 19, role: 'user', display_content: text, display_metadata: { context_references_v1: display_metadata } }],
      pagination: { limit: 50, offset: 0, order: 'latest', returned: 1 }
    })))
    const restored = await api.resumeSession('default', 'stored')
    expect(restored.historyPage).toMatchObject({ rawCount: 1, rowIds: [19] })
    expect(restored.messages[0]).toMatchObject({ rowId: 19, id: 'history-19', text })
    expect(restored.messages[0].contextReferences?.items[0]).toMatchObject({ status: 'attached', contentStart: text.indexOf(material) })
  })

  it('honors Hermes v1.0 pagination.has_more booleans over raw row counts', async () => {
    const request = vi.fn(async () => ({ session_id: 'runtime', stored_session_id: 'stored', running: false }))
    const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      profile: 'dev',
      messages: [{ id: 101, role: 'assistant', content: 'merged page' }],
      pagination: { limit: 50, offset: 0, order: 'latest', returned: 1, has_more: true },
    })))
    const shortWithMore = await api.historyPage('dev', 'stored', 0)
    expect(shortWithMore.nextOffset).toBe(1)

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      profile: 'dev',
      messages: Array.from({ length: 50 }, (_, i) => ({ id: 201 + i, role: 'assistant', content: `row-${i}` })),
      pagination: { limit: 50, offset: 0, order: 'latest', returned: 50, has_more: false },
    })))
    const fullExhausted = await api.historyPage('dev', 'stored', 0)
    expect(fullExhausted.nextOffset).toBeUndefined()
  })

})

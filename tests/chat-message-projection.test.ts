import { describe, expect, it } from 'vitest'
import { displayMessages, projectTranscript } from '../src/features/chat-messages/native-transcript'

describe('native public transcript projection', () => {
  it('keeps only public display text and final sidecars, never hidden or provider analysis', () => {
    const sidecar = (phase: string | null, text: string) => ({ type: 'message', role: 'assistant', phase, content: [{ type: 'output_text', text }] })
    const rows = projectTranscript([
      { id: 1, role: 'assistant', display_kind: 'hidden', content: 'hidden' },
      { id: 2, role: 'assistant', content: '', codex_message_items: JSON.stringify([sidecar('analysis', 'private'), sidecar('commentary', 'unprojected'), sidecar('final', '**public**')]) },
      { id: 3, role: 'assistant', display_content: '', content: 'raw secret', codex_message_items: [sidecar('final', 'suppressed')] },
      { id: 4, role: 'assistant', content: '', codex_message_items: [sidecar('analysis', 'private')] },
      { id: 5, role: 'assistant', display_content: 'canonical', display_reasoning: '', reasoning_content: 'suppressed thinking' },
      { id: 6, role: 'assistant', content: '' },
      { id: 7, role: 'assistant', display_reasoning: 'public thinking', display_commentary: ['public progress'], codex_reasoning_items: ['opaque'], content: '' }
    ])
    expect(rows.map(row => row.id)).toEqual(['history-2', 'history-5', 'history-7'])
    expect(rows[0].text).toBe('**public**')
    expect(rows[1].reasoning).toBe('')
    expect(rows[2]).toMatchObject({ reasoning: 'public thinking', commentary: ['public progress'] })
    expect(JSON.stringify(rows)).not.toMatch(/private|unprojected|secret|suppressed|opaque/)
  })
  it('pairs complete tool results with calls even when a page starts with an orphan result', () => {
    const older = projectTranscript([{ id: 10, role: 'assistant', tool_calls: [{ id: 'call', type: 'function', function: { name: 'terminal', arguments: '{"command":"pwd"}' } }] }])
    const latest = projectTranscript([{ id: 11, role: 'tool', tool_call_id: 'call', name: 'terminal', content: '/work' }, { id: 12, role: 'assistant', content: '# Done' }])
    expect(displayMessages(latest)[0].toolCalls?.[0].result).toBe('/work')
    const visible = displayMessages([...older, ...latest])
    expect(visible).toHaveLength(2)
    expect(visible[0].toolCalls?.[0]).toMatchObject({ name: 'terminal', args: { command: 'pwd' }, result: '/work', status: 'complete' })
  })
  it('extracts readable reasoning details without signatures, encrypted values or carrier answer text', () => {
    const [message] = projectTranscript([{ id: 9, role: 'assistant', reasoning_details: [{ type: 'provider.native_assistant', data: 'opaque', signature: 'secret', messages: [{ content: [{ type: 'text', text: 'answer in carrier' }, { type: 'thinking', thinking: 'readable', signature: 'secret' }] }] }] }])
    expect(message.reasoning).toBe('readable')
  })
  it('uses the official shared skill projection for persisted user scaffolds, preserving canonical display boundaries', () => {
    const expanded = '[IMPORTANT: The user has invoked the "review" skill, indicating they want you to follow its instructions.\nThe full skill content is loaded below.]\n\nMODEL FACING BODY\n\nThe user has provided the following instruction alongside the skill invocation: check this\nthen report'
    const bundle = '[IMPORTANT: The user has invoked the "/review /test" stacked skill bundle, loading 2 skills together.]\n\nSkills loaded: review, test\n\nUser instruction: verify it\n\n[Loaded as part of the stacked skill invocation "review".]\nMODEL FACING BODY'
    const rows = projectTranscript([
      { id: 1, role: 'user', content: expanded },
      { id: 2, role: 'user', display_content: bundle, content: 'other raw text' },
      { id: 3, role: 'user', display_content: '/review public instruction', content: expanded },
      { id: 4, role: 'user', display_content: '', content: expanded },
      { id: 5, role: 'user', display_kind: 'hidden', content: expanded },
      { id: 6, role: 'user', content: '[IMPORTANT: read the docs]' },
      { id: 7, role: 'assistant', content: expanded }
    ])
    expect(rows.filter(row => row.role === 'user').map(row => row.text)).toEqual(['/review check this then report', '/review /test verify it', '/review public instruction', '[IMPORTANT: read the docs]'])
    expect(rows.find(row => row.role === 'assistant')?.text).toBe(expanded)
    expect(rows.some(row => row.id === 'history-4' || row.id === 'history-5')).toBe(false)
  })

  it('projects only the versioned, in-bounds native material manifest and never parses handwritten markers', () => {
    const question = '请核对 🧭 这份材料'
    const material = 'PROJECT-NOTES\n```text\n最新版本不是历史版本\n```'
    const text = `${question}\n\n--- Attached Context ---\n\n${material}`
    const metadata = {
      producer: 'hermes.context_references',
      version: 1,
      messageLength: text.length,
      questionStart: 0,
      questionEnd: question.length,
      warnings: [],
      items: [{
        raw: '@file:notes.txt', kind: 'file', target: 'notes.txt', status: 'attached',
        warning: null, lineStart: null, lineEnd: null,
        contentStart: text.indexOf(material), contentEnd: text.length, tokenEstimate: 12
      }],
      injectedTokens: 12,
      expanded: true,
      blocked: false
    }
    const [projected, legacy] = projectTranscript([
      { id: 20, role: 'user', display_content: text, display_metadata: { context_references_v1: metadata } },
      { id: 21, role: 'user', display_content: '手写 --- Attached Context ---\n@file:not-proof.md' }
    ])
    expect(projected.contextReferences).toMatchObject({ questionStart: 0, questionEnd: question.length, injectedTokens: 12 })
    expect(text.slice(projected.contextReferences!.items[0].contentStart!, projected.contextReferences!.items[0].contentEnd!)).toBe(material)
    expect(legacy.contextReferences).toBeUndefined()
  })

  it('drops unknown, malformed, out-of-bounds, or attached-without-span metadata instead of degrading to string guesses', () => {
    const text = 'question\n--- Attached Context ---\npublic material'
    const base = {
      producer: 'hermes.context_references', version: 1, messageLength: text.length,
      questionStart: 0, questionEnd: 8, warnings: [], injectedTokens: 4, expanded: true, blocked: false
    }
    const rows = projectTranscript([
      { id: 30, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, version: 2 } } },
      { id: 31, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, messageLength: text.length + 1 } } },
      { id: 32, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, items: [{ raw: '@file:x', kind: 'file', target: 'x', status: 'attached' }] } } },
      { id: 33, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, questionEnd: text.length + 2, items: [] } } },
      { id: 34, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, items: [{ raw: '@file:x', kind: 'file', target: 'x', status: 'attached', contentStart: -1, contentEnd: 3 }] } } },
      { id: 35, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, blocked: true, items: [{ raw: '@file:x', kind: 'file', target: 'x', status: 'attached', contentStart: 9, contentEnd: text.length }] } } },
      { id: 36, role: 'user', display_content: text, display_metadata: { context_references_v1: { ...base, items: [{ raw: '@file:x', kind: 'file', target: 'x', status: 'warning', contentStart: 9, contentEnd: text.length }] } } }
    ])
    expect(rows).toHaveLength(7)
    expect(rows.every(row => row.contextReferences === undefined)).toBe(true)
  })

})

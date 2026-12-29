import { describe, expect, it, vi } from 'vitest'
import { HermesComposerApi } from '../src/features/chat-composer/service'
import { applyCompletion, inputTrigger, quoteReference, parseModelCommandArg, formatModelCommand } from '../src/features/chat-composer/completion'
import type { ComposerCatalog, ComposerRequest } from '../src/features/chat-composer/types'

const catalog: ComposerCatalog = { pairs: [['/new', 'New session'], ['/model', 'Select model'], ['/review', 'Review changes']], canon: { '/new': '/new', '/model': '/model' }, commands: {}, sub: {}, skills: { '/review': {} } }
const context = { profile: 'designer', sessionId: 'runtime-9', cwd: '/work/设计 项目' }
describe('native composer discovery and skill protocol', () => {
  it('sends the explicit profile/runtime and only accepts cwd on path completion', async () => {
    const request = vi.fn().mockResolvedValueOnce(catalog).mockResolvedValueOnce({ items: [{ text: '/model', meta: 'Select model' }], replace_from: 1 }).mockResolvedValueOnce({ items: [{ text: '@file:计划.md' }, { text: '@designer' }, { text: '@folder:src/' }, { text: '@diff' }, { text: '@staged' }] })
    const api = new HermesComposerApi(request as ComposerRequest)
    expect((await api.catalog(context)).skills).toEqual({ '/review': {} })
    expect((await api.completeSlash(context, '/mo')).items[0].text).toBe('/model')
    expect((await api.completeReferences(context, '@')).map(row => row.text)).toEqual(['@file:计划.md', '@folder:src/', '@diff', '@staged'])
    expect(request.mock.calls).toEqual([
      ['commands.catalog', { profile: 'designer', session_id: 'runtime-9' }],
      ['complete.slash', { profile: 'designer', session_id: 'runtime-9', text: '/mo' }],
      ['complete.path', { profile: 'designer', session_id: 'runtime-9', cwd: '/work/设计 项目', word: '@' }]
    ])
  })
  it('uses the DayDayOS plugin reference API for new drafts with a fixed cwd and falls back to starters', async () => {
    const originalFetch = globalThis.fetch
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [{ text: '@diff' }, { text: '@file:README.md' }, { text: '@designer' }] }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
    globalThis.fetch = mockFetch as unknown as typeof fetch
    try {
      const request = vi.fn().mockResolvedValueOnce({ items: [] })
      const api = new HermesComposerApi(request as ComposerRequest)
      const draftContext = { profile: 'designer', cwd: '/work/设计 项目' }
      expect((await api.completeReferences(draftContext, '@')).map(row => row.text)).toEqual(['@diff', '@file:README.md'])
      expect(mockFetch).toHaveBeenCalledWith('/api/plugins/daydayos/references/complete', expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ owner: 'designer', cwd: '/work/设计 项目', word: '@', limit: 30 }),
      }))
      expect(request).not.toHaveBeenCalled()

      const fallback = await api.completeReferences(draftContext, '@')
      expect(fallback.map(row => row.text)).toEqual(['@diff', '@staged', '@file:', '@folder:', '@url:', '@git:'])
      expect(request).toHaveBeenCalledWith('complete.path', { profile: 'designer', cwd: '/work/设计 项目', word: '@' })
    } finally {
      globalThis.fetch = originalFetch
    }
  })
  it('reads real model inventory for the explicit BOT/runtime without issuing a mutation', async () => {
    const request = vi.fn().mockResolvedValue({ model: 'same', provider: 'a', providers: [{ slug: 'a', name: 'A', models: ['same'] }, { slug: 'b', name: 'B', models: ['same'] }] })
    const result = await new HermesComposerApi(request as ComposerRequest).models(context)
    expect(result.options.map(item => [item.model, item.provider, item.current])).toEqual([['same', 'a', true], ['same', 'b', false]])
    expect(request).toHaveBeenCalledExactlyOnceWith('model.options', { profile: 'designer', session_id: 'runtime-9', explicit_only: true })
  })
  it('freshly verifies skills before expansion and preserves multiline arguments and display text', async () => {
    const request = vi.fn().mockResolvedValueOnce(catalog).mockResolvedValueOnce({ type: 'skill', name: 'review', message: '<expanded native skill>\nreview context', display: '/review inspect changes' })
    const api = new HermesComposerApi(request as ComposerRequest)
    expect(await api.prepareSkillSubmission(context, '/review  first\n  second\n\nthird ')).toEqual({ text: '<expanded native skill>\nreview context', displayText: '/review inspect changes' })
    expect(request).toHaveBeenLastCalledWith('command.dispatch', { profile: 'designer', session_id: 'runtime-9', name: 'review', arg: 'first\n  second\n\nthird' })
    expect(request.mock.calls.map(([method]) => method)).not.toContain('prompt.submit')
  })
  it('accepts canonical send expansion and uses typed invocation as display fallback', async () => {
    const request = vi.fn().mockResolvedValueOnce(catalog).mockResolvedValueOnce({ type: 'send', message: 'body' })
    expect(await new HermesComposerApi(request as ComposerRequest).prepareSkillSubmission(context, '/review inspect')).toEqual({ text: 'body', displayText: '/review inspect' })
  })
  it.each([{ type: 'plugin', output: 'ran command' }, { type: 'skill', name: 'review' }, { type: 'send', message: '' }, { message: 'missing type' }])('rejects unexpected native dispatch rather than submitting literal text: %j', async result => {
    const request = vi.fn().mockResolvedValueOnce(catalog).mockResolvedValueOnce(result)
    await expect(new HermesComposerApi(request as ComposerRequest).prepareSkillSubmission(context, '/review x')).rejects.toThrow('未发送普通消息')
  })
  it('never dispatches a removed skill, a plugin/quick-command collision, or a draft without runtime', async () => {
    const request = vi.fn().mockResolvedValue({ ...catalog, canon: { ...catalog.canon, '/review': '/review' } })
    const api = new HermesComposerApi(request as ComposerRequest)
    await expect(api.prepareSkillSubmission(context, '/review x')).rejects.toThrow('原生技能目录')
    await expect(api.prepareSkillSubmission(context, '/missing x')).rejects.toThrow('原生技能目录')
    await expect(api.prepareSkillSubmission({ profile: 'designer' }, '/review x')).rejects.toThrow('创建或恢复会话')
    expect(request.mock.calls.every(([method]) => method === 'commands.catalog')).toBe(true)
  })
  it('sanitizes discovery warnings and malformed completion entries', async () => {
    const request = vi.fn().mockResolvedValueOnce({ ...catalog, warning: 'config token=secret' }).mockResolvedValueOnce({ items: [null, 1, { text: 2 }, { text: '/new' }], replace_from: -3 })
    const api = new HermesComposerApi(request as ComposerRequest)
    expect((await api.catalog(context)).warning).not.toContain('secret')
    expect(await api.completeSlash(context, '/')).toEqual({ items: [{ text: '/new' }] })
  })
  it('retains v1.0 retired slash command notices and blocks execution without calling backend dispatch', async () => {
    const request = vi.fn().mockResolvedValueOnce({
      ...catalog,
      retired: { '/set-home': '/set-home is retired; use /sethome instead.' },
    })
    const api = new HermesComposerApi(request as ComposerRequest)
    const loaded = await api.catalog(context)
    expect(loaded.retired).toEqual({ '/set-home': '/set-home is retired; use /sethome instead.' })
    await expect(api.runCommand(context, '/set_home')).resolves.toEqual({
      kind: 'output',
      text: '/set-home is retired; use /sethome instead.',
    })
    expect(request).toHaveBeenCalledTimes(1)
  })
})

describe('native completion insertion', () => {
  it('does not treat file paths, inline slashes or emails as command/reference triggers', () => {
    for (const text of ['/usr/local', 'run /review', 'a@example.com']) expect(inputTrigger(text, text.length)).toBeNull()
    expect(inputTrigger('看看 @file:src', 12)?.kind).toBe('reference')
  })
  it('applies native argument replace_from without losing command or trailing draft', () => {
    const text = '/model gp tail'
    expect(applyCompletion(text, { kind: 'slash', start: 0, end: 9, text: '/model gp' }, { text: 'gpt-5' }, 7)).toEqual({ value: '/model gpt-5  tail', caret: 13, keepOpen: false })
  })
  it('quotes paths with spaces exactly as native context parser expects', () => {
    expect(quoteReference('@file:设计 文档.md')).toBe('@file:`设计 文档.md`')
    expect(quoteReference('@folder:project (new)/')).toBe('@folder:`project (new)/`')
    expect(quoteReference('@file:a` b.md')).toBe('@file:"a` b.md"')
    expect(quoteReference('@file:`已经 引用.md`')).toBe('@file:`已经 引用.md`')
    expect(() => quoteReference('@file:a`"\' b')).toThrow('无法安全引用')
  })
  it('keeps a real reference type prefix open for native directory completion', () => {
    expect(applyCompletion('看看 @', { kind: 'reference', start: 3, end: 4, text: '@' }, { text: '@file:' })).toEqual({ value: '看看 @file:', caret: 9, keepOpen: true })
  })
  it('round-trips exact model/provider names and refuses unsupported command syntax', () => {
    const selection = { model: 'exact model', provider: 'custom:team' }
    expect(parseModelCommandArg(formatModelCommand(selection).slice('/model '.length))).toEqual(selection)
    expect(parseModelCommandArg('gpt --provider openai')).toEqual({ model: 'gpt', provider: 'openai' })
    expect(parseModelCommandArg('--provider openai gpt')).toEqual({ model: 'gpt', provider: 'openai' })
    for (const query of ['', 'reset', 'gpt --global', 'gpt --reasoning high', 'gpt --provider', 'gpt --provider a --provider b', 'gpt extra', '"unfinished']) expect(() => parseModelCommandArg(query)).toThrow()
  })

})

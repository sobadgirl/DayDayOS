import { describe, expect, it, vi } from 'vitest'
import { appendFileReference, fileReferenceDraftError, fileReferenceIdentity, prepareFileReference, type FileReferenceInput } from '../src/features/file-reference'

function input(): FileReferenceInput {
  return {
    file: { ownerProfile: 'writer', path: '/work/资料/设计 稿.md', binary: false, truncated: false, dirty: false },
    chat: { profile: 'writer', cwd: '/work', sessionId: 'stored', runtimeSessionId: 'runtime' },
  }
}
const api = () => ({ completeReferences: vi.fn(async () => [{ text: '@file:资料/设计 稿.md' }]) })

describe('native file references from an opened file', () => {
  it('uses the target runtime/profile, matches its raw native path and appends without changing existing text', async () => {
    const source = input(), gateway = api()
    source.file.ownerProfile = 'project-owner'
    const result = await prepareFileReference(gateway, source)
    expect(gateway.completeReferences).toHaveBeenCalledExactlyOnceWith(
      { profile: 'writer', sessionId: 'runtime', cwd: '/work' }, '@file:/work/资料/设计 稿.md')
    expect(result).toMatchObject({ status: 'ready', verification: 'native-listing', token: '@file:`资料/设计 稿.md`' })
    if (result.status !== 'ready') throw new Error('Expected a prepared reference')
    expect(appendFileReference('请检查我的思路\n  保留缩进', result)).toBe('请检查我的思路\n  保留缩进 @file:`资料/设计 稿.md` ')
    expect(appendFileReference('整理到 ', result)).toBe('整理到 @file:`资料/设计 稿.md` ')
    expect(appendFileReference('', result)).toBe('@file:`资料/设计 稿.md` ')
    expect(result.notice).toContain('发送时')
  })

  it('lets a same-owner new draft prepare its first-turn syntax without a runtime request or creating anything', async () => {
    const source = input(), gateway = api()
    source.chat = { profile: 'writer', cwd: '/work', cwdIsFixed: true, draftScope: 'project:p' }
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'ready', verification: 'draft-syntax' })
    expect(gateway.completeReferences).not.toHaveBeenCalled()
  })

  it.each(['/model large', '  /stop', '/skill review this'])('does not turn a pending slash action into file-reference arguments: %s', async draft => {
    const result = await prepareFileReference(api(), input())
    if (result.status !== 'ready') throw new Error('Expected a prepared reference')
    expect(fileReferenceDraftError(draft)).toContain('先完成或清除')
    expect(() => appendFileReference(draft, result)).toThrow('先完成或清除')
    expect(fileReferenceDraftError('请查看 /work/project')).toBeUndefined()
  })

  it('keeps a new draft unchanged when its cwd is not fixed', async () => {
    const source = input(), gateway = api()
    source.chat = { profile: 'writer', cwd: '/work', cwdIsFixed: false }
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'unavailable', code: 'cwd' })
    expect(gateway.completeReferences).not.toHaveBeenCalled()
  })

  it('verifies cross-BOT drafts against the target BOT cwd and allows them when confirmed', async () => {
    const source = input(), gateway = api()
    source.chat = { profile: 'another-bot', cwd: '/work', cwdIsFixed: true, draftScope: 'project:p' }
    const result = await prepareFileReference(gateway, source)
    expect(gateway.completeReferences).toHaveBeenCalledExactlyOnceWith(
      { profile: 'another-bot', cwd: '/work' }, '@file:资料/设计 稿.md')
    expect(result).toMatchObject({ status: 'ready', verification: 'native-listing', token: '@file:`资料/设计 稿.md`' })
  })

  it('keeps a cross-BOT draft blocked when reachability cannot be confirmed', async () => {
    const source = input()
    source.chat = { profile: 'another-bot', cwd: '/work', cwdIsFixed: true, draftScope: 'project:p' }
    const gateway = { completeReferences: vi.fn(async () => []) }
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'unavailable', code: 'draft-owner' })
  })

  it('does not treat an existing session that is still resuming as a new draft', async () => {
    const source = input(), gateway = api()
    source.chat.runtimeSessionId = undefined
    source.chat.cwdIsFixed = true
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'unavailable', code: 'resume' })
    expect(gateway.completeReferences).not.toHaveBeenCalled()
  })

  it.each(['dirty', 'binary', 'truncated'] as const)('does not reference an unsaved or incomplete document: %s', async flag => {
    const source = input(), gateway = api()
    source.file[flag] = true
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'unavailable', code: flag === 'dirty' ? 'unsaved' : 'incomplete' })
    expect(gateway.completeReferences).not.toHaveBeenCalled()
  })

  it.each(['/workspace/file.md', '/other/file.md', '/work'])('refuses files outside the exact cwd boundary before discovery: %s', async path => {
    const source = input(), gateway = api()
    source.file.path = path
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'unavailable', code: 'outside-cwd' })
    expect(gateway.completeReferences).not.toHaveBeenCalled()
  })

  it.each(['relative.md', '/work/../secret.md', '/work/link/./name.md', '/work/new\nline.md', '//host/share/file.md', '/work/three`\"\'quotes.md'])('rejects ambiguous path syntax: %s', async path => {
    const source = input(), gateway = api()
    source.file.path = path
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'unavailable', code: 'path' })
    expect(gateway.completeReferences).not.toHaveBeenCalled()
  })

  it.each([
    ['/work/name:12', 'name:12'],
    ['/work/name.', 'name.'],
    ['/work/name,', 'name,'],
    ['/work/中文.md', '中文.md'],
  ])('quotes special filenames as cwd-relative paths so native parsing preserves the actual file: %s', async (path, relative) => {
    const source = input(), gateway = api()
    source.file.path = path
    source.chat = { profile: 'writer', cwd: '/work', cwdIsFixed: true }
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'ready', token: `@file:\`${relative}\`` })
  })

  it('selects a native quote delimiter without backslash escaping the path', async () => {
    const source = input(), gateway = api()
    source.file.path = '/work/a`b.md'
    source.chat = { profile: 'writer', cwd: '/work', cwdIsFixed: true }
    expect(await prepareFileReference(gateway, source)).toMatchObject({ status: 'ready', token: '@file:"a`b.md"' })
  })

  it.each([
    [], [{ text: '@file:资料/设计 稿.md.backup' }], [{ text: '@folder:资料/设计 稿.md' }],
    [{ text: '@file:wrong.md', display: '资料/设计 稿.md' }], [{ text: '@file:资料/设计 稿.md', unavailable: true }],
  ])('requires an exact native file candidate, not a display or prefix match', async candidates => {
    const gateway = { completeReferences: vi.fn(async () => candidates) }
    expect(await prepareFileReference(gateway, input())).toMatchObject({ status: 'unavailable', code: 'native-unconfirmed' })
  })

  it('reports discovery failure without exposing transport error details', async () => {
    const gateway = { completeReferences: vi.fn(async () => { throw new Error('secret-config-value') }) }
    const result = await prepareFileReference(gateway, input())
    expect(result).toMatchObject({ status: 'unavailable', code: 'native-unconfirmed' })
    expect(JSON.stringify(result)).not.toContain('secret-config-value')
  })

  it('returns the captured identity so the host can discard a late result after changing file or chat', async () => {
    const source = input()
    let complete!: (items: Array<{ text: string }>) => void
    const gateway = { completeReferences: vi.fn(() => new Promise<Array<{ text: string }>>(resolve => { complete = resolve })) }
    const captured = fileReferenceIdentity(source)
    const pending = prepareFileReference(gateway, source)
    const next = { ...source, chat: { ...source.chat, profile: 'other', sessionId: 'same-id-other-profile' } }
    complete([{ text: '@file:资料/设计 稿.md' }])
    expect((await pending).identityKey).toBe(captured)
    expect(captured).not.toBe(fileReferenceIdentity(next))
    expect(captured).not.toBe(fileReferenceIdentity({ ...source, file: { ...source.file, dirty: true } }))
  })
})

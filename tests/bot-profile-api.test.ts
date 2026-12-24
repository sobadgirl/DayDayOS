import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesBotProfileApi } from '../src/services/bot-profile-api'
import { HermesAuthError } from '../src/services/auth'
import type { BotDocument } from '../src/features/bot-profile/types'

const response = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } })
const api = new HermesBotProfileApi()
const document: BotDocument = { id: 'memories/USER.md', label: 'USER.md', kind: 'file', path: '/profiles/设计 师/memories/USER.md' }
const baseline = { path: document.path, text: 'original', truncated: false, binary: false }
afterEach(() => vi.unstubAllGlobals())

describe('native BOT profile management adapter', () => {
  it('reads files, memories, and journal only from their requested native sections and never exposes raw credentials/config', async () => {
    const profile = '设计 师'
    const home = `/profiles/${profile}`
    const fetcher = vi.fn(async (input: string) => {
      const url = new URL(input, 'http://local')
      if (url.pathname === '/api/profiles') return response({ profiles: [{ name: 'default', path: '/launch' }, { name: profile, path: home }] })
      const path = url.searchParams.get('path')
      if (path === home) return response({ entries: [
        { name: 'SOUL.md' },
        { name: 'AGENTS.md' },
        { name: 'config.yaml' },
        { name: '.env' },
        { name: '.hidden.md' },
        { name: 'memories', isDirectory: true },
        { name: 'journal', isDirectory: true },
      ] })
      if (path === `${home}/memories`) return response({ entries: [
        { name: 'USER.md' },
        { name: 'MEMORY.md' },
        { name: 'user', isDirectory: true },
        { name: 'notes.lock' },
        { name: 'notes.bak' },
        { name: 'notes.lock.md' },
        { name: '.hidden.md' },
        { name: 'linked.md', isSymlink: true },
        { name: 'secret.json' },
      ] })
      if (path === `${home}/memories/user`) return response({ entries: [
        { name: 'account.md' },
        { name: 'preferences.md' },
        { name: 'stale.bak.md' },
      ] })
      if (path === `${home}/journal`) return response({ entries: [
        { name: '2026-11-21.md' },
        { name: '2026-11-20.md' },
        { name: '2024-02-29.md' },
        { name: '2023-02-29.md' },
        { name: '2026-1-01.md' },
        { name: 'notes.md' },
        { name: '2026-11-19.md.bak' },
        { name: '2026-11-18.lock.md' },
        { name: '.2026-11-17.md' },
        { name: 'linked-date.md', isSymlink: true },
        { name: '2026-11-16.md', isDirectory: true },
        { name: 'archive', isDirectory: true },
      ] })
      throw new Error(`Unexpected profile read: ${input}`)
    })
    vi.stubGlobal('fetch', fetcher)
    const files = await api.listDocuments(profile, 'files')
    const memories = await api.listDocuments(profile, 'memories')
    const journal = await api.listDocuments(profile, 'journal')
    expect(files.map(item => item.id)).toEqual(['AGENTS.md'])
    expect(memories.map(item => item.label)).toEqual(['MEMORY.md', 'USER.md', 'user/account.md', 'user/preferences.md'])
    expect(memories.map(item => item.id)).toEqual(['memories/MEMORY.md', 'memories/USER.md', 'memories/user/account.md', 'memories/user/preferences.md'])
    expect(journal.map(item => item.label)).toEqual(['2026-11-21.md', '2026-11-20.md', '2024-02-29.md'])
    expect(journal.every(item => item.kind === 'journal')).toBe(true)
    expect([...files, ...memories, ...journal].every(item => item.path.startsWith(`${home}/`))).toBe(true)
    expect(fetcher.mock.calls.every(([url, options]) => new URL(url, 'http://local').searchParams.get('profile') === profile && options.credentials === 'include')).toBe(true)
    expect(fetcher.mock.calls.map(([url]) => new URL(url, 'http://local')).filter(url => url.pathname === '/api/fs/list').map(url => url.searchParams.get('path'))).toEqual([
      home,
      home,
      `${home}/memories`,
      `${home}/memories/user`,
      home,
      `${home}/journal`,
    ])
  })

  it('never falls back to the default home if the requested BOT is absent', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ profiles: [{ name: 'default', path: '/launch' }] }))
    vi.stubGlobal('fetch', fetcher)
    await expect(api.listDocuments('missing', 'memories')).rejects.toThrow('配置目录')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects native HTTP 200 filesystem errors before changing terminal.cwd', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ entries: [], error: 'ENOENT' }))
    vi.stubGlobal('fetch', fetcher)
    await expect(api.setWorkspace('designer', '/does-not-exist')).rejects.toThrow('路径存在')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('updates only terminal.cwd for the selected BOT after checking its filesystem', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ entries: [] })).mockResolvedValueOnce(response({ ok: true }))
    vi.stubGlobal('fetch', fetcher)
    await api.setWorkspace('设计 师', ' /work/中文 目录 ')
    expect(fetcher.mock.calls[1]).toEqual(['/api/config?profile=%E8%AE%BE%E8%AE%A1+%E5%B8%88', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ config: { terminal: { cwd: '/work/中文 目录' } } }) })])
    expect(fetcher.mock.calls.every(([url]) => new URL(url, 'http://local').searchParams.get('profile') === '设计 师')).toBe(true)
  })

  it('checks the baseline again and saves the captured file under the same owner', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(baseline)).mockResolvedValueOnce(response({ path: document.path }))
    vi.stubGlobal('fetch', fetcher)
    await api.saveDocument('设计 师', document, 'my edits', baseline)
    expect(new URL(fetcher.mock.calls[0][0], 'http://local').searchParams.get('path')).toBe(document.path)
    expect(fetcher.mock.calls[1]).toEqual(['/api/plugins/daydayos/files/write-text', expect.objectContaining({ method: 'POST', body: JSON.stringify({ path: document.path, content: 'my edits', owner: '设计 师' }) })])
  })

  it('refuses changed, binary, truncated or mismatched documents without a write', async () => {
    const fetcher = vi.fn().mockImplementation(async () => response({ ...baseline, text: 'changed by agent' }))
    vi.stubGlobal('fetch', fetcher)
    await expect(api.saveDocument('designer', document, 'draft', baseline)).rejects.toThrow('其它窗口或 Agent')
    await expect(api.saveDocument('designer', document, 'draft', { ...baseline, binary: true })).rejects.toThrow('二进制')
    await expect(api.saveDocument('designer', document, 'draft', { ...baseline, truncated: true })).rejects.toThrow('不完整')
    await expect(api.saveDocument('designer', document, 'draft', { ...baseline, path: '/other' })).rejects.toThrow('不一致')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true)
  })

  it('saves through the native route when the plugin has no write route', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(baseline)).mockResolvedValueOnce(response({ detail: 'Not Found' }, 404))
      .mockResolvedValueOnce(response({ path: document.path }))
    vi.stubGlobal('fetch', fetcher)
    await api.saveDocument('designer', document, 'saved', baseline)
    expect(fetcher.mock.calls[2][0]).toBe('/api/fs/write-text?profile=designer')
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ path: document.path, content: 'saved' })
  })

  it('allows a canonicalized file path while rejecting a changed symlink target', async () => {
    const canonical = { ...baseline, path: '/shared/USER.md' }
    const fetcher = vi.fn().mockResolvedValueOnce(response(canonical)).mockResolvedValueOnce(response({ ok: true }))
      .mockResolvedValueOnce(response({ ...canonical, path: '/another/USER.md' }))
    vi.stubGlobal('fetch', fetcher)
    await api.saveDocument('designer', document, 'saved', canonical)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ path: document.path, content: 'saved', owner: 'designer' })
    await expect(api.saveDocument('designer', document, 'draft', canonical)).rejects.toThrow('不一致')
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('uses the native atomic SOUL endpoint with an encoded owner', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ content: 'original', exists: true })).mockResolvedValueOnce(response({ ok: true }))
    vi.stubGlobal('fetch', fetcher)
    const soul = { ...document, id: 'SOUL.md', kind: 'soul' as const, path: '/profiles/设计 师/SOUL.md' }
    await api.saveDocument('设计 师', soul, 'new soul', { ...baseline, path: soul.path })
    expect(fetcher.mock.calls[1][0]).toBe('/api/profiles/%E8%AE%BE%E8%AE%A1%20%E5%B8%88/soul?profile=%E8%AE%BE%E8%AE%A1+%E5%B8%88')
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ content: 'new soul' })
  })

  it('preserves an explicit missing SOUL document from the native API', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ content: '', exists: false }))
    vi.stubGlobal('fetch', fetcher)
    const soul = { ...document, id: 'SOUL.md', kind: 'soul' as const, path: '/profiles/设计 师/SOUL.md' }
    await expect(api.readDocument('设计 师', soul)).resolves.toEqual({
      path: soul.path,
      text: '',
      truncated: false,
      binary: false,
      exists: false,
    })
  })

  it('keeps skill enablement, protection and content writes distinct and scoped', async () => {
    const fetcher = vi.fn().mockImplementation(async () => response({ ok: true }))
    vi.stubGlobal('fetch', fetcher)
    await api.setSkillEnabled('designer', '写作 / 编辑', false)
    await api.setSkillLocked('designer', '写作 / 编辑', true)
    expect(fetcher.mock.calls.map(([url, options]) => [url, JSON.parse(options.body)])).toEqual([
      ['/api/skills/toggle?profile=designer', { name: '写作 / 编辑', enabled: false }],
      ['/api/skills/lock?profile=designer', { name: '写作 / 编辑', locked: true }]
    ])
    fetcher.mockResolvedValueOnce(response({ name: 'writer', content: 'original', path: '/skills/writer/SKILL.md' })).mockResolvedValueOnce(response({ success: true }))
    await api.saveDocument('designer', { id: 'skill:writer', label: 'writer', kind: 'skill', skillName: 'writer', path: '/skills/writer/SKILL.md' }, 'updated', { ...baseline, path: '/skills/writer/SKILL.md' })
    expect(fetcher.mock.calls.at(-1)).toEqual(['/api/skills/content?profile=designer', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ name: 'writer', content: 'updated' }) })])
  })

  it('classifies auth failure without displaying server payload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'secret in native error' }, 401)))
    await expect(api.listSkills('designer')).rejects.toBeInstanceOf(HermesAuthError)
    await expect(api.listSkills('designer')).rejects.not.toThrow('secret')
  })

  it('reads and edits a linked categorized skill through its exact owner file when native skill lookup is missing', async () => {
    const path = '/profiles/设计 师/skills/apple/apple-notes/SKILL.md'
    const canonical = '/shared/apple/apple-notes/SKILL.md'
    const content = { path: canonical, text: 'original skill', binary: false, truncated: false }
    const fetcher = vi.fn().mockResolvedValueOnce(response({ detail: 'not found' }, 404))
      .mockResolvedValueOnce(response({ profiles: [{ name: 'default', path: '/default' }, { name: '设计 师', path: '/profiles/设计 师' }] }))
      .mockResolvedValueOnce(response(content)).mockResolvedValueOnce(response(content)).mockResolvedValueOnce(response({ path: canonical }))
    vi.stubGlobal('fetch', fetcher)
    const skill = await api.getSkillDocument('设计 师', 'apple/apple-notes')
    expect(skill.document).toMatchObject({ path, kind: 'skill', skillName: 'apple/apple-notes', skillFileFallback: true })
    expect(skill.file.path).toBe(canonical)
    await api.saveDocument('设计 师', skill.document, 'updated skill', skill.file)
    expect(fetcher.mock.calls.map(([url]) => new URL(url, 'http://local').pathname)).toEqual([
      '/api/skills/content', '/api/profiles', '/api/fs/read-text', '/api/fs/read-text', '/api/plugins/daydayos/files/write-text'
    ])
    expect(new URL(fetcher.mock.calls[0][0], 'http://local').searchParams.get('name')).toBe('apple/apple-notes')
    expect(new URL(fetcher.mock.calls[2][0], 'http://local').searchParams.get('path')).toBe(path)
    expect(JSON.parse(fetcher.mock.calls[4][1].body)).toEqual({ path, content: 'updated skill', owner: '设计 师' })
    // The plugin write names its owner in the body instead of the query.
    expect(fetcher.mock.calls.slice(0, 4).every(([url]) => new URL(url, 'http://local').searchParams.get('profile') === '设计 师')).toBe(true)
  })

  it('does not guess skill basenames, allow traversal or bypass non-404 native failures', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({}, 404))
    vi.stubGlobal('fetch', fetcher)
    for (const name of ['apple-notes', '../apple-notes', 'apple/../notes', '/apple/notes', 'apple\\notes/memo']) {
      await expect(api.getSkillDocument('designer', name)).rejects.toThrow('HTTP 404')
    }
    expect(fetcher).toHaveBeenCalledTimes(5)
    fetcher.mockResolvedValue(response({}, 500))
    await expect(api.getSkillDocument('designer', 'apple/apple-notes')).rejects.toThrow('HTTP 500')
    expect(fetcher).toHaveBeenCalledTimes(6)
  })

  it('keeps linked skill truncation and changed resolved targets protected from writes', async () => {
    const linked: BotDocument = { id: 'skill:apple/apple-notes', label: 'notes', kind: 'skill', skillName: 'apple/apple-notes', skillFileFallback: true, path: '/owner/skills/apple/apple-notes/SKILL.md' }
    const original = { path: '/shared/apple/apple-notes/SKILL.md', text: 'original', truncated: false, binary: false }
    const fetcher = vi.fn().mockResolvedValue(response({ ...original, path: '/wrong/SKILL.md' }))
    vi.stubGlobal('fetch', fetcher)
    await expect(api.saveDocument('owner', linked, 'draft', original)).rejects.toThrow('不一致')
    await expect(api.saveDocument('owner', linked, 'draft', { ...original, truncated: true })).rejects.toThrow('不完整')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('preserves the complete load name for linked-skill toggle and reports native lock limitations without inventing state', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ ok: true })).mockResolvedValueOnce(response({}, 404))
    vi.stubGlobal('fetch', fetcher)
    await api.setSkillEnabled('owner', 'apple/apple-notes', false)
    await expect(api.setSkillLocked('owner', 'apple/apple-notes', true)).rejects.toThrow('保护状态未改变')
    expect(fetcher.mock.calls.map(([url, options]) => [new URL(url, 'http://local').pathname, JSON.parse(options.body)])).toEqual([
      ['/api/skills/toggle', { name: 'apple/apple-notes', enabled: false }],
      ['/api/skills/lock', { name: 'apple/apple-notes', locked: true }]
    ])
  })

  it('does not treat native filesystem 403 permissions as an expired login', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'private file path' }, 403)))
    await expect(api.readDocument('designer', document)).rejects.toThrow('访问权限')
    await expect(api.readDocument('designer', document)).rejects.not.toBeInstanceOf(HermesAuthError)
  })

  it('does not display backend config values in server error messages', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'private credential material' }, 500)))
    await expect(api.getWorkspace('designer')).rejects.toThrow('HTTP 500')
    await expect(api.getWorkspace('designer')).rejects.not.toThrow('private')
  })
})


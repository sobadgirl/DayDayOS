// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { CompletionContext } from '@codemirror/autocomplete'
import { createSlashSource } from '../src/components/markdown-slash'
import { createSubPage } from '../src/features/doc-store/subpage'

let view: EditorView | null = null

afterEach(() => {
  view?.destroy()
  view = null
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('/sub-page slash command', () => {
  it('includes sub-page command only when handler is provided and matches /sub-page', () => {
    const state = EditorState.create({ doc: '/sub-page' })
    const ctx = new CompletionContext(state, 9, false)

    const onSubPage = vi.fn()
    const withSubPage = createSlashSource(undefined, () => onSubPage)(ctx)
    expect(withSubPage?.options.map(option => option.label)).toEqual(['子文档'])

    const withoutSubPage = createSlashSource()(ctx)
    expect(withoutSubPage).toBeNull()
  })

  it('removes /sub-page and calls onSubPage with cursor position when applied', () => {
    const onSubPage = vi.fn()
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: '前文 /sub-page' }),
    })
    const ctx = new CompletionContext(view.state, 12, false)
    const result = createSlashSource(undefined, () => onSubPage)(ctx)
    const option = result?.options[0]
    expect(option?.label).toBe('子文档')

    const apply = option?.apply
    expect(typeof apply).toBe('function')
    if (typeof apply === 'function') {
      apply(view, option!, result!.from, 12)
    }

    expect(view.state.doc.toString()).toBe('前文 ')
    expect(onSubPage).toHaveBeenCalledWith(3)
  })

  it('creates a sub-page in the same-name subfolder and returns a doc link', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ folder: '/ws/proj/notes/Parent' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ markdown: '[子页.md](Parent/子页.md "id:01ABC123")' }), { status: 200 }))

    const readFileContent = vi.fn().mockRejectedValue({ status: 404 })
    const writeFile = vi.fn().mockResolvedValue({ ok: true })

    const result = await createSubPage(
      { projectId: 'p1', owner: 'default' },
      '/ws/proj/notes/Parent.md',
      '/ws/proj/notes/Parent/子页.md',
      '',
      { readFileContent, writeFile },
    )

    expect(readFileContent).toHaveBeenCalledWith('/ws/proj/notes/Parent/子页.md', 'default')
    expect(writeFile).toHaveBeenCalledWith('/ws/proj/notes/Parent/子页.md', '', 'default')
    expect(result).toEqual({
      path: '/ws/proj/notes/Parent/子页.md',
      link: '[子页.md](Parent/子页.md "id:01ABC123")',
    })
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({ label: '子页.md' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejects duplicate sub-page names and falls back to relative link if makeDocLink fails', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ folder: '/ws/proj/notes/Parent' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ folder: '/ws/proj/notes/Parent' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'boom' }), { status: 500 }))

    await expect(createSubPage(
      { projectId: 'p1', owner: 'default' },
      '/ws/proj/notes/Parent.md',
      '/ws/proj/notes/Parent/dup.md',
      '',
      { readFileContent: vi.fn().mockResolvedValue({ text: '' }), writeFile: vi.fn() },
    )).rejects.toThrow('同名文件已经存在')

    const fallback = await createSubPage(
      { projectId: 'p1', owner: 'default' },
      '/ws/proj/notes/Parent.md',
      '/ws/proj/notes/Parent/fallback.md',
      '',
      { readFileContent: vi.fn().mockRejectedValue({ status: 404 }), writeFile: vi.fn().mockResolvedValue({}) },
    )
    expect(fallback).toEqual({
      path: '/ws/proj/notes/Parent/fallback.md',
      link: '[fallback.md](Parent/fallback.md)',
    })
  })

  it('writes default database template and ensures companion config folder when sub-page is a .dbase', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ folder: '/ws/proj/notes/Parent' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ configDir: '/ws/proj/notes/Parent/.课时安排_dbase_config', configRel: '.课时安排_dbase_config', id: '01DBASE1', action: 'created', migratedOrders: [], configKeyUpdated: false }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ markdown: '[课时安排.dbase](Parent/课时安排.dbase "id:01DBASE1")' }), { status: 200 }))

    const readFileContent = vi.fn().mockRejectedValue({ status: 404 })
    const writeFile = vi.fn().mockResolvedValue({ ok: true })

    const result = await createSubPage(
      { projectId: 'p1', owner: 'default' },
      '/ws/proj/notes/Parent.md',
      '/ws/proj/notes/Parent/课时安排.dbase',
      '',
      { readFileContent, writeFile },
    )

    expect(writeFile).toHaveBeenCalledTimes(1)
    const [writtenPath, writtenContent] = writeFile.mock.calls[0] as [string, string]
    expect(writtenPath).toBe('/ws/proj/notes/Parent/课时安排.dbase')
    expect(writtenContent).toMatch(/^_id: [0-9A-HJKMNP-TV-Z]{16}$/m)
    expect(writtenContent).toContain('config: .课时安排_dbase_config')
    expect(writtenContent).toContain('file.ext == "md"')
    expect(writtenContent).toContain('this.file.basename')
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/docs/dbase/ensure')
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({ database: '/ws/proj/notes/Parent/课时安排.dbase' })
    expect(result.link).toBe('[课时安排.dbase](Parent/课时安排.dbase "id:01DBASE1")')
  })
})

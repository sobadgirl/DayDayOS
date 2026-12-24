// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { CompletionContext } from '@codemirror/autocomplete'
import { createSlashSource } from '../src/components/markdown-slash'
import {
  formatAssetMarkdown,
  normalizeUploadFilename,
  uploadEditorAsset,
  validateEditorAssetFile,
} from '../src/features/editor-assets/service'

describe('editor-assets', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('formats standard Markdown links compatible with Obsidian and live preview', () => {
    expect(formatAssetMarkdown('.assets/20261209095037.123/截屏 (1).png', '截屏 (1).png', true))
      .toBe('![截屏 (1).png](<.assets/20261209095037.123/截屏 (1).png>)')
    expect(formatAssetMarkdown('.assets/20261209095037.123/需求 [v1].pdf', '需求 [v1].pdf', false))
      .toBe('[需求 \\[v1\\].pdf](<.assets/20261209095037.123/需求 [v1].pdf>)')
  })

  it('validates empty files, size limits, and anonymous clipboard images', () => {
    expect(normalizeUploadFilename({ name: '', type: 'image/png' })).toBe('image.png')
    expect(normalizeUploadFilename({ name: '', type: 'application/octet-stream' })).toBe('attachment')

    expect(validateEditorAssetFile({ name: 'empty.png', size: 0, type: 'image/png' })).toContain('内容为空')
    expect(validateEditorAssetFile({ name: 'huge.png', size: 26 * 1024 * 1024, type: 'image/png' })).toContain('25 MB')
    expect(validateEditorAssetFile({ name: 'ok.png', size: 20 * 1024 * 1024, type: 'image/png' })).toBeNull()
    expect(validateEditorAssetFile({ name: 'huge.zip', size: 17 * 1024 * 1024, type: 'application/zip' })).toContain('16 MB')
    expect(validateEditorAssetFile({ name: 'ok.zip', size: 10 * 1024 * 1024, type: 'application/zip' })).toBeNull()
  })

  it('routes project and workspace uploads and reports missing plugin clearly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        path: '/ws/proj/notes/.assets/20261209095037.123/shot.png',
        relativePath: '.assets/20261209095037.123/shot.png',
        filename: 'shot.png',
        isImage: true,
        timestamp: '20261209095037.123',
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404 }))

    const file = new File(['png'], 'shot.png', { type: 'image/png' })
    const uploaded = await uploadEditorAsset({ owner: 'default', projectId: 'p1' }, '/ws/proj/notes/a.md', file)
    expect(uploaded.relativePath).toBe('.assets/20261209095037.123/shot.png')
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/plugins/daydayos/projects/p1/assets/upload',
      expect.objectContaining({ method: 'POST' }),
    )

    await expect(uploadEditorAsset({ owner: 'default' }, '/ws/notes/a.md', file))
      .rejects.toThrow('请先在 Hermes 中启用并启动 daydayos 插件')
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/plugins/daydayos/files/assets/upload',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('includes image and attachment slash commands only when upload handler is provided', () => {
    const state = EditorState.create({ doc: '/' })
    const ctx = new CompletionContext(state, 1, false)

    const withUpload = createSlashSource(() => () => undefined)(ctx)
    expect(withUpload?.options.map(option => option.label)).toContain('插入图片')
    expect(withUpload?.options.map(option => option.label)).toContain('插入附件')

    const withoutUpload = createSlashSource()(ctx)
    expect(withoutUpload?.options.map(option => option.label)).not.toContain('插入图片')
    expect(withoutUpload?.options.map(option => option.label)).not.toContain('插入附件')
  })
})

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveFileSession } from '../src/components/LiveFileSession'
import { findTrashItem, type TrashEntry } from '../src/features/doc-store/service'
import { EditorAssetContext } from '../src/features/editor-assets/service'
import { FileMoveContext } from '../src/features/file-move/context'
import { WikiScope } from '../src/features/wiki-links/wiki-links'

const route = (name: string) => `/api/plugins/daydayos/projects/p1/docs/${name}`
const jsonReply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const initialDoc = '---\n_id: 01TRASH000000001\n---\n\n# 会议清单\n正文内容\n'
const trashEntry: TrashEntry = {
  trashPath: '原始数据/会议/.trash/会议清单.md',
  trashName: '会议清单.md',
  name: '会议清单.md',
  relativePath: '原始数据/会议/会议清单.md',
  kind: 'file',
  trashedAt: Date.UTC(2026, 11, 23, 2, 50),
  hasCompanion: true,
  docId: '01TRASH000000001',
}

function mountMissingEditor({
  onOpenLink,
  changed = vi.fn(),
  onRead,
}: {
  onOpenLink?: (path: string) => void
  changed?: () => void
  onRead?: () => Promise<{ text: string } | null>
} = {}) {
  const read = vi.fn(onRead ?? (async () => null))
  const write = vi.fn(async () => undefined)
  const io = { read, write }
  const tree = (signal: string) => (
    <WikiScope.Provider value={{ profile: 'writer', root: '/proj', search: vi.fn(async () => []) }}>
      <EditorAssetContext.Provider value={{ projectId: 'p1', owner: 'writer' }}>
        <FileMoveContext.Provider value={{ request: vi.fn(), changed, version: 0 }}>
          <LiveFileSession
            file={{ path: '/proj/原始数据/会议/会议清单.md', text: initialDoc, binary: false, truncated: false }}
            source={{ io, signal }}
            defaultView="live"
            onOpenLink={onOpenLink}
          />
        </FileMoveContext.Provider>
      </EditorAssetContext.Provider>
    </WikiScope.Provider>
  )
  const result = render(tree('initial'))
  // 模拟外部工具结束触发立即检查，不必等待 2s 轮询。
  result.rerender(tree('gone'))
  return { read, write, changed }
}

describe('LiveFileSession 回收站提示、恢复与永久删除二次确认', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    if (typeof globalThis.ResizeObserver === 'undefined') {
      vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    }
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('回收站中未发现该文件时，保留原有删除/移动提示', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ item: null })
      return jsonReply({})
    })
    mountMissingEditor()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(route('trash/find'), expect.anything()))
    expect(await screen.findByText('文件已在外部被删除或移动')).toBeTruthy()
    expect(screen.getByRole('button', { name: '按原路径重新创建' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    expect(screen.queryByRole('button', { name: '永久删除' })).toBeNull()
  })

  it('回收站中发现文件时显示红色横幅与恢复/永久删除按钮，点击恢复会恢复原文件并刷新目录', async () => {
    let exists = false
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ item: trashEntry })
      if (url === route('trash/restore')) {
        exists = true
        return jsonReply({ restored: '/proj/原始数据/会议/会议清单.md' })
      }
      return jsonReply({})
    })
    const { read, changed } = mountMissingEditor({
      onRead: async () => (exists ? { text: initialDoc } : null),
    })

    const alert = await screen.findByRole('alert')
    expect(alert.className).toContain('is-trashed')
    expect(alert.textContent).toContain('这个文档已被移动到回收站')
    expect(alert.textContent).toContain('含关联同名文件夹')
    expect(screen.getByText('文档已移至回收站')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith(
      route('trash/find'),
      expect.objectContaining({
        body: JSON.stringify({
          owner: 'writer',
          path: '/proj/原始数据/会议/会议清单.md',
          docId: '01TRASH000000001',
        }),
      }),
    )

    fireEvent.click(within(alert).getByRole('button', { name: '恢复' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByText('这个文档已被移动到回收站')).toBeNull())
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('恢复到不同路径（例如父目录已改名）时调用 onOpenLink 跳转', async () => {
    const onOpenLink = vi.fn()
    const renamedEntry: TrashEntry = { ...trashEntry, relativePath: '归档/会议清单.md', trashPath: '归档/.trash/会议清单.md' }
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ item: renamedEntry })
      if (url === route('trash/restore')) return jsonReply({ restored: '/proj/归档/会议清单.md' })
      return jsonReply({})
    })
    const { changed } = mountMissingEditor({ onOpenLink })

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('归档/会议清单.md')
    fireEvent.click(within(alert).getByRole('button', { name: '恢复' }))
    await waitFor(() => expect(onOpenLink).toHaveBeenCalledWith('/proj/归档/会议清单.md'))
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('恢复失败时在横幅内显示原因并保留操作按钮', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ item: trashEntry })
      if (url === route('trash/restore')) return jsonReply({ detail: '原位置已存在同名项目（会议清单.md），无法直接恢复。' }, 409)
      return jsonReply({})
    })
    mountMissingEditor()

    const alert = await screen.findByRole('alert')
    fireEvent.click(within(alert).getByRole('button', { name: '恢复' }))
    expect(await screen.findByText(/原位置已存在同名项目/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '恢复' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '永久删除' })).toBeTruthy()
  })

  it('永久删除先弹出明确提示不可恢复的二次确认弹窗；取消不删除，确认后才执行删除', async () => {
    let deleted = false
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ item: deleted ? null : trashEntry })
      if (url === route('trash/delete')) {
        deleted = true
        return jsonReply({ deleted: [trashEntry.trashPath] })
      }
      return jsonReply({})
    })
    const { changed } = mountMissingEditor()

    const alert = await screen.findByRole('alert')
    fireEvent.click(within(alert).getByRole('button', { name: '永久删除' }))

    const dialog = screen.getByRole('dialog', { name: '永久删除' })
    expect(dialog.textContent).toContain('此操作不可恢复')
    expect(dialog.textContent).toContain('关联的同名文件夹也会一并永久删除')
    expect(dialog.textContent).toContain(trashEntry.trashPath)

    const cancelBtn = within(dialog).getByRole('button', { name: '取消' })
    await waitFor(() => expect(document.activeElement).toBe(cancelBtn))

    fireEvent.click(cancelBtn)
    expect(screen.queryByRole('dialog', { name: '永久删除' })).toBeNull()
    expect(deleted).toBe(false)

    // 再次点击并确认永久删除。
    fireEvent.click(within(alert).getByRole('button', { name: '永久删除' }))
    const secondDialog = screen.getByRole('dialog', { name: '永久删除' })
    fireEvent.click(within(secondDialog).getByRole('button', { name: '确认永久删除' }))

    await waitFor(() => expect(deleted).toBe(true))
    expect(changed).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      route('trash/delete'),
      expect.objectContaining({
        body: JSON.stringify({ owner: 'writer', trashPath: trashEntry.trashPath }),
      }),
    )
    expect(await screen.findByText(/已从回收站永久删除，无法恢复/)).toBeTruthy()
    expect(screen.getByText('文档已永久删除')).toBeTruthy()
    expect(screen.getByRole('button', { name: '按原路径重新创建' })).toBeTruthy()
  })

  it('永久删除失败时错误留在确认弹窗内', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ item: trashEntry })
      if (url === route('trash/delete')) return jsonReply({ detail: '回收站里找不到这一项。' }, 404)
      return jsonReply({})
    })
    mountMissingEditor()

    const alert = await screen.findByRole('alert')
    fireEvent.click(within(alert).getByRole('button', { name: '永久删除' }))
    const dialog = screen.getByRole('dialog', { name: '永久删除' })
    fireEvent.click(within(dialog).getByRole('button', { name: '确认永久删除' }))

    expect(await within(dialog).findByText('回收站里找不到这一项。')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: '永久删除' })).toBeTruthy()
  })

  it('旧插件无 trash/find 时自动回退到 trash/list 按相对路径或 docId 匹配', async () => {
    fetchMock.mockImplementation(async url => {
      if (url === route('trash/find')) return jsonReply({ detail: 'Not Found' }, 404)
      if (url === route('trash/list')) return jsonReply({ items: [trashEntry] })
      return jsonReply({})
    })
    const byPath = await findTrashItem(
      { projectId: 'p1', owner: 'writer' },
      '/proj/原始数据/会议/会议清单.md',
      { root: '/proj' },
    )
    expect(byPath).toEqual(trashEntry)

    const byId = await findTrashItem(
      { projectId: 'p1', owner: 'writer' },
      '/proj/别的路径/会议清单.md',
      { root: '/proj', docId: '01TRASH000000001' },
    )
    expect(byId).toEqual(trashEntry)
  })
})

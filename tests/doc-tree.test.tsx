// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileTree } from '../src/components/FileTree'
import { FileWorkspacePanel } from '../src/components/FileWorkspacePanel'
import { CreateDialog } from '../src/features/file-create/CreateDialog'
import { arrangeRows, isHiddenItem, isSystemItem, orderCrossesKinds, orderKey, reorderedKeys, steppedKeys, type FolderInfo } from '../src/features/doc-store/arrange'
import { copyName } from '../src/features/doc-store/DocActions'
import { DocLinks, describeRecord, recordsAbout } from '../src/features/doc-store/DocLinks'
import { BaseScope } from '../src/features/bases/context'
import { EditorAssetContext } from '../src/features/editor-assets/service'
import { FileCreateContext } from '../src/features/file-create/context'
import { FileMoveContext } from '../src/features/file-move/context'

const item = (name: string, kind: 'file' | 'folder' = 'file', dir = '/p') => ({ name, path: `${dir}/${name}`, kind, meta: '', color: '' })
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const route = (name: string) => `/api/plugins/daydayos/projects/p1/docs/${name}`
const bodyOf = (name: string) => JSON.parse(fetchMock.mock.calls.filter(call => call[0] === route(name)).at(-1)![1]!.body as string)
const called = (name: string) => fetchMock.mock.calls.some(call => call[0] === route(name))

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

const info = (children: FolderInfo['children'], order: string[] = []): FolderInfo => ({ children, order })
const doc = (名: string, _id: string, 子文档 = false) => ({ 名, 类型: '文档' as const, 路径: `/p/${名}`, _id, 子文档 })

describe('文件树整理（纯逻辑）', () => {
  const files = [item('做官网', 'folder'), item('乙.md'), item('做官网.md'), item('甲.md'), item('_config.yaml'), item('图.png'), item('资料', 'folder')]
  const base = info([doc('乙.md', 'B'), doc('做官网.md', 'W', true), doc('甲.md', 'A')])

  it('没有插件信息时原样显示', () => {
    expect(arrangeRows(files)).toBe(files)
  })

  it('同名文件夹并入文档，插件自己的 _config.yaml 不显示，普通文件夹照常显示', () => {
    const rows = arrangeRows(files, base)
    expect(rows.map(row => row.name)).toEqual(['乙.md', '做官网.md', '甲.md', '图.png', '资料'])
    expect(rows.find(row => row.name === '做官网.md')?.subFolder).toBe('/p/做官网')
    expect(rows.find(row => row.name === '乙.md')?.subFolder).toBeUndefined()
  })

  it('目录册缓存 .files.jsonl 只在展开的子文件夹里隐藏，顶层交给“显示隐藏项”', () => {
    const listed = [item('.files.jsonl'), item('甲.md')]
    expect(arrangeRows(listed, base, true).map(row => row.name)).toEqual(['甲.md'])
    expect(arrangeRows(listed, base, false).map(row => row.name)).toEqual(['.files.jsonl', '甲.md'])
  })

  it('隐藏文件与系统配置文件分类独立：默认都隐藏，可分别开关（含子目录）', () => {
    const mixed = [
      item('笔记.md'),
      item('.gitignore'),
      item('.obsidian', 'folder'),
      item('.trash', 'folder'),
      item('.daydayos', 'folder'),
      item('.任务_dbase_config', 'folder'),
      item('.config.yaml'),
      item('_config.yaml'),
      item('.files.jsonl'),
      item('.files.index.jsonl'),
      item('.trash.jsonl'),
      item('.trash.index.jsonl'),
      item('01VIEW_order.jsonl'),
    ]
    expect(isSystemItem(item('.trash', 'folder'))).toBe(true)
    expect(isSystemItem(item('.daydayos', 'folder'))).toBe(true)
    expect(isSystemItem(item('.任务_dbase_config', 'folder'))).toBe(true)
    expect(isSystemItem(item('.files.jsonl'))).toBe(true)
    expect(isSystemItem(item('.config.yaml'))).toBe(true)
    expect(isSystemItem(item('_config.yaml'))).toBe(true)
    expect(isSystemItem(item('01VIEW_order.jsonl'))).toBe(true)
    expect(isSystemItem(item('.gitignore'))).toBe(false)
    expect(isHiddenItem(item('.gitignore'))).toBe(true)
    expect(isHiddenItem(item('.trash', 'folder'))).toBe(false)
    expect(isHiddenItem(item('.任务_dbase_config', 'folder'))).toBe(false)

    expect(arrangeRows(mixed, base, false, true, { showHidden: false, showSystem: false }).map(r => r.name)).toEqual(['笔记.md'])
    expect(arrangeRows(mixed, base, false, true, { showHidden: true, showSystem: false }).map(r => r.name)).toEqual(['笔记.md', '.gitignore', '.obsidian'])
    expect(arrangeRows(mixed, base, false, true, { showHidden: false, showSystem: true }).map(r => r.name))
      .toEqual(['笔记.md', '.trash', '.daydayos', '.任务_dbase_config', '.config.yaml', '_config.yaml', '.files.jsonl', '.files.index.jsonl', '.trash.jsonl', '.trash.index.jsonl', '01VIEW_order.jsonl'])
    expect(arrangeRows(mixed, undefined, true, true, { showHidden: false, showSystem: false }).map(r => r.name)).toEqual(['笔记.md'])
  })

  it('只有插件确认成对才折叠：没有子文档标记时同名文件夹留在原处', () => {
    const rows = arrangeRows(files, info([doc('做官网.md', 'W', false)]))
    expect(rows.map(row => row.name)).toContain('做官网')
  })

  it('关闭文档下挂同名文件夹时分开显示文档与同名文件夹，仍保留排序与隐藏规则', () => {
    const rows = arrangeRows(files, info(base.children, ['A', 'W', '资料']), false, false)
    expect(rows.map(row => row.name)).toEqual(['甲.md', '做官网.md', '资料', '做官网', '乙.md', '图.png'])
    expect(rows.every(row => row.subFolder === undefined)).toBe(true)
  })

  it('按保存的顺序排列，文档用编号、其他用文件名；清单里没有的排在后面并保持原顺序', () => {
    const rows = arrangeRows(files, info(base.children, ['A', '图.png', 'W']))
    expect(rows.map(row => row.name)).toEqual(['甲.md', '图.png', '做官网.md', '乙.md', '资料'])
  })

  it('改名后编号不变，位置不丢', () => {
    const renamed = [item('新名.md')]
    expect(arrangeRows(renamed, info([doc('新名.md', 'A')], ['B', 'A'])).map(row => row.name)).toEqual(['新名.md'])
    expect(arrangeRows([item('乙.md'), item('新名.md')], info([doc('乙.md', 'B'), doc('新名.md', 'A')], ['A', 'B'])).map(row => row.name)).toEqual(['新名.md', '乙.md'])
  })

  it('上移、下移和拖到某项之前：保存的是完整顺序', () => {
    const rows = arrangeRows(files, base)
    expect(steppedKeys(rows, base, '甲.md', -1)).toEqual(['B', 'A', 'W', '图.png', '资料'])
    expect(steppedKeys(rows, base, '乙.md', 1)).toEqual(['W', 'B', 'A', '图.png', '资料'])
    expect(steppedKeys(rows, base, '乙.md', -1)).toBeNull()
    expect(steppedKeys(rows, base, '资料', 1)).toBeNull()
    expect(reorderedKeys(rows, base, '资料', '乙.md')).toEqual(['资料', 'B', 'W', 'A', '图.png'])
    expect(reorderedKeys(rows, base, '乙.md', undefined)).toEqual(['W', 'A', '图.png', '资料', 'B'])
    expect(reorderedKeys(rows, base, '乙.md', '乙.md')).toBeNull()
    expect(orderKey('图.png', base)).toBe('图.png')
  })

  it('副本名在扩展名前加“副本”', () => {
    expect(copyName('做官网.md')).toBe('做官网 副本.md')
    expect(copyName('文件夹')).toBe('文件夹 副本')
    expect(copyName('.hidden')).toBe('.hidden 副本')
  })

  it('混排开关与排序方式：默认文件夹在前、混排后视作同类对象，支持名称/修改时间/类型/自定义', () => {
    const datedFiles = [item('b.md'), item('z-dir', 'folder'), item('a.txt'), item('a-dir', 'folder')]
    const metaInfo: FolderInfo = {
      children: [
        { 名: 'b.md', 类型: '文档', 路径: '/p/b.md', _id: 'B', 修改: 300 },
        { 名: 'z-dir', 类型: '文件夹', 路径: '/p/z-dir', 修改: 200 },
        { 名: 'a.txt', 类型: '文件', 路径: '/p/a.txt', 修改: 100 },
        { 名: 'a-dir', 类型: '文件夹', 路径: '/p/a-dir', 修改: 400 },
      ],
      order: ['B', 'a-dir', 'a.txt', 'z-dir'],
      mix: false,
      sort: 'name_asc',
    }
    expect(arrangeRows(datedFiles, metaInfo).map(row => row.name)).toEqual(['a-dir', 'z-dir', 'a.txt', 'b.md'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: true, sort: 'name_asc' }).map(row => row.name)).toEqual(['a-dir', 'a.txt', 'b.md', 'z-dir'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: true, sort: 'name_desc' }).map(row => row.name)).toEqual(['z-dir', 'b.md', 'a.txt', 'a-dir'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: false, sort: 'mtime_desc' }).map(row => row.name)).toEqual(['a-dir', 'z-dir', 'b.md', 'a.txt'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: true, sort: 'mtime_desc' }).map(row => row.name)).toEqual(['a-dir', 'b.md', 'z-dir', 'a.txt'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: true, sort: 'mtime_asc' }).map(row => row.name)).toEqual(['a.txt', 'z-dir', 'b.md', 'a-dir'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: true, sort: 'type' }).map(row => row.name)).toEqual(['a-dir', 'z-dir', 'b.md', 'a.txt'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: true, sort: 'custom' }).map(row => row.name)).toEqual(['b.md', 'a-dir', 'a.txt', 'z-dir'])
    expect(arrangeRows(datedFiles, { ...metaInfo, mix: false, sort: 'custom' }).map(row => row.name)).toEqual(['a-dir', 'z-dir', 'b.md', 'a.txt'])

    const rows = arrangeRows(datedFiles, metaInfo)
    expect(orderCrossesKinds(rows, ['a-dir', 'B', 'z-dir', 'a.txt'], metaInfo)).toBe(true)
    expect(orderCrossesKinds(rows, ['z-dir', 'a-dir', 'B', 'a.txt'], metaInfo)).toBe(false)
  })
})

function mountTree(options: { children?: FolderInfo['children']; order?: string[]; changed?: () => void } = {}) {
  const loadFolder = vi.fn(async (path: string) => path === '/p/做官网' ? [item('会议.md', 'file', '/p/做官网')] : [])
  const changed = options.changed ?? vi.fn()
  fetchMock.mockImplementation(async url => url === route('children') ? reply({ children: options.children ?? [doc('乙.md', 'B'), doc('做官网.md', 'W', true), doc('甲.md', 'A')], order: options.order ?? [] }) : reply({ changed: true }))
  render(<EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
    <FileMoveContext.Provider value={{ request: vi.fn(), version: 0, changed }}>
      <FileTree files={[item('做官网', 'folder'), item('乙.md'), item('做官网.md'), item('甲.md'), item('_config.yaml')]} contextKey="x" onOpenFile={vi.fn()} loadFolder={loadFolder} />
    </FileMoveContext.Provider>
  </EditorAssetContext.Provider>)
  return { loadFolder, changed }
}
const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole('button', { name }).parentElement!.querySelector('.hl-file-tree-menu:last-child, .hl-file-tree-actions > .hl-file-tree-menu')!, { key: 'Enter' })
const names = () => screen.getAllByRole('button').filter(button => button.classList.contains('hl-file-tree-entry')).map(button => button.getAttribute('aria-label'))

describe('项目文件树：顺序、子文档、复制、回收', () => {
  it('同名文件夹并入文档，展开按钮读取它的内容；_config.yaml 不显示；合并行显示文件夹图标与类型角标', async () => {
    const { loadFolder } = mountTree()
    await waitFor(() => expect(names()).toEqual(['乙.md', '做官网.md', '甲.md']))
    expect(loadFolder).not.toHaveBeenCalled()
    const mergedRow = screen.getByRole('button', { name: '做官网.md' })
    expect(mergedRow.querySelector('.hl-file-tree-icon.is-doc-folder .lucide-folder')).not.toBeNull()
    expect(mergedRow.querySelector('.hl-file-tree-badge')?.textContent).toBe('md')
    expect(screen.getByRole('button', { name: '乙.md' }).querySelector('.hl-file-tree-badge')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '展开 做官网.md 的子文档' }))
    expect(await screen.findByRole('button', { name: '会议.md' })).toBeTruthy()
    expect(mergedRow.querySelector('.lucide-folder-open')).not.toBeNull()
    expect(loadFolder).toHaveBeenCalledWith('/p/做官网')
    expect(screen.getByRole('button', { name: '收起 做官网.md 的子文档' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('数据库与同名文件夹合并行显示文件夹图标与 db 角标', async () => {
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({ children: [{ 名: '档案.dbase', 类型: '文档', 路径: '/p/档案.dbase', _id: 'D1', 子文档: true }, { 名: '档案', 类型: '文件夹', 路径: '/p/档案' }], order: [] })
      : reply({}))
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileTree files={[item('档案.dbase'), item('档案', 'folder')]} contextKey="db-badge" onOpenFile={vi.fn()} loadFolder={async () => []} />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: '展开 档案.dbase 的子文档' })).toBeTruthy())
    const row = screen.getByRole('button', { name: '档案.dbase' })
    expect(row.querySelector('.hl-file-tree-icon.is-doc-folder .lucide-folder')).not.toBeNull()
    expect(row.querySelector('.hl-file-tree-badge')?.textContent).toBe('db')
  })

  it('点文档本身是打开文档，不是展开', async () => {
    const onOpenFile = vi.fn()
    fetchMock.mockImplementation(async url => url === route('children') ? reply({ children: [doc('做官网.md', 'W', true)], order: [] }) : reply({}))
    render(<EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}><FileTree files={[item('做官网.md')]} contextKey="x" onOpenFile={onOpenFile} loadFolder={async () => []} /></EditorAssetContext.Provider>)
    fireEvent.click(await screen.findByRole('button', { name: '做官网.md' }))
    expect(onOpenFile).toHaveBeenCalledTimes(1)
  })

  it('菜单里“下移”保存完整顺序并重读', async () => {
    mountTree()
    await waitFor(() => expect(names()).toEqual(['乙.md', '做官网.md', '甲.md']))
    openMenu('乙.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '下移' }))
    await waitFor(() => expect(called('order')).toBe(true))
    expect(bodyOf('order')).toEqual({ owner: 'writer', folder: '/p', order: ['W', 'B', 'A'], sort: 'custom' })
    expect(fetchMock.mock.calls.filter(call => call[0] === route('children')).length).toBeGreaterThan(1)
  })

  it('第一项不能上移，最后一项不能下移', async () => {
    mountTree()
    await waitFor(() => expect(names()).toHaveLength(3))
    openMenu('乙.md')
    expect(screen.getByRole('menuitem', { name: '上移' }).getAttribute('aria-disabled')).toBe('true')
    cleanup()
    mountTree()
    await waitFor(() => expect(names()).toHaveLength(3))
    openMenu('甲.md')
    expect(screen.getByRole('menuitem', { name: '下移' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('同一文件夹里把文件拖到另一个文件上：往下拖放在它之后', async () => {
    mountTree()
    await waitFor(() => expect(names()).toEqual(['乙.md', '做官网.md', '甲.md']))
    const row = (name: string) => screen.getByRole('button', { name }).parentElement!
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(row('乙.md'), { dataTransfer })
    fireEvent.dragOver(row('甲.md'), { dataTransfer })
    fireEvent.drop(row('甲.md'), { dataTransfer })
    await waitFor(() => expect(called('order')).toBe(true))
    expect(bodyOf('order')).toEqual({ owner: 'writer', folder: '/p', order: ['W', 'A', 'B'], sort: 'custom' })
  })

  it('往上拖放在目标之前；拖到自己身上不保存', async () => {
    mountTree()
    await waitFor(() => expect(names()).toEqual(['乙.md', '做官网.md', '甲.md']))
    const row = (name: string) => screen.getByRole('button', { name }).parentElement!
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(row('甲.md'), { dataTransfer })
    fireEvent.drop(row('甲.md'), { dataTransfer })
    expect(called('order')).toBe(false)
    fireEvent.dragStart(row('甲.md'), { dataTransfer })
    fireEvent.drop(row('乙.md'), { dataTransfer })
    await waitFor(() => expect(called('order')).toBe(true))
    expect(bodyOf('order').order).toEqual(['A', 'B', 'W'])
  })

  it('同级拖动区分上下边缘排序与中部移入文件夹；跨类型排序自动开启混排与自定义', async () => {
    const moveRequest = vi.fn()
    const files = [item('甲夹', 'folder'), item('乙夹', 'folder'), item('文档.md')]
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({ children: [{ 名: '甲夹', 类型: '文件夹', 路径: '/p/甲夹' }, { 名: '乙夹', 类型: '文件夹', 路径: '/p/乙夹' }, doc('文档.md', 'D')], order: [], mix: false, sort: 'name_asc' })
      : reply({ changed: true }))
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileMoveContext.Provider value={{ request: moveRequest, version: 0 }}>
          <FileTree files={files} contextKey="drag-zones" onOpenFile={vi.fn()} loadFolder={async () => []} />
        </FileMoveContext.Provider>
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(names()).toEqual(['甲夹 文件夹', '乙夹 文件夹', '文档.md']))
    const row = (name: string) => screen.getByRole('button', { name }).parentElement!
    const rect = { top: 100, bottom: 140, left: 0, right: 200, width: 200, height: 40, x: 0, y: 100, toJSON: () => ({}) }
    Object.defineProperty(row('甲夹 文件夹'), 'getBoundingClientRect', { value: () => rect })
    Object.defineProperty(row('乙夹 文件夹'), 'getBoundingClientRect', { value: () => rect })
    Object.defineProperty(row('文档.md'), 'getBoundingClientRect', { value: () => rect })
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    const drag = (type: 'dragover' | 'drop', clientY: number) =>
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientY }), { dataTransfer })

    // 拖到文件夹中部（30%–70%）：触发移入文件夹。
    fireEvent.dragStart(row('甲夹 文件夹'), { dataTransfer })
    fireEvent(row('乙夹 文件夹'), drag('dragover', 120))
    expect(row('乙夹 文件夹').classList.contains('is-drop')).toBe(true)
    expect(row('乙夹 文件夹').classList.contains('is-reorder')).toBe(false)

    // 拖到文件夹下缘（>70%）：触发排序到它后面，取消移入。
    fireEvent(row('乙夹 文件夹'), drag('dragover', 136))
    expect(row('乙夹 文件夹').classList.contains('is-reorder-after')).toBe(true)
    expect(row('乙夹 文件夹').classList.contains('is-drop')).toBe(false)
    fireEvent(row('乙夹 文件夹'), drag('drop', 136))
    await waitFor(() => expect(called('order')).toBe(true))
    expect(moveRequest).not.toHaveBeenCalled()
    expect(bodyOf('order')).toEqual({ owner: 'writer', folder: '/p', order: ['乙夹', '甲夹', 'D'], sort: 'custom' })

    // 拖到文件下缘：跨文件/文件夹边界，自动开启混排并切到自定义。
    fetchMock.mockClear()
    fireEvent.dragStart(row('甲夹 文件夹'), { dataTransfer })
    fireEvent(row('文档.md'), drag('dragover', 136))
    expect(row('文档.md').classList.contains('is-reorder-after')).toBe(true)
    fireEvent(row('文档.md'), drag('drop', 136))
    await waitFor(() => expect(called('order')).toBe(true))
    expect(bodyOf('order')).toEqual({ owner: 'writer', folder: '/p', order: ['乙夹', 'D', '甲夹'], sort: 'custom', mix: true })
  })

  it('混合文档行（含同名子目录）支持拖入中部移入子目录、边缘排序，且禁止拖入自身子目录', async () => {
    const moveRequest = vi.fn()
    const files = [item('初三 沈知远', 'folder'), item('初三 沈知远.md'), item('专项练习.dbase'), item('初三 陆一鸣.md')]
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({
        children: [
          doc('初三 陆一鸣.md', 'L'),
          doc('初三 沈知远.md', 'S', true),
          { 名: '初三 沈知远', 类型: '文件夹', 路径: '/p/初三 沈知远', 绑定文档: '初三 沈知远.md' },
          doc('专项练习.dbase', 'D'),
        ],
        order: [],
        mix: false,
        sort: 'name_asc',
      })
      : reply({ changed: true }))
    const loadFolder = vi.fn(async (path: string) => path === '/p/初三 沈知远' ? [item('课后反馈', 'folder', '/p/初三 沈知远')] : [])
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileMoveContext.Provider value={{ request: moveRequest, version: 0 }}>
          <FileTree files={files} contextKey="hybrid-drag" onOpenFile={vi.fn()} loadFolder={loadFolder} />
        </FileMoveContext.Provider>
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: '展开 初三 沈知远.md 的子文档' })).toBeTruthy())
    const row = (name: string) => screen.getByRole('button', { name }).parentElement!
    const rect = { top: 100, bottom: 140, left: 0, right: 200, width: 200, height: 40, x: 0, y: 100, toJSON: () => ({}) }
    for (const name of ['初三 沈知远.md', '专项练习.dbase', '初三 陆一鸣.md']) {
      Object.defineProperty(row(name), 'getBoundingClientRect', { value: () => rect })
    }
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    const drag = (type: 'dragover' | 'drop', clientY: number) =>
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientY }), { dataTransfer })

    // 拖到混合文档行中部（30%–70%）：移入同名子目录。
    fireEvent.dragStart(row('专项练习.dbase'), { dataTransfer })
    fireEvent(row('初三 沈知远.md'), drag('dragover', 120))
    expect(row('初三 沈知远.md').classList.contains('is-drop')).toBe(true)
    expect(row('初三 沈知远.md').classList.contains('is-reorder')).toBe(false)
    fireEvent(row('初三 沈知远.md'), drag('drop', 120))
    expect(moveRequest).toHaveBeenCalledWith(expect.objectContaining({ path: '/p/专项练习.dbase' }), { into: '/p/初三 沈知远' })

    // 拖到混合文档行上缘（<30%）：排序到它前面。
    moveRequest.mockClear()
    fireEvent.dragStart(row('专项练习.dbase'), { dataTransfer })
    fireEvent(row('初三 沈知远.md'), drag('dragover', 104))
    expect(row('初三 沈知远.md').classList.contains('is-reorder-before')).toBe(true)
    expect(row('初三 沈知远.md').classList.contains('is-drop')).toBe(false)

    // 禁止把混合文档行拖入自身或自身同名子目录内。
    fireEvent.dragStart(row('初三 沈知远.md'), { dataTransfer })
    fireEvent(row('初三 沈知远.md'), drag('dragover', 120))
    expect(row('初三 沈知远.md').classList.contains('is-drop')).toBe(false)
    fireEvent(row('初三 沈知远.md'), drag('drop', 120))
    expect(moveRequest).not.toHaveBeenCalled()

    // 展开后禁止把自身拖入自己的子文件夹，且禁止把直接子项再拖回该混合文档行。
    fireEvent.click(screen.getByRole('button', { name: '展开 初三 沈知远.md 的子文档' }))
    const subFolder = await screen.findByRole('button', { name: '课后反馈 文件夹' })
    Object.defineProperty(subFolder.parentElement!, 'getBoundingClientRect', { value: () => rect })
    fireEvent.dragStart(row('初三 沈知远.md'), { dataTransfer })
    fireEvent(subFolder.parentElement!, drag('dragover', 120))
    expect(subFolder.parentElement!.classList.contains('is-drop')).toBe(false)
    fireEvent(subFolder.parentElement!, drag('drop', 120))
    expect(moveRequest).not.toHaveBeenCalled()

    fireEvent.dragStart(subFolder.parentElement!, { dataTransfer })
    fireEvent(row('初三 沈知远.md'), drag('dragover', 120))
    expect(row('初三 沈知远.md').classList.contains('is-drop')).toBe(false)
    fireEvent(row('初三 沈知远.md'), drag('drop', 120))
    expect(moveRequest).not.toHaveBeenCalled()
  })

  it('在混合文档行（含同名子目录）新建数据库/文档/文件夹时落在其子目录，普通文件仍落在父目录', async () => {
    const request = vi.fn()
    const loadFolder = vi.fn(async () => [])
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({
        children: [
          doc('初三 沈知远.md', 'S', true),
          { 名: '初三 沈知远', 类型: '文件夹', 路径: '/p/初三 沈知远', 绑定文档: '初三 沈知远.md' },
          doc('普通文档.md', 'N'),
        ],
        order: [],
      })
      : reply({}))
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <BaseScope.Provider value={{ owner: 'writer', projectId: 'p1', people: [] }}>
          <FileMoveContext.Provider value={{ request: vi.fn(), version: 0 }}>
            <FileCreateContext.Provider value={{ request, version: 0, canCreateFolder: true }}>
              <FileTree files={[item('初三 沈知远', 'folder'), item('初三 沈知远.md'), item('普通文档.md')]} contextKey="hybrid-create" onOpenFile={vi.fn()} loadFolder={loadFolder} />
            </FileCreateContext.Provider>
          </FileMoveContext.Provider>
        </BaseScope.Provider>
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: '展开 初三 沈知远.md 的子文档' })).toBeTruthy())

    openMenu('初三 沈知远.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '新建数据库' }))
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/p/初三 沈知远', kind: 'folder' }), 'base')
    await waitFor(() => expect(loadFolder).toHaveBeenCalledWith('/p/初三 沈知远'))

    openMenu('初三 沈知远.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '新建文档' }))
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/p/初三 沈知远', kind: 'folder' }), 'document')

    openMenu('初三 沈知远.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '新建文件夹' }))
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/p/初三 沈知远', kind: 'folder' }), 'folder')

    openMenu('普通文档.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '新建数据库' }))
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/p', kind: 'folder' }), 'base')
  })

  it('半展开的 .dbase 中直接打开的带子目录文档仍渲染为混合文档行，不触发全量 loadFolder', async () => {
    const loadFolder = vi.fn(async (path: string) => path === '/p/06 学生管理/初三 沈知远'
      ? [item('课后反馈', 'folder', '/p/06 学生管理/初三 沈知远')]
      : [])
    fetchMock.mockImplementation(async (url, init) => {
      if (url !== route('children')) return reply({})
      const body = JSON.parse(String(init?.body ?? '{}'))
      if (body.folder === '/p') {
        return reply({
          children: [
            doc('06 学生管理.dbase', 'DB', true),
            { 名: '06 学生管理', 类型: '文件夹', 路径: '/p/06 学生管理', 绑定文档: '06 学生管理.dbase' },
          ],
          order: [],
        })
      }
      if (body.folder === '/p/06 学生管理') {
        return reply({
          children: [
            doc('初三 沈知远.md', 'S', true),
            { 名: '初三 沈知远', 类型: '文件夹', 路径: '/p/06 学生管理/初三 沈知远', 绑定文档: '初三 沈知远.md' },
            doc('普通.md', 'P', false),
          ],
          order: [],
        })
      }
      return reply({ children: [], order: [] })
    })
    const { container } = render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileTree
          files={[item('06 学生管理', 'folder'), item('06 学生管理.dbase')]}
          selectedPath="/p/06 学生管理/初三 沈知远.md"
          openPaths={['/p/06 学生管理/初三 沈知远.md', '/p/06 学生管理/普通.md']}
          contextKey="partial-hybrid"
          onOpenFile={vi.fn()}
          loadFolder={loadFolder}
        />
      </EditorAssetContext.Provider>,
    )

    // 等元数据补齐后，初三 沈知远.md 应渲染为带 md 角标与展开箭头的混合文档行
    expect(await screen.findByRole('button', { name: '展开 初三 沈知远.md 的子文档' })).toBeTruthy()
    const mergedBtn = screen.getByRole('button', { name: '初三 沈知远.md' })
    expect(mergedBtn.querySelector('.hl-file-tree-icon.is-doc-folder .hl-file-tree-badge')?.textContent).toBe('md')
    expect(mergedBtn.getAttribute('aria-current')).toBe('page')

    // 普通.md 没有同名子目录，仍保持普通文件图标且无展开箭头
    const plainBtn = screen.getByRole('button', { name: '普通.md' })
    expect(plainBtn.querySelector('.hl-file-tree-icon.is-doc-folder')).toBeNull()
    expect(screen.queryByRole('button', { name: '展开 普通.md 的子文档' })).toBeNull()

    // 06 学生管理.dbase 保持半展开，不调用 loadFolder('/p/06 学生管理')
    expect(container.querySelectorAll('.hl-file-tree-partial-chevron')).toHaveLength(1)
    expect(loadFolder).not.toHaveBeenCalledWith('/p/06 学生管理')

    // 点击展开箭头可以正常读取子目录
    fireEvent.click(screen.getByRole('button', { name: '展开 初三 沈知远.md 的子文档' }))
    expect(await screen.findByRole('button', { name: '课后反馈 文件夹' })).toBeTruthy()
    expect(loadFolder).toHaveBeenCalledWith('/p/06 学生管理/初三 沈知远')
  })

  it('根目录空白处右键菜单与文件夹菜单一致，提供混排开关、排序方式与复制路径/名称（不再放顶部按钮）', async () => {
    let mix = false
    fetchMock.mockImplementation(async (url, init) => {
      if (url === route('order')) {
        const body = JSON.parse(String(init?.body ?? '{}'))
        if (typeof body.mix === 'boolean') mix = body.mix
        return reply({ changed: true })
      }
      return url === route('children')
        ? reply({ children: [doc('文档.md', 'D'), { 名: '资料', 类型: '文件夹', 路径: '/p/资料' }], order: [], mix, sort: 'name_asc' })
        : reply({ changed: true })
    })
    const { container } = render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileWorkspacePanel path="/p" contextKey="sort-ui" files={[item('资料', 'folder'), item('文档.md')]} onOpenFile={vi.fn()} loadFolder={async () => []} />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(called('children')).toBe(true))
    expect(screen.queryByRole('button', { name: '排序' })).toBeNull()
    expect(screen.queryByRole('button', { name: '新建' })).toBeNull()
    expect(screen.queryByRole('button', { name: '新建文档' })).toBeNull()

    const blankArea = container.querySelector('.wl-scroll')!
    fireEvent.contextMenu(blankArea)
    const mixItem = await screen.findByRole('menuitemcheckbox', { name: '文件夹和文件混排' })
    expect(mixItem.getAttribute('aria-checked')).toBe('false')
    expect(mixItem.classList.contains('is-off')).toBe(true)
    expect(mixItem.textContent).toContain('未启用')
    expect(mixItem.querySelector('.lucide-folders')).not.toBeNull()
    expect(screen.getByRole('menuitem', { name: '复制路径' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: '复制名称' })).toBeTruthy()
    fireEvent.click(mixItem)
    await waitFor(() => expect(called('order')).toBe(true))
    expect(bodyOf('order')).toEqual({ owner: 'writer', folder: '/p', mix: true })
    await waitFor(() => expect(fetchMock.mock.calls.filter(call => call[0] === route('children')).length).toBeGreaterThanOrEqual(2))

    fetchMock.mockClear()
    fireEvent.contextMenu(blankArea)
    const mixOnItem = await screen.findByRole('menuitemcheckbox', { name: '文件夹和文件混排' })
    expect(mixOnItem.getAttribute('aria-checked')).toBe('true')
    expect(mixOnItem.classList.contains('is-on')).toBe(true)
    expect(mixOnItem.textContent).toContain('已启用')
    expect(mixOnItem.querySelector('.lucide-shuffle')).not.toBeNull()
    const subTrigger = await screen.findByRole('menuitem', { name: '排序方式' })
    fireEvent.keyDown(subTrigger, { key: 'ArrowRight' })
    const mtimeItem = await screen.findByRole('menuitemcheckbox', { name: '修改时间（最新优先）' })
    expect(mtimeItem.querySelector('.lucide-clock-arrow-down')).not.toBeNull()
    fireEvent.click(mtimeItem)
    await waitFor(() => expect(called('order')).toBe(true))
    expect(bodyOf('order')).toEqual({ owner: 'writer', folder: '/p', sort: 'mtime_desc' })
  })

  it('后端为旧版插件返回 HTTP 422 时显示明确升级提示', async () => {
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({ children: [doc('文档.md', 'D')], order: [] })
      : reply({ detail: [{ type: 'missing', loc: ['body', 'order'] }] }, 422))
    const { container } = render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileWorkspacePanel path="/p" contextKey="sort-422" files={[item('文档.md')]} onOpenFile={vi.fn()} loadFolder={async () => []} />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(called('children')).toBe(true))
    fireEvent.contextMenu(container.querySelector('.wl-scroll')!)
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: '文件夹和文件混排' }))
    expect((await screen.findByRole('alert')).textContent).toContain('插件版本较旧，不支持排序/混排选项')
  })

  it('“添加子文档”先建同名文件夹，展开它，再在里面新建文档；没有新建入口或不是 Markdown 时不出现', async () => {
    const children = [doc('甲.md', 'A'), doc('图.png', '图.png')]
    fetchMock.mockImplementation(async url => url === route('children') ? reply({ children, order: [] }) : url === route('subfolder') ? reply({ folder: '/p/甲' }) : reply({}))
    const request = vi.fn()
    const loadFolder = vi.fn(async () => [])
    render(<EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
      <FileMoveContext.Provider value={{ request: vi.fn(), version: 0 }}>
        <FileCreateContext.Provider value={{ request, version: 0 }}>
          <FileTree files={[item('甲.md'), item('图.png')]} contextKey="x" onOpenFile={vi.fn()} loadFolder={loadFolder} />
        </FileCreateContext.Provider>
      </FileMoveContext.Provider>
    </EditorAssetContext.Provider>)
    await waitFor(() => expect(called('children')).toBe(true))
    openMenu('图.png')
    expect(screen.queryByRole('menuitem', { name: '添加子文档' })).toBeNull()
    cleanup()
    render(<EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
      <FileMoveContext.Provider value={{ request: vi.fn(), version: 0 }}>
        <FileCreateContext.Provider value={{ request, version: 0 }}>
          <FileTree files={[item('甲.md')]} contextKey="x" onOpenFile={vi.fn()} loadFolder={loadFolder} />
        </FileCreateContext.Provider>
      </FileMoveContext.Provider>
    </EditorAssetContext.Provider>)
    await waitFor(() => expect(called('children')).toBe(true))
    openMenu('甲.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '添加子文档' }))
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    expect(bodyOf('subfolder')).toEqual({ owner: 'writer', document: '/p/甲.md' })
    expect(request.mock.calls[0][0]).toMatchObject({ path: '/p/甲', kind: 'folder' })
    expect(request.mock.calls[0][1]).toBe('document')
    expect(loadFolder).toHaveBeenCalledWith('/p/甲')
  })

  it('没有新建入口时不提供“添加子文档”', async () => {
    mountTree()
    await waitFor(() => expect(names()).toHaveLength(3))
    openMenu('甲.md')
    expect(screen.queryByRole('menuitem', { name: '添加子文档' })).toBeNull()
  })

  it('复制：整体复制到同一位置的新名字，完成后通知目录重读', async () => {
    const { changed } = mountTree()
    await waitFor(() => expect(names()).toHaveLength(3))
    openMenu('做官网.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '复制（含子文档）…' }))
    const input = await screen.findByLabelText('副本名称') as HTMLInputElement
    expect(input.value).toBe('做官网 副本.md')
    fireEvent.change(input, { target: { value: '做官网2.md' } })
    fetchMock.mockImplementation(async () => reply({ 换编号: 2 }))
    fireEvent.click(screen.getByRole('button', { name: '复制' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    expect(bodyOf('copy')).toEqual({ owner: 'writer', source: '/p/做官网.md', target: '/p/做官网2.md' })
  })

  it('复制：名字不能含斜杠或和原来相同，服务端的拒绝原因原样显示', async () => {
    mountTree()
    await waitFor(() => expect(names()).toHaveLength(3))
    openMenu('乙.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '复制（含子文档）…' }))
    const input = await screen.findByLabelText('副本名称') as HTMLInputElement
    const submit = screen.getByRole('button', { name: '复制' }) as HTMLButtonElement
    fireEvent.change(input, { target: { value: 'a/b.md' } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(input, { target: { value: '乙.md' } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(input, { target: { value: '甲.md' } })
    fetchMock.mockImplementation(async () => reply({ detail: '目标位置已经有同名的文件或文件夹。' }, 409))
    fireEvent.click(submit)
    expect(await screen.findByText('目标位置已经有同名的文件或文件夹。')).toBeTruthy()
  })

  it('回收：被引用时先列出引用者，确认后才带 force 执行', async () => {
    const { changed } = mountTree()
    await waitFor(() => expect(names()).toHaveLength(3))
    openMenu('甲.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '移入回收站…' }))
    fetchMock.mockImplementation(async () => reply({ needsConfirm: true, referrers: ['/p/引用.md'], items: ['/p/甲.md'] }))
    fireEvent.click(await screen.findByRole('button', { name: '移入回收站' }))
    expect(await screen.findByText(/1 篇文档引用了它/)).toBeTruthy()
    expect(screen.getByText('引用.md')).toBeTruthy()
    expect(changed).not.toHaveBeenCalled()
    expect(bodyOf('trash').force).toBe(false)
    fetchMock.mockImplementation(async () => reply({ needsConfirm: false, trashed: ['/p/.trash/甲.md'], referrers: ['/p/引用.md'] }))
    fireEvent.click(screen.getByRole('button', { name: '仍然移入回收站' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    expect(bodyOf('trash')).toEqual({ owner: 'writer', path: '/p/甲.md', force: true })
  })

  it('插件不可用时树照常显示，不出现整理类菜单项之外的错误', async () => {
    fetchMock.mockResolvedValue(reply({ detail: 'Not Found' }, 404))
    render(<EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}><FileTree files={[item('乙.md'), item('甲.md'), item('_config.yaml')]} contextKey="x" onOpenFile={vi.fn()} /></EditorAssetContext.Provider>)
    await waitFor(() => expect(called('children')).toBe(true))
    expect(names()).toEqual(['乙.md', '甲.md', '_config.yaml'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('非项目（没有项目编号）完全不请求整理接口', async () => {
    render(<EditorAssetContext.Provider value={{ owner: 'writer' }}><FileTree files={[item('乙.md')]} contextKey="x" onOpenFile={vi.fn()} /></EditorAssetContext.Provider>)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('大目录分批渲染并支持按选中项自动展开到对应批次；重复的 children 结果不会触发无意义刷新', async () => {
    const fileNames = () => screen.getAllByRole('button').filter(button => button.classList.contains('hl-file-tree-entry') && !button.classList.contains('hl-file-tree-more')).map(button => button.getAttribute('aria-label'))
    const many = Array.from({ length: 260 }, (_, index) => item(`item-${String(index).padStart(3, '0')}.md`))
    const children = many.map((file, index) => doc(file.name, `ID${index}`))
    fetchMock.mockImplementation(async url => url === route('children') ? reply({ children, order: [] }) : reply({}))
    const { rerender } = render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileTree files={many} contextKey="large-dir" onOpenFile={vi.fn()} refreshSignal={0} />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(called('children')).toBe(true))
    expect(fileNames()).toHaveLength(200)
    expect(screen.getByRole('button', { name: '显示更多（还有 60 项）' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'item-245.md' })).toBeNull()

    // 刷新信号变化但后端返回同样内容，仍保持分批状态且不丢交互。
    rerender(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileTree files={many} contextKey="large-dir" onOpenFile={vi.fn()} refreshSignal={1} />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(fetchMock.mock.calls.filter(call => call[0] === route('children')).length).toBeGreaterThanOrEqual(2))
    expect(fileNames()).toHaveLength(200)

    // 选中项位于第 246 项时自动扩展到覆盖它的批次。
    rerender(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileTree files={many} contextKey="large-dir" selectedPath="/p/item-245.md" onOpenFile={vi.fn()} refreshSignal={1} />
      </EditorAssetContext.Provider>,
    )
    expect(screen.getByRole('button', { name: 'item-245.md' })).toBeTruthy()
    expect(fileNames()).toHaveLength(260)
    expect(screen.queryByRole('button', { name: /显示更多/ })).toBeNull()
  })

  it('大目录点击“显示更多”追加后续项', async () => {
    const fileNames = () => screen.getAllByRole('button').filter(button => button.classList.contains('hl-file-tree-entry') && !button.classList.contains('hl-file-tree-more')).map(button => button.getAttribute('aria-label'))
    const many = Array.from({ length: 240 }, (_, index) => item(`note-${String(index).padStart(3, '0')}.md`))
    fetchMock.mockImplementation(async url => url === route('children') ? reply({ children: many.map((file, i) => doc(file.name, `N${i}`)), order: [] }) : reply({}))
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileTree files={many} contextKey="large-more" onOpenFile={vi.fn()} />
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(called('children')).toBe(true))
    expect(fileNames()).toHaveLength(200)
    fireEvent.click(screen.getByRole('button', { name: '显示更多（还有 40 项）' }))
    expect(fileNames()).toHaveLength(240)
  })
})

describe('引用面板', () => {
  const path = '/p/资料/目标.md'
  const open = async (onOpen = vi.fn()) => {
    render(<DocLinks target={{ projectId: 'p1', owner: 'writer' }} root="/p" path={path} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: '引用' }))
    return onOpen
  }
  const data = (links: unknown[] = [], records: unknown[] = []) => fetchMock.mockImplementation(async url =>
    url === route('backlinks') ? reply({ documents: ['/p/笔记.md', '/p/别的/总览.md'] })
      : url === route('outgoing') ? reply({ links })
        : url === route('journal') ? reply({ records })
          : url === route('links/fix') ? reply({ updated: [{}] }) : reply({}))

  it('列出被谁引用，点击打开那篇文档', async () => {
    data()
    const onOpen = await open()
    expect(await screen.findByText('被 2 篇文档引用')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '别的/总览.md' }))
    expect(onOpen).toHaveBeenCalledWith('/p/别的/总览.md')
  })

  it('本文链接的状态：过期显示新位置，只在点按钮后才更新本文', async () => {
    data([{ 写法: '旧名.md', id: 'X1', 状态: '路径过期', 路径: '/p/资料/新名.md' }, { 写法: '没有.md', 状态: '断开' }, { 写法: '总览.md', 状态: '正常', 路径: '/p/总览.md' }])
    await open()
    expect(await screen.findByText('路径过期（按编号找到了它）')).toBeTruthy()
    expect(screen.getByText('找不到目标')).toBeTruthy()
    expect(screen.getByText('资料/新名.md')).toBeTruthy()
    expect(called('links/fix')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '更新本文里 1 个过期路径' }))
    await waitFor(() => expect(called('links/fix')).toBe(true))
    expect(bodyOf('links/fix')).toEqual({ owner: 'writer', documents: [path] })
  })

  it('只显示与本文有关的自动改动', async () => {
    data([], [
      { 时间: 1_700_000_000_000, 操作: '同名跟随', 结果: 'ok', 文档: path, 文件夹: '/p/资料/目标' },
      { 时间: 1_700_000_100_000, 操作: '补编号', 结果: 'ok', 路径: '/p/别的.md', id: 'Z' },
    ])
    await open()
    const section = (await screen.findByText('与本文有关的自动改动')).closest('section')!
    expect(within(section).getAllByRole('listitem')).toHaveLength(1)
    expect(section.textContent).toContain('同名跟随')
    expect(section.textContent).not.toContain('补编号')
  })

  it('说明与路径的整理函数', () => {
    expect(describeRecord({ 时间: 1, 操作: '移动', 源: '/p/a.md', 目标: '/p/b/a.md' }, '/p')).toBe('移动：a.md → b/a.md')
    expect(recordsAbout([{ 时间: 1, 操作: 'x', 路径: '/p/a.md' }, { 时间: 2, 操作: 'y', 路径: '/p/b.md' }], '/p/a.md')).toHaveLength(1)
  })

  it('接口失败时给出原因，不显示空面板', async () => {
    fetchMock.mockResolvedValue(reply({ detail: 'Not Found' }, 404))
    await open()
    expect(await screen.findByText(/版本较旧/)).toBeTruthy()
  })
})

describe('文件工作区：目录设置弹窗与文档下挂同名文件夹', () => {
  afterEach(() => {
    window.localStorage.removeItem('daydayos.tree.nestDocFolders')
    window.localStorage.removeItem('daydayos.tree.showHiddenFiles')
    window.localStorage.removeItem('daydayos.tree.showSystemFiles')
  })

  it('目录设置支持显示隐藏文件与显示系统配置文件并持久化（含展开子目录），且项目树不再显示底部隐藏项按钮', async () => {
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({ children: [], order: [] })
      : reply({}))
    const files = [
      item('资料', 'folder'),
      item('笔记.md'),
      item('.gitignore'),
      item('.trash', 'folder'),
      item('.daydayos', 'folder'),
      item('_config.yaml'),
      item('.files.jsonl'),
    ]
    const loadFolder = async () => [item('子文档.md', 'file', '/p/资料'), item('.env', 'file', '/p/资料'), item('.trash', 'folder', '/p/资料'), item('_config.yaml', 'file', '/p/资料')]
    const ui = () => (
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileWorkspacePanel contextKey="p1-vis" files={files} onOpenFile={vi.fn()} loadFolder={loadFolder} />
      </EditorAssetContext.Provider>
    )
    const { unmount } = render(ui())
    await waitFor(() => expect(called('children')).toBe(true))
    expect(screen.queryByRole('button', { name: '.gitignore' })).toBeNull()
    expect(screen.queryByRole('button', { name: '.trash 文件夹' })).toBeNull()
    expect(screen.queryByRole('button', { name: '.daydayos 文件夹' })).toBeNull()
    expect(screen.queryByRole('button', { name: '_config.yaml' })).toBeNull()
    expect(screen.queryByRole('button', { name: '.files.jsonl' })).toBeNull()
    expect(screen.queryByRole('button', { name: /隐藏项/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '资料 文件夹' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '子文档.md' })).toBeTruthy())
    expect(screen.queryByRole('button', { name: '.env' })).toBeNull()
    expect(screen.queryByRole('button', { name: '.trash 文件夹' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    const dialog = screen.getByRole('dialog', { name: '目录设置' })
    const hiddenBox = within(dialog).getByRole('checkbox', { name: /显示隐藏文件/ }) as HTMLInputElement
    const systemBox = within(dialog).getByRole('checkbox', { name: /显示系统配置文件/ }) as HTMLInputElement
    expect(hiddenBox.checked).toBe(false)
    expect(systemBox.checked).toBe(false)

    fireEvent.click(hiddenBox)
    expect(screen.getByRole('button', { name: '.gitignore' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '.env' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '.trash 文件夹' })).toBeNull()
    expect(window.localStorage.getItem('daydayos.tree.showHiddenFiles')).toBe('true')

    fireEvent.click(systemBox)
    expect(screen.getAllByRole('button', { name: '.trash 文件夹' }).length).toBe(2)
    expect(screen.getByRole('button', { name: '.daydayos 文件夹' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '_config.yaml' }).length).toBe(2)
    expect(screen.getByRole('button', { name: '.files.jsonl' })).toBeTruthy()
    expect(window.localStorage.getItem('daydayos.tree.showSystemFiles')).toBe('true')

    unmount()
    render(ui())
    await waitFor(() => expect(called('children')).toBe(true))
    expect(screen.getByRole('button', { name: '.gitignore' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '.daydayos 文件夹' })).toBeTruthy()
  })

  it('目录树底部提供设置按钮，点击弹出模态框，关闭开关后分开显示并记住设置', async () => {
    fetchMock.mockImplementation(async url => url === route('children')
      ? reply({ children: [doc('做官网.md', 'W', true)], order: [] })
      : reply({}))
    const files = [item('做官网', 'folder'), item('做官网.md')]
    const ui = () => (
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileWorkspacePanel contextKey="p1" files={files} onOpenFile={vi.fn()} loadFolder={async () => []} />
      </EditorAssetContext.Provider>
    )
    const { unmount } = render(ui())
    await waitFor(() => expect(screen.queryByRole('button', { name: '做官网 文件夹' })).toBeNull())
    expect(screen.getByRole('button', { name: '展开 做官网.md 的子文档' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: '目录设置' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    const dialog = screen.getByRole('dialog', { name: '目录设置' })
    const toggle = within(dialog).getByRole('checkbox', { name: /文档下挂同名文件夹/ }) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle)

    expect(toggle.checked).toBe(false)
    expect(screen.getByRole('button', { name: '做官网 文件夹' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '展开 做官网.md 的子文档' })).toBeNull()
    expect(window.localStorage.getItem('daydayos.tree.nestDocFolders')).toBe('false')

    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }))
    expect(screen.queryByRole('dialog', { name: '目录设置' })).toBeNull()

    unmount()
    render(ui())
    await waitFor(() => expect(called('children')).toBe(true))
    expect(screen.getByRole('button', { name: '做官网 文件夹' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect((within(screen.getByRole('dialog', { name: '目录设置' })).getByRole('checkbox', { name: /文档下挂同名文件夹/ }) as HTMLInputElement).checked).toBe(false)
  })

  it('非项目目录不显示设置按钮', () => {
    render(<FileWorkspacePanel contextKey="plain" files={[item('笔记.md')]} onOpenFile={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '设置' })).toBeNull()
    expect(screen.queryByRole('button', { name: '回收站' })).toBeNull()
  })

  it('目录树底部回收站按钮可打开弹窗，展示原路径并支持恢复', async () => {
    const changed = vi.fn()
    fetchMock.mockImplementation(async url => {
      if (url === route('children')) return reply({ children: [], order: [] })
      if (url === route('trash/list')) return reply({ items: [{ trashPath: '资料/.trash/笔记.md', trashName: '笔记.md', name: '笔记.md', relativePath: '资料/笔记.md', kind: 'file', trashedAt: 1000 }] })
      if (url === route('trash/restore')) return reply({ restored: '/p/资料/笔记.md' })
      return reply({})
    })
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileMoveContext.Provider value={{ request: vi.fn(), version: 0, changed }}>
          <FileWorkspacePanel contextKey="p1" files={[item('其他.md')]} onOpenFile={vi.fn()} />
        </FileMoveContext.Provider>
      </EditorAssetContext.Provider>,
    )
    fireEvent.click(screen.getByRole('button', { name: '回收站' }))
    const dialog = screen.getByRole('dialog', { name: '回收站' })
    expect(await within(dialog).findByText('原路径：资料/笔记.md')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '恢复' }))
    await waitFor(() => expect(called('trash/restore')).toBe(true))
    expect(bodyOf('trash/restore')).toEqual({ owner: 'writer', trashPath: '资料/.trash/笔记.md' })
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('删除绑定子文件夹时弹窗提供“仅移除子文件夹”与“连同文档一起”选项；删除文档时仅提示会连同子文件夹移除', async () => {
    const changed = vi.fn()
    fetchMock.mockImplementation(async url => {
      if (url === route('children')) {
        return reply({
          children: [
            { 名: '做官网.md', 类型: '文档', 路径: '/p/做官网.md', _id: 'W', 子文档: true },
          ],
          order: [],
        })
      }
      return reply({ needsConfirm: false, trashed: ['/p/.trash/做官网'], referrers: [] })
    })
    render(
      <EditorAssetContext.Provider value={{ owner: 'writer', projectId: 'p1' }}>
        <FileMoveContext.Provider value={{ request: vi.fn(), version: 0, changed }}>
          <FileTree files={[item('做官网', 'folder'), item('做官网.md')]} contextKey="trash-pair" onOpenFile={vi.fn()} nestDocFolders={false} />
        </FileMoveContext.Provider>
      </EditorAssetContext.Provider>,
    )
    await waitFor(() => expect(called('children')).toBe(true))

    openMenu('做官网.md')
    fireEvent.click(screen.getByRole('menuitem', { name: '移入回收站…' }))
    const docDialog = screen.getByRole('dialog', { name: '移入回收站' })
    expect(docDialog.textContent).toContain('将连同关联的子文件夹一同移入回收站')
    expect(within(docDialog).queryByRole('button', { name: '仅移除子文件夹' })).toBeNull()
    expect(within(docDialog).getByRole('button', { name: '移入回收站' })).toBeTruthy()
    fireEvent.click(within(docDialog).getByRole('button', { name: '取消' }))

    openMenu('做官网 文件夹')
    fireEvent.click(screen.getByRole('menuitem', { name: '移入回收站…' }))
    const folderDialog = screen.getByRole('dialog', { name: '移入回收站' })
    expect(within(folderDialog).getByRole('button', { name: '连同文档一起' })).toBeTruthy()
    fireEvent.click(within(folderDialog).getByRole('button', { name: '仅移除子文件夹' }))
    await waitFor(() => expect(called('trash')).toBe(true))
    expect(bodyOf('trash')).toEqual({ owner: 'writer', path: '/p/做官网', force: false, onlyFolder: true })
    expect(changed).toHaveBeenCalledTimes(1)
  })
})

describe('新建数据库弹窗', () => {
  it('直接在当前目录创建 .dbase 文件，不再套一层同名文件夹', async () => {
    const onCreate = vi.fn(async () => undefined)
    render(<CreateDialog kind="base" folder="/p/资料" onCreate={onCreate} onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: '文件名' }), { target: { value: '任务' } })
    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    expect(onCreate.mock.calls[0][0]).toBe('/p/资料/任务.dbase')
  })
})

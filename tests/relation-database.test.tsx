// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { parseBase, stringifyBase } from '@type32/obsidian-bases-parser'
import BaseView from '../src/features/bases/BaseView'
import { BaseScope } from '../src/features/bases/context'
import { resetDbaseQueryCache } from '../src/features/bases/data/query'
import { resetVaultCache } from '../src/features/bases/data/useVault'
import { buildVault, type ScanFile } from '../src/features/bases/data/vault'
import { FieldEditor } from '../src/features/bases/fields/FieldEditor'
import { buildCatalog } from '../src/features/bases/model/properties'
import { relationCandidatePaths } from '../src/features/bases/model/relations'
import { readSchema, updateField } from '../src/features/bases/model/schema'
import { SessionContext, type BaseSession } from '../src/features/bases/session'

const note = (path: string, frontmatter = ''): ScanFile => ({
  path, size: 10, ctime: 1000, mtime: 2000, frontmatter, tags: [], links: [], embeds: [],
})
const dbFile = (path: string, id?: string): ScanFile => ({
  path, size: 10, ctime: 1000, mtime: 2000, ...id ? { id } : {},
})

afterEach(() => {
  cleanup()
  resetVaultCache()
  resetDbaseQueryCache()
  vi.unstubAllGlobals()
})

describe('relation database + view 支持', () => {
  it('readSchema / writeField 往返保留 database、view 与兼容 folder，不丢失字段', () => {
    const raw = `schema:
  version: 1
  properties:
    - name: 客户
      type: relation
      database: '[客户档案](../客户/客户档案.dbase "id:01MAGZYW1MKJ9E77")'
      view: v_active
      folder: ./兼容客户
      reverse: 关联订单
    - name: 文本
      type: text
views:
  - type: table
    name: 表格
`
    const parsed = parseBase(raw).base!
    const fields = readSchema(parsed)!
    expect(fields[0]).toMatchObject({
      name: '客户',
      type: 'relation',
      database: '[客户档案](../客户/客户档案.dbase "id:01MAGZYW1MKJ9E77")',
      view: 'v_active',
      folder: './兼容客户',
      reverse: '关联订单',
    })
    const updated = updateField('客户', { hidden: 'empty' })(parsed)
    const serialized = stringifyBase(updated)
    const reparsed = readSchema(parseBase(serialized).base!)!
    expect(reparsed[0]).toMatchObject({
      database: '[客户档案](../客户/客户档案.dbase "id:01MAGZYW1MKJ9E77")',
      view: 'v_active',
      folder: './兼容客户',
      reverse: '关联订单',
      hidden: 'empty',
    })
  })

  it('relationCandidatePaths 严格按目标 .dbase 与 view 筛选候选，缺失/出错/未设置时回退 folder', () => {
    const vault = buildVault({
      root: '/proj',
      folders: ['客户', '其他'],
      files: [
        dbFile('客户/客户档案.dbase', '01CUSTDB'),
        dbFile('订单/订单表.dbase', '01ORDDB'),
        note('客户/活跃甲.md', '状态: 活跃\n'),
        note('客户/流失乙.md', '状态: 流失\n'),
        note('其他/无关丙.md', '状态: 活跃\n'),
        note('订单/订单1.md', ''),
      ],
      truncated: false, unread: 0,
    })
    const customerDb = parseBase(`_id: 01CUSTDB
schema:
  version: 1
  properties: []
  sources:
    - 客户
filters:
  and:
    - file.ext == "md"
views:
  - type: table
    name: 全部客户
    id: v_all
  - type: table
    name: 活跃客户
    id: v_active
    filters:
      and:
        - note["状态"] == "活跃"
`).base!
    const dbMap = new Map([['客户/客户档案.dbase', { base: customerDb }]])

    // 目标数据库（无视图限制）
    expect(relationCandidatePaths(vault, {
      type: 'relation',
      database: '[客户档案](../客户/客户档案.dbase "id:01CUSTDB")',
      folder: '其他',
    }, '订单/订单表.dbase', dbMap, undefined, '订单/订单1.md').sort()).toEqual(['客户/活跃甲.md', '客户/流失乙.md'])

    // 目标数据库 + 视图 id 限制
    expect(relationCandidatePaths(vault, {
      type: 'relation',
      database: '../客户/客户档案.dbase',
      view: 'v_active',
      folder: '其他',
    }, '订单/订单表.dbase', dbMap, undefined, '订单/订单1.md')).toEqual(['客户/活跃甲.md'])

    // 目标数据库 + 视图 name 限制
    expect(relationCandidatePaths(vault, {
      type: 'relation',
      database: '../客户/客户档案.dbase',
      view: '活跃客户',
    }, '订单/订单表.dbase', dbMap, undefined, '订单/订单1.md')).toEqual(['客户/活跃甲.md'])

    // 目标数据库缺失 -> 回退 legacy folder（不崩溃）
    expect(relationCandidatePaths(vault, {
      type: 'relation',
      database: './不存在.dbase',
      folder: '其他',
    }, '订单/订单表.dbase', dbMap, undefined, '订单/订单1.md')).toEqual(['其他/无关丙.md'])

    // 未设置 database -> 使用 legacy folder
    expect(relationCandidatePaths(vault, {
      type: 'relation',
      folder: '其他',
    }, '订单/订单表.dbase', dbMap, undefined, '订单/订单1.md')).toEqual(['其他/无关丙.md'])

    // 自引用 -> 回退 legacy folder（不崩溃、不循环）
    expect(relationCandidatePaths(vault, {
      type: 'relation',
      database: './订单表.dbase',
      folder: '其他',
    }, '订单/订单表.dbase', dbMap, undefined, '订单/订单1.md')).toEqual(['其他/无关丙.md'])
  })

  it('FieldEditor 支持选择关联数据库与限定视图，并保存带 _id 链接或相对路径', async () => {
    const customerDbText = `_id: 01CUSTDB
schema:
  version: 1
  properties: []
  sources:
    - 客户
views:
  - type: table
    name: 全部客户
    id: v_all
  - type: table
    name: 活跃客户
    id: v_active
`
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', vi.fn((input: string) => {
      const url = String(input)
      if (url.startsWith('/api/fs/read-text')) {
        const target = new URL(url, 'http://x').searchParams.get('path')
        if (target === '/proj/客户/客户档案.dbase') return reply({ text: customerDbText })
      }
      return reply({}, 404)
    }))

    const vault = buildVault({
      root: '/proj',
      folders: ['客户', '订单'],
      files: [
        dbFile('订单/订单表.dbase', '01ORDDB'),
        dbFile('客户/客户档案.dbase', '01CUSTDB'),
        dbFile('订单/无编号.dbase'),
        note('客户/甲.md'),
      ],
      truncated: false, unread: 0,
    })
    let currentBase = parseBase(`schema:
  version: 1
  properties:
    - name: 客户
      type: relation
views:
  - type: table
    name: 表格
`).base!
    const rerender = (renderFn: ReturnType<typeof render>['rerender']) => {
      const session: BaseSession = {
        base: currentBase,
        dbPath: '订单/订单表.dbase',
        view: currentBase.views![0],
        result: { rows: [], groups: [], errors: [], total: 0 } as unknown as BaseSession['result'],
        vault,
        catalog: buildCatalog(currentBase, vault),
        owner: 'default',
        errors: new Map(),
        editable: true,
        movable: true,
        configure: change => {
          currentBase = change(currentBase)
          rerender(renderFn)
        },
        locked: false,
        setMeta: vi.fn(),
        defaultSourceFolder: '订单/订单表',
        sourceFolders: ['订单/订单表'],
        sourceWarnings: [],
        sourceOf: () => undefined,
        canUndo: false,
        canRedo: false,
        undo: async () => undefined,
        redo: async () => undefined,
        importRecords: async () => 0,
        addField: vi.fn(),
        renameOption: async () => undefined,
        renameFieldKey: async () => ({ updated: 0, skipped: 0, failed: 0 }),
        recordPaths: () => [],
        update: async () => undefined,
        create: async () => undefined,
        templates: [],
        templatesSupported: false,
        createFromTemplate: async () => undefined,
        createTemplate: async () => undefined,
        openTemplateEditor: vi.fn(),
        saveRecordAsTemplate: async () => undefined,
        renameTemplate: async () => undefined,
        setTemplateRepeat: async () => undefined,
        removeTemplate: async () => undefined,
        moveToSource: async () => undefined,
        upload: async () => '',
        rename: async () => undefined,
        duplicate: async () => undefined,
        trash: async () => undefined,
        openRecord: vi.fn(),
        openFile: vi.fn(),
        recordName: path => path,
      }
      renderFn(<SessionContext.Provider value={session}><FieldEditor name="客户" /></SessionContext.Provider>)
    }

    const view = render(<div />)
    rerender(view.rerender)

    // 排除当前数据库本身，列出其他 .dbase
    const dbSelect = await screen.findByLabelText('关联数据库') as HTMLSelectElement
    const dbOptionValues = [...dbSelect.options].map(item => item.value)
    expect(dbOptionValues).toContain('客户/客户档案.dbase')
    expect(dbOptionValues).toContain('订单/无编号.dbase')
    expect(dbOptionValues).not.toContain('订单/订单表.dbase')
    expect(screen.getByLabelText('关联目录（兼容回退）')).toBeTruthy()

    // 选择带 _id 的目标数据库 -> 保存 Markdown 链接并加载视图选项
    fireEvent.change(dbSelect, { target: { value: '客户/客户档案.dbase' } })
    expect(readSchema(currentBase)![0].database).toBe('[客户档案](../客户/客户档案.dbase "id:01CUSTDB")')

    const viewSelect = await screen.findByLabelText('限定视图') as HTMLSelectElement
    await waitFor(() => expect([...viewSelect.options].map(item => item.value)).toEqual(['', 'v_all', 'v_active']))
    fireEvent.change(viewSelect, { target: { value: 'v_active' } })
    expect(readSchema(currentBase)![0].view).toBe('v_active')

    // 选择无 _id 的目标数据库 -> 保存纯相对路径并清空旧 view
    fireEvent.change(dbSelect, { target: { value: '订单/无编号.dbase' } })
    expect(readSchema(currentBase)![0].database).toBe('./无编号.dbase')
    expect(readSchema(currentBase)![0].view).toBeUndefined()
  })

  it('BaseView 自动加载 schema.properties[].database 并让 PropertyCell 仅列出目标视图候选', async () => {
    const customerDbText = `_id: 01CUSTDB
schema:
  version: 1
  properties: []
  sources:
    - 客户
filters:
  and:
    - file.ext == "md"
views:
  - type: table
    name: 活跃客户
    id: v_active
    filters:
      and:
        - note["状态"] == "活跃"
`
    const orderDbText = `_id: 01ORDDB
schema:
  version: 1
  properties:
    - name: 客户
      type: relation
      database: '[客户档案](../客户/客户档案.dbase "id:01CUSTDB")'
      view: v_active
  sources:
    - 订单
filters:
  and:
    - file.ext == "md"
views:
  - type: table
    name: 表格
    order:
      - file.name
      - 客户
`
    const files: ScanFile[] = [
      dbFile('订单/订单表.dbase', '01ORDDB'),
      dbFile('客户/客户档案.dbase', '01CUSTDB'),
      note('订单/订单1.md', ''),
      note('客户/活跃甲.md', '状态: 活跃\n'),
      note('客户/流失乙.md', '状态: 流失\n'),
      note('其他/路人丙.md', '状态: 活跃\n'),
    ]
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', vi.fn((input: string) => {
      const url = String(input)
      if (url.endsWith('/scan')) return reply({ root: '/proj', folders: ['客户', '订单', '其他'], files, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) {
        return reply({
          rows: [{ id: null, path: '订单/订单1.md', folder: '订单', name: '订单1.md', ext: 'md', mtime: 2000, size: 10, tags: [], properties: {}, computed: {}, relations: {} }],
          total: 1, offset: 0, limit: 100, hasMore: false, nextOffset: null, groups: [], aggregates: { count: 1, fields: {} }, fieldErrors: [], signature: 'sig-rel', mode: 'sqlite-derived',
        })
      }
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.startsWith('/api/fs/read-text')) {
        const target = new URL(url, 'http://x').searchParams.get('path')
        if (target === '/proj/客户/客户档案.dbase') return reply({ text: customerDbText })
      }
      return reply({}, 404)
    }))

    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={orderDbText} path="/proj/订单/订单表.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)

    // 等目标 .dbase 读取完成后再点开单元格，确认候选只包含“活跃甲”。
    const cellTrigger = await screen.findByRole('button', { name: '编辑客户（订单1）' })
    await waitFor(() => {
      const calls = vi.mocked(fetch).mock.calls.map(args => String(args[0]))
      expect(calls.some(url => url.includes('read-text') && url.includes('%E5%AE%A2%E6%88%B7%E6%A1%A3%E6%A1%88.dbase'))).toBe(true)
    })
    fireEvent.click(cellTrigger)
    expect(await screen.findByRole('button', { name: '活跃甲' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '流失乙' })).toBeNull()
    expect(screen.queryByRole('button', { name: '路人丙' })).toBeNull()
  })
})

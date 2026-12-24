// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseBase, runQuery } from '@type32/obsidian-bases-parser'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { BaseScope } from '../src/features/bases/context'
import BaseView from '../src/features/bases/BaseView'
import { resetDbaseQueryCache } from '../src/features/bases/data/query'
import { resetVaultCache } from '../src/features/bases/data/useVault'
import { buildVault, type ScanFile } from '../src/features/bases/data/vault'
import { expandFilters, queryBase } from '../src/features/bases/model/derive'
import { readSources, writeSources } from '../src/features/bases/model/schema'
import { compileGlob, matchSourcePaths, resolveSources, collectReferencedDbases } from '../src/features/bases/model/sources'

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

describe('sources 有序列表与模式展开', () => {
  it('读写 schema.sources 有序数组，并兼容读取已有对象写法', () => {
    const base = parseBase('schema:\n  version: 1\n  properties: []\nviews:\n  - type: table\n    name: 表格\n').base!
    const written = writeSources(['项目/A/任务/', '项目/*/任务/', 're:^项目/2026-.*/任务$', '项目/A/任务'])(base)
    expect(readSources(written)).toEqual(['项目/A/任务', '项目/*/任务', 're:^项目/2026-.*/任务$'])

    const legacy = parseBase('schema:\n  version: 1\n  properties: []\n  sources:\n    primary: 主目录\n    others:\n      - 副目录\nviews:\n  - type: table\n    name: 表格\n').base!
    expect(readSources(legacy)).toEqual(['主目录', '副目录'])
  })

  it('glob 支持 * 单层与 ** 多层，且每个命中文件夹只取直接文件', () => {
    expect(compileGlob('项目/*/任务').test('项目/A/任务')).toBe(true)
    expect(compileGlob('项目/*/任务').test('项目/A/子/任务')).toBe(false)
    expect(compileGlob('项目/v1.0/*/任务').test('项目/v1.0/A/任务')).toBe(true)
    expect(compileGlob('项目/v1.0/*/任务').test('项目/v1a0/A/任务')).toBe(false)
    expect(compileGlob('项目/**/任务').test('项目/A/B/任务')).toBe(true)

    const vault = buildVault({
      root: '/proj',
      folders: ['项目/A/任务', '项目/B/任务', '项目/B/任务/子文档', '项目/C/任务'], // 项目/C/任务 为空目录
      files: [
        note('项目/A/任务/甲.md'),
        note('项目/A/任务/甲/附件说明.md'),
        note('项目/B/任务/乙.md'),
        note('项目/B/任务/子文档/丙.md'),
        note('其他/丁.md'),
      ],
      truncated: false, unread: 0,
    })
    const base = parseBase('schema:\n  version: 1\n  properties: []\n  sources:\n    - 项目/*/任务\nviews:\n  - type: table\n    name: 表格\n').base!
    const resolved = resolveSources(base, '总览.dbase', vault)
    expect(resolved.folders).toEqual(['项目/A/任务', '项目/B/任务', '项目/C/任务'])
    const matched = matchSourcePaths(resolved, vault, new Date(), '总览.dbase', expandFilters)
    expect(matched.paths.sort()).toEqual(['项目/A/任务/甲.md', '项目/B/任务/乙.md'])
  })

  it('支持显式正则 re: 并在无效正则/无匹配时给出警告而不阻塞其他源', () => {
    const vault = buildVault({
      root: '/proj',
      folders: ['项目/2026-Q1/任务', '项目/2025-Q4/任务'],
      files: [note('项目/2026-Q1/任务/甲.md'), note('项目/2025-Q4/任务/旧.md'), note('临时/乙.md')],
      truncated: false, unread: 0,
    })
    const base = parseBase(`schema:
  version: 1
  properties: []
  sources:
    - 're:^项目/2026-.*/任务$'
    - 're:[bad'
    - 临时
views:
  - type: table
    name: 表格
`).base!
    const resolved = resolveSources(base, '总览.dbase', vault)
    expect(resolved.folders).toEqual(['项目/2026-Q1/任务', '临时'])
    expect(resolved.warnings.map(item => item.reason)).toEqual(['invalid-regex'])
    const matched = matchSourcePaths(resolved, vault, new Date(), '总览.dbase', expandFilters)
    expect(matched.paths.sort()).toEqual(['临时/乙.md', '项目/2026-Q1/任务/甲.md'])
  })

  it('递归展开 .dbase 引用，按 _id 追踪移动、继承库级 filters，并检测循环与缺失', () => {
    const vault = buildVault({
      root: '/proj',
      folders: ['已移动/A', 'B/任务', '临时'],
      files: [
        dbFile('总览.dbase', '01ROOT'),
        dbFile('已移动/A.dbase', '01DBASEAAAAAAA01'),
        dbFile('B/任务.dbase', '01DBASEBBBBBBB02'),
        dbFile('C/环.dbase', '01DBASECCCCCCC03'),
        note('已移动/A/保留.md', '状态: 进行中\n优先级: 高\n'),
        note('已移动/A/归档.md', '状态: 已归档\n优先级: 高\n'),
        note('B/任务/低优先.md', '状态: 进行中\n优先级: 低\n'),
        note('B/任务/高优先.md', '状态: 进行中\n优先级: 高\n'),
        note('临时/杂项.md', '状态: 进行中\n优先级: 高\n'),
      ],
      truncated: false, unread: 0,
    })
    const dbA = parseBase(`schema:
  version: 1
  properties: []
filters:
  and:
    - file.folder == (if(this.file.folder == "/", this.file.basename, this.file.folder + "/" + this.file.basename))
    - file.ext == "md"
    - note["状态"] != "已归档"
views:
  - type: table
    name: 表格
`).base!
    const dbB = parseBase(`schema:
  version: 1
  properties: []
  sources:
    - B/任务
    - '[A库](../原位置/A.dbase "id:01DBASEAAAAAAA01")'
filters:
  and:
    - note["优先级"] == "高"
views:
  - type: table
    name: 表格
`).base!
    const dbC = parseBase(`schema:
  version: 1
  properties: []
  sources:
    - '[总览](../总览.dbase "id:01ROOT")'
views:
  - type: table
    name: 表格
`).base!
    const rootDb = parseBase(`_id: 01ROOT
schema:
  version: 1
  properties: []
  sources:
    - '[B汇总](B/任务.dbase "id:01DBASEBBBBBBB02")'
    - '[C环](C/环.dbase "id:01DBASECCCCCCC03")'
    - '[不存在](缺失.dbase "id:01MISSING")'
    - 临时
views:
  - type: table
    name: 表格
`).base!
    const dbMap = new Map([
      ['已移动/A.dbase', { base: dbA }],
      ['B/任务.dbase', { base: dbB }],
      ['C/环.dbase', { base: dbC }],
    ])
    expect(collectReferencedDbases(rootDb, '总览.dbase', vault, rel => dbMap.get(rel))).toEqual(['B/任务.dbase', 'C/环.dbase', '已移动/A.dbase'])
    const resolved = resolveSources(rootDb, '总览.dbase', vault, rel => dbMap.get(rel))
    expect(resolved.folders).toEqual(['B/任务', '已移动/A', '临时'])
    expect(resolved.warnings.map(item => item.reason).sort()).toEqual(['cycle', 'missing'])

    const matched = matchSourcePaths(resolved, vault, new Date(), '总览.dbase', expandFilters)
    // A库过滤掉了归档，B汇总额外过滤优先级==高（同时作用在 A库 和 B/任务），临时不受 B汇总 过滤影响。
    expect(matched.paths.sort()).toEqual(['B/任务/高优先.md', '临时/杂项.md', '已移动/A/保留.md'])
    expect(matched.byPath.get('已移动/A/保留.md')?.origin).toBe('B汇总')

    const final = runQuery(queryBase(rootDb, '表格', new Date(), true), '表格', {
      host: vault.host, paths: matched.paths, now: 0, thisPath: '总览.dbase',
    })
    expect(final.rows.map(row => row.path).sort()).toEqual(['B/任务/高优先.md', '临时/杂项.md', '已移动/A/保留.md'])
  })

  it('无显式 sources 但含字面 file.folder 条件的手写 .dbase 被引用时正确提取目录', () => {
    const vault = buildVault({
      root: '/proj',
      folders: ['资料/任务'],
      files: [dbFile('资料/列表.dbase', '01HAND'), note('资料/任务/甲.md', '')],
      truncated: false, unread: 0,
    })
    const hand = parseBase('schema:\n  version: 1\n  properties: []\nfilters:\n  and:\n    - file.ext == "md"\n    - file.folder == "资料/任务"\nviews:\n  - type: table\n    name: 表格\n').base!
    const rootDb = parseBase('schema:\n  version: 1\n  properties: []\n  sources:\n    - \'[列表](资料/列表.dbase "id:01HAND")\'\nviews:\n  - type: table\n    name: 表格\n').base!
    const resolved = resolveSources(rootDb, '总览.dbase', vault, rel => rel === '资料/列表.dbase' ? { base: hand } : undefined)
    expect(resolved.folders).toEqual(['资料/任务'])
    const matched = matchSourcePaths(resolved, vault, new Date(), '总览.dbase', expandFilters)
    expect(matched.paths).toEqual(['资料/任务/甲.md'])
  })
})

describe('多数据源新建与切换（移动文件）', () => {
  it('支持在工具栏选择数据源新建，并在记录详情切换数据源移动文件', async () => {
    const calls: string[] = []
    const files = new Map<string, string>([['甲源/旧任务.md', '---\n_id: 01TASK01\n---\n正文\n']])
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
      if (url.endsWith('/scan')) return reply({ root: '/proj', folders: ['甲源', '乙源'], files: [...files].map(([p, text]) => note(p, /^---\n([\s\S]*?\n)---/.exec(text)?.[1] ?? '')), truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply({ rows: [...files.keys()].map(p => ({ id: null, path: p, folder: p.split('/')[0] ?? '', name: p.split('/').at(-1)!, ext: 'md', mtime: 2000, size: 10, tags: [], properties: {}, computed: {}, relations: {} })), total: files.size, offset: 0, limit: 100, hasMore: false, nextOffset: null, groups: [], aggregates: { count: files.size, fields: {} }, fieldErrors: [], signature: 'sig-src', mode: 'sqlite-derived' })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/mkdir')) { calls.push(`mkdir:${String(body.path)}`); return reply({ created: body.path }) }
      if (url.endsWith('/move/preview')) { calls.push(`move-preview:${String(body.source)}->${String(body.target)}`); return reply({ token: 'tok', moves: [], links: [], warnings: [] }) }
      if (url.endsWith('/move')) {
        const src = String(body.source).replace('/proj/', '')
        const dst = String(body.target).replace('/proj/', '')
        calls.push(`move:${src}->${dst}`)
        files.set(dst, files.get(src)!)
        files.delete(src)
        return reply({ moved: [], updated: [], failed: [] })
      }
      if (url.startsWith('/api/fs/read-text')) {
        const key = new URL(url, 'http://x').searchParams.get('path')!.replace('/proj/', '')
        return files.has(key) ? reply({ text: files.get(key) }) : reply({}, 404)
      }
      if (url.includes('/files/write-text')) {
        const key = String(body.path).replace('/proj/', '')
        calls.push(`write:${key}`)
        files.set(key, String(body.content))
        return reply({ ok: true })
      }
      return reply({}, 404)
    }))

    const text = `_id: 01AGG01
schema:
  version: 1
  properties: []
  sources:
    - 甲源
    - 乙源
filters:
  and:
    - file.ext == "md"
views:
  - type: table
    name: 表格
    order:
      - file.name
      - file.folder
`
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={text} path="/proj/汇总.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)

    // 1. 选择非默认的“乙源”新建
    fireEvent.click(await screen.findByRole('button', { name: '选择数据源新建' }))
    fireEvent.click(await screen.findByRole('button', { name: '乙源' }))
    await waitFor(() => expect(calls).toContain('write:乙源/未命名.md'))

    // 2. 在记录详情中将“旧任务”从 甲源 切换到 乙源（触发文件移动）
    fireEvent.click(await screen.findByRole('button', { name: '旧任务' }))
    const switcher = await screen.findByRole('combobox', { name: '数据源' })
    fireEvent.change(switcher, { target: { value: '乙源' } })
    await waitFor(() => expect(calls).toContain('move:甲源/旧任务.md->乙源/旧任务.md'))
  })
})

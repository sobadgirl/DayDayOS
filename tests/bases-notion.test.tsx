// @vitest-environment jsdom
/* `.dbase` 的 Notion 对照功能：派生层、相对日期、汇总、CSV、自动化、手动排序，以及整个数据库的渲染与写回。 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { parseBase, runQuery, stringifyBase, toText } from '@type32/obsidian-bases-parser'
import BaseView from '../src/features/bases/BaseView'
import { BaseScope } from '../src/features/bases/context'
import { resetDbaseQueryCache } from '../src/features/bases/data/query'
import { rollupExpression } from '../src/features/bases/model/rollup'
import { resetVaultCache } from '../src/features/bases/data/useVault'
import { buildVault, type ScanFile } from '../src/features/bases/data/vault'
import { automationChanges, readAutomations, writeAutomations } from '../src/features/bases/model/automations'
import {
  addVisibleField,
  appendViewToOrder,
  cardFieldOptionOf,
  cardShowLabelsDefault,
  defaultCardFieldLayout,
  defaultMaxLinesOf,
  deleteViewOrdered,
  duplicateViewOrdered,
  ensureViewIds,
  LAYOUTS,
  maxLinesOf,
  orderedViews,
  renameViewOrdered,
  reorderViews,
  resolveCardFieldLayout,
  resolveCardFieldWrap,
  resolveCardShowLabel,
  setCardFieldOption,
  setColumnMaxLines,
  setDefaultViewOrdered,
} from '../src/features/bases/model/config'
import { cellValue, parseCsv, toCsv } from '../src/features/bases/model/csv'
import { dateBucket, derive, errorKey, expandRelative, queryBase, readRelative, writeRelative } from '../src/features/bases/model/derive'
import { movedPaths } from '../src/features/bases/model/manualOrder'
import { formatRef, parseRef, refName } from '../src/features/bases/model/refs'
import { CreateDialog } from '../src/features/file-create/CreateDialog'
import { createNote } from '../src/features/bases/data/notes'
import { fileIconFor } from '../src/components/file-icon'
import { parseNoteText } from '../src/features/bases/data/nativeScan'
import { newDatabaseText, newDocumentId } from '../src/features/bases/model/newDatabase'
import { readSources, writeSources } from '../src/features/bases/model/schema'
import { fieldsFromRecords, formatDateAs, formatNumber } from '../src/features/bases/model/properties'
import { FileEditor } from '../src/components/FileEditor'
import type { FileContent } from '../src/domain/types'
import { FIELD_TYPE_ICONS, propertyIcon } from '../src/features/bases/components/fieldIcons'
import { inferFieldType, readMeta, readSchema, renameFieldKey, writeMeta, FIELD_TYPES } from '../src/features/bases/model/schema'
import { chooseSummary, summaryText } from '../src/features/bases/model/summaries'
import { arrangeGroups } from '../src/features/bases/views/groups'

const base = (text: string) => {
  const parsed = parseBase(text)
  if (!parsed.base) throw new Error(parsed.error ?? 'parse')
  return parsed.base
}
const note = (path: string, frontmatter: string): ScanFile => ({ path, size: 1, ctime: Date.parse('2026-12-01T09:00:00'), mtime: Date.parse('2026-12-02T10:30:00'), frontmatter })
const vaultOf = (files: ScanFile[]) => buildVault({ root: '/proj', files, truncated: false, unread: 0 })

const SCHEMA = `_id: 01TESTDATABASE00
schema:
  version: 1
  properties:
    - name: 状态
      type: status
      options:
        - { name: 未开始, color: gray, group: todo }
        - { name: 进行中, color: blue, group: doing }
        - { name: 已完成, color: green, group: done }
    - { name: 价格, type: number }
    - { name: 数量, type: number }
    - { name: 日期, type: date }
    - { name: 完成, type: checkbox }
    - name: 总价
      type: formula
      formula: prop("价格") * prop("数量")
      format: yuan
    - { name: 建于, type: created_time }
filters:
  and:
    - file.ext == "md"
views:
  - type: table
    name: 全部
    id: vtable
    order: [file.name, 状态, 价格, 数量, 总价, 建于]
`
const RECORDS = [
  note('任务/甲.md', '_id: 01AAAAAAAAAAAAAA\n状态: 未开始\n价格: 3\n数量: 2\n日期: 2026-12-05\n完成: true\n'),
  note('任务/乙.md', '_id: 01BBBBBBBBBBBBBB\n状态: 进行中\n价格: 10\n数量: 1\n日期: 2027-01-20\n'),
]

describe('派生层', () => {
  it('公式和创建时间当作属性参与查询，且不改动原笔记数据', () => {
    const config = base(SCHEMA)
    const vault = vaultOf(RECORDS)
    const derived = derive(config, vault, config.views![0], new Date())
    expect(derived.vault.file('任务/甲.md')!.values.总价).toBe(6)
    expect(derived.vault.file('任务/甲.md')!.values.建于).toBe('2026-12-01T09:00')
    expect(vault.file('任务/甲.md')!.values.总价).toBeUndefined()
    const rows = runQuery({ ...config, views: [{ type: 'table', name: 't', filters: 'note["总价"] > 7' }] }, 't', { host: derived.vault.host, paths: vault.paths, now: Date.now(), thisPath: 'x.dbase' }).rows
    expect(rows.map(row => row.path)).toEqual(['任务/乙.md'])
  })

  it('公式循环和写错的属性名给出原因，空属性按空值处理', () => {
    const config = base(`schema:
  version: 1
  properties:
    - { name: 甲, type: formula, formula: 'prop("乙")' }
    - { name: 乙, type: formula, formula: 'prop("甲")' }
    - { name: 错, type: formula, formula: 'prop("没有的属性")' }
    - { name: 空, type: formula, formula: 'empty(prop("备注"))' }
    - { name: 备注, type: text }
views:
  - { type: table, name: t }
`)
    const derived = derive(config, vaultOf([note('a.md', '别的: 1\n')]), config.views![0], new Date())
    const values = derived.vault.file('a.md')!.values
    expect(values.空).toBe(true)
    expect(derived.errors.get(errorKey('a.md', '甲'))).toMatch(/循环/)
    expect(derived.errors.get(errorKey('a.md', '错'))).toMatch(/没有的属性/)
  })

  it('相对日期换成具体日期，空日期不入选', () => {
    const now = new Date(2026, 11, 16)
    const expression = writeRelative({ property: '日期', preset: 'this_week', days: 7 })
    expect(readRelative(expression)).toEqual({ property: '日期', preset: 'this_week', days: 7 })
    expect(expandRelative(expression, now)).toBe('if(note["日期"].isEmpty(), false, note["日期"] >= date("2026-12-14") && note["日期"] < date("2026-12-21"))')
    expect(readRelative(writeRelative({ property: 'file.ctime', preset: 'past_days', days: 3 }))).toEqual({ property: 'file.ctime', preset: 'past_days', days: 3 })
    const config = base(`views:
  - type: table
    name: t
    filters:
      or:
        - 'relativeDate(note["日期"], "before_today")'
`)
    const vault = vaultOf([note('过.md', '日期: 2026-12-01\n'), note('后.md', '日期: 2026-12-30\n'), note('空.md', '别的: 1\n')])
    const result = runQuery(queryBase(config, 't', now), 't', { host: vault.host, paths: vault.paths, now: now.getTime(), thisPath: 'x.dbase' })
    expect(result.rows.map(row => row.path)).toEqual(['过.md'])
    expect(result.errors).toEqual([])
  })

  it('日期按周、月、年分组，组名补零以便按顺序排列', () => {
    expect(dateBucket(new Date(2026, 2, 5), 'day')).toBe('2026年03月05日')
    expect(dateBucket(new Date(2026, 11, 16), 'week')).toBe('2026年12月14日起的一周')
    expect(dateBucket(new Date(2026, 2, 5), 'month')).toBe('2026年03月')
    expect(dateBucket(new Date(2026, 2, 5), 'year')).toBe('2026年')
    const config = base(`views:
  - { type: table, name: t, groupBy: { property: 日期, direction: ASC }, groupUnit: month }
`)
    const vault = vaultOf(RECORDS)
    const derived = derive(config, vault, config.views![0], new Date())
    const result = runQuery(queryBase(config, 't', new Date()), 't', { host: derived.vault.host, paths: vault.paths, now: Date.now(), thisPath: 'x.dbase' })
    expect(result.groups.map(group => toText(group.key!))).toEqual(['2026年12月', '2027年01月'])
  })
})

describe('汇总、分组、格式', () => {
  it('首次选用自定义汇总时写进文件，结果按含义带单位', () => {
    const config = chooseSummary('t', '日期', '日期跨度')(base('views:\n  - { type: table, name: t }\n'))
    expect(config.summaries?.日期跨度).toContain('.days')
    const vault = vaultOf(RECORDS)
    const result = runQuery(config, 't', { host: vault.host, paths: vault.paths, now: Date.now(), thisPath: 'x' })
    const [value] = result.summaries.values()
    expect(summaryText(value, '日期跨度')).toBe('46 天')
    expect(summaryText({ type: 'Number', value: 33.333 }, '非空占比')).toBe('33.33%')
  })

  it('手动分组顺序优先于选项顺序，隐藏的组去掉', () => {
    const groups = ['进行中', '未开始', '已完成'].map(name => ({ name }))
    const options = ['未开始', '进行中', '已完成']
    expect(arrangeGroups({ type: 'table', name: 't' }, groups, options).map(group => group.name)).toEqual(options)
    expect(arrangeGroups({ type: 'table', name: 't', groupSort: ['已完成', '进行中'], hiddenGroups: ['未开始'] }, groups, options).map(group => group.name)).toEqual(['已完成', '进行中'])
  })

  it('数字与日期的显示格式', () => {
    expect(formatNumber(1234.5, 'yuan', 2)).toBe('¥1,234.50')
    expect(formatNumber(3, 'plain', 1)).toBe('3.0')
    const now = new Date(2026, 11, 16)
    expect(formatDateAs(new Date(2026, 11, 15).getTime(), false, 'relative', now)).toBe('昨天')
    expect(formatDateAs(new Date(2026, 11, 16, 8, 5).getTime(), true, 'iso', now)).toBe('2026-12-16 08:05')
    expect(formatDateAs(new Date(2025, 0, 2).getTime(), false, 'short', now)).toBe('2025年1月2日')
  })

  it('移动记录得到整组的新顺序', () => {
    expect(movedPaths(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
    expect(movedPaths(['a', 'b'], 'z', null)).toEqual(['a', 'b', 'z'])
  })
})

describe('自动化、CSV、文件内容', () => {
  it('属性改成指定值时追加写入；新建时的动作单独匹配', () => {
    const config = writeAutomations([
      { name: '完成时打勾', on: 'change', property: '状态', value: '已完成', actions: [{ set: '完成', value: 'true' }, { set: '日期', value: '@today' }] },
      { name: '新建默认', on: 'create', actions: [{ set: '状态', value: '未开始' }] },
    ])(base(SCHEMA))
    expect(readAutomations(base(stringifyBase(config)))).toHaveLength(2)
    const fieldOf = (name: string) => readSchema(config)!.find(field => field.name === name)
    expect(automationChanges(config, { on: 'change', changes: { 状态: '进行中' } }, fieldOf)).toBeUndefined()
    expect(automationChanges(config, { on: 'change', changes: { 状态: '已完成' } }, fieldOf)).toMatchObject({ 完成: true, 日期: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(automationChanges(config, { on: 'create' }, fieldOf)).toEqual({ 状态: '未开始' })
  })

  it('只有一步动作时，触发值不会被动作值覆盖', () => {
    const rule = { name: '完成即记日期', on: 'change' as const, property: '状态', value: '已完成', actions: [{ set: '日期', value: '@today' }] }
    const saved = base(stringifyBase(writeAutomations([rule])(base(SCHEMA))))
    expect(readAutomations(saved)).toEqual([rule])
    const fieldOf = (name: string) => readSchema(saved)!.find(field => field.name === name)
    expect(automationChanges(saved, { on: 'change', changes: { 状态: '已完成' } }, fieldOf)).toMatchObject({ 日期: expect.stringMatching(/^\d{4}-/) })
    expect(automationChanges(saved, { on: 'change', changes: { 状态: '进行中' } }, fieldOf)).toBeUndefined()
  })

  it('CSV 带引号、换行和公式样开头的内容能原样往返', () => {
    const csv = toCsv(['名称', '备注', '链接'], [['甲,"乙"', '第一行\n第二行', '[[任务/甲|甲]]'], ['=1+1', ['a', 'b'], undefined]])
    expect(parseCsv(csv)).toEqual([['名称', '备注', '链接'], ['甲,"乙"', '第一行\n第二行', '甲'], ["'=1+1", 'a, b', '']])
    expect(cellValue('text', "'=1+1")).toBe('=1+1')
    expect(cellValue('number', '¥1,200.5')).toBe(1200.5)
    expect(cellValue('checkbox', '是')).toBe(true)
    expect(cellValue('multi_select', 'a，b')).toEqual(['a', 'b'])
    expect(cellValue('relation', '甲')).toEqual(['[[甲]]'])
    expect(cellValue('datetime', '2026年1月2日 8:05')).toBe('2026-01-02T08:05')
    expect(cellValue('formula', '3')).toBeUndefined()
  })

  it('新建的数据库自带编号和视图编号，写回时保留', () => {
    expect(newDocumentId(0)).toMatch(/^0000000000[0-9A-HJKMNP-TV-Z]{6}$/)
    const text = newDatabaseText()
    expect(text).toMatch(/^_id: [0-9A-HJKMNP-TV-Z]{16}$/m)
    const config = base(text)
    expect(config.views!.every(view => typeof view.id === 'string')).toBe(true)
    expect(stringifyBase(ensureViewIds(config))).toBe(text)
    const rootDb = runQuery(config, '表格', { host: vaultOf([note('任务/买菜.md', ''), note('其他.md', '')]).host, paths: ['任务/买菜.md', '其他.md'], now: 0, thisPath: '任务.dbase' })
    expect(rootDb.rows.map(row => row.path)).toEqual(['任务/买菜.md'])
    const nestedDb = runQuery(config, '表格', { host: vaultOf([note('资料/任务/买菜.md', ''), note('资料/其他.md', '')]).host, paths: ['资料/任务/买菜.md', '资料/其他.md'], now: 0, thisPath: '资料/任务.dbase' })
    expect(nestedDb.rows.map(row => row.path)).toEqual(['资料/任务/买菜.md'])
  })

  it('关联多个文件夹时只查列表中的文件夹，移除默认同名绑定条件', () => {
    const config = writeSources(['主目录', '附目录A', '附目录B'])(base(newDatabaseText()))
    expect(readSources(config)).toEqual(['主目录', '附目录A', '附目录B'])
    const queried = queryBase(config, '表格', new Date())
    const vault = vaultOf([note('主目录/甲.md', ''), note('附目录A/乙.md', ''), note('附目录B/丙.md', ''), note('无关/丁.md', '')])
    const result = runQuery(queried, '表格', { host: vault.host, paths: vault.paths, now: 0, thisPath: '任务.dbase' })
    expect(result.rows.map(row => row.path).sort()).toEqual(['主目录/甲.md', '附目录A/乙.md', '附目录B/丙.md'].sort())
  })

  it('库信息与从记录生成字段时跳过系统属性', () => {
    const config = writeMeta({ icon: '📌', locked: true })(base(SCHEMA))
    expect(readMeta(base(stringifyBase(config)))).toEqual({ icon: '📌', locked: true })
    expect(readMeta(writeMeta({ locked: false })(config))).toEqual({ icon: '📌' })
    expect(fieldsFromRecords(vaultOf(RECORDS), ['任务/甲.md']).map(field => field.name)).not.toContain('_id')
  })
})

describe('关联：[显示内容](路径 "id:编号")', () => {
  it('按相对路径写链接，读回来是同一个目标；特殊字符不打断 YAML 和链接', () => {
    const link = formatRef('项目/官网 (二期).md', '任务/甲.md', '01TARGETTARGET00', '官网 [二期]')
    expect(link).toBe('[官网 \\[二期\\]](<../项目/官网 (二期).md> "id:01TARGETTARGET00")')
    expect(parseRef(link)).toEqual({ kind: 'markdown', path: '../项目/官网 (二期).md', label: '官网 [二期]', id: '01TARGETTARGET00' })
    expect(formatRef("任务/O'Neil.md", '任务/甲.md', undefined, "O'Neil")).toBe("[O'Neil](O%27Neil.md)")
    expect(parseRef('[[甲|别名]]')).toMatchObject({ kind: 'wiki', path: '甲', label: '别名' })
    expect(parseRef('[官网](https://example.com)')).toBeNull()
    expect(parseRef('见 [甲](甲.md)')).toBeNull()
  })

  it('路径过期时按编号找回；改名后显示新名字，自己写的显示内容照用', () => {
    const vault = vaultOf([note('归档/新名字.md', '_id: 01TARGETTARGET00\n'), note('任务/甲.md', `项目: ['[旧名字](../项目/旧名字.md "id:01TARGETTARGET00")']\n`)])
    const raw = (vault.file('任务/甲.md')!.values.项目 as string[])[0]
    expect(vault.resolveRef(raw, '任务/甲.md')).toBe('归档/新名字.md')
    expect(vault.host.file('任务/甲.md')!.frontmatter).toMatchObject({ 项目: ['[[归档/新名字|新名字]]'] })
    expect(vault.host.backlinks?.('归档/新名字.md')).toEqual(['任务/甲.md'])
    expect(refName(parseRef('[官网项目](a.md)')!, '归档/新名字.md')).toBe('官网项目')
    // 磁盘上的原样不变，编辑和撤销用它。
    expect(raw).toBe('[旧名字](../项目/旧名字.md "id:01TARGETTARGET00")')
  })

  it('目标删掉后显示为断开，不会误指到同名的另一篇', () => {
    const vault = vaultOf([note('别处/甲.md', '_id: 01OTHEROTHER0000\n'), note('任务/乙.md', `项目: '[甲](../项目/甲.md "id:01GONEGONE000000")'\n`)])
    expect(vault.resolveRef(vault.file('任务/乙.md')!.values.项目, '任务/乙.md')).toBeNull()
    expect(vault.host.file('任务/乙.md')!.frontmatter).toMatchObject({ 项目: '[[断开:../项目/甲.md|甲]]' })
  })
})

describe('整个数据库', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  })
  afterEach(() => {
    cleanup()
    resetVaultCache()
    resetDbaseQueryCache()
    vi.unstubAllGlobals()
  })

  function mockDbaseQuery(files: Iterable<[string, string]>, extra?: { computed?: (path: string, fm: Record<string, unknown>) => Record<string, unknown>; fieldErrors?: { path: string; field: string; raw: unknown; reason: string }[] }) {
    const rows = [...files].map(([filePath, content]) => {
      const head = /^---\n([\s\S]*?\n)---/.exec(content)?.[1] ?? ''
      const fm: Record<string, unknown> = {}
      for (const line of head.split('\n')) {
        const match = /^([^:\s][^:]*):\s*(.*)$/.exec(line.trim())
        if (!match) continue
        const [, k, raw] = match
        const num = Number(raw)
        fm[k] = raw === 'true' ? true : raw === 'false' ? false : raw !== '' && Number.isFinite(num) && !/^["']/.test(raw) ? num : raw.replace(/^["']|["']$/g, '')
      }
      const computed = extra?.computed
        ? extra.computed(filePath, fm)
        : typeof fm.价格 === 'number' && typeof fm.数量 === 'number'
          ? { 总价: fm.价格 * fm.数量 }
          : {}
      return {
        id: typeof fm._id === 'string' ? fm._id : null,
        path: filePath,
        folder: filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '',
        name: filePath.split('/').at(-1)!,
        ext: filePath.split('.').at(-1) ?? '',
        mtime: 0,
        size: 0,
        tags: [],
        properties: fm,
        computed,
        relations: {},
      }
    })
    return {
      rows,
      total: rows.length,
      offset: 0,
      limit: rows.length || 100,
      hasMore: false,
      nextOffset: null,
      groups: [],
      aggregates: { count: rows.length, fields: {} },
      fieldErrors: extra?.fieldErrors ?? [],
      signature: 'sig-test',
      mode: 'sqlite-derived',
    }
  }

  function setup(text: string, options: { order?: string[]; folderOrder?: string[]; editable?: boolean; records?: ScanFile[]; database?: string } = {}) {
    const files = new Map((options.records ?? RECORDS).map(record => [record.path, `---\n${record.frontmatter}---\n正文内容 ${record.path}\n`]))
    const stamped: unknown[] = []
    const saved: unknown[] = []
    const changes: string[] = []
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [...files].map(([path, content]) => note(path, /^---\n([\s\S]*?\n)---/.exec(content)![1])), truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(files))
      if (url.endsWith('/docs/children')) return reply({ children: [], order: options.folderOrder ?? [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: options.order ? [{ 组: '', 顺序: options.order }] : [], ids: {} })
      if (url.endsWith('/docs/view-order/save')) { saved.push(body); return reply({ ok: true }) }
      if (url.endsWith('/docs/link')) { stamped.push(body); return reply({ markdown: '[x](x.md "id:01STAMPEDTARGET")' }) }
      if (url.startsWith('/api/fs/read-text')) {
        const content = files.get(new URL(url, 'http://x').searchParams.get('path')!.replace('/proj/', ''))
        return content === undefined ? reply({}, 404) : reply({ text: content })
      }
      if (url.startsWith('/api/fs/write-text')) { files.set(String(body.path).replace('/proj/', ''), String(body.content)); return reply({}) }
      return reply({}, 404)
    }))
    let current = text
    const view = () => <BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={current} path={options.database ?? '/proj/任务/任务.dbase'} onChange={options.editable === false ? undefined : next => { current = next; changes.push(next); rendered.rerender(view()) }} />
    </BaseScope.Provider>
    const rendered = render(view())
    return { files, saved, changes, stamped, ...rendered }
  }

  const rowNames = () => screen.getAllByRole('row').slice(1).map(row => within(row).queryByTitle(/^打开 /)?.textContent).filter(Boolean)

  it('表格显示公式与创建时间；修改会写回笔记并能撤销', async () => {
    const { files } = setup(SCHEMA)
    expect(await screen.findByText('¥6')).toBeTruthy()
    expect(screen.getAllByText('2026年12月1日 09:00')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: '编辑价格（甲）' }))
    const input = await screen.findByLabelText('价格（甲）')
    fireEvent.change(input, { target: { value: '5' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => expect(files.get('任务/甲.md')).toContain('价格: 5'))
    // 甲 5×2 与乙 10×1 都是 ¥10。
    await waitFor(() => expect(screen.getAllByText('¥10')).toHaveLength(2))
    fireEvent.click(await screen.findByRole('button', { name: '撤销' }))
    await waitFor(() => expect(files.get('任务/甲.md')).toContain('价格: 3'))
    expect(files.get('任务/甲.md')).toContain('正文内容')
  })

  it('没有排序时按保存的手动顺序排列，键盘可移动并保存', async () => {
    const { saved } = setup(SCHEMA, { order: ['01BBBBBBBBBBBBBB', '01AAAAAAAAAAAAAA'] })
    await waitFor(() => expect(rowNames()).toEqual(['乙', '甲']))
    fireEvent.keyDown(screen.getByRole('button', { name: /拖动 甲 调整顺序/ }), { key: 'ArrowUp' })
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toMatchObject({ view: 'vtable', database: '/proj/任务/任务.dbase', groups: [{ 组: '', 顺序: ['01AAAAAAAAAAAAAA', '01BBBBBBBBBBBBBB'] }] })
    await waitFor(() => expect(rowNames()).toEqual(['甲', '乙']))
  })

  it('没排过序时按文件夹保存的顺序（编号或文件名）', async () => {
    setup(SCHEMA, { folderOrder: ['乙.md', '01AAAAAAAAAAAAAA'] })
    await waitFor(() => expect(rowNames()).toEqual(['乙', '甲']))
  })

  it('每种视图都能画出记录', async () => {
    const extra = LAYOUTS.filter(layout => layout !== 'table').map(layout => `  - type: ${layout}
    name: V-${layout}
    id: v-${layout}
    start: 日期
    ${layout === 'kanban' ? 'groupBy: { property: 状态, direction: ASC }' : 'order: [file.name, 总价]'}
    ${layout === 'chart' ? 'x: 状态\n    measure: sum\n    y: 总价\n    series: 完成' : ''}
`).join('')
    setup(SCHEMA + extra)
    await screen.findByText('¥6')
    for (const layout of LAYOUTS) {
      if (layout === 'table') continue
      fireEvent.click(screen.getByRole('tab', { name: `V-${layout}` }))
      if (layout === 'chart') expect(screen.getByRole('figure', { name: /状态 的合计/ })).toBeTruthy()
      else if (layout === 'calendar') expect(screen.getByRole('group', { name: '日历范围' })).toBeTruthy()
      else expect(screen.getAllByText('甲').length).toBeGreaterThan(0)
      expect(screen.queryByText(/查询出错/)).toBeNull()
    }
  })

  it('锁定后收起字段和视图的修改入口，仍可解锁', async () => {
    const { changes } = setup(SCHEMA.replace('  version: 1\n', '  version: 1\n  locked: true\n  description: 只读演示\n'))
    expect(await screen.findByText('只读演示')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '字段' })).toBeNull()
    // 表头的“+”和新建视图菜单也不能绕过锁定。
    expect(screen.queryByRole('button', { name: '新建字段' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /已锁定/ }))
    await waitFor(() => expect(changes.at(-1)).toBeTruthy())
    expect(changes.at(-1)).not.toContain('locked')
    expect(await screen.findByRole('button', { name: '字段' })).toBeTruthy()
  })

  it('自动化随修改执行', async () => {
    const config = stringifyBase(writeAutomations([{ name: '进行中打勾', on: 'change', property: '状态', value: '进行中', actions: [{ set: '完成', value: 'true' }] }])(base(SCHEMA)))
    const { files } = setup(config)
    await screen.findByText('¥6')
    fireEvent.click(screen.getByRole('button', { name: '编辑状态（甲）' }))
    fireEvent.click(await screen.findByRole('button', { name: '进行中' }))
    await waitFor(() => expect(files.get('任务/甲.md')).toMatch(/状态: 进行中[\s\S]*完成: true|完成: true[\s\S]*状态: 进行中/))
  })

  it('打开记录可看到属性、图标和封面入口', async () => {
    setup(SCHEMA, { editable: false })
    await screen.findByText('¥6')
    fireEvent.click(screen.getByTitle('打开 任务/甲.md'))
    const panel = await screen.findByRole('complementary', { name: '记录 甲' })
    expect(within(panel).getByText('总价')).toBeTruthy()
  })

  it('renameFieldKey 同步更新 schema、properties、order、sort、groupBy、summaries 与 filters（不再处理已弃用的顶层 formulas）', () => {
    const raw = base(`schema:
  version: 1
  properties:
    - { name: 状态, type: select, options: [{ name: 进行中, color: blue }] }
properties:
  状态: { displayName: 状态 }
filters:
  and:
    - note.状态 == "进行中"
views:
  - type: table
    name: 全部
    id: v1
    order: [file.name, note.状态]
    sort: [{ property: note.状态, direction: ASC }]
    groupBy: { property: 状态, direction: ASC }
    summaries: { 状态: Filled }
`)
    const next = renameFieldKey('状态', '进度')(raw)
    expect(readSchema(next)?.[0].name).toBe('进度')
    expect(next.properties).toBeUndefined()
    expect(next.filters).toEqual({ and: ['note.进度 == "进行中"'] })
    expect(next.views?.[0].order).toEqual(['file.name', '进度'])
    expect(next.views?.[0].sort).toEqual([{ property: '进度', direction: 'ASC' }])
    expect(next.views?.[0].groupBy).toEqual({ property: '进度', direction: 'ASC' })
    expect(next.views?.[0].summaries).toEqual({ 进度: 'Filled' })
    expect(inferFieldType(true)).toBe('checkbox')
    expect(inferFieldType(3)).toBe('number')
    expect(inferFieldType(['a'])).toBe('multi_select')
    expect(inferFieldType('2026-12-20')).toBe('date')
    expect(inferFieldType('文本')).toBe('text')
  })

  it('记录弹窗分区显示标准属性与额外属性（含只读文档 ID、隐藏保留键），支持一键加入标准属性', async () => {
    const config = stringifyBase(base(SCHEMA))
    const custom = [
      note('任务/甲.md', '_id: 01DOCID0001\n状态: 进行中\n价格: 2\n数量: 3\n来源: 微信\nicon: 📌\ncomments:\n  - { at: "2026-12-20", text: 备注 }\n'),
      note('任务/乙.md', '状态: 待办\n价格: 1\n数量: 1\n'),
    ]
    const { changes } = setup(config, { records: custom })
    await screen.findByText('¥6')
    fireEvent.click(screen.getByTitle('打开 任务/甲.md'))
    const panel = await screen.findByRole('complementary', { name: '记录 甲' })
    expect(within(panel).getByText('文档 ID')).toBeTruthy()
    expect(within(panel).getAllByText('01DOCID0001')).toHaveLength(1)
    const extraSection = within(panel).getByRole('region', { name: '额外属性' })
    expect(within(extraSection).getByRole('button', { name: '编辑属性 来源' })).toBeTruthy()
    expect(within(extraSection).queryByText('icon')).toBeNull()
    expect(within(extraSection).queryByText('comments')).toBeNull()

    fireEvent.click(within(extraSection).getByRole('button', { name: '将 来源 加入标准属性' }))
    await waitFor(() => expect(changes.at(-1) ?? '').toContain('name: 来源'))
  })

  it('批量改文档属性名称只改当前筛选出的文档，跳过已有目标键的文档，并同步更新当前数据库', async () => {
    const filteredConfig = `schema:
  version: 1
  properties:
    - { name: 状态, type: text }
    - { name: 单价, type: number }
filters:
  and:
    - file.folder == "任务"
    - note.状态 == "进行中"
views:
  - { type: table, name: 进行中, id: v1, order: [file.name, 状态, 单价] }
`
    const pool = [
      note('任务/甲.md', '状态: 进行中\n单价: 2\n'),
      note('任务/乙.md', '状态: 待办\n单价: 5\n'),
      note('任务/丙.md', '状态: 进行中\n单价: 8\n新单价: 99\n'),
    ]
    const { files, changes } = setup(filteredConfig, { records: pool })
    await screen.findByText('甲')
    fireEvent.click(screen.getByRole('button', { name: '字段' }))
    const fieldsDialog = await screen.findByRole('dialog', { name: '字段' })
    fireEvent.click(within(fieldsDialog).getByRole('button', { name: /单价/ }))
    fireEvent.click(await screen.findByRole('button', { name: '批量改文档属性名称' }))
    fireEvent.change(screen.getByRole('textbox', { name: '新属性键名' }), { target: { value: '新单价' } })
    expect(screen.getByRole('region', { name: '批量改文档属性名称' }).textContent).toContain('更新 1 篇，跳过 1 篇')
    fireEvent.click(screen.getByRole('button', { name: '确认批量改名' }))
    await waitFor(() => expect(files.get('任务/甲.md')).toContain('新单价: 2'))
    expect(files.get('任务/甲.md')).not.toContain('\n单价:')
    // 筛选外的 乙.md 和已有 新单价 的 丙.md 都保持不动。
    expect(files.get('任务/乙.md')).toContain('单价: 5')
    expect(files.get('任务/丙.md')).toContain('新单价: 99')
    expect(files.get('任务/丙.md')).toContain('单价: 8')
    await waitFor(() => expect(changes.at(-1) ?? '').toContain('name: 新单价'))
  })

  const RELATED = `schema:
  version: 1
  properties:
    - { name: 项目, type: relation, folder: 项目 }
filters:
  and:
    - file.folder == "任务"
views:
  - { type: table, name: 全部, id: vtable, order: [file.name, 项目] }
`
  const related = [
    note('任务/甲.md', `_id: 01AAAAAAAAAAAAAA\n项目: ['[网站改版](../项目/网站改版.md "id:01SITESITESITE00")']\n`),
    note('项目/网站改版.md', '_id: 01SITESITESITE00\n'),
    note('项目/招聘.md', '状态: 进行中\n'),
  ]
  const pick = async () => {
    expect(await screen.findByRole('button', { name: '网站改版' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '编辑项目（甲）' }))
    // 已经选中的链接认得出来。
    expect(await screen.findByRole('button', { name: '移除 网站改版' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '招聘' }))
  }

  it('`.dbase` 里选关联写成带编号的链接，目标没有编号时先补上', async () => {
    const { files, stamped } = setup(RELATED, { records: related })
    await pick()
    await waitFor(() => expect(files.get('任务/甲.md')).toContain('[招聘](../项目/招聘.md "id:01STAMPEDTARGET")'))
    expect(files.get('任务/甲.md')).toContain('[网站改版](../项目/网站改版.md "id:01SITESITESITE00")')
    expect(files.get('任务/甲.md')).not.toContain('[[')
    expect(stamped).toEqual([expect.objectContaining({ target: '/proj/项目/招聘.md' })])
  })

  it('放弃 .base 后，新建数据库和手输 .dbase 子文档都写入默认模板，且 .base 不再识别为数据库', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    render(<CreateDialog kind="document" folder="/proj/目录" onCreate={onCreate} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('文件名'), { target: { value: '课时安排.dbase' } })
    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    const [docPath, docText] = onCreate.mock.calls[0] as [string, string]
    expect(docPath).toBe('/proj/目录/课时安排.dbase')
    expect(docText).toMatch(/^_id: [0-9A-HJKMNP-TV-Z]{16}$/m)
    expect(docText).toContain('file.ext == "md"')
    expect(docText).toContain('this.file.basename')

    cleanup()
    onCreate.mockClear()
    render(<CreateDialog kind="base" folder="/proj/目录" onCreate={onCreate} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('文件名'), { target: { value: '旧表.base' } })
    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    expect(onCreate.mock.calls[0]?.[0]).toBe('/proj/目录/旧表.base.dbase')

    expect(fileIconFor('旧表.base')).not.toEqual(fileIconFor('新表.dbase'))
    const parsed = parseNoteText('正文 [说明](docs/说明.md) ![任务](<数据/任务.dbase#看板>) [[忽略双链]] ![[忽略嵌入.png]]')
    expect(parsed.links).toEqual([{ link: 'docs/说明.md', display: '说明' }])
    expect(parsed.embeds).toEqual([{ link: '数据/任务.dbase', display: '任务' }])
  })

  it('主文件夹不存在时新建记录会先创建目录再写盘，避免 HTTP 400', async () => {
    const calls: string[] = []
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    const files = new Map<string, string>()
    vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [...files].map(([p, text]) => note(p, /^---\n([\s\S]*?\n)---/.exec(text)?.[1] ?? '')), truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(files))
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/mkdir')) { calls.push(`mkdir:${String(body.path)}`); return reply({ created: body.path }) }
      if (url.endsWith('/docs/subfolder')) { calls.push(`subfolder:${String(body.document)}`); return reply({ folder: '/proj/目录/课时安排' }) }
      if (url.startsWith('/api/fs/read-text')) {
        const key = new URL(url, 'http://x').searchParams.get('path')!.replace('/proj/', '')
        return files.has(key) ? reply({ text: files.get(key) }) : reply({}, 404)
      }
      if (url.includes('/files/write-text')) {
        calls.push(`write:${String(body.path)}`)
        files.set(String(body.path).replace('/proj/', ''), String(body.content))
        return reply({ ok: true })
      }
      return reply({}, 404)
    }))
    const configured = stringifyBase(writeSources(['目录/课时安排'])(base(newDatabaseText())))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={configured} path="/proj/目录/课时安排.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    fireEvent.click((await screen.findAllByRole('button', { name: '新建' }))[0])
    await waitFor(() => expect(calls).toContain('write:/proj/目录/课时安排/未命名.md'))
    const mkdirIdx = calls.indexOf('mkdir:/proj/目录/课时安排')
    const writeIdx = calls.indexOf('write:/proj/目录/课时安排/未命名.md')
    expect(mkdirIdx).toBeGreaterThanOrEqual(0)
    expect(mkdirIdx).toBeLessThan(writeIdx)
  })

  it('未自定义关联文件夹且默认同名目录不存在时，新建记录前先建并绑定同名目录', async () => {
    const calls: string[] = []
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [], truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery([]))
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/subfolder')) { calls.push(`subfolder:${String(body.document)}`); return reply({ folder: '/proj/目录/课时安排' }) }
      if (url.startsWith('/api/fs/read-text')) return reply({}, 404)
      if (url.includes('/files/write-text')) { calls.push(`write:${String(body.path)}`); return reply({ ok: true }) }
      return reply({}, 404)
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={newDatabaseText()} path="/proj/目录/课时安排.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    fireEvent.click((await screen.findAllByRole('button', { name: '新建' }))[0])
    await waitFor(() => expect(calls).toContain('write:/proj/目录/课时安排/未命名.md'))
    const subIdx = calls.indexOf('subfolder:/proj/目录/课时安排.dbase')
    const writeIdx = calls.indexOf('write:/proj/目录/课时安排/未命名.md')
    expect(subIdx).toBeGreaterThanOrEqual(0)
    expect(subIdx).toBeLessThan(writeIdx)
  })

  it('写入返回 HTTP 400 时保留后端 detail 原因', async () => {
    vi.stubGlobal('fetch', vi.fn((input: string) => {
      const url = String(input)
      if (url.startsWith('/api/fs/read-text')) return Promise.resolve(new Response('{}', { status: 404 }))
      if (url.includes('/files/write-text')) {
        return Promise.resolve(new Response(JSON.stringify({ detail: 'Parent directory does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    }))
    await expect(createNote('default', '/proj/missing', '未命名', {})).rejects.toThrow('写入失败（HTTP 400）：Parent directory does not exist')
  })

  it('伴生隐藏目录模板：新建/编辑、复制记录为模板、独立重复计划与旧 schema.templates 自动迁移', async () => {
    const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    const templates = new Map<string, { content: string; repeat?: string; last?: string }>()
    const records = new Map<string, string>([
      ['任务/周会.md', '---\n_id: 01REC00000000001\n状态: 进行中\n---\n# 议程\n'],
    ])
    const calls: string[] = []
    const onChange = vi.fn()
    vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [...records].map(([p, text]) => note(p, /^---\n([\s\S]*?\n)---/.exec(text)?.[1] ?? '')), truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(records))
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/dbase/ensure')) { calls.push('ensure'); return reply({ configDir: '/proj/任务/.清单_dbase_config', configRel: '.清单_dbase_config', id: '01TESTDATABASE00', action: 'created', migratedOrders: [], configKeyUpdated: true }) }
      if (url.endsWith('/docs/dbase/templates/migrate')) {
        calls.push('migrate')
        for (const item of body.templates as { name: string; properties: Record<string, unknown>; body: string; repeat?: string }[]) {
          const props = Object.entries(item.properties).map(([k, v]) => `${k}: ${String(v)}`).join('\n')
          templates.set(item.name, { content: props ? `---\n${props}\n---\n${item.body}` : item.body, repeat: item.repeat })
        }
        return reply({ configDir: '/proj/任务/.清单_dbase_config', migrated: ['旧模板'], skipped: [] })
      }
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/任务/.清单_dbase_config', templates: [...templates].map(([name, item]) => ({ name, path: `/proj/任务/.清单_dbase_config/templates/${name}.md`, ...(item.repeat ? { repeat: item.repeat } : {}), ...(item.last ? { last: item.last } : {}) })) })
      if (url.endsWith('/docs/dbase/templates/read')) {
        const entry = templates.get(String(body.name))
        return entry ? reply({ name: body.name, path: `/proj/任务/.清单_dbase_config/templates/${String(body.name)}.md`, ...entry }) : reply({}, 404)
      }
      if (url.endsWith('/docs/dbase/templates/save')) {
        calls.push(`save:${String(body.name)}`)
        templates.set(String(body.name), { ...(templates.get(String(body.name)) ?? {}), content: String(body.content) })
        return reply({ name: body.name, path: `/proj/任务/.清单_dbase_config/templates/${String(body.name)}.md`, content: body.content })
      }
      if (url.endsWith('/docs/dbase/templates/copy')) {
        calls.push(`copy:${String(body.name)}`)
        const source = records.get(String(body.source).replace('/proj/', '')) ?? ''
        const cleaned = source.replace(/^_id:.*\n/m, '')
        templates.set(String(body.name), { content: cleaned })
        return reply({ name: body.name, path: `/proj/任务/.清单_dbase_config/templates/${String(body.name)}.md`, content: cleaned })
      }
      if (url.endsWith('/docs/dbase/templates/schedule')) {
        const entry = templates.get(String(body.name))
        if (entry) {
          if (body.clearRepeat) { delete entry.repeat; delete entry.last }
          else {
            if (body.repeat) entry.repeat = String(body.repeat)
            if (body.last) entry.last = String(body.last)
          }
        }
        return reply({ name: body.name, ...(entry ?? {}) })
      }
      if (url.startsWith('/api/fs/read-text')) {
        const key = new URL(url, 'http://x').searchParams.get('path')!.replace('/proj/', '')
        return records.has(key) ? reply({ text: records.get(key) }) : reply({}, 404)
      }
      if (url.includes('/files/write-text')) {
        records.set(String(body.path).replace('/proj/', ''), String(body.content))
        return reply({ ok: true })
      }
      return reply({}, 404)
    }))
    const legacyDb = `_id: 01TESTDATABASE00
schema:
  version: 1
  properties:
    - name: 状态
      type: status
      options:
        - { name: 未开始, color: gray, group: todo }
        - { name: 进行中, color: blue, group: doing }
  templates:
    - name: 旧模板
      properties: { 状态: 未开始 }
      body: "旧模板正文"
filters:
  and:
    - file.folder == "任务"
views:
  - { type: table, name: 全部, id: vtable, order: [file.name, 状态] }
`
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={legacyDb} path="/proj/任务/清单.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    await waitFor(() => expect(calls).toContain('ensure'))
    await waitFor(() => expect(calls).toContain('migrate'))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const migratedDbText = onChange.mock.calls.at(-1)?.[0] as string
    expect(migratedDbText).toContain('config: .清单_dbase_config')
    expect(migratedDbText).not.toContain('旧模板')

    // 打开模板菜单并新建模板，验证自动进入模板编辑器。
    fireEvent.click(await screen.findByRole('button', { name: '记录模板' }))
    expect(await screen.findByRole('button', { name: '旧模板' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '新建模板' }))
    fireEvent.change(screen.getByLabelText('新模板名称'), { target: { value: '会议' } })
    fireEvent.click(screen.getByRole('button', { name: '创建并编辑' }))
    await waitFor(() => expect(calls).toContain('save:会议'))
    expect(await screen.findByRole('dialog', { name: '编辑模板 会议' })).toBeTruthy()
    fireEvent.change(within(screen.getByRole('dialog', { name: '编辑模板 会议' })).getByLabelText('会议 的重复周期'), { target: { value: 'weekly' } })
    await waitFor(() => expect(templates.get('会议')?.repeat).toBe('weekly'))
    expect(templates.get('会议')?.content).not.toContain('weekly')
  })

  it('未打开编辑的表格单元格不预先挂载 Radix Popover，短时间内 window focus 也不重复全库扫描', async () => {
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    let scanCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) {
        scanCalls++
        return reply({ root: '/proj', files: RECORDS, truncated: false, unread: 0 })
      }
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(RECORDS.map(r => [r.path, `---\n${r.frontmatter}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.清单_dbase_config', configRel: '.清单_dbase_config', id: '01TESTDATABASE00', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.清单_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={SCHEMA} path="/proj/清单.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    const cell = await screen.findByRole('button', { name: '编辑价格（甲）' })
    // 未激活编辑态时没有 Radix trigger 属性（aria-expanded / data-state）。
    expect(cell.getAttribute('data-state')).toBeNull()
    expect(scanCalls).toBe(1)

    // 短时间内窗口重新获焦不重复触发 /scan。
    fireEvent.focus(window)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(scanCalls).toBe(1)

    // 点击单元格后按需挂载 Popover 与编辑器，按 Esc 关闭后卸载。
    fireEvent.click(cell)
    const input = await screen.findByLabelText('价格（甲）')
    expect(input).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByLabelText('价格（甲）')).toBeNull())
  })

  it('打开与关闭记录弹窗时不会连带重渲染主视图表格', async () => {
    const { RowScope } = await import('@type32/obsidian-bases-parser')
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: RECORDS, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(RECORDS.map(r => [r.path, `---\n${r.frontmatter}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.清单_dbase_config', configRel: '.清单_dbase_config', id: '01TESTDATABASE00', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.清单_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-text')) return reply({ path: '任务/甲.md', text: `---\n${RECORDS[0].frontmatter}---\n# 正文\n`, binary: false, truncated: false })
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={SCHEMA} path="/proj/清单.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    const rowTitle = await screen.findByRole('button', { name: '甲' })
    const propSpy = vi.spyOn(RowScope.prototype, 'property')
    try {
      // 打开记录弹窗：只有 RecordPanel 内部属性读取（≤ 15 次），主表格不会重新求值。
      fireEvent.click(rowTitle)
      const closeBtn = await screen.findByRole('button', { name: '关闭' })
      expect(document.querySelector('.peek-layer')).toBeTruthy()
      const callsOnOpen = propSpy.mock.calls.length
      propSpy.mockClear()

      // 关闭记录弹窗：主表格零次重新求值（0 次 RowScope.property 调用）。
      fireEvent.click(closeBtn)
      await waitFor(() => expect(document.querySelector('.peek-layer')).toBeNull())
      expect(callsOnOpen).toBeLessThan(20)
      expect(propSpy).not.toHaveBeenCalled()
    } finally {
      propSpy.mockRestore()
    }
  })

  it('打开记录读到完整文件后同步最新 frontmatter，重新渲染全部属性与正文而不重扫全库', async () => {
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    let scanCalls = 0
    let diskText = `---\n${RECORDS[0].frontmatter}---\n`
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) {
        scanCalls++
        return reply({ root: '/proj', files: RECORDS, truncated: false, unread: 0 })
      }
      if (url.endsWith('/dbase/query')) {
        return reply(mockDbaseQuery([[RECORDS[0].path, diskText], [RECORDS[1].path, `---\n${RECORDS[1].frontmatter}---\n`]]))
      }
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.清单_dbase_config', configRel: '.清单_dbase_config', id: '01TESTDATABASE00', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.清单_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-text')) {
        diskText = '---\n_id: 01AAAAAAAAAAAAAA\n状态: 已完成\n价格: 99\n数量: 2\n外部备注: 刚更新\n---\n# 最新正文\n'
        return reply({
          path: '任务/甲.md',
          text: diskText,
          binary: false,
          truncated: false,
        })
      }
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={SCHEMA} path="/proj/清单.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    const rowTitle = await screen.findByRole('button', { name: '甲' })
    expect(scanCalls).toBe(1)

    fireEvent.click(rowTitle)
    const dialog = await screen.findByRole('dialog', { name: '记录 甲' })
    // 读回完整文档后：标准属性、公式、额外属性与正文都同步为磁盘最新版本。
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '编辑价格（甲）' }).textContent).toBe('99'))
    expect(within(dialog).getByRole('button', { name: '编辑状态（甲）' }).textContent).toBe('已完成')
    expect((within(dialog).getByLabelText('属性名 外部备注') as HTMLInputElement).value).toBe('外部备注')
    expect(within(dialog).getByRole('button', { name: '编辑属性 外部备注' }).textContent).toBe('刚更新')
    expect(within(dialog).getByText('¥198')).toBeTruthy()
    // 标题下方信息行与独立 `.md` 完全一致（字数 · 行数 · 字节数），不在正文上方插入 .live-file-embedded-status 导致编辑器跳动。
    expect(dialog.querySelector('.base-panel-body .live-file-embedded-status')).toBeNull()
    expect(dialog.querySelector('.base-panel-bar [role="status"]')).toBeNull()
    await waitFor(() => {
      const meta = dialog.querySelector('.base-panel-head .base-panel-meta [role="status"]')
      expect(meta?.textContent).toMatch(/^\d+ 字 · \d+ 行 · \d+(?:\.\d+)? (?:B|KB|MB)/)
    })
    // 支持隐藏/展开标准属性列表。
    const propsActions = dialog.querySelector('.base-props-actions') as HTMLElement
    const hidePropsBtn = within(propsActions).getByRole('button', { name: /隐藏 \d+ 个属性/ })
    expect(dialog.querySelector('.base-props-list')).toBeTruthy()
    fireEvent.click(hidePropsBtn)
    expect(dialog.querySelector('.base-props-list')).toBeNull()
    fireEvent.click(within(propsActions).getByRole('button', { name: /展开 \d+ 个属性/ }))
    expect(dialog.querySelector('.base-props-list')).toBeTruthy()
    // 仅同步当前文档内存记录，不重新触发 /scan。
    expect(scanCalls).toBe(1)
  })

  it('所有 19 种字段类型使用互不重复的图标，且表头与记录弹窗共用同一映射', async () => {
    expect(Object.keys(FIELD_TYPE_ICONS).sort()).toEqual([...FIELD_TYPES].sort())
    const uniqueIcons = new Set(FIELD_TYPES.map(type => FIELD_TYPE_ICONS[type]))
    expect(uniqueIcons.size).toBe(FIELD_TYPES.length)
    expect(propertyIcon('file.name', 'text')).not.toBe(FIELD_TYPE_ICONS.text)
    expect(propertyIcon('file.tags', 'text')).not.toBe(FIELD_TYPE_ICONS.text)
    expect(propertyIcon('file.ctime', 'datetime')).toBe(FIELD_TYPE_ICONS.created_time)
    expect(propertyIcon('file.mtime', 'datetime')).toBe(FIELD_TYPE_ICONS.updated_time)
    expect(propertyIcon('公式', 'text')).toBe(FIELD_TYPE_ICONS.text)
    expect(propertyIcon('formula.总价', 'number')).toBe(FIELD_TYPE_ICONS.number)

    const schema = `_id: 01ICONTEST000000
schema:
  version: 1
  properties:
    - { name: 附件, type: files }
    - { name: 时间, type: datetime }
    - { name: 文本, type: text }
views:
  - type: table
    name: 表格
    order: [file.name, 附件, 时间, 文本]
`
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [note('甲.md', '附件: ["[[a.pdf]]"]\n时间: 2026-12-22 10:00\n文本: hello')], truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery([['甲.md', '---\n附件: ["[[a.pdf]]"]\n时间: 2026-12-22 10:00\n文本: hello\n---\n']]))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.t_dbase_config', configRel: '.t_dbase_config', id: '01ICONTEST000000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.t_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-text')) return reply({ path: '甲.md', text: '---\n附件: ["[[a.pdf]]"]\n---\n', binary: false, truncated: false })
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={schema} path="/proj/t.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    const filesHeader = await screen.findByRole('button', { name: '附件' })
    const timeHeader = screen.getByRole('button', { name: '时间' })
    const textHeader = screen.getByRole('button', { name: '文本' })
    // 未分组表格满足吸顶布局结构：工具栏在 .base-body 外，.base-table-wrap 为 .base-main 直接子元素。
    expect(document.querySelector('.base-view > .base-toolbar')).toBeTruthy()
    expect(document.querySelector('.base-main > .base-table-wrap')).toBeTruthy()
    // 三个表头 SVG 的 class/内容互不相同。
    const headerSvgs = [filesHeader, timeHeader, textHeader].map(el => el.querySelector('svg')!.outerHTML)
    expect(new Set(headerSvgs).size).toBe(3)

    fireEvent.click(screen.getByRole('button', { name: '甲' }))
    const dialog = await screen.findByRole('dialog', { name: '记录 甲' })
    const propSvgs = ['附件', '时间', '文本'].map(name => within(dialog).getByTitle(name).querySelector('svg')!.outerHTML)
    expect(new Set(propSvgs).size).toBe(3)
    expect(propSvgs[0]).toContain('lucide-paperclip')
  })

  it('视图预览支持选择附件或媒体字段，同名伴生目录不串台，区分图片/视频/不支持扩展名', async () => {
    const files: ScanFile[] = [
      note('收藏/甲.md', '视频: "[[视频.mp4]]"'),
      { path: '收藏/甲/视频.mp4', size: 100, ctime: 1, mtime: 1 },
      note('收藏/乙.md', '视频: "[[视频.mp4]]"'),
      { path: '收藏/乙/视频.mp4', size: 100, ctime: 1, mtime: 1 },
      note('收藏/丙.md', '附件: ["[[封面.png]]"]'),
      { path: '收藏/丙/封面.png', size: 100, ctime: 1, mtime: 1 },
      note('收藏/丁.md', '附件: ["[[报告.pdf]]"]'),
      { path: '收藏/丁/报告.pdf', size: 100, ctime: 1, mtime: 1 },
    ]
    const v = vaultOf(files)
    expect(v.host.resolve('视频.mp4', '收藏/甲.md')).toBe('收藏/甲/视频.mp4')
    expect(v.host.resolve('视频.mp4', '收藏/乙.md')).toBe('收藏/乙/视频.mp4')

    const makeCardsText = (image?: string) => `_id: 01PREVIEWTEST000
schema:
  version: 1
  properties:
    - { name: 视频, type: text }
    - { name: 附件, type: files }
views:
  - type: cards
    name: 画廊
    order: [file.name]
${image ? `    image: ${image}\n` : ''}`
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(files.map(f => [f.path, `---\n${f.frontmatter ?? ''}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.m_dbase_config', configRel: '.m_dbase_config', id: '01PREVIEWTEST000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.m_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-data-url')) return reply({ dataUrl: 'data:image/png;base64,iVBORw0KGgo=' })
      return reply({})
    }))
    let current = makeCardsText()
    const onChange = vi.fn((next: string) => { current = next })
    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={current} path="/proj/m.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    await screen.findByRole('button', { name: '甲' })
    // 设置里“视图预览”同时列出附件字段与其他字段，并支持切换。
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    const select = await screen.findByLabelText('视图预览') as HTMLSelectElement
    expect(within(select).getByRole('option', { name: '附件' })).toBeTruthy()
    expect(within(select).getByRole('option', { name: '视频' })).toBeTruthy()
    fireEvent.change(select, { target: { value: 'field:视频' } })
    expect(onChange).toHaveBeenCalled()
    expect(current).toContain('image: 视频')

    // 切到“视频”字段：甲、乙各自流式播放自己伴生目录下的视频，不串台。
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={makeCardsText('视频')} path="/proj/m.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    const videoSrcs = Array.from(document.querySelectorAll('video')).map(el => decodeURIComponent(el.getAttribute('src') ?? ''))
    expect(videoSrcs.length).toBe(2)
    expect(videoSrcs.some(src => src.includes('/proj/收藏/甲/视频.mp4'))).toBe(true)
    expect(videoSrcs.some(src => src.includes('/proj/收藏/乙/视频.mp4'))).toBe(true)

    // 切到“附件”字段：png 渲染图片，pdf 显示明确不支持预览文案。
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={makeCardsText('附件')} path="/proj/m.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    await waitFor(() => expect(document.querySelector('.base-card-cover img')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo='))
    expect(screen.getByText('.pdf 类型的文件不支持预览')).toBeTruthy()
  })

  it('dbase 支持全屏查看与 Esc 退出，不卸载重建视图，且浮层打开时 Esc 不提前退出全屏', async () => {
    const dbText = `_id: 01FULLSCREENTEST
views:
  - type: table
    name: 全部
    order: [file.name]
`
    const file: FileContent = { path: '/proj/demo.dbase', text: dbText, binary: false, truncated: false }
    let scanCalls = 0
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) { scanCalls++; return reply({ root: '/proj', files: [note('甲.md', '标题: one')], truncated: false, unread: 0 }) }
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery([['甲.md', '---\n标题: one\n---\n']]))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.demo_dbase_config', configRel: '.demo_dbase_config', id: '01FULLSCREENTEST', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.demo_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    const live = { read: async () => file, write: async () => ({ path: file.path }) }
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <FileEditor file={file} live={live} />
    </BaseScope.Provider>)
    await screen.findByRole('button', { name: '甲' })
    expect(scanCalls).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const dialog = await screen.findByRole('dialog', { name: 'demo.dbase 全屏视图' })
    expect(dialog.classList.contains('is-base-fullscreen')).toBe(true)
    expect(within(dialog).getByRole('button', { name: '退出全屏' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '甲' })).toBeTruthy()
    // 切换全屏保持同一 BaseView 实例，不重扫全库。
    expect(scanCalls).toBe(1)

    // 先打开浮层，第一次 Esc 应只关闭浮层而不退出全屏。
    fireEvent.click(within(dialog).getByRole('button', { name: '设置' }))
    await waitFor(() => expect(document.querySelector('.base-popover')).toBeTruthy())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'demo.dbase 全屏视图' })).toBeTruthy()
    // 关闭浮层后再次 Esc 退出全屏。
    fireEvent.keyDown(document.querySelector('.base-popover')!, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.base-popover')).toBeNull())
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'demo.dbase 全屏视图' })).toBeNull())
    expect(scanCalls).toBe(1)
  })

  it('列宽拖动支持窄到 48px 并持久化回 .dbase，表头使用 .base-th-label；单元格默认 2 行并支持按列/默认设置行数', async () => {
    const makeSchema = (extra = '') => `_id: 01COLRESIZETEST0
schema:
  version: 1
  properties:
    - { name: 数量, type: number }
    - { name: 描述, type: text }
views:
  - type: table
    name: 表格
    order: [file.name, 数量, 描述]
${extra}`
    const parsed0 = parseBase(makeSchema()).base!
    expect(defaultMaxLinesOf(parsed0.views![0])).toBe(2)
    expect(maxLinesOf(parsed0.views![0], '描述')).toBe(2)
    const updated = setColumnMaxLines('表格', '描述', 4)(parsed0)
    const roundTripped = parseBase(stringifyBase(updated)).base!
    expect(maxLinesOf(roundTripped.views![0], '描述')).toBe(4)
    expect(maxLinesOf(roundTripped.views![0], '数量')).toBe(2)
    const unlimited = parseBase(stringifyBase(setColumnMaxLines('表格', '描述', 0)(roundTripped))).base!
    expect(maxLinesOf(unlimited.views![0], '描述')).toBe(0)

    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [note('甲.md', '数量: 12\n描述: "第一行\\n第二行\\n第三行"')], truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery([['甲.md', '---\n数量: 12\n描述: "第一行\\n第二行\\n第三行"\n---\n']]))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.c_dbase_config', configRel: '.c_dbase_config', id: '01COLRESIZETEST0', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.c_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    let current = makeSchema('    columnSize:\n      note.数量: 60\n')
    const onChange = vi.fn((next: string) => { current = next })
    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={current} path="/proj/c.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    await screen.findByRole('button', { name: '甲' })
    // 已保存的窄列宽（60px）直接落到 <colgroup><col>，不被 120px 下限覆盖。
    const cols = Array.from(document.querySelectorAll('colgroup col')) as HTMLElement[]
    expect(cols[2].style.width).toBe('60px')
    // 表头文字使用独立 .base-th-label 承载渐变遮罩。
    expect(screen.getByRole('button', { name: '数量' }).querySelector('.base-th-label')).toBeTruthy()
    // 默认单元格限制 2 行。
    const rowCells = Array.from(document.querySelectorAll('tbody tr td'))
    expect(rowCells[3].getAttribute('data-lines')).toBe('2')

    // 拖动“数量”列手柄到最小列宽 48px，并验证持久化写回 columnSize。
    const ths = Array.from(document.querySelectorAll('thead th'))
    Object.defineProperty(ths[2], 'getBoundingClientRect', { value: () => ({ width: 60 }), configurable: true })
    const handle = ths[2].querySelector('.base-resize')!
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: 20, pointerId: 1 })
    fireEvent.pointerUp(handle, { clientX: 20, pointerId: 1 })
    expect(onChange).toHaveBeenCalled()
    expect(current).toContain('note.数量: 48')

    // 按列设置“描述”为 4 行，再设为不限制（0）。
    fireEvent.contextMenu(screen.getByRole('button', { name: '描述' }))
    const lineSelect = await screen.findByLabelText('显示行数')
    fireEvent.change(lineSelect, { target: { value: '4' } })
    expect(current).toContain('note.描述: 4')
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={current} path="/proj/c.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    expect(document.querySelectorAll('tbody tr td')[3].getAttribute('data-lines')).toBe('4')

    fireEvent.change(screen.getByLabelText('显示行数'), { target: { value: '0' } })
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={current} path="/proj/c.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    expect(document.querySelectorAll('tbody tr td')[3].getAttribute('data-lines')).toBeNull()
  })

  it('does not re-trigger docs/dbase/ensure when parent re-renders with a new inline onChange callback', async () => {
    let ensureCalls = 0
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [note('甲.md', '')], truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery([['甲.md', '---\n---\n']]))
      if (url.endsWith('/docs/dbase/ensure')) {
        ensureCalls++
        return reply({ configDir: '/proj/.stable_dbase_config', configRel: '.stable_dbase_config', id: '01STABLEDBASE000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      }
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.stable_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    const schema = 'views:\n  - type: table\n    name: 表格\n    id: vt1\n'
    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={schema} path="/proj/stable.dbase" onChange={() => undefined} />
    </BaseScope.Provider>)
    await screen.findByRole('button', { name: '甲' })
    expect(ensureCalls).toBe(1)
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={schema} path="/proj/stable.dbase" onChange={() => undefined} />
    </BaseScope.Provider>)
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={schema} path="/proj/stable.dbase" onChange={() => undefined} />
    </BaseScope.Provider>)
    await Promise.resolve()
    expect(ensureCalls).toBe(1)
  })

  it('项目内 .dbase 使用后端 /dbase/query 计算 AST 公式、强转与 fieldErrors，缺失接口时不静默回退旧前端公式', async () => {
    const dbText = `_id: 01BACKENDFORMULA0
schema:
  version: 1
  properties:
    - { name: 单价, type: number }
    - { name: 订单等级, type: formula, formula: 'if_val(prop("单价") >= 1000, "S级大单", "B级小单")' }
    - { name: 禁用幂运算, type: formula, formula: 'prop("单价") ** 2' }
views:
  - type: table
    name: 全部
    id: vf1
    order: [file.name, 单价, 订单等级, 禁用幂运算]
`
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) {
        return reply({
          root: '/proj',
          files: [
            note('01.md', '单价: "2500.5"'),
            note('02.md', '单价: true'),
          ],
          truncated: false,
          unread: 0,
        })
      }
      if (url.endsWith('/dbase/query')) {
        return reply({
          rows: [
            { id: null, path: '01.md', folder: '', name: '01.md', ext: 'md', mtime: 0, size: 0, tags: [], properties: { 单价: 2500.5 }, computed: { 订单等级: 'S级大单', 禁用幂运算: null }, relations: {} },
            { id: null, path: '02.md', folder: '', name: '02.md', ext: 'md', mtime: 0, size: 0, tags: [], properties: { 单价: null }, computed: { 订单等级: 'B级小单', 禁用幂运算: null }, relations: {} },
          ],
          total: 2,
          offset: 0,
          limit: 100,
          hasMore: false,
          nextOffset: null,
          groups: [],
          aggregates: { count: 2, fields: {} },
          fieldErrors: [
            { path: '01.md', field: '禁用幂运算', raw: 'prop("单价") ** 2', reason: 'Unsupported binary operator: Pow' },
            { path: '02.md', field: '单价', raw: true, reason: 'expected number, got boolean' },
            { path: '02.md', field: '禁用幂运算', raw: 'prop("单价") ** 2', reason: 'Unsupported binary operator: Pow' },
          ],
          signature: 'sig-bf',
          mode: 'sqlite-derived',
          formulaExprs: {
            订单等级: 'if_val(prop("单价") >= 1000, "S级大单", "B级小单")',
            禁用幂运算: 'prop("单价") ** 2',
          },
        })
      }
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.bf_dbase_config', configRel: '.bf_dbase_config', id: '01BACKENDFORMULA0', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.bf_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))

    const { unmount } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={dbText} path="/proj/bf.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    expect(await screen.findByText('S级大单')).toBeTruthy()
    expect(screen.getByText('B级小单')).toBeTruthy()
    expect(screen.getByText('2500.5')).toBeTruthy()
    const errs = screen.getAllByText('公式出错')
    expect(errs).toHaveLength(2)
    expect(errs[0].getAttribute('title')).toBe('Unsupported binary operator: Pow')
    expect(screen.getByText(/1 项数据校验警告/)).toBeTruthy()
    unmount()

    // 缺失 /dbase/query（404）时必须报错阻断，不能回退到旧前端公式引擎。
    resetVaultCache()
    resetDbaseQueryCache()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: [note('01.md', '单价: 1000')], truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply({ detail: 'Not Found' }, 404)
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.bf_dbase_config', configRel: '.bf_dbase_config', id: '01BACKENDFORMULA0', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.bf_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={dbText} path="/proj/bf.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    expect(await screen.findByText(/没有后端查询接口/)).toBeTruthy()
    expect(screen.queryByText('S级大单')).toBeNull()
  })

  it('新增或修改公式字段时走单列 /dbase/formula/eval-column 增量计算，不触发整表重查或 rescan', async () => {
    const baseText = `_id: 01EVALCOL00000001
schema:
  version: 1
  properties:
    - { name: 单价, type: number }
    - { name: 订单等级, type: formula, formula: 'IF([单价] >= 1000, "大单", "小单")' }
views:
  - type: table
    name: 全部
    id: vec1
    order: [file.name, 单价, 订单等级]
`
    const withNewFormula = `_id: 01EVALCOL00000001
schema:
  version: 1
  properties:
    - { name: 单价, type: number }
    - { name: 订单等级, type: formula, formula: 'IF([单价] >= 1000, "大单", "小单")' }
    - { name: 单价翻倍, type: formula, formula: '[单价] * 2' }
views:
  - type: table
    name: 全部
    id: vec1
    order: [file.name, 单价, 订单等级, 单价翻倍]
`
    const withBadFormula = `_id: 01EVALCOL00000001
schema:
  version: 1
  properties:
    - { name: 单价, type: number }
    - { name: 订单等级, type: formula, formula: 'IF([单价] >= 1000, "大单", "小单")' }
    - { name: 单价翻倍, type: formula, formula: '[单价] ** 2' }
views:
  - type: table
    name: 全部
    id: vec1
    order: [file.name, 单价, 订单等级, 单价翻倍]
`
    let scanCalls = 0
    let queryCalls = 0
    const evalBodies: Record<string, unknown>[] = []
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/scan')) {
        scanCalls++
        return reply({
          root: '/proj',
          files: [note('01.md', '单价: 2500.5'), note('02.md', '单价: 100')],
          truncated: false,
          unread: 0,
        })
      }
      if (url.endsWith('/dbase/query')) {
        queryCalls++
        return reply({
          rows: [
            { id: null, path: '01.md', folder: '', name: '01.md', ext: 'md', mtime: 0, size: 0, tags: [], properties: { 单价: 2500.5 }, computed: { 订单等级: '大单' }, relations: {} },
            { id: null, path: '02.md', folder: '', name: '02.md', ext: 'md', mtime: 0, size: 0, tags: [], properties: { 单价: 100 }, computed: { 订单等级: '小单' }, relations: {} },
          ],
          total: 2,
          offset: 0,
          limit: 100,
          hasMore: false,
          nextOffset: null,
          groups: [],
          aggregates: { count: 2, fields: {} },
          fieldErrors: [],
          formulaExprs: { 订单等级: 'IF([单价] >= 1000, "大单", "小单")' },
          signature: 'sig-ec',
          mode: 'sqlite-derived',
        })
      }
      if (url.endsWith('/dbase/formula/eval-column')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        evalBodies.push(body)
        if (String(body.formula).includes('**')) {
          return reply({ field: body.field, formula: body.formula, values: {}, errors: {}, syntaxError: '不支持幂运算 **' })
        }
        return reply({ field: body.field, formula: body.formula, values: { '01.md': 5001, '02.md': 200 }, errors: {}, syntaxError: null })
      }
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.ec_dbase_config', configRel: '.ec_dbase_config', id: '01EVALCOL00000001', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.ec_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))

    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={baseText} path="/proj/ec.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    expect(await screen.findByText('大单')).toBeTruthy()
    expect(queryCalls).toBe(1)
    expect(scanCalls).toBe(1)
    expect(evalBodies).toHaveLength(0)

    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={withNewFormula} path="/proj/ec.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    expect(await screen.findByText('5001')).toBeTruthy()
    expect(screen.getByText('200')).toBeTruthy()
    expect(queryCalls).toBe(1)
    expect(scanCalls).toBe(1)
    expect(evalBodies).toHaveLength(1)
    expect(evalBodies[0].field).toBe('单价翻倍')
    expect(evalBodies[0].formula).toBe('[单价] * 2')
    expect(evalBodies[0].paths).toEqual(['01.md', '02.md'])

    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={withBadFormula} path="/proj/ec.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)
    const errs = await screen.findAllByText('公式出错')
    expect(errs).toHaveLength(2)
    expect(errs[0].getAttribute('title')).toBe('不支持幂运算 **')
    expect(queryCalls).toBe(1)
    expect(scanCalls).toBe(1)
    expect(evalBodies).toHaveLength(2)
  })

  it('rollupExpression 生成 ANTLR4 [关联].[目标] 与 JOIN/UNIQUE/COMPACT 公式，不再产出旧 formulas: 语法', () => {
    expect(rollupExpression('学生', '学习状态', 'show')).toBe('JOIN([学生].[学习状态], "、")')
    expect(rollupExpression('学生', '学习状态', 'unique')).toBe('JOIN(UNIQUE([学生].[学习状态]), "、")')
    expect(rollupExpression('学生', '备注', 'count_filled')).toBe('LEN(COMPACT([学生].[备注]))')
    expect(rollupExpression('学生', '金额', 'sum')).toBe('SUM([学生].[金额])')
    expect(rollupExpression('学生', '', 'count')).toBe('LEN([学生])')
    expect(rollupExpression('学生', '学习状态', 'show')).not.toContain('.map(')
  })

  it('views_order 支持按 id/name 排序、拖动重排、增删改复制与设为默认，并往返 YAML', () => {
    const raw = [
      '_id: 01TESTDATABASE00',
      'views_order:',
      '- v_card',
      '- 表格视图',
      'views:',
      '- type: table',
      '  name: 表格视图',
      '  id: v_table',
      '  order: [file.name]',
      '- type: cards',
      '  name: 卡片视图',
      '  id: v_card',
      '  order: [file.name]',
      '- type: list',
      '  name: 列表视图',
      '  id: v_list',
      '  order: [file.name]',
    ].join('\n')
    const parsed = parseBase(raw).base!
    // 同时兼容 id 与 name，未列出的视图追在末尾。
    expect(orderedViews(parsed).map(v => v.name)).toEqual(['卡片视图', '表格视图', '列表视图'])

    // 拖动列表视图到卡片视图之前，写入 views_order 且不改 views 原定义顺序。
    const reordered = reorderViews(parsed, '列表视图', '卡片视图', 'before')
    expect((reordered as typeof reordered & { views_order?: string[] }).views_order).toEqual(['v_list', 'v_card', 'v_table'])
    expect(reordered.views!.map(v => v.name)).toEqual(['表格视图', '卡片视图', '列表视图'])
    const roundTripped = parseBase(stringifyBase(reordered)).base!
    expect(orderedViews(roundTripped).map(v => v.name)).toEqual(['列表视图', '卡片视图', '表格视图'])

    // 复制视图插入到原视图后面。
    const duplicated = duplicateViewOrdered(roundTripped, '卡片视图')
    expect(orderedViews(duplicated).map(v => v.name)).toEqual(['列表视图', '卡片视图', '卡片视图 2', '表格视图'])

    // 设为默认将目标移到第一位。
    const defaulted = setDefaultViewOrdered(duplicated, '表格视图')
    expect(orderedViews(defaulted)[0].name).toBe('表格视图')

    // 删除视图同时清理 views_order。
    const deleted = deleteViewOrdered(defaulted, '卡片视图 2')
    expect(orderedViews(deleted).map(v => v.name)).toEqual(['表格视图', '列表视图', '卡片视图'])
    expect((deleted as typeof deleted & { views_order?: string[] }).views_order).toHaveLength(3)

    // appendViewToOrder 把新视图追加到 views_order 末尾；renameViewOrdered 替换手写 name 引用。
    const appended = appendViewToOrder({ ...deleted, views: [...deleted.views!, { type: 'table', name: '新增视图', id: 'v_new' }] }, '新增视图')
    expect((appended as typeof appended & { views_order?: string[] }).views_order).toEqual(['v_table', 'v_list', 'v_card', 'v_new'])
    const namedBase = parseBase('views_order:\n- 表格视图\nviews:\n- type: table\n  name: 表格视图\n').base!
    const renamed = renameViewOrdered(namedBase, '表格视图', '主视图')
    expect((renamed as typeof renamed & { views_order?: string[] }).views_order).toEqual(['主视图'])

    // addVisibleField 支持指定锚点左侧/右侧插入。
    const leftAdded = addVisibleField('表格视图', '前置列', 'text', [], { anchor: 'file.name', side: 'left' })(parsed)
    expect(leftAdded.views!.find(v => v.name === '表格视图')!.order).toEqual(['前置列', 'file.name'])
    const rightAdded = addVisibleField('表格视图', '后置列', 'number', [], { anchor: 'file.name', side: 'right' })(leftAdded)
    expect(rightAdded.views!.find(v => v.name === '表格视图')!.order).toEqual(['前置列', 'file.name', '后置列'])
  })

  it('dbase 视图与表头改为右键菜单，支持拖动视图排序写入 views_order 及在表头左右插入列', async () => {
    const dbText = [
      '_id: 01TESTDATABASE00',
      'filters:',
      '  and:',
      '  - file.folder == "任务"',
      'schema:',
      '  version: 1',
      '  properties:',
      '  - name: 状态',
      '    type: select',
      '    options: [{ name: 进行中, color: blue }]',
      '  - name: 价格',
      '    type: number',
      'views:',
      '- type: table',
      '  name: 表格',
      '  id: v_table',
      '  order: [file.name, 状态, 价格]',
      '- type: list',
      '  name: 列表',
      '  id: v_list',
      '  order: [file.name]',
      '- type: cards',
      '  name: 画廊',
      '  id: v_cards',
      '  order: [file.name]',
    ].join('\n')
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: RECORDS, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(RECORDS.map(r => [r.path, `---\n${r.frontmatter}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.清单_dbase_config', configRel: '.清单_dbase_config', id: '01TESTDATABASE00', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.清单_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    let latestYaml = dbText
    const onChange = vi.fn((next: string) => { latestYaml = next })
    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={latestYaml} path="/proj/清单.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    const tableTab = await screen.findByRole('tab', { name: '表格' })
    const listTab = screen.getByRole('tab', { name: '列表' })
    const cardsTab = screen.getByRole('tab', { name: '画廊' })

    // 1. 再次左键点击已选中的视图页签不弹菜单；右键未选中的视图页签可弹出菜单。
    fireEvent.click(tableTab)
    expect(screen.queryByRole('menu', { name: '视图操作' })).toBeNull()
    fireEvent.contextMenu(listTab)
    expect(await screen.findByRole('menu', { name: '视图操作' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu', { name: '视图操作' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu', { name: '视图操作' })).toBeNull())

    // 2. 拖动“画廊”到“表格”左侧，YAML 写入 views_order 且重渲染后页签顺序同步。
    const dtData = new Map<string, string>()
    const dt = {
      effectAllowed: 'move',
      dropEffect: 'move',
      types: ['application/x-hermes-base-view'],
      setData: (type: string, value: string) => { dtData.set(type, value) },
      getData: (type: string) => dtData.get(type) ?? '',
    }
    const makeDragEvent = (type: string, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX })
      Object.defineProperty(event, 'dataTransfer', { value: dt })
      return event
    }
    vi.spyOn(tableTab, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 100, top: 0, right: 100, bottom: 32, height: 32, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent(cardsTab, makeDragEvent('dragstart', 220))
    fireEvent(tableTab, makeDragEvent('dragover', 10))
    fireEvent(tableTab, makeDragEvent('drop', 10))
    expect(onChange).toHaveBeenCalled()
    expect(latestYaml).toContain('views_order:')
    expect((parseBase(latestYaml).base as { views_order?: string[] }).views_order).toEqual(['v_cards', 'v_table', 'v_list'])
    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={latestYaml} path="/proj/清单.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    expect(screen.getAllByRole('tab').map(tab => tab.textContent?.trim())).toEqual(['画廊', '表格', '列表'])

    // 切回表格视图检查表头右键菜单与左右插入列。
    fireEvent.click(screen.getByRole('tab', { name: '表格' }))
    const statusHeader = await screen.findByRole('button', { name: '状态' })
    fireEvent.click(statusHeader)
    expect(screen.queryByRole('menu', { name: '列操作' })).toBeNull()
    fireEvent.contextMenu(statusHeader)
    const colMenu = await screen.findByRole('menu', { name: '列操作' })
    expect(within(colMenu).getByRole('button', { name: '在左侧插入列' })).toBeTruthy()
    expect(within(colMenu).getByRole('button', { name: '在右侧插入列' })).toBeTruthy()

    // 在“状态”左侧插入列“优先级”，order 应插在 file.name 和 状态 之间。
    fireEvent.click(within(colMenu).getByRole('button', { name: '在左侧插入列' }))
    fireEvent.change(await screen.findByLabelText('字段名'), { target: { value: '优先级' } })
    fireEvent.click(screen.getByRole('button', { name: '添加字段' }))
    await waitFor(() => expect(parseBase(latestYaml).base?.views?.find(v => v.name === '表格')?.order).toEqual(['file.name', '优先级', '状态', '价格']))
  })

  it('画廊卡片默认按类型排布字段名（数字/单选左右同行、文字上下结构），并支持视图级与字段级设置写回 YAML', async () => {
    const dbText = [
      '_id: 01CARDTEST000000',
      'filters:',
      '  and:',
      '  - file.folder == "任务"',
      'schema:',
      '  version: 1',
      '  properties:',
      '  - name: 状态',
      '    type: select',
      '    options: [{ name: 进行中, color: blue }]',
      '  - name: 价格',
      '    type: number',
      '  - name: 描述',
      '    type: text',
      '  - name: 数量',
      '    type: number',
      '  - name: 总价',
      '    type: formula',
      '    formula: "[价格] * [数量]"',
      'views:',
      '- type: cards',
      '  name: 画廊',
      '  id: v_cards',
      '  order: [file.name, 状态, 价格, 总价, 描述]',
    ].join('\n')
    const base = parseBase(dbText).base!
    expect(cardShowLabelsDefault(base.views![0])).toBe(true)
    expect(defaultCardFieldLayout('number')).toBe('inline')
    expect(defaultCardFieldLayout('select')).toBe('inline')
    expect(defaultCardFieldLayout('date')).toBe('inline')
    expect(defaultCardFieldLayout('text')).toBe('stack')
    expect(defaultCardFieldLayout('multi_select')).toBe('stack')

    const updated = setCardFieldOption('画廊', '描述', { showLabel: false, layout: 'inline', wrap: false })(base)
    expect(cardFieldOptionOf(updated.views![0], '描述')).toEqual({ showLabel: false, layout: 'inline', wrap: false })
    expect(resolveCardShowLabel(updated.views![0], '描述')).toBe(false)
    expect(resolveCardFieldLayout(updated.views![0], '描述', 'text')).toBe('inline')
    expect(resolveCardFieldWrap(updated.views![0], '描述')).toBe(false)

    // 全部恢复默认后自动清除键。
    const cleaned = setCardFieldOption('画廊', '描述', { showLabel: null, layout: 'auto', wrap: true })(updated)
    expect(cleaned.views![0].cardFieldOptions).toBeUndefined()

    const records: ScanFile[] = [{
      path: '任务/甲.md',
      name: '甲.md',
      size: 100,
      ctime: 1,
      mtime: 2,
      frontmatter: '_id: 01AAAAAAAAAAAAAA\n状态: 进行中\n价格: 30\n数量: 2\n描述: 一段较长的账号介绍文案\n',
    }]
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: records, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(records.map(r => [r.path, `---\n${r.frontmatter}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.卡片_dbase_config', configRel: '.卡片_dbase_config', id: '01CARDTEST000000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.卡片_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    let latestYaml = dbText
    const onChange = vi.fn((next: string) => { latestYaml = next })
    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={latestYaml} path="/proj/卡片.dbase" onChange={onChange} />
    </BaseScope.Provider>)

    const card = () => document.querySelector<HTMLElement>('.base-card')!
    await waitFor(() => expect(card()).toBeTruthy())
    const fieldsByLabel = () => Object.fromEntries(
      [...card().querySelectorAll<HTMLElement>('.base-card-field')].map(el => [
        el.querySelector('.base-card-field-label')?.textContent ?? el.getAttribute('title') ?? '',
        el,
      ]),
    )
    const initialFields = fieldsByLabel()
    expect(initialFields['状态'].getAttribute('data-layout')).toBe('inline')
    expect(initialFields['价格'].getAttribute('data-layout')).toBe('inline')
    expect(initialFields['总价'].getAttribute('data-layout')).toBe('inline')
    expect(initialFields['描述'].getAttribute('data-layout')).toBe('stack')
    expect(initialFields['状态'].getAttribute('data-show-label')).toBe('true')
    expect(initialFields['描述'].getAttribute('data-show-label')).toBe('true')

    // 打开设置：关闭全局“显示字段名”，并对“描述”单独开启显示字段名、左右同行与单行省略。
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    const globalToggle = await screen.findByLabelText('显示字段名')
    fireEvent.click(globalToggle)
    expect(latestYaml).toContain('cardShowLabels: false')

    fireEvent.click(screen.getByRole('button', { name: '设置 描述 卡片样式' }))
    const fieldMenu = await screen.findByRole('dialog', { name: '描述 卡片样式' })
    fireEvent.change(within(fieldMenu).getByLabelText('显示字段名'), { target: { value: 'show' } })
    fireEvent.change(within(fieldMenu).getByLabelText('字段排布'), { target: { value: 'inline' } })
    fireEvent.change(within(fieldMenu).getByLabelText('字段值换行'), { target: { value: 'nowrap' } })

    const parsedNext = parseBase(latestYaml).base!.views![0]
    expect(parsedNext.cardShowLabels).toBe(false)
    expect(parsedNext.cardFieldOptions).toEqual({
      'note.描述': { showLabel: true, layout: 'inline', wrap: false },
    })

    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={latestYaml} path="/proj/卡片.dbase" onChange={onChange} />
    </BaseScope.Provider>)
    const updatedFields = fieldsByLabel()
    expect(updatedFields['状态'].getAttribute('data-show-label')).toBe('false')
    expect(updatedFields['状态'].querySelector('.base-card-field-label')).toBeNull()
    expect(updatedFields['描述'].getAttribute('data-show-label')).toBe('true')
    expect(updatedFields['描述'].getAttribute('data-layout')).toBe('inline')
    expect(updatedFields['描述'].getAttribute('data-nowrap')).toBe('true')
  })

  it('text 属性按 Markdown 渲染并在单元格内原地展开 CodeMirror 编辑器（无悬浮保存窗），其余类型保持原编辑浮层', async () => {
    const dbText = [
      '_id: 01TEXTEDIT000000',
      'filters:',
      '  and:',
      '  - file.folder == "任务"',
      'schema:',
      '  version: 1',
      '  properties:',
      '  - name: 内容结构',
      '    type: text',
      '  - name: 价格',
      '    type: number',
      'views:',
      '- type: table',
      '  name: 表格',
      '  id: v_table',
      '  order: [file.name, 内容结构, 价格]',
    ].join('\n')
    const records: ScanFile[] = [{
      path: '任务/甲.md',
      name: '甲.md',
      size: 120,
      ctime: 1,
      mtime: 2,
      frontmatter: '_id: 01AAAAAAAAAAAAAA\n内容结构: "**重点** 参考 [方案](<资料/方案.md> \\"id:01DOC0001\\")\\n- [ ] 待写"\n价格: 10\n',
    }]
    let diskText = `---\n${records[0].frontmatter}---\n`
    const saved: Record<string, unknown>[] = []
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: records, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery([[records[0].path, diskText]]))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.文本_dbase_config', configRel: '.文本_dbase_config', id: '01TEXTEDIT000000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.文本_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-text')) return reply({ path: '任务/甲.md', text: diskText, binary: false, truncated: false })
      if (url.includes('/files/write-text') || url.includes('/api/fs/write-text')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { content?: string }
        saved.push(body)
        if (typeof body.content === 'string') diskText = body.content
        return reply({ ok: true })
      }
      return reply({})
    }))
    const onOpenLink = vi.fn()
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={dbText} path="/proj/文本.dbase" onChange={vi.fn()} onOpenLink={onOpenLink} />
    </BaseScope.Provider>)

    // 1. text 属性按 Markdown 渲染（加粗、文档引用图标、任务复选框）。
    const trigger = await screen.findByRole('button', { name: '编辑内容结构（甲）' })
    expect(trigger.querySelector('strong')?.textContent).toBe('重点')
    const link = trigger.querySelector<HTMLAnchorElement>('.cm-md-cell-link.ref')!
    expect(link.getAttribute('data-md-href')).toBe('资料/方案.md')
    expect(link.getAttribute('data-md-id')).toBe('01DOC0001')
    expect(link.querySelector('.cm-md-ref-icon')).toBeTruthy()
    expect(trigger.querySelector('.cm-md-task')).toBeTruthy()

    // 单击文档引用直接打开，不进入单元格编辑。
    fireEvent.mouseDown(link, { button: 0 })
    expect(onOpenLink).toHaveBeenCalledWith('/proj/任务/资料/方案.md')
    expect(document.querySelector('.base-inline-editor')).toBeNull()

    // 任务复选框可直接切换并写盘，不打开编辑器。
    fireEvent.click(trigger.querySelector<HTMLButtonElement>('.cm-md-task')!)
    expect(document.querySelector('.base-inline-editor')).toBeNull()
    await waitFor(() => expect(saved.length).toBe(1))
    expect(String(saved[0].content ?? '')).toContain('- [x] 待写')
    saved.length = 0

    // 2. 点击 text 单元格挂载覆盖在 document.body 上的 CodeMirror 浮层，不撑大表格行、不弹保存/清空窗。
    const origInnerHeight = window.innerHeight
    const origInnerWidth = window.innerWidth
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const td = document.querySelectorAll('tbody tr td')[2]
    let rectTop = 100
    let rectBottom = 156
    const rectSpy = vi.spyOn(td, 'getBoundingClientRect').mockImplementation(() => ({
      x: 200,
      y: rectTop,
      left: 200,
      top: rectTop,
      right: 380,
      bottom: rectBottom,
      width: 180,
      height: rectBottom - rectTop,
      toJSON: () => ({}),
    }))
    try {
      fireEvent.doubleClick(await screen.findByRole('button', { name: '编辑内容结构（甲）' }))
      const inlineHost = document.querySelector<HTMLElement>('.base-inline-editor.is-overlay')!
      expect(inlineHost).toBeTruthy()
      expect(inlineHost.parentElement).toBe(document.body)
      expect(td.querySelector('.base-inline-editor')).toBeNull()
      expect(td.querySelector('[data-editing="true"]')).toBeTruthy()
      expect(inlineHost.getAttribute('data-placement')).toBe('down')
      expect(inlineHost.style.top).toBe('100px')
      expect(inlineHost.style.bottom).toBe('')
      expect(inlineHost.style.width).toBe('280px')
      expect(screen.queryByRole('dialog', { name: '编辑内容结构（甲）' })).toBeNull()
      expect(screen.queryByRole('button', { name: '保存' })).toBeNull()
      const cmContent = inlineHost.querySelector<HTMLElement>('.cm-content')!
      expect(cmContent.getAttribute('aria-label')).toBe('内容结构（甲）')

      // 失焦或点击浮窗自身内边距/滚动条不应关闭编辑器。
      fireEvent.blur(cmContent)
      fireEvent.pointerDown(inlineHost)
      expect(document.querySelector('.base-inline-editor.is-overlay')).toBeTruthy()
      expect(saved).toHaveLength(0)

      // 按 Escape 取消编辑，不写盘。
      fireEvent.keyDown(cmContent, { key: 'Escape' })
      await waitFor(() => expect(document.querySelector('.base-inline-editor')).toBeNull())
      expect(td.querySelector('[data-editing="true"]')).toBeNull()
      expect(saved).toHaveLength(0)

      // 靠近底部时改为向上悬浮，避免被视口裁切；失焦仍保留，行滚出屏幕后才自动保存并关闭。
      rectTop = 700
      rectBottom = 756
      const { EditorView } = await import('@codemirror/view')
      fireEvent.doubleClick(await screen.findByRole('button', { name: '编辑内容结构（甲）' }))
      const nextHost = document.querySelector<HTMLElement>('.base-inline-editor.is-overlay')!
      expect(nextHost.getAttribute('data-placement')).toBe('up')
      expect(nextHost.style.bottom).toBe('44px')
      expect(nextHost.style.top).toBe('')
      const cm = EditorView.findFromDOM(nextHost)!
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: '新的 **结构**' } })
      fireEvent.blur(nextHost.querySelector('.cm-content')!)
      expect(document.querySelector('.base-inline-editor.is-overlay')).toBeTruthy()
      expect(saved).toHaveLength(0)

      const tableWrap = td.closest('.base-table-wrap')!
      // 仅部分滚出视口时仍保持打开并更新位置。
      rectTop = -12
      rectBottom = 28
      fireEvent.scroll(tableWrap)
      expect(document.querySelector('.base-inline-editor.is-overlay')).toBeTruthy()
      expect(nextHost.getAttribute('data-placement')).toBe('down')

      // 整行滚出屏幕后自动保存并关闭浮窗。
      rectTop = -80
      rectBottom = -24
      fireEvent.scroll(tableWrap)
      await waitFor(() => expect(document.querySelector('.base-inline-editor')).toBeNull())
      await waitFor(() => expect(saved.length).toBeGreaterThanOrEqual(1))
      expect(String(saved[0].content ?? '')).toContain('新的 **结构**')
      saved.length = 0

      // 再次打开后，点击浮窗外部区域提交保存并关闭。
      rectTop = 100
      rectBottom = 156
      fireEvent.doubleClick(await screen.findByRole('button', { name: '编辑内容结构（甲）' }))
      const thirdHost = document.querySelector<HTMLElement>('.base-inline-editor.is-overlay')!
      const cm3 = EditorView.findFromDOM(thirdHost)!
      cm3.dispatch({ changes: { from: 0, to: cm3.state.doc.length, insert: '外部点击保存' } })
      fireEvent.pointerDown(document.body)
      await waitFor(() => expect(document.querySelector('.base-inline-editor')).toBeNull())
      await waitFor(() => expect(saved.length).toBeGreaterThanOrEqual(1))
      expect(String(saved[0].content ?? '')).toContain('外部点击保存')
    } finally {
      rectSpy.mockRestore()
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight })
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth })
    }

    // 3. 非 text 字段（数字“价格”）仍使用原有浮层编辑器。
    fireEvent.click(screen.getByRole('button', { name: '编辑价格（甲）' }))
    expect(await screen.findByRole('dialog', { name: '编辑价格（甲）' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '保存' })).toBeTruthy()
  })

  it('删除字段时可选同时删除本数据库所有文档 frontmatter 中的同名属性（默认不删，公式字段不显示该选项）', async () => {
    const dbText = [
      '_id: 01DELFIELD000000',
      'filters:',
      '  and:',
      '  - file.folder == "任务"',
      'schema:',
      '  version: 1',
      '  properties:',
      '  - name: 备注',
      '    type: text',
      '  - name: 状态',
      '    type: select',
      '    options: [{ name: 进行中, color: blue }, { name: 完成, color: green }]',
      '  - name: 公式列',
      '    type: formula',
      '    formula: "1 + 1"',
      'views:',
      '- type: table',
      '  name: 表格',
      '  id: v_table',
      '  filters: \'note["状态"] == "进行中"\'',
      '  order: [file.name, 备注, 状态, 公式列]',
    ].join('\n')
    const disk = new Map<string, string>([
      ['/proj/任务/甲.md', '---\n_id: 01AAAAAAAAAAAAAA\n状态: 进行中\n备注: A\n---\n'],
      ['/proj/任务/乙.md', '---\n_id: 01BBBBBBBBBBBBBB\n状态: 完成\n备注: B\n---\n'],
      ['/proj/其他/丙.md', '---\n_id: 01CCCCCCCCCCCCCC\n状态: 进行中\n备注: C\n---\n'],
    ])
    const scanFiles: ScanFile[] = [
      { path: '任务/甲.md', name: '甲.md', size: 80, ctime: 1, mtime: 2, frontmatter: '_id: 01AAAAAAAAAAAAAA\n状态: 进行中\n备注: A\n' },
      { path: '任务/乙.md', name: '乙.md', size: 80, ctime: 1, mtime: 2, frontmatter: '_id: 01BBBBBBBBBBBBBB\n状态: 完成\n备注: B\n' },
      { path: '其他/丙.md', name: '丙.md', size: 80, ctime: 1, mtime: 2, frontmatter: '_id: 01CCCCCCCCCCCCCC\n状态: 进行中\n备注: C\n' },
    ]
    const written: { path: string; content: string }[] = []
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: scanFiles, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(scanFiles.map(f => [f.path, disk.get(`/proj/${f.path}`)!])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.删_dbase_config', configRel: '.删_dbase_config', id: '01DELFIELD000000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.删_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-text')) {
        const filePath = new URL(url, 'http://localhost').searchParams.get('path') ?? ''
        return reply({ path: filePath, text: disk.get(filePath) ?? '', binary: false, truncated: false })
      }
      if (url.includes('/files/write-text') || url.includes('/api/fs/write-text')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { path: string; content: string }
        written.push(body)
        disk.set(body.path, body.content)
        return reply({ ok: true })
      }
      return reply({})
    }))
    let latestYaml = dbText
    const onChange = vi.fn((next: string) => { latestYaml = next })
    const { rerender } = render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={latestYaml} path="/proj/删.dbase" onChange={onChange} />
    </BaseScope.Provider>)

    // 1. 公式字段删除确认里不显示“同时删除文档中的这个属性”。
    const formulaHeader = await screen.findByRole('button', { name: '公式列' })
    fireEvent.contextMenu(formulaHeader)
    fireEvent.click(await screen.findByRole('button', { name: '编辑字段' }))
    fireEvent.click(await screen.findByRole('button', { name: '删除字段' }))
    expect(screen.queryByRole('checkbox', { name: /同时删除文档中的这个属性/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    // 2. 默认不勾选：删除“状态”只删字段定义，不改写任何文档。
    fireEvent.contextMenu(await screen.findByRole('button', { name: '状态' }))
    fireEvent.click(await screen.findByRole('button', { name: '编辑字段' }))
    fireEvent.click(await screen.findByRole('button', { name: '删除字段' }))
    const statusCheckbox = await screen.findByRole('checkbox', { name: /同时删除文档中的这个属性（2 篇包含）/ })
    expect((statusCheckbox as HTMLInputElement).checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    await waitFor(() => expect(readSchema(parseBase(latestYaml).base!)?.some(f => f.name === '状态')).toBe(false))
    expect(written).toHaveLength(0)

    rerender(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={latestYaml} path="/proj/删.dbase" onChange={onChange} />
    </BaseScope.Provider>)

    // 3. 勾选复选框：删除“备注”同时从本数据库 2 篇文档（含筛选外的 乙.md）移除属性，不动库外 丙.md。
    fireEvent.contextMenu(await screen.findByRole('button', { name: '备注' }))
    fireEvent.click(await screen.findByRole('button', { name: '编辑字段' }))
    fireEvent.click(await screen.findByRole('button', { name: '删除字段' }))
    const remarkCheckbox = await screen.findByRole('checkbox', { name: /同时删除文档中的这个属性（2 篇包含）/ })
    fireEvent.click(remarkCheckbox)
    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    await waitFor(() => expect(readSchema(parseBase(latestYaml).base!)?.some(f => f.name === '备注')).toBe(false))
    await waitFor(() => expect(written.map(item => item.path).sort()).toEqual(['/proj/任务/乙.md', '/proj/任务/甲.md']))
    expect(disk.get('/proj/任务/甲.md')).not.toContain('备注:')
    expect(disk.get('/proj/任务/乙.md')).not.toContain('备注:')
    expect(disk.get('/proj/其他/丙.md')).toContain('备注: C')
  })

  it('记录弹窗支持顶栏与两侧 <> 按钮切换上一条/下一条记录', async () => {
    const dbText = [
      '_id: 01PREVNEXT000000',
      'filters:',
      '  and:',
      '  - file.folder == "笔记"',
      'views:',
      '- type: table',
      '  name: 表格',
      '  id: v_table',
      '  sort:',
      '  - property: file.name',
      '    direction: ASC',
      '  order: [file.name]',
    ].join('\n')
    const disk = new Map<string, string>([
      ['/proj/笔记/01-甲.md', '---\n_id: 01AAAAAAAAAAAAAA\n---\n内容甲'],
      ['/proj/笔记/02-乙.md', '---\n_id: 01BBBBBBBBBBBBBB\n---\n内容乙'],
      ['/proj/笔记/03-丙.md', '---\n_id: 01CCCCCCCCCCCCCC\n---\n内容丙'],
    ])
    const scanFiles: ScanFile[] = [
      { path: '笔记/01-甲.md', name: '01-甲.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01AAAAAAAAAAAAAA\n' },
      { path: '笔记/02-乙.md', name: '02-乙.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01BBBBBBBBBBBBBB\n' },
      { path: '笔记/03-丙.md', name: '03-丙.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01CCCCCCCCCCCCCC\n' },
    ]
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: scanFiles, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(scanFiles.map(f => [f.path, disk.get(`/proj/${f.path}`)!])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.切换_dbase_config', configRel: '.切换_dbase_config', id: '01PREVNEXT000000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.切换_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      if (url.includes('/api/fs/read-text')) {
        const filePath = new URL(url, 'http://localhost').searchParams.get('path') ?? ''
        return reply({ path: filePath, text: disk.get(filePath) ?? '', binary: false, truncated: false })
      }
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={dbText} path="/proj/切换.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)

    fireEvent.click(await screen.findByRole('button', { name: '01-甲' }))
    await screen.findByRole('dialog', { name: '记录 01-甲' })
    expect((screen.getByRole('button', { name: '上一条' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '上一条记录' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '下一条' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '下一条记录' }) as HTMLButtonElement).disabled).toBe(false)

    // 顶栏 > 按钮切换到 02-乙。
    fireEvent.click(screen.getByRole('button', { name: '下一条' }))
    await screen.findByRole('dialog', { name: '记录 02-乙' })
    expect((screen.getByRole('button', { name: '上一条' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '下一条' }) as HTMLButtonElement).disabled).toBe(false)

    // 弹窗右侧悬浮 > 按钮切换到 03-丙（且不会误关弹窗）。
    fireEvent.click(screen.getByRole('button', { name: '下一条记录' }))
    await screen.findByRole('dialog', { name: '记录 03-丙' })
    expect((screen.getByRole('button', { name: '下一条' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '下一条记录' }) as HTMLButtonElement).disabled).toBe(true)

    // 弹窗左侧悬浮 < 按钮切回 02-乙。
    fireEvent.click(screen.getByRole('button', { name: '上一条记录' }))
    await screen.findByRole('dialog', { name: '记录 02-乙' })
  })

  it('切换视图时设置浮层跟随当前视图，画廊支持分组展示且卡片宽度不串视图', async () => {
    const dbText = [
      '_id: 01VIEWSETTINGS00',
      'filters:',
      '  and:',
      '  - file.folder == "课程"',
      'schema:',
      '  version: 1',
      '  properties:',
      '  - name: 科目',
      '    type: select',
      '    options: [{ name: 数学, color: blue }, { name: 综合, color: green }]',
      '  - name: 状态',
      '    type: status',
      '    options: [{ name: 整理中, color: gray, group: todo }, { name: 在开课, color: green, group: done }]',
      'views:',
      '- type: table',
      '  name: 全部课程',
      '  id: v_table',
      '  groupBy: { property: 科目, direction: ASC }',
      '  order: [file.name, 科目, 状态]',
      '- type: kanban',
      '  name: 按状态看',
      '  id: v_kanban',
      '  groupBy: { property: 状态, direction: ASC }',
      '  order: [file.name, 科目]',
      '- type: cards',
      '  name: 课程卡片',
      '  id: v_cards_1',
      '  cardSize: 300',
      '  groupBy: { property: 科目, direction: ASC }',
      '  order: [file.name, 状态]',
      '- type: cards',
      '  name: 紧凑卡片',
      '  id: v_cards_2',
      '  cardSize: 180',
      '  order: [file.name, 状态]',
      '- type: list',
      '  name: 课程列表',
      '  id: v_list',
      '  groupBy: { property: 科目, direction: ASC }',
      '  order: [file.name, 状态]',
    ].join('\n')
    const records: ScanFile[] = [
      { path: '课程/数学衔接.md', name: '数学衔接.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01COURSE00000001\n科目: 数学\n状态: 整理中\n' },
      { path: '课程/综合衔接.md', name: '综合衔接.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01COURSE00000002\n科目: 综合\n状态: 在开课\n' },
    ]
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: records, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(records.map(r => [r.path, `---\n${r.frontmatter}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.课程_dbase_config', configRel: '.课程_dbase_config', id: '01VIEWSETTINGS00', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.课程_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={dbText} path="/proj/课程.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)

    // 表格视图：标明当前视图，并展示分组设置。
    fireEvent.click(await screen.findByRole('button', { name: '设置' }))
    let dialog = await screen.findByRole('dialog', { name: '设置' })
    expect(within(dialog).getByText('视图设置 · 全部课程（表格）')).toBeTruthy()
    expect((within(dialog).getByLabelText('分组') as HTMLSelectElement).value).toBe('科目')
    expect(within(dialog).getByLabelText('分组顺序')).toBeTruthy()

    // 切到看板视图：关闭原浮层，重新打开显示看板的分组设置。
    fireEvent.click(screen.getByRole('tab', { name: '按状态看' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    dialog = await screen.findByRole('dialog', { name: '设置' })
    expect(within(dialog).getByText('视图设置 · 按状态看（看板）')).toBeTruthy()
    expect((within(dialog).getByLabelText('分组') as HTMLSelectElement).value).toBe('状态')
    expect(within(dialog).getByLabelText('隐藏空分组')).toBeTruthy()

    // 切到画廊视图（带 groupBy）：按科目分组渲染，设置里显示分组=科目且卡片宽度为 300。
    fireEvent.click(screen.getByRole('tab', { name: '课程卡片' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull())
    const mathGroup = await screen.findByRole('button', { name: '数学1' })
    const generalGroup = screen.getByRole('button', { name: '综合1' })
    expect(mathGroup.getAttribute('aria-expanded')).toBe('true')
    expect(generalGroup.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(mathGroup)
    expect(mathGroup.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(mathGroup)
    expect(mathGroup.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    dialog = await screen.findByRole('dialog', { name: '设置' })
    expect(within(dialog).getByText('视图设置 · 课程卡片（画廊）')).toBeTruthy()
    expect((within(dialog).getByLabelText('分组') as HTMLSelectElement).value).toBe('科目')
    expect(within(dialog).getByLabelText('分组顺序')).toBeTruthy()
    expect((within(dialog).getByLabelText('卡片宽度') as HTMLInputElement).value).toBe('300')
    expect(within(dialog).getByLabelText('显示字段名')).toBeTruthy()

    // 切到另一张画廊视图（无 groupBy）：不渲染分组头，卡片宽度更新为 180，分组下拉为不分组。
    fireEvent.click(screen.getByRole('tab', { name: '紧凑卡片' }))
    expect(screen.queryByRole('button', { name: '数学1' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    dialog = await screen.findByRole('dialog', { name: '设置' })
    expect(within(dialog).getByText('视图设置 · 紧凑卡片（画廊）')).toBeTruthy()
    expect((within(dialog).getByLabelText('分组') as HTMLSelectElement).value).toBe('')
    expect((within(dialog).getByLabelText('卡片宽度') as HTMLInputElement).value).toBe('180')

    // 切到列表视图（即使文件里残留 groupBy）：同样不显示无效分组选项。
    fireEvent.click(screen.getByRole('tab', { name: '课程列表' }))
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    dialog = await screen.findByRole('dialog', { name: '设置' })
    expect(within(dialog).getByText('视图设置 · 课程列表（列表）')).toBeTruthy()
    expect(within(dialog).queryByLabelText('分组')).toBeNull()
  })

  it('画廊和看板卡片始终渲染视图配置的全部字段，空值显示占位符不跳过', async () => {
    const dbText = [
      '_id: 01CARDFIELDS0000',
      'filters:',
      '  and:',
      '  - file.folder == "试卷"',
      'schema:',
      '  version: 1',
      '  properties:',
      '  - name: 科目',
      '    type: select',
      '    options: [{ name: 英语, color: green }, { name: 语文, color: orange }]',
      '  - name: 满分',
      '    type: number',
      '  - name: 时长',
      '    type: number',
      '  - name: 有答案',
      '    type: checkbox',
      'views:',
      '- type: cards',
      '  name: 画廊',
      '  id: v_cards',
      '  order: [file.name, 科目, 满分, 时长, 有答案]',
      '- type: kanban',
      '  name: 看板',
      '  id: v_kanban',
      '  groupBy: { property: 科目, direction: ASC }',
      '  order: [file.name, 满分, 时长, 有答案]',
    ].join('\n')
    const records: ScanFile[] = [
      { path: '试卷/英语.md', name: '英语.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01PAPER000000001\n科目: 英语\n满分: 60\n时长: 90\n有答案: true\n' },
      { path: '试卷/语文.md', name: '语文.md', size: 40, ctime: 1, mtime: 2, frontmatter: '_id: 01PAPER000000002\n科目: 语文\n有答案: false\n' },
    ]
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/scan')) return reply({ root: '/proj', files: records, truncated: false, unread: 0 })
      if (url.endsWith('/dbase/query')) return reply(mockDbaseQuery(records.map(r => [r.path, `---\n${r.frontmatter}---\n`])))
      if (url.endsWith('/docs/dbase/ensure')) return reply({ configDir: '/proj/.试卷_dbase_config', configRel: '.试卷_dbase_config', id: '01CARDFIELDS0000', action: 'ok', migratedOrders: [], configKeyUpdated: false })
      if (url.endsWith('/docs/dbase/templates')) return reply({ configDir: '/proj/.试卷_dbase_config', templates: [] })
      if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
      if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
      return reply({})
    }))
    render(<BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={dbText} path="/proj/试卷.dbase" onChange={vi.fn()} />
    </BaseScope.Provider>)

    const labelsOf = (card: Element) =>
      [...card.querySelectorAll('.base-card-field-label')].map(el => el.textContent)

    await waitFor(() => expect(document.querySelectorAll('.base-card')).toHaveLength(2))
    const cards = [...document.querySelectorAll('.base-card')]
    const chineseCard = cards.find(card => card.textContent?.includes('语文'))!
    const englishCard = cards.find(card => card.textContent?.includes('英语'))!
    expect(labelsOf(englishCard)).toEqual(['科目', '满分', '时长', '有答案'])
    expect(labelsOf(chineseCard)).toEqual(['科目', '满分', '时长', '有答案'])
    const chineseEmptyPlaceholders = [...chineseCard.querySelectorAll('.base-placeholder')].map(el => el.textContent)
    expect(chineseEmptyPlaceholders).toEqual(['—', '—'])

    fireEvent.click(screen.getByRole('tab', { name: '看板' }))
    await waitFor(() => expect(document.querySelectorAll('.base-card')).toHaveLength(2))
    for (const card of document.querySelectorAll('.base-card')) {
      expect(labelsOf(card)).toEqual(['满分', '时长', '有答案'])
    }
  })
})

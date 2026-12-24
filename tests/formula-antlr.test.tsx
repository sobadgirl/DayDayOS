/* @vitest-environment jsdom */
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { parseBase } from '@type32/obsidian-bases-parser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BaseScope } from '../src/features/bases/context'
import { buildVault } from '../src/features/bases/data/vault'
import { FormulaInput, formulaError } from '../src/features/bases/fields/FormulaField'
import {
  extractFieldRefs,
  firstFormulaError,
  FORMULA_CATALOG,
  FORMULA_CATEGORIES,
  validateFormula,
} from '../src/features/bases/formula-antlr'
import { buildCatalog } from '../src/features/bases/model/properties'
import { SessionContext, type BaseSession } from '../src/features/bases/session'

const ORDERS_DB = parseBase(`schema:
  version: 1
  properties:
    - name: 单价
      type: number
    - name: 数量
      type: number
    - name: 客户
      type: relation
      database: customers.dbase
    - name: 联系人
      type: relation
      folder: contacts
    - name: 总价
      type: formula
      formula: "[单价] * [数量]"
views:
  - type: table
    name: 表格
`).base!

const CUSTOMERS_DB = parseBase(`schema:
  version: 1
  properties:
    - name: 城市
      type: text
    - name: 等级
      type: select
views:
  - type: table
    name: 表格
`).base!

function makeSession(overrides: Partial<BaseSession> = {}): BaseSession {
  const vault = buildVault({
    root: '/vault',
    truncated: false,
    unread: 0,
    files: [
      { path: 'orders.dbase', size: 100, ctime: 1, mtime: 1, frontmatter: null },
      { path: 'customers.dbase', size: 100, ctime: 1, mtime: 1, frontmatter: null },
      { path: 'orders/订单A.md', size: 100, ctime: 1, mtime: 1, frontmatter: '单价: 12\n数量: 3' },
      { path: 'orders/订单B.md', size: 100, ctime: 1, mtime: 1, frontmatter: '单价: 50\n数量: 2' },
      { path: 'contacts/张三.md', size: 100, ctime: 1, mtime: 1, frontmatter: '手机号: 13800000000\n部门: 销售部\n_id: abc' },
    ],
  })
  const catalog = buildCatalog(ORDERS_DB, vault)
  return {
    base: ORDERS_DB,
    dbPath: 'orders.dbase',
    view: ORDERS_DB.views![0],
    result: { rows: [], groups: [], summaries: {} } as unknown as BaseSession['result'],
    vault,
    catalog,
    owner: 'default',
    errors: new Map(),
    editable: true,
    movable: true,
    configure: vi.fn(),
    locked: false,
    setMeta: vi.fn(),
    defaultSourceFolder: 'orders',
    sourceFolders: ['orders'],
    sourceWarnings: [],
    sourceOf: () => undefined,
    getCachedDb: (relPath: string) => (relPath === 'customers.dbase' ? { base: CUSTOMERS_DB } : undefined),
    canUndo: false,
    canRedo: false,
    undo: async () => undefined,
    redo: async () => undefined,
    importRecords: async () => 0,
    addField: vi.fn(),
    renameOption: async () => undefined,
    renameFieldKey: async () => ({ updated: 0, skipped: 0, failed: 0 }),
    recordPaths: () => ['orders/订单A.md', 'orders/订单B.md'],
    update: async () => undefined,
    create: async () => undefined,
    templates: [],
    templatesSupported: false,
    createFromTemplate: async () => undefined,
    createTemplate: async () => undefined,
    openTemplateEditor: () => undefined,
    saveRecordAsTemplate: async () => undefined,
    renameTemplate: async () => undefined,
    setTemplateRepeat: async () => undefined,
    removeTemplate: async () => undefined,
    moveToSource: async () => undefined,
    upload: async () => '',
    rename: async () => undefined,
    duplicate: async () => undefined,
    trash: async () => undefined,
    openRecord: () => undefined,
    openFile: () => undefined,
    recordName: (path: string) => path.split('/').at(-1)!.replace(/\.md$/, ''),
    ...overrides,
  }
}

function Harness({
  initial = '',
  name = '总价',
  session = makeSession(),
  scope = { projectId: 'proj-1', owner: 'default' } as { projectId?: string; owner: string },
}: {
  initial?: string
  name?: string
  session?: BaseSession
  scope?: { projectId?: string; owner: string }
}) {
  const [value, setValue] = useState(initial)
  return (
    <BaseScope.Provider value={scope}>
      <SessionContext.Provider value={session}>
        <FormulaInput name={name} value={value} onChange={setValue} />
      </SessionContext.Provider>
    </BaseScope.Provider>
  )
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('formula-antlr validator and field refs', () => {
  it('accepts valid multi-style business formulas', () => {
    const valid = [
      '',
      '   ',
      '[单价] * [数量]',
      '[客户].[城市]',
      '=IF([A] = 1 AND [B] <> 2, "VIP｜" & [客户].[等级], "普通")',
      'IFS([分] >= 90, "优", [分] >= 60, "及格", true, "待提升")',
      'AND([A]>0, [B]>0)',
      'OR([A]=1, [B]=2)',
      'NOT([已完成])',
      'prop("单价")',
      'SUM([订单明细].[小计])',
      'DATEDIFF([开始日期], TODAY(), "days")',
    ]
    for (const expr of valid) {
      expect(validateFormula(expr), expr).toEqual([])
      expect(firstFormulaError(expr), expr).toBe('')
    }
    expect(formulaError('')).toBe('请输入公式。')
    expect(formulaError('   ')).toBe('请输入公式。')
    expect(formulaError('[单价] * [数量]')).toBe('')
  })

  it('extracts field refs including cross-table, escaped brackets, and legacy prop()', () => {
    expect(extractFieldRefs('[单价] * [数量]')).toEqual([['单价'], ['数量']])
    expect(extractFieldRefs('[客户].[城市] & [单价]')).toEqual([['客户', '城市'], ['单价']])
    expect(extractFieldRefs('=IF([A] = 1 AND [B] <> 2, "VIP｜" & [客户].[等级], "普通")')).toEqual([
      ['A'], ['B'], ['客户', '等级'],
    ])
    expect(extractFieldRefs('prop("单价") + [运费]')).toEqual([['单价'], ['运费']])
    expect(extractFieldRefs('[含\\[转义\\]字段]')).toEqual([['含[转义]字段']])
  })

  it('reports clear Chinese diagnostics for common business mistakes', () => {
    const comma = validateFormula('IF([A]>0，1,2)')
    expect(comma[0].message).toContain('中文标点「，」')
    expect(comma[0].message).toContain('英文「,」')
    expect(comma[0].hint).toContain('，')

    const fullParen = validateFormula('IF（[A], 1, 2)')
    expect(fullParen[0].message).toContain('中文标点「（」')
    expect(fullParen[0].message).toContain('英文「(」')

    const fullQuote = validateFormula('“VIP”')
    expect(fullQuote[0].message).toContain('中文标点「“」')

    const fullBracket = validateFormula('【单价】')
    expect(fullBracket[0].message).toContain('中文标点「【」')

    const emptyRef = validateFormula('[] + 1')
    expect(emptyRef[0].message).toContain('字段引用不能为空')

    const blankRef = validateFormula('[   ] + 1')
    expect(blankRef[0].message).toContain('字段引用不能为空')

    const unclosedBracket = validateFormula('[单价 * 2')
    expect(unclosedBracket[0].message).toContain('缺少右方括号 ]')

    const unclosedQuote = validateFormula('"未闭合')
    expect(unclosedQuote[0].message).toContain('字符串引号未闭合')

    const legacyBrace = validateFormula('{单价} * 2')
    expect(legacyBrace[0].message).toContain('方括号 [字段名]')

    const power = validateFormula('[A] ** 2')
    expect(power[0].message).toContain('不支持幂运算 **')

    const missingParen = validateFormula('IF([A] > 0, 1, 2')
    expect(missingParen[0].message).toContain('缺少右括号 )')

    const extraParen = validateFormula('[A] + 1)')
    expect(extraParen[0].message).toContain('多余的右括号 )')

    const incompleteRel = validateFormula('[客户].')
    expect(incompleteRel[0].message).toContain('跨表引用不完整')

    const tooDeep = validateFormula('[A].[B].[C].[D]')
    expect(tooDeep[0].message).toContain('最多支持 2 跳')

    expect(validateFormula('MAP([单价], ROUND(current * 1.1, 2))')).toEqual([])
    expect(validateFormula('FILTER([分数], current >= 60 AND index > 0)')).toEqual([])
    expect(validateFormula('REDUCE([金额], 0, acc + current)')).toEqual([])
    expect(validateFormula('current + 1')[0].message).toContain('仅在 MAP / FILTER / REDUCE')
    expect(validateFormula('MAP([单价], acc + current)')[0].message).toContain('仅在 REDUCE')
    expect(validateFormula('price * 2')[0].message).toContain('方括号 [price]')

    expect(validateFormula('LET(小计, [单价] * [数量], 折后, 小计 * 0.9, ROUND(折后, 2))')).toEqual([])
    expect(validateFormula('LET(sub, [单价] * 2, sub + 1)')).toEqual([])
    expect(validateFormula('LET(x, 1)')[0].message).toContain('奇数个')
    expect(validateFormula('LET([x], 1, 2)')[0].message).toContain('必须是变量名')
    expect(validateFormula('LET(x, x + 1, x)')[0].message).toContain('未知标识符')
    expect(validateFormula('单价 * 2')[0].message).toContain('方括号 [单价]')
  })

  it('provides full categorized function catalog', () => {
    const names = new Set(FORMULA_CATALOG.map(item => item.name))
    const expected = [
      'IF', 'IFS', 'SWITCH', 'COALESCE', 'IFBLANK', 'IFNULL', 'ISBLANK', 'EMPTY', 'ISNULL', 'AND', 'OR', 'NOT', 'BLANK', 'LET',
      'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'FLOOR', 'CEIL', 'CEILING', 'ABS', 'MIN', 'MAX', 'SUM', 'AVG', 'AVERAGE', 'COUNT', 'COUNTA',
      'CONCAT', 'CONCATENATE', 'JOIN', 'UNIQUE', 'COMPACT', 'MAP', 'FILTER', 'REDUCE', 'UPPER', 'LOWER', 'TRIM', 'LEN', 'LENGTH', 'LEFT', 'RIGHT', 'MID', 'SUBSTITUTE', 'CONTAINS', 'STARTSWITH', 'ENDSWITH', 'FORMAT', 'TEXT',
      'TODAY', 'NOW', 'YEAR', 'MONTH', 'DAY', 'DATEDIFF', 'DATETIME_DIFF',
    ]
    for (const fn of expected) expect(names.has(fn), fn).toBe(true)
    for (const cat of FORMULA_CATEGORIES) {
      expect(FORMULA_CATALOG.some(item => item.category === cat), cat).toBe(true)
    }
  })
})

describe('FormulaInput component UX', () => {
  it('shows syntax error with hint and valid badge', () => {
    render(<Harness initial="IF([A]>0，1,2)" scope={{ owner: 'default' }} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('中文标点「，」')
    expect(alert.textContent).toContain('建议：')

    const textarea = screen.getByLabelText('公式') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '[单价] * [数量]', selectionStart: 11 } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('语法通过')).toBeTruthy()
  })

  it('supports [ autocomplete with keyboard navigation', () => {
    render(<Harness scope={{ owner: 'default' }} />)
    const textarea = screen.getByLabelText('公式') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '[', selectionStart: 1 } })

    const listbox = screen.getByRole('listbox', { name: '字段补全' })
    expect(listbox.textContent).toContain('单价')
    expect(listbox.textContent).toContain('数字')
    expect(listbox.textContent).not.toContain('总价')

    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('[数量]')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('supports [关联]. cross-table autocomplete via cached database schema and folder fallback', async () => {
    render(<Harness scope={{ owner: 'default' }} />)
    const textarea = screen.getByLabelText('公式') as HTMLTextAreaElement

    fireEvent.change(textarea, { target: { value: '[客户].', selectionStart: 5 } })
    const dbList = screen.getByRole('listbox', { name: '客户 的目标字段' })
    expect(dbList.textContent).toContain('城市')
    expect(dbList.textContent).toContain('等级')
    fireEvent.click(screen.getByRole('option', { name: /城市/ }))
    expect(textarea.value).toBe('[客户].[城市]')

    fireEvent.change(textarea, { target: { value: '[联系人].', selectionStart: 6 } })
    const folderList = screen.getByRole('listbox', { name: '联系人 的目标字段' })
    expect(folderList.textContent).toContain('手机号')
    expect(folderList.textContent).toContain('部门')
    expect(folderList.textContent).not.toContain('_id')
  })

  it('loads target .dbase schema via readNote when not cached', async () => {
    const baseText = `schema:
  version: 1
  properties:
    - name: 区域
      type: text
views:
  - type: table
    name: 表格
`
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/api/fs/read-text')) {
        return new Response(JSON.stringify({ text: baseText }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 })
    })
    const session = makeSession({ getCachedDb: () => undefined })
    render(<Harness session={session} scope={{ owner: 'default' }} />)
    const textarea = screen.getByLabelText('公式') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '[客户].', selectionStart: 5 } })

    await waitFor(() => {
      expect(screen.getByRole('listbox', { name: '客户 的目标字段' }).textContent).toContain('区域')
    })
    expect(fetchMock).toHaveBeenCalled()
  })

  it('filters functions by category tabs and inserts template at caret', () => {
    render(<Harness scope={{ owner: 'default' }} />)
    fireEvent.click(screen.getByRole('button', { name: '函数清单' }))
    fireEvent.click(screen.getByRole('tab', { name: '逻辑条件' }))
    expect(screen.getByText(/IF\(条件, 真值, 假值\?\)/)).toBeTruthy()
    expect(screen.queryByText(/DATEDIFF\(/)).toBeNull()

    fireEvent.change(screen.getByLabelText('查找函数'), { target: { value: '根据条件' } })
    fireEvent.click(screen.getByRole('button', { name: /IF\(条件, 真值, 假值\?\)/ }))

    const textarea = screen.getByLabelText('公式') as HTMLTextAreaElement
    expect(textarea.value).toBe('IF(, , )')
  })

  it('debounces backend preview request and renders computed value or explicit error', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ value: 36 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    render(<Harness initial="[单价] * [数量]" />)
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(260)
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/plugins/daydayos/projects/proj-1/dbase/formula/preview')
    expect(JSON.parse(String(init?.body))).toEqual({
      owner: 'default',
      path: '/vault/orders.dbase',
      formula: '[单价] * [数量]',
      samplePath: 'orders/订单A.md',
    })
    expect(screen.getByText('订单A → 36')).toBeTruthy()

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: '字段不存在：[单价]' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fireEvent.change(screen.getByLabelText('预览记录'), { target: { value: 'orders/订单B.md' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260)
    })
    expect(screen.getByText('字段不存在：[单价]')).toBeTruthy()

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({}), { status: 404, headers: { 'Content-Type': 'application/json' } }),
    )
    fireEvent.change(screen.getByLabelText('预览记录'), { target: { value: 'orders/订单A.md' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260)
    })
    expect(screen.getByText('后端公式预览接口暂不可用（HTTP 404）')).toBeTruthy()
  })

  it('supports function-name autocomplete and active function signature hint bar', () => {
    render(<Harness scope={{ owner: 'default' }} />)
    const textarea = screen.getByLabelText('公式') as HTMLTextAreaElement

    fireEvent.change(textarea, { target: { value: 'ROU', selectionStart: 3 } })
    const fnList = screen.getByRole('listbox', { name: '函数补全' })
    expect(fnList.textContent).toContain('ROUND(数字, 小数位?)')

    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('ROUND(, 2)')
    expect(screen.queryByRole('listbox')).toBeNull()

    fireEvent.change(textarea, { target: { value: 'IFS([单价] > 0, ', selectionStart: 14 } })
    const sigHint = screen.getByRole('note', { name: '函数参数提示' })
    expect(sigHint.textContent).toContain('IFS(条件1, 结果1, ...)')
    expect(sigHint.textContent).toContain('例：')
  })
})

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BaseView from '../src/features/bases/BaseView'
import { BaseScope } from '../src/features/bases/context'
import { resetDbaseQueryCache } from '../src/features/bases/data/query'
import { resetVaultCache } from '../src/features/bases/data/useVault'
import type { ScanFile } from '../src/features/bases/data/vault'
import { dayKey } from '../src/features/bases/model/dates'

const today = new Date()
const TODAY = dayKey(today)
const TOMORROW = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))

const note = (path: string, frontmatter: string): ScanFile => ({
  path,
  size: 1,
  ctime: Date.parse('2026-12-01T09:00:00'),
  mtime: Date.parse('2026-12-02T10:30:00'),
  frontmatter,
})

const CALENDAR_DB = `_id: 01CALENDARTEST00
schema:
  version: 1
  properties:
    - name: 科目
      type: select
      options:
        - { name: 语文, color: orange }
        - { name: 数学, color: blue }
        - { name: 英语, color: green }
        - { name: 综合, color: purple }
    - name: 状态
      type: status
      options:
        - { name: 待上课, color: gray, group: todo }
        - { name: 已调课, color: red, group: doing }
        - { name: 已完成, color: teal, group: done }
    - name: 标签
      type: multi_select
      options:
        - { name: 重点, color: yellow }
    - name: 上课时间
      type: datetime
    - name: 结束时间
      type: date
filters:
  and:
    - file.ext == "md"
views:
  - type: calendar
    name: 周课表
    id: vweek
    calendarMode: week
    start: 上课时间
    end: 结束时间
    order: [file.name, 科目, 状态, 上课时间]
`

const COURSE_FILES: ScanFile[] = [
  note('课程/初一秋季语文古诗词精讲提高班（周三晚间长标题测试）.md', `科目: 语文\n状态: 待上课\n标签:\n  - 重点\n上课时间: ${TODAY}T19:00\n`),
  note('课程/初一数学几何专题.md', `科目: 数学\n状态: 已调课\n上课时间: ${TODAY}T09:00\n`),
  note('课程/英语阅读训练.md', `科目: 英语\n状态: 已完成\n上课时间: ${TODAY}T14:30\n`),
  note('课程/综合素质集训营.md', `科目: 综合\n状态: 待上课\n上课时间: ${TODAY}\n结束时间: ${TOMORROW}\n`),
]

function mockScan(files: ScanFile[]) {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (input.endsWith('/scan')) {
      return Response.json({ root: '/proj', files, folders: ['课程'], truncated: false, unread: 0 })
    }
    if (input.endsWith('/dbase/query')) {
      return Response.json({ rows: [], total: 0, offset: 0, limit: 100, hasMore: false, nextOffset: null, groups: [], aggregates: { count: 0, fields: {} }, fieldErrors: [], signature: 'sig-cal', mode: 'sqlite-derived' })
    }
    return Response.json({ ok: true, groups: [], ids: {}, templates: [], configDir: '', configRel: '', id: '01CALENDARTEST00', action: 'ok', migratedOrders: [], configKeyUpdated: false })
  }))
}

afterEach(() => {
  cleanup()
  resetVaultCache()
  resetDbaseQueryCache()
  vi.unstubAllGlobals()
})

describe('日历视图颜色、换行与时间排序', () => {
  it('按 schema 选项颜色固定着色、周历按时间排序并带开始时间前缀、行高自适应不固定 24px', async () => {
    mockScan(COURSE_FILES)
    const { container } = render(
      <BaseScope.Provider value={{ owner: 'writer', projectId: 'p1', root: '/proj' }}>
        <BaseView text={CALENDAR_DB} path="/proj/总课表.dbase" />
      </BaseScope.Provider>,
    )

    const buttons = await waitFor(() => {
      const els = [...container.querySelectorAll<HTMLButtonElement>('.base-event')]
      expect(els).toHaveLength(4)
      return els
    })

    // 行高使用 minmax(24px, auto) 而不是写死的 24px。
    const weekEl = container.querySelector('.base-week') as HTMLElement
    expect(weekEl.style.gridTemplateRows).toContain('minmax(24px, auto)')

    // 同一天顺序：无时间跨天全天课在前，随后按 09:00 -> 14:30 -> 19:00 排列。
    const labels = buttons.map(btn => btn.textContent ?? '')
    expect(labels).toEqual([
      '综合素质集训营',
      '09:00初一数学几何专题',
      '14:30英语阅读训练',
      '19:00初一秋季语文古诗词精讲提高班（周三晚间长标题测试）',
    ])

    // 四个课各自占据不同 lane（gridRow 2, 3, 4, 5），互不重叠；跨天横条 span 2。
    expect(buttons.map(btn => btn.style.gridRow)).toEqual(['2', '3', '4', '5'])
    expect(buttons[0].style.gridColumn).toContain('span 2')

    // 颜色与 schema 选项一致：综合=purple(6)、数学=blue(5)、英语=green(4)、语文=orange(2)。
    expect(buttons.map(btn => btn.dataset.tone)).toEqual(['6', '5', '4', '2'])
    expect(buttons[3].title).toBe('19:00 初一秋季语文古诗词精讲提高班（周三晚间长标题测试）')
  })

  it('colorRules 优先于 colorBy，colorBy 优先于自动选项，且视图设置可配置“颜色按”', async () => {
    mockScan(COURSE_FILES)
    const withRules = CALENDAR_DB
      + '    colorBy: 状态\n'
      + '    colorRules:\n'
      + '      - { property: 科目, value: 英语, color: red }\n'
    const onChange = vi.fn()
    const { container } = render(
      <BaseScope.Provider value={{ owner: 'writer', projectId: 'p1', root: '/proj' }}>
        <BaseView text={withRules} path="/proj/总课表.dbase" onChange={onChange} />
      </BaseScope.Provider>,
    )

    const buttons = await waitFor(() => {
      const els = [...container.querySelectorAll<HTMLButtonElement>('.base-event')]
      expect(els).toHaveLength(4)
      return els
    })
    // 综合: 状态=待上课(gray=0); 数学: 状态=已调课(red=1); 英语: colorRules 命中 red(1) 覆盖 状态=已完成(teal=7); 语文: 状态=待上课(gray=0)
    expect(buttons.map(btn => btn.dataset.tone)).toEqual(['0', '1', '1', '0'])

    // 打开视图设置，确认“颜色按”选择器沿用 PropertySelect 规则（空选项 + 当前选中项 + 其余候选），并写入 colorBy。
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    const select = await screen.findByLabelText('颜色按') as HTMLSelectElement
    const optionLabels = [...select.options].map(opt => opt.textContent)
    expect(optionLabels).toEqual(['自动', '状态', '科目', '标签'])
    fireEvent.change(select, { target: { value: '标签' } })
    expect(onChange).toHaveBeenCalled()
    expect(onChange.mock.calls.at(-1)![0]).toContain('colorBy: 标签')
  })

  it('切到月历时不显示时间前缀、保留完整悬停提示', async () => {
    mockScan(COURSE_FILES)
    const monthDb = CALENDAR_DB.replace('calendarMode: week', 'calendarMode: month')
    const { container } = render(
      <BaseScope.Provider value={{ owner: 'writer', projectId: 'p1', root: '/proj' }}>
        <BaseView text={monthDb} path="/proj/总课表.dbase" />
      </BaseScope.Provider>,
    )

    const buttons = await waitFor(() => {
      const els = [...container.querySelectorAll<HTMLButtonElement>('.base-event')]
      expect(els).toHaveLength(4)
      return els
    })
    expect(container.querySelector('.base-calendar')?.getAttribute('data-mode')).toBe('month')
    expect(container.querySelector('.base-event-time')).toBeNull()
    const chinese = buttons.find(btn => btn.title.includes('古诗词精讲提高班'))!
    expect(chinese.title).toBe('初一秋季语文古诗词精讲提高班（周三晚间长标题测试）')
  })
})

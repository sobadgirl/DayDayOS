// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { BotsView } from '../src/components/BotsView'
import type { Bot } from '../src/domain/types'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

function mockProfilesRequest(initial: Array<{ name: string; display_name?: string; ui_meta?: Record<string, unknown>; ui_meta_revisions?: Record<string, number> }>) {
  const rows = initial.map(row => ({
    ...row,
    ui_meta: row.ui_meta ? structuredClone(row.ui_meta) : {},
    ui_meta_revisions: row.ui_meta_revisions ? { ...row.ui_meta_revisions } : { 'hermes-bots': 1, daydayos: 1 },
  }))
  const calls: Array<{ method: string; params: Record<string, unknown> }> = []
  const request = vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
    calls.push({ method, params })
    if (method === 'profiles.list') {
      const target = typeof params.profile === 'string' ? rows.filter(item => item.name === params.profile) : rows
      return { profiles: structuredClone(target) }
    }
    if (method === 'profiles.configure') {
      const row = rows.find(item => item.name === params.profile)
      if (!row) return { applied: { ui_meta: false } }
      const patch = params.ui_meta as Record<string, unknown>
      const expected = params.ui_meta_expected_revisions as Record<string, number>
      const conflicts: Record<string, number> = {}
      for (const ns of Object.keys(patch)) {
        const rev = row.ui_meta_revisions[ns] ?? 0
        if (expected?.[ns] !== rev) conflicts[ns] = rev
      }
      if (Object.keys(conflicts).length) return { applied: { ui_meta: false, ui_meta_conflicts: conflicts } }
      for (const [ns, value] of Object.entries(patch)) {
        if (value === null) delete row.ui_meta[ns]
        else row.ui_meta[ns] = structuredClone(value)
        row.ui_meta_revisions[ns] = (row.ui_meta_revisions[ns] ?? 0) + 1
      }
      return { applied: { ui_meta: true } }
    }
    throw new Error(`Unexpected RPC: ${method}`)
  })
  return { rows, calls, request: request as unknown as NonNullable<Parameters<typeof BotsView>[0]['request']> }
}

it('renders sticky group sections when groups exist, supports view toggle and collapse, and previews a bot before details', () => {
  const base: Bot = { id: 'a', name: '开发', sectionId: 'engineering', sectionName: '产品', group: '产品', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' }
  const bots = [base, { ...base, id: 'b', name: '设计', sectionId: 'design', sectionName: undefined, group: '未命名分组' }, { ...base, id: 'c', name: '助理', sectionId: undefined, sectionName: undefined, group: '未分组' }]
  const onOpenBot = vi.fn()
  const onChatBot = vi.fn()
  render(<BotsView bots={bots} selectedBot={null} onOpenBot={onOpenBot} onChatBot={onChatBot} />)

  // Grouped headings are shown
  expect(screen.getByRole('heading', { name: '产品' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: '未命名分组' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: '未分组' })).toBeTruthy()

  // View toggle switches between grouped and flat
  const viewToggle = screen.getByRole('group', { name: '视图方式' })
  fireEvent.click(within(viewToggle).getByRole('button', { name: '平铺' }))
  expect(screen.queryByRole('heading', { name: '产品' })).toBeNull()
  expect(window.localStorage.getItem('daydayos.bot-directory.view-mode.v1')).toBe('flat')

  fireEvent.click(within(viewToggle).getByRole('button', { name: '分组' }))
  const productToggle = screen.getByRole('button', { name: /产品/ })
  fireEvent.click(productToggle)
  expect(productToggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('button', { name: '查看 开发 的资料' })).toBeNull()
  fireEvent.click(productToggle)
  expect(screen.getByRole('button', { name: '查看 开发 的资料' })).toBeTruthy()

  const trigger = screen.getByRole('button', { name: '查看 设计 的资料' })
  act(() => trigger.focus())
  fireEvent.click(trigger)
  expect(onOpenBot).not.toHaveBeenCalled()
  const dialog = screen.getByRole('dialog', { name: '设计' })
  expect(within(dialog).getByText('BOT ID')).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: '开始聊天' })).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: '查看详情' })).toBeTruthy()
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('button', { name: '查看详情' }))
  expect(onOpenBot).toHaveBeenCalledExactlyOnceWith(bots[1], 'soul')
  if (screen.queryByRole('dialog')) fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

  fireEvent.change(screen.getByRole('textbox', { name: '搜索 BOT' }), { target: { value: '助理' } })
  expect(screen.queryByRole('button', { name: '查看 开发 的资料' })).toBeNull()
  expect(screen.getByRole('button', { name: '查看 助理 的资料' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: '产品' })).toBeNull()
})

it('hides per-tag edit buttons by default, reveals them on 编辑, puts 新建分组 in header, and syncs selectedTags', () => {
  const base: Bot = { id: 'a', name: '开发', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '', tags: ['研究'] }
  const bots = [base, { ...base, id: 'b', name: '设计', tags: ['写作'] }]
  const request = vi.fn() as unknown as NonNullable<Parameters<typeof BotsView>[0]['request']>
  const onSelectedTagsChange = vi.fn()
  render(<BotsView bots={bots} selectedBot={null} onOpenBot={vi.fn()} request={request} selectedTags={['研究']} onSelectedTagsChange={onSelectedTagsChange} />)

  // Controlled tag filter applied on initial render
  expect(screen.getByRole('button', { name: '查看 开发 的资料' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: '查看 设计 的资料' })).toBeNull()

  // No custom groups -> no ungrouped heading or view toggle
  expect(screen.queryByRole('heading', { name: '未分组' })).toBeNull()
  expect(screen.queryByRole('group', { name: '视图方式' })).toBeNull()

  const header = screen.getByRole('banner')
  expect(within(header).getByRole('button', { name: '新建分组' })).toBeTruthy()

  const filter = screen.getByRole('navigation', { name: '按标签筛选 BOT' })
  expect(within(filter).getByRole('button', { name: '编辑' })).toBeTruthy()
  expect(within(filter).queryByRole('button', { name: '编辑标签 研究' })).toBeNull()
  expect(within(filter).queryByRole('button', { name: '新建标签' })).toBeNull()

  const tagBtn = within(filter).getByRole('button', { name: /^研究/ })
  expect(tagBtn.querySelector('svg')).toBeTruthy()

  fireEvent.click(within(filter).getByRole('button', { name: '编辑' }))
  expect(within(filter).getByRole('button', { name: '编辑标签 研究' })).toBeTruthy()
  expect(within(filter).getByRole('button', { name: '编辑标签 写作' })).toBeTruthy()
  expect(within(filter).getByRole('button', { name: '新建标签' })).toBeTruthy()
  expect(within(filter).getByRole('button', { name: '完成' })).toBeTruthy()

  fireEvent.click(within(filter).getByRole('button', { name: '完成' }))
  expect(within(filter).queryByRole('button', { name: '编辑标签 研究' })).toBeNull()

  fireEvent.click(within(filter).getByRole('button', { name: /^写作/ }))
  expect(onSelectedTagsChange).toHaveBeenCalledWith(['研究', '写作'])
})

it('moves a bot across groups by drag and drop while preserving tags namespace', async () => {
  const mock = mockProfilesRequest([
    { name: 'dev', display_name: '开发', ui_meta: { 'hermes-bots': { sectionId: 'sec-rd', sectionName: '研发' }, daydayos: { tags: ['核心'] } } },
    { name: 'ops', display_name: '运营', ui_meta: { 'hermes-bots': { sectionId: 'sec-ops', sectionName: '运营组' } } },
  ])
  const bots: Bot[] = [
    { id: 'dev', name: '开发', sectionId: 'sec-rd', sectionName: '研发', group: '研发', tags: ['核心'], subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' },
    { id: 'ops', name: '运营', sectionId: 'sec-ops', sectionName: '运营组', group: '运营组', subtitle: '', description: '', emoji: 'O', accent: '#12a150', online: true, lastSeen: '' },
  ]
  const onGroupsChanged = vi.fn()
  const { container } = render(<BotsView bots={bots} selectedBot={null} onOpenBot={vi.fn()} request={mock.request} onGroupsChanged={onGroupsChanged} />)

  const card = container.querySelector('[data-bot-id="dev"]') as HTMLElement
  const targetSection = container.querySelector('[data-group-key="sec-ops"]') as HTMLElement
  const data = new Map<string, string>()
  const dataTransfer = {
    types: ['application/x-daydayos-bot-id'],
    setData: (k: string, v: string) => { data.set(k, v) },
    getData: (k: string) => data.get(k) ?? '',
    effectAllowed: 'move',
    dropEffect: 'move',
  }

  fireEvent.dragStart(card, { dataTransfer })
  fireEvent.dragOver(targetSection, { dataTransfer })
  fireEvent.drop(targetSection, { dataTransfer })
  fireEvent.dragEnd(card)

  await waitFor(() => expect(onGroupsChanged).toHaveBeenCalledTimes(1))
  const savedDev = mock.rows.find(row => row.name === 'dev')!
  expect(savedDev.ui_meta['hermes-bots']).toEqual({ sectionId: 'sec-ops', sectionName: '运营组' })
  expect(savedDev.ui_meta.daydayos).toEqual({ tags: ['核心'] })
})

it('shows tags in BotPreviewDialog, supports quick add/remove, and Escape closes input without closing dialog', async () => {
  const mock = mockProfilesRequest([
    { name: 'client', display_name: '客户管理', ui_meta: { 'hermes-bots': { sectionId: 'sec-1', sectionName: '业务' }, daydayos: { tags: ['C73'] } } },
    { name: 'writer', display_name: '文案', ui_meta: { daydayos: { tags: ['内容'] } } },
  ])
  let currentBots: Bot[] = [
    { id: 'client', name: '客户管理', sectionId: 'sec-1', sectionName: '业务', group: '业务', tags: ['C73'], subtitle: '', description: '', emoji: 'C', accent: '#6755df', online: true, lastSeen: '' },
    { id: 'writer', name: '文案', group: '未分组', tags: ['内容'], subtitle: '', description: '', emoji: 'W', accent: '#12a150', online: true, lastSeen: '' },
  ]
  const view = render(<BotsView bots={currentBots} selectedBot={null} onOpenBot={vi.fn()} request={mock.request} onGroupsChanged={() => {
    currentBots = currentBots.map(bot => {
      const saved = mock.rows.find(row => row.name === bot.id)
      const tags = (saved?.ui_meta.daydayos as { tags?: string[] } | undefined)?.tags
      return { ...bot, tags }
    })
    view.rerender(<BotsView bots={currentBots} selectedBot={null} onOpenBot={vi.fn()} request={mock.request} onGroupsChanged={() => {}} />)
  }} />)

  fireEvent.click(screen.getByRole('button', { name: '查看 客户管理 的资料' }))
  const dialog = screen.getByRole('dialog', { name: '客户管理' })
  expect(within(dialog).getByText('#C73')).toBeTruthy()

  // Open quick tag input and press Escape -> only closes input, dialog stays open
  fireEvent.click(within(dialog).getByRole('button', { name: '给此 BOT 添加标签' }))
  const input = within(dialog).getByRole('textbox', { name: '新标签名' })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.getByRole('dialog', { name: '客户管理' })).toBeTruthy()
  expect(within(dialog).queryByRole('textbox', { name: '新标签名' })).toBeNull()

  // Add an existing suggested tag with one click
  fireEvent.click(within(dialog).getByRole('button', { name: '给此 BOT 添加标签' }))
  fireEvent.click(within(dialog).getByRole('button', { name: '内容' }))
  await waitFor(() => {
    const saved = mock.rows.find(row => row.name === 'client')!
    expect(saved.ui_meta.daydayos).toEqual({ tags: ['C73', '内容'] })
    expect(saved.ui_meta['hermes-bots']).toEqual({ sectionId: 'sec-1', sectionName: '业务' })
  })
  expect(within(dialog).getByText('#内容')).toBeTruthy()

  // Remove a tag quickly
  fireEvent.click(within(dialog).getByRole('button', { name: '移除标签 C73' }))
  await waitFor(() => {
    const saved = mock.rows.find(row => row.name === 'client')!
    expect(saved.ui_meta.daydayos).toEqual({ tags: ['内容'] })
  })
})

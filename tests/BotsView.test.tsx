// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { BotsView } from '../src/components/BotsView'
import type { Bot } from '../src/domain/types'

afterEach(cleanup)

it('lists BOT cards without native group headings and previews one before opening its details', () => {
  const base: Bot = { id: 'a', name: '开发', sectionId: 'engineering', sectionName: '产品', group: '产品', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' }
  const bots = [base, { ...base, id: 'b', name: '设计', sectionId: 'design' }, { ...base, id: 'c', name: '助理', sectionId: undefined, sectionName: undefined, group: '未分组' }]
  const onOpenBot = vi.fn()
  const onChatBot = vi.fn()
  render(<BotsView bots={bots} selectedBot={null} onOpenBot={onOpenBot} onChatBot={onChatBot} />)
  expect(screen.queryByRole('heading', { name: '产品' })).toBeNull()
  expect(screen.queryByRole('button', { name: '新建分组' })).toBeNull()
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
})

it('hides per-tag edit buttons by default, reveals them on 编辑, provides 新建标签 in header, and syncs selectedTags', () => {
  const base: Bot = { id: 'a', name: '开发', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '', tags: ['研究'] }
  const bots = [base, { ...base, id: 'b', name: '设计', tags: ['写作'] }]
  const request = vi.fn() as unknown as NonNullable<Parameters<typeof BotsView>[0]['request']>
  const onSelectedTagsChange = vi.fn()
  render(<BotsView bots={bots} selectedBot={null} onOpenBot={vi.fn()} request={request} selectedTags={['研究']} onSelectedTagsChange={onSelectedTagsChange} />)

  // Controlled tag filter applied on initial render
  expect(screen.getByRole('button', { name: '查看 开发 的资料' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: '查看 设计 的资料' })).toBeNull()

  const filter = screen.getByRole('navigation', { name: '按标签筛选 BOT' })
  // Default state: tag row has 编辑, no per-tag edit icons, no 新建标签 in tag row
  expect(within(filter).getByRole('button', { name: '编辑' })).toBeTruthy()
  expect(within(filter).queryByRole('button', { name: '编辑标签 研究' })).toBeNull()
  expect(within(filter).queryByRole('button', { name: '新建标签' })).toBeNull()

  // Tag buttons have an icon
  const tagBtn = within(filter).getByRole('button', { name: /^研究/ })
  expect(tagBtn.querySelector('svg')).toBeTruthy()

  // Header action area has 新建标签
  const header = screen.getByRole('banner')
  expect(within(header).getByRole('button', { name: '新建标签' })).toBeTruthy()

  // Clicking 编辑 reveals per-tag edit buttons and 新建标签 in the tag row
  fireEvent.click(within(filter).getByRole('button', { name: '编辑' }))
  expect(within(filter).getByRole('button', { name: '编辑标签 研究' })).toBeTruthy()
  expect(within(filter).getByRole('button', { name: '编辑标签 写作' })).toBeTruthy()
  expect(within(filter).getByRole('button', { name: '新建标签' })).toBeTruthy()
  expect(within(filter).getByRole('button', { name: '完成' })).toBeTruthy()

  // Clicking 完成 exits tag-editing mode
  fireEvent.click(within(filter).getByRole('button', { name: '完成' }))
  expect(within(filter).queryByRole('button', { name: '编辑标签 研究' })).toBeNull()

  // Clicking another tag updates controlled filter callback
  fireEvent.click(within(filter).getByRole('button', { name: /^写作/ }))
  expect(onSelectedTagsChange).toHaveBeenCalledWith(['研究', '写作'])
})

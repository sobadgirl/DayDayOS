// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BotCard } from '../src/components/BotCard'
import type { Bot } from '../src/domain/types'
import type { BotDirectoryMetrics } from '../src/features/bot-directory/metrics-types'
import { botRoleDescription } from '../src/features/bot-directory/presentation'

const bot: Bot = { id: 'designer', name: '设计师', group: '设计部', sectionId: 'design', sectionName: '设计部', subtitle: 'Hermes profile', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '可用' }
const ready: BotDirectoryMetrics = {
  skills: { status: 'ready', value: 0 },
  sessions: { status: 'ready', value: 11884 },
  projects: { status: 'ready', value: 7 },
  cron: { status: 'ready', value: { total: 5, running: 2 } },
  mcp: { status: 'ready', value: { installed: 4, enabled: 3 } },
  model: { status: 'ready', value: { model: 'actual-model', provider: 'actual-provider' } },
}
afterEach(cleanup)

it('retains the useful role while removing the real configuration-location boilerplate from the card only', () => {
  const description = '数字分身 / 总经理。公司岗位职责见 /Users/bin.chen/hermes-agent/agents/default/ROLE.md。'
  const profile = { ...bot, description }
  render(<BotCard bot={profile} selected={false} onOpen={vi.fn()} />)
  expect(screen.getByText('数字分身 / 总经理。')).toBeTruthy()
  expect(screen.queryByText(/\/Users\/bin/)).toBeNull()
  expect(profile.description).toBe(description)
  expect(botRoleDescription('Dev. 设计师 | UX和视觉：用户流程、交互、可访问性、品牌与视觉系统')).toContain('用户流程、交互')
})

it('does not invent zero counts while data is unknown or loading', () => {
  const view = render(<BotCard bot={bot} selected={false} onOpen={vi.fn()} />)
  expect(screen.queryByText('0')).toBeNull()
  expect(screen.getAllByText('未提供')).toHaveLength(5)
  expect(screen.queryByText('可用')).toBeNull()
  expect(screen.queryByText('在线')).toBeNull()
  view.rerender(<BotCard bot={bot} selected={false} onOpen={vi.fn()} metrics={{ skills: { status: 'loading' }, sessions: { status: 'loading' }, projects: { status: 'loading' }, cron: { status: 'loading' }, mcp: { status: 'loading' }, model: { status: 'loading' } }} />)
  expect(screen.getAllByLabelText('读取中')).toHaveLength(5)
  expect(screen.queryByText('读取中')).toBeNull()
  expect(screen.queryByText('0')).toBeNull()
})

it('renders confirmed counts without exposing default model on the directory card', () => {
  render(<BotCard bot={{ ...bot, model: 'metadata-placeholder', provider: 'stale-provider' }} selected={false} onOpen={vi.fn()} metrics={ready} />)
  expect(screen.getByText('0')).toBeTruthy()
  expect(screen.getByText('11,884')).toBeTruthy()
  expect(screen.getByText('7')).toBeTruthy()
  expect(screen.getByText((_, node) => node?.tagName === 'B' && node.textContent === '2/5')).toBeTruthy()
  expect(screen.getByText((_, node) => node?.tagName === 'B' && node.textContent === '3/4')).toBeTruthy()
  expect(screen.queryByText('actual-model')).toBeNull()
  expect(screen.queryByText('metadata-placeholder')).toBeNull()
  const button = screen.getByRole('button', { name: '查看 设计师 的资料' })
  const descriptionIds = button.getAttribute('aria-describedby')!.split(' ')
  expect(descriptionIds.every(id => document.getElementById(id))).toBe(true)
  expect(document.getElementById(descriptionIds[0])!.textContent).toContain('11,884')
})

it('keeps failures explicit and separates retry and the tag control from opening the profile', () => {
  const onOpen = vi.fn(), onTag = vi.fn(), onRetry = vi.fn()
  render(<BotCard bot={bot} selected={false} onOpen={onOpen} tagControl={<button type="button" onClick={onTag}>设计师的标签</button>} onRetryMetrics={onRetry} metrics={{ ...ready, skills: { status: 'error' } }} />)
  expect(screen.getByText('失败')).toBeTruthy()
  expect(screen.getByText('11,884')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '设计师的标签' }))
  expect(onTag).toHaveBeenCalledTimes(1)
  expect(onOpen).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '重试读取 设计师 的统计' }))
  expect(onRetry).toHaveBeenCalledTimes(1)
  expect(onOpen).not.toHaveBeenCalled()
  expect(document.querySelector('button button')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '查看 设计师 的资料' }))
  expect(onOpen).toHaveBeenCalledTimes(1)
})

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { DraftBotAvatarPicker } from '../src/components/DraftBotAvatarPicker'
import type { Bot } from '../src/domain/types'

afterEach(cleanup)

const makeBot = (id: string, name: string): Bot => ({
  id,
  name,
  group: '产品部',
  subtitle: '',
  description: '',
  emoji: name[0],
  accent: '#6755df',
  online: true,
  lastSeen: '',
})

describe('DraftBotAvatarPicker', () => {
  it('shows filtered project bots first and opens full bot list on the right via 更多 BOT', () => {
    const owner = makeBot('owner', '负责人')
    const member = makeBot('member', '成员')
    const outsider = makeBot('outsider', '外部 BOT')
    const onSelect = vi.fn()

    render(
      <DraftBotAvatarPicker
        bot={owner}
        bots={[owner, member]}
        moreBots={[owner, member, outsider]}
        onSelect={onSelect}
      />,
    )

    fireEvent.click(screen.getByRole('combobox', { name: '选择新对话 BOT' }))
    const mainList = screen.getByRole('listbox', { name: '选择 BOT' })
    expect(within(mainList).getByRole('option', { name: /负责人/ })).toBeTruthy()
    expect(within(mainList).getByRole('option', { name: /成员/ })).toBeTruthy()
    expect(within(mainList).queryByRole('option', { name: /外部 BOT/ })).toBeNull()

    fireEvent.click(within(mainList).getByRole('button', { name: '更多 BOT' }))
    const allList = screen.getByRole('listbox', { name: '全部 BOT' })
    fireEvent.click(within(allList).getByRole('option', { name: /外部 BOT/ }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(outsider)
  })
})

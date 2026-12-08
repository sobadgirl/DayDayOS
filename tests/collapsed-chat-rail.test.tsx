// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CollapsedChatRail } from '../src/components/CollapsedChatRail'
import type { Bot, SessionSummary } from '../src/domain/types'

const makeBot = (id: string, name: string): Bot => ({
  id, name, group: '', subtitle: '', description: '', emoji: '✦', accent: '#6858e2', online: true, lastSeen: '',
})

const makeSession = (id: string, title: string): SessionSummary => ({
  id, title, preview: '',
})

beforeEach(() => {
  vi.useFakeTimers()
  Element.prototype.scrollTo = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('CollapsedChatRail', () => {
  it('keeps the floating popover open on mouseLeave while typing/focused inside, and closes on outside pointerdown', () => {
    const bot = makeBot('dev', '开发 BOT')
    const session = makeSession('s1', '需求讨论')
    const onExpandSession = vi.fn()

    render(
      <CollapsedChatRail
        items={[{ bot, session }]}
        currentBot={bot}
        currentSession={session}
        onOpenFiles={vi.fn()}
        onOpenDelivery={vi.fn()}
        onOpenFolderRef={vi.fn()}
        onExpandSession={onExpandSession}
        onExpandDefault={vi.fn()}
      />,
    )

    const avatarBtn = screen.getByRole('button', { name: '开发 BOT：需求讨论' })
    fireEvent.mouseEnter(avatarBtn)

    const popover = document.querySelector('.rail-chat-popover') as HTMLElement
    expect(popover).toBeTruthy()
    expect(popover.classList.contains('is-visible')).toBe(true)

    const textbox = screen.getByRole('textbox', { name: '发送消息给 开发 BOT' })
    textbox.focus()
    expect(document.activeElement).toBe(textbox)

    // Simulate cursor hiding / drifting out while typing
    fireEvent.mouseLeave(popover, { relatedTarget: null })
    fireEvent.change(textbox, { target: { value: '正在输入的内容' } })
    act(() => { vi.advanceTimersByTime(150) })

    expect(popover.classList.contains('is-visible')).toBe(true)
    expect((textbox as HTMLTextAreaElement).value).toBe('正在输入的内容')

    // Clicking outside closes the popover
    fireEvent.pointerDown(document.body)
    expect(popover.classList.contains('is-visible')).toBe(false)
    expect(onExpandSession).not.toHaveBeenCalled()
  })

  it('opens popover on single click and expands to the target conversation on double click', () => {
    const botA = makeBot('dev', '开发 BOT')
    const botB = makeBot('design', '设计 BOT')
    const sessionA = makeSession('s1', '需求讨论')
    const sessionB = makeSession('s2', '视觉评审')
    const onExpandSession = vi.fn()

    render(
      <CollapsedChatRail
        items={[{ bot: botA, session: sessionA }, { bot: botB, session: sessionB }]}
        currentBot={botA}
        currentSession={sessionA}
        onOpenFiles={vi.fn()}
        onOpenDelivery={vi.fn()}
        onOpenFolderRef={vi.fn()}
        onExpandSession={onExpandSession}
        onExpandDefault={vi.fn()}
      />,
    )

    const targetAvatar = screen.getByRole('button', { name: '设计 BOT：视觉评审' })

    // Single click opens popover without expanding
    fireEvent.click(targetAvatar)
    expect(onExpandSession).not.toHaveBeenCalled()
    const popover = document.querySelector('.rail-chat-popover.is-visible') as HTMLElement
    expect(popover).toBeTruthy()

    // Double click expands and jumps to the double-clicked conversation
    fireEvent.doubleClick(targetAvatar)
    expect(onExpandSession).toHaveBeenCalledTimes(1)
    expect(onExpandSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'design', name: '设计 BOT' }),
      expect.objectContaining({ id: 's2', title: '视觉评审' }),
    )
    expect(document.querySelector('.rail-chat-popover.is-visible')).toBeNull()
  })
})

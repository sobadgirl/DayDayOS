// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BotModeHomeView } from '../src/components/BotModeHomeView'
import { findPrimaryBotChatSession } from '../src/features/bot-mode/primary-bot-chat'
import type { ComposerApi } from '../src/features/chat-composer/types'
import type { ChatMessage, SessionSummary } from '../src/domain/types'

afterEach(() => cleanup())

const defaultBot = { id: 'default', name: 'Default', emoji: '✦', online: true }

const sampleMessages: ChatMessage[] = [
  { id: 'm1', role: 'user', text: '把周五待办记一下', createdAt: '2026-12-30T08:00:00Z' },
  { id: 'm2', role: 'assistant', text: '已记录到会议纪要。', createdAt: '2026-12-30T08:00:05Z' },
  { id: 'm3', role: 'user', text: '下午还有什么会？', createdAt: '2026-12-30T09:00:00Z' },
]

describe('BotModeHomeView', () => {
  it('omits bot and working-directory pickers and never leaks default profile name', () => {
    render(
      <BotModeHomeView
        bot={defaultBot}
        messages={sampleMessages}
        isStreaming={false}
        onSend={vi.fn()}
        onStop={vi.fn()}
      />,
    )
    expect(screen.queryByLabelText('选择 BOT')).toBeNull()
    expect(screen.queryByLabelText('工作目录')).toBeNull()
    expect(screen.queryByText(/default/i)).toBeNull()
    expect(screen.getByText(/向上滚动展开历史对话/)).toBeTruthy()
  })

  it('expands into continuous chat on damped wheel-up past threshold and collapses on wheel-down at bottom', async () => {
    const onEnsureReady = vi.fn()
    const { container } = render(
      <BotModeHomeView
        bot={defaultBot}
        messages={sampleMessages}
        isStreaming={false}
        onEnsureReady={onEnsureReady}
        onSend={vi.fn()}
        onStop={vi.fn()}
      />,
    )
    const section = container.querySelector('.bmh-root')!
    expect(section.classList.contains('is-expanded')).toBe(false)

    // Scroll up with sufficient damped delta to trigger immediate expand
    fireEvent.wheel(section, { deltaY: -220 })
    await waitFor(() => expect(section.classList.contains('is-expanded')).toBe(true))
    expect(onEnsureReady).toHaveBeenCalled()
    expect(screen.getByText('日常对话')).toBeTruthy()
    expect(screen.getByText('收回首页')).toBeTruthy()

    // Scroll back down at bottom past collapse threshold
    fireEvent.wheel(section, { deltaY: 260 })
    await waitFor(() => expect(section.classList.contains('is-expanded')).toBe(false))
  })

  it('expands immediately when sending a message from resting Home', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined)
    const { container } = render(
      <BotModeHomeView
        bot={defaultBot}
        messages={[]}
        isStreaming={false}
        onSend={onSend}
        onStop={vi.fn()}
      />,
    )
    // No fake stacked cards when history is empty
    expect(container.querySelector('.bmh-stack')).toBeNull()
    const input = screen.getByLabelText('常驻对话输入')
    fireEvent.change(input, { target: { value: '帮我查一下今天日程' } })
    fireEvent.click(screen.getByLabelText('发送'))
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('帮我查一下今天日程'))
    expect(container.querySelector('.bmh-root')?.classList.contains('is-expanded')).toBe(true)
  })
  it('renders stacked cards without fragile translateX(-50%) drift and places SessionCommandStatus outside composer card', () => {
    const { container } = render(
      <BotModeHomeView
        bot={defaultBot}
        messages={sampleMessages}
        isStreaming={false}
        onSend={vi.fn()}
        onStop={vi.fn()}
      />,
    )
    const cards = container.querySelectorAll<HTMLElement>('.bmh-stack-card')
    expect(cards.length).toBe(3)
    cards.forEach(card => {
      expect(card.style.transform).toBe('')
      expect(card.style.getPropertyValue('--card-lift')).not.toBe('')
    })
    const composerCard = container.querySelector('.bmh-composer-card')!
    expect(composerCard.querySelector('.composer-command-notice, .session-command-status')).toBeNull()
  })

  const commands = ['/new', '/queue', '/steer', '/stop', '/resume', '/profile', '/timestamps', '/branch', '/goal']
  const mountCommands = async (extra: Partial<Parameters<typeof BotModeHomeView>[0]> = {}) => {
    const api = {
      catalog: vi.fn().mockResolvedValue({
        pairs: commands.map(command => [command, command]),
        canon: Object.fromEntries(commands.map(command => [command, command])),
        commands: { '/goal': { argument_mode: 'mixed' } }, sub: {}, skills: {},
      }),
      completeSlash: vi.fn().mockResolvedValue({ items: [] }),
      runCommand: vi.fn().mockResolvedValue({ kind: 'send', prepared: { text: 'ping', displayText: '/goal ping' } }),
    }
    const onSend = vi.fn(), onStop = vi.fn(), onSystemNotice = vi.fn()
    const { container } = render(<BotModeHomeView bot={defaultBot} sessionId="bot-chat-id" runtimeSessionId="rt-id" messages={sampleMessages}
      isStreaming={false} composerApi={api as unknown as ComposerApi} onSend={onSend} onStop={onStop} onSystemNotice={onSystemNotice} {...extra} />)
    await waitFor(() => expect(api.catalog).toHaveBeenCalled())
    const input = container.querySelector<HTMLElement>('.composer-rich, textarea')!
    const submit = async (value: string) => {
      fireEvent.change(input, { target: { value } })
      const button = screen.getByRole<HTMLButtonElement>('button', { name: '发送' })
      await waitFor(() => expect(button.disabled).toBe(false))
      fireEvent.click(button)
      await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe(''))
    }
    return { submit, onSend, onSystemNotice, onStop, api, container }
  }

  it('passes a title to an ordinary draft after confirmation without resetting the permanent chat', async () => {
    const onOpenNewSession = vi.fn()
    const { submit, onSend } = await mountCommands({ onOpenNewSession })
    await submit('/new 周会纪要')
    expect(onOpenNewSession).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /新建普通对话.*周会纪要/ }))
    expect(onOpenNewSession).toHaveBeenCalledExactlyOnceWith('周会纪要')
    expect(onSend).not.toHaveBeenCalled()
  })
  it('keeps plain bodies and prepared payloads distinct from slash invocations', async () => {
    const { submit, onSend, onSystemNotice } = await mountCommands()
    await submit('/queue 先校对')
    await submit('/steer 改成中文')
    await submit('/goal ping')
    await submit('/queue')
    expect(onSend.mock.calls).toEqual([['先校对'], ['改成中文'], ['/goal ping', { prepared: { text: 'ping', displayText: '/goal ping' } }]])
    expect(onSystemNotice).toHaveBeenCalledWith('等待发送的消息：0 条', '/queue')
  })
  it('navigates to same-profile sessions and exact profile IDs without submitting prompts', async () => {
    const open = vi.fn(), onOpenSession = vi.fn()
    const teammate = { ...defaultBot, id: 'mini', name: '小助手' }
    const session = { profile: defaultBot.id, id: 'stored', title: '周会', preview: '' }
    const { submit, onSend } = await mountCommands({ onOpenSession, profileOptions: { bots: [teammate], open },
      recentSessions: [{ bot: teammate, session: { ...session, profile: teammate.id } }, { bot: defaultBot, session }] })
    await submit('/resume stored')
    expect(onOpenSession).toHaveBeenCalledExactlyOnceWith(defaultBot, session)
    await submit('/profile mini')
    expect(open).toHaveBeenCalledExactlyOnceWith(teammate)
    expect(onSend).not.toHaveBeenCalled()
  })
  it('uses the status-aware slash stop even when the client still sees an idle thread', async () => {
    const onSlashStop = vi.fn().mockResolvedValue('已经停止')
    const { submit, onSend, onStop, onSystemNotice } = await mountCommands({ onSlashStop })
    await submit('/stop')
    expect(onSlashStop).toHaveBeenCalledTimes(1)
    expect(onSystemNotice).toHaveBeenCalledWith('已经停止', '/stop')
    expect(onStop).not.toHaveBeenCalled()
    expect(onSend).not.toHaveBeenCalled()
  })
  it('shows an explicit notice instead of silently swallowing /new in Bot Mode', async () => {
    const onOpenNewSession = vi.fn()
    const composerApi = {
      catalog: vi.fn().mockResolvedValue({
        pairs: [['/new', '开始新会话']],
        canon: { '/new': '/new' },
        commands: { '/new': {} },
        sub: {},
        skills: {},
      }),
      completeSlash: vi.fn().mockResolvedValue({ items: [{ text: '/new', meta: '开始新会话' }] }),
      completeReferences: vi.fn().mockResolvedValue([]),
      models: vi.fn().mockResolvedValue({ options: [] }),
      runCommand: vi.fn(),
    }
    const { container } = render(
      <BotModeHomeView
        bot={defaultBot}
        sessionId="bot-chat-id"
        runtimeSessionId="rt-id"
        messages={sampleMessages}
        isStreaming={false}
        composerApi={composerApi as never}
        onOpenNewSession={onOpenNewSession}
        onSend={vi.fn()}
        onStop={vi.fn()}
      />,
    )
    await waitFor(() => expect(composerApi.catalog).toHaveBeenCalled())
    const input = container.querySelector<HTMLElement>('.composer-rich, textarea')!
    input.textContent = '/new'
    fireEvent.input(input)
    await waitFor(() => expect((screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(screen.getByText(/\/new 未重置常驻主线/)).toBeTruthy())
    expect(container.querySelector('.bmh-root')?.classList.contains('is-expanded')).toBe(true)
    fireEvent.click(screen.getByText('新建普通对话'))
    expect(onOpenNewSession).toHaveBeenCalledTimes(1)
  })
})

describe('findPrimaryBotChatSession', () => {
  it('picks the most recent non-archived canonical Bot Chat row', () => {
    const rows: SessionSummary[] = [
      { id: 'old-normal', title: '随便聊聊', preview: '', lastActive: 999 },
      { id: 'archived-bot', title: 'Bot Chat', preview: '', archived: true, lastActive: 500 },
      { id: 'older-bot', title: 'Bot Chat', preview: '', lastActive: 100 },
      { id: 'latest-bot', title: 'Bot Chat', preview: '', lastActive: 200 },
    ]
    expect(findPrimaryBotChatSession(rows)?.id).toBe('latest-bot')
  })
})

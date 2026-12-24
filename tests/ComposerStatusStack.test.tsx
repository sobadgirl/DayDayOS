// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ComposerStatusStack } from '../src/features/chat-composer/ComposerStatusStack'
import type { ChatBackgroundWork } from '../src/app/hooks/useBackgroundWork'

afterEach(cleanup)

function work(overrides: Partial<ChatBackgroundWork> = {}): ChatBackgroundWork {
  return {
    processes: [],
    subagents: [],
    killingIds: [],
    error: '',
    onStop: vi.fn(async () => {}),
    onDismiss: vi.fn(),
    ...overrides,
  }
}

describe('ComposerStatusStack', () => {
  it('collapses to nothing when there are no processes, subagents, placeholder, or error', () => {
    const { container } = render(<ComposerStatusStack backgroundWork={work()} />)
    expect(container.firstChild).toBeNull()
  })

  it('shows a quiet running summary with preview while collapsed, expands to show output and stop/dismiss controls', () => {
    const onStop = vi.fn(async () => {})
    const onDismiss = vi.fn()
    render(<ComposerStatusStack backgroundWork={work({
      processes: [
        { id: 'proc_1', command: 'claude -p "review"', status: 'running', uptimeSeconds: 75, outputTail: 'step 1\nstep 2' },
        { id: 'proc_2', command: 'npm run build', status: 'failed', exitCode: 2, outputTail: 'build failed' },
      ],
      onStop,
      onDismiss,
    })} />)

    const toggle = screen.getByRole('button', { name: /1 个后台任务运行中.*1 个失败/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('claude -p "review"')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /停止后台任务/ })).toBeNull()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('1 分 15 秒')).toBeTruthy()
    expect(screen.getByText('退出码 2')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '停止后台任务：claude -p "review"' }))
    expect(onStop).toHaveBeenCalledExactlyOnceWith('proc_1')

    fireEvent.click(screen.getByRole('button', { name: '移除记录：npm run build' }))
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith('proc_2')

    const outputButtons = screen.getAllByRole('button', { name: '输出' })
    fireEvent.click(outputButtons[0])
    expect(document.querySelector('.status-stack-output')?.textContent).toBe('step 1\nstep 2')
  })

  it('disables the stop action while a kill is in flight and surfaces kill errors', () => {
    render(<ComposerStatusStack backgroundWork={work({
      processes: [{ id: 'proc_1', command: 'sleep 999', status: 'running' }],
      killingIds: ['proc_1'],
      error: '无法停止后台任务：permission denied',
    })} />)
    fireEvent.click(screen.getByRole('button', { name: '1 个后台任务运行中' }))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '停止后台任务：sleep 999' }).disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('permission denied')
  })

  it('renders a display-only placeholder when roster reports background work before process.list returns', () => {
    render(<ComposerStatusStack backgroundWork={work({ placeholderBackgroundCount: 2 })} />)
    expect(screen.getByRole('status').textContent).toContain('2 个后台任务运行中')
    expect(screen.queryByRole('button', { name: /停止后台任务/ })).toBeNull()
  })

  it('renders active subagents as a separate collapsible section', () => {
    render(<ComposerStatusStack backgroundWork={work({
      subagents: [{ subagentId: 'sub_1', goal: '整理文档索引', status: 'running', startedAt: 1 }],
    })} />)
    const trigger = screen.getByRole('button', { name: '1 个子代理运行中' })
    expect(screen.getByText('整理文档索引')).toBeTruthy()
    fireEvent.click(trigger)
    expect(screen.getByText('运行中')).toBeTruthy()
  })
})

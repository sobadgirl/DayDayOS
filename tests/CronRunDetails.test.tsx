// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CronRunDetails } from '../src/features/bot-automation/CronRunDetails'
import { readRunMessages, readScriptRunOutput, type RunMessagePage } from '../src/features/bot-automation/run-records'
vi.mock('../src/features/bot-automation/run-records', async original => ({ ...await original<typeof import('../src/features/bot-automation/run-records')>(), readRunMessages: vi.fn(), readScriptRunOutput: vi.fn() }))
Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () { /* jsdom */ } } as unknown as DOMRectList }
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

describe('read-only run details', () => {
  it('keeps loaded text on paging failure and retries the same offset without a composer', async () => {
    vi.mocked(readRunMessages).mockResolvedValueOnce({ messages: [{ id: 1, role: 'user', content: '任务原文' }], nextOffset: 100 }).mockRejectedValueOnce(new Error('读取失败')).mockResolvedValueOnce({ messages: [{ id: 2, role: 'assistant', content: '完整结果' }, { id: 3, role: 'tool', name: 'terminal', content: '工具完整输出', args: { cmd: 'pwd' } }] })
    render(<CronRunDetails profile="owner" jobId="job" run={{ id: 'run' }} onClose={vi.fn()} />)
    await screen.findByText('任务原文'); expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '加载后续运行记录' })); await screen.findByText('读取失败'); expect(screen.getByText('任务原文')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试读取运行记录' })); await screen.findByText('完整结果'); expect(screen.getByText('工具完整输出')).toBeTruthy(); expect(screen.getByText('已读取全部 3 条记录。')).toBeTruthy()
    expect(vi.mocked(readRunMessages).mock.calls.map(call => call[2])).toEqual([0, 100, 100]); expect(screen.queryByRole('button', { name: /发送/ })).toBeNull()
  })
  it('aborts and ignores a late same-ID transcript after changing profile', async () => {
    let finish!: (page: RunMessagePage) => void
    vi.mocked(readRunMessages).mockImplementation(profile => profile === 'first' ? new Promise(resolve => { finish = resolve }) : Promise.resolve({ messages: [{ role: 'assistant', content: '第二BOT结果' }] }))
    const view = render(<CronRunDetails profile="first" jobId="same" run={{ id: 'same' }} onClose={vi.fn()} />)
    const signal = vi.mocked(readRunMessages).mock.calls[0][3]!
    view.rerender(<CronRunDetails profile="second" jobId="same" run={{ id: 'same' }} onClose={vi.fn()} />)
    await screen.findByText('第二BOT结果'); expect(signal.aborted).toBe(true)
    await act(async () => finish({ messages: [{ role: 'assistant', content: '旧BOT迟到' }] }))
    expect(screen.queryByText('旧BOT迟到')).toBeNull()
  })
  it('shows script output with a truncation notice and never reads it as a session', async () => {
    vi.mocked(readScriptRunOutput).mockResolvedValue({ text: '脚本真实输出', path: '/owner/output.md', truncated: true, downloadUrl: '/api/fs/download?path=%2Fowner%2Foutput.md&profile=owner' })
    render(<CronRunDetails profile="owner" jobId="job" run={{ id: 'cron_output:job:2026-11-16_22-03-04' }} onClose={vi.fn()} />)
    await screen.findByText('脚本真实输出'); expect(screen.getByText(/只返回了部分预览/)).toBeTruthy(); expect(screen.getByRole('link', { name: '下载完整运行结果' }).getAttribute('href')).toContain('profile=owner')
    expect(screen.getByRole('heading', { name: '运行输出 · 只读' })).toBeTruthy(); expect(screen.queryByRole('heading', { name: '脚本运行结果 · 只读' })).toBeNull()
    expect(readRunMessages).not.toHaveBeenCalled()
    expect(screen.queryAllByRole('textbox').filter(node => node.getAttribute('aria-readonly') !== 'true')).toEqual([])
    expect(screen.getByRole('textbox', { name: '查看文件 output.md' }).getAttribute('aria-readonly')).toBe('true')
  })
  it('does not display repeated pages as new complete history', async () => {
    vi.mocked(readRunMessages).mockResolvedValue({ messages: [{ id: 1, role: 'assistant', content: '原生记录' }], nextOffset: 100 })
    render(<CronRunDetails profile="owner" jobId="job" run={{ id: 'run' }} onClose={vi.fn()} />)
    await screen.findByText('原生记录'); fireEvent.click(screen.getByRole('button', { name: '加载后续运行记录' }))
    await screen.findByText(/重复返回了同一页/); expect(screen.getAllByText('原生记录')).toHaveLength(1); expect(screen.queryByText(/已读取全部/)).toBeNull()
  })
})

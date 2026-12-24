// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { BotAutomationPanel } from '../src/features/bot-automation/BotAutomationPanel'
import { cronService } from '../src/features/bot-automation/service'
import { readRunMessages } from '../src/features/bot-automation/run-records'
import type { CronJob } from '../src/features/bot-automation/types'
vi.mock('../src/features/bot-automation/service', async importOriginal => ({ ...await importOriginal<typeof import('../src/features/bot-automation/service')>(), cronService: { list: vi.fn(), get: vi.fn(), targets: vi.fn(), create: vi.fn(), update: vi.fn(), action: vi.fn(), remove: vi.fn(), runs: vi.fn() } }))
vi.mock('../src/features/bot-automation/run-records', async importOriginal => ({ ...await importOriginal<typeof import('../src/features/bot-automation/run-records')>(), readRunMessages: vi.fn() }))
const job: CronJob = { id: 'same', name: '晨报', prompt: '整理日报', enabled: true, schedule: { expr: '0 9 * * *' } }
beforeEach(() => { vi.resetAllMocks(); vi.mocked(cronService.list).mockResolvedValue([job]); vi.mocked(cronService.get).mockResolvedValue(job); vi.mocked(cronService.targets).mockResolvedValue([{ id: 'local', name: 'Local', home_target_set: true }]); vi.mocked(cronService.action).mockResolvedValue(job); vi.mocked(cronService.remove).mockResolvedValue({ ok: true }); vi.mocked(cronService.create).mockResolvedValue(job); vi.mocked(cronService.update).mockResolvedValue(job); vi.mocked(cronService.runs).mockResolvedValue([]) })
afterEach(cleanup)
describe('BOT automation flows', () => {
  it('creates a real profile-scoped paused task and does not require a local task store', async () => {
    render(<BotAutomationPanel profile="designer" />); await screen.findByText('晨报')
    fireEvent.click(screen.getByRole('button', { name: '创建定时任务' })); fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '新任务' } }); fireEvent.click(screen.getByRole('radio', { name: '自定义' })); fireEvent.change(screen.getByLabelText('执行时间'), { target: { value: '0 10 * * *' } }); fireEvent.change(screen.getByLabelText('任务内容'), { target: { value: '执行工作' } }); fireEvent.click(screen.getByRole('button', { name: '保存任务' }))
    await waitFor(() => expect(cronService.create).toHaveBeenCalledWith('designer', expect.objectContaining({ name: '新任务', schedule: '0 10 * * *', prompt: '执行工作', paused: true })))
    await screen.findByText('定时任务已创建。')
  })
  it('requires delete confirmation and keeps a failed deletion visible', async () => {
    vi.mocked(cronService.remove).mockRejectedValue(new Error('删除失败'))
    render(<BotAutomationPanel profile="owner" />); fireEvent.click(await screen.findByText('晨报')); fireEvent.click(screen.getByRole('button', { name: '删除任务' }))
    expect(cronService.remove).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: '保留任务' })); expect(cronService.remove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '删除任务' })); fireEvent.click(screen.getByRole('button', { name: '确认删除任务' })); await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('删除失败')).toBeTruthy()); expect(screen.getAllByText('晨报').length).toBeGreaterThan(0)
  })
  it('scopes pause/resume and preserves native run identities for opening history', async () => {
    vi.mocked(cronService.runs).mockResolvedValue([{ id: 'session1', profile: 'owner', title: '原生执行' }, { id: 'cron_output:same:latest', title: '脚本输出' }]); vi.mocked(readRunMessages).mockResolvedValue({ messages: [{ role: 'assistant', content: '完整执行结果' }] })
    vi.mocked(cronService.get).mockResolvedValueOnce({ ...job, enabled: false, state: 'paused' })
    render(<BotAutomationPanel profile="owner" />); await screen.findByText('晨报'); fireEvent.click(screen.getByRole('switch', { name: '暂停任务' })); await screen.findByRole('switch', { name: '启用任务' }); expect(cronService.action).toHaveBeenCalledWith('owner', 'same', 'pause')
    fireEvent.click(screen.getByText('晨报')); await screen.findByText('原生执行'); const open = screen.getAllByRole('button', { name: '查看运行详情' }); expect(open).toHaveLength(2); fireEvent.click(open[0]); await screen.findByText('完整执行结果'); expect(readRunMessages).toHaveBeenCalledWith('owner', 'session1', 0, expect.any(AbortSignal)); expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '关闭运行详情' })); expect(screen.queryByText('完整执行结果')).toBeNull(); expect(document.activeElement).toBe(open[0])
  })
  it('ignores a late old BOT response when two profiles contain the same task id', async () => {
    let finish!: (jobs: CronJob[]) => void; vi.mocked(cronService.list).mockImplementation(profile => profile === 'first' ? new Promise(resolve => { finish = resolve }) : Promise.resolve([{ ...job, name: '第二个BOT任务' }]))
    const view = render(<BotAutomationPanel profile="first" />); view.rerender(<BotAutomationPanel profile="second" />); await screen.findByText('第二个BOT任务'); await act(async () => finish([{ ...job, name: '迟到的第一个BOT任务' }]))
    expect(screen.queryByText('迟到的第一个BOT任务')).toBeNull()
  })
  it('labels the native recent-history window and distinguishes output from dialogue without duplicating previews', async () => {
    vi.mocked(cronService.runs).mockResolvedValue([
      { id: 'cron_output:same:2026-11-16_22-03-04', source: 'cron_output', started_at: 1794866584, title: '相同的原生摘要', preview: '相同的原生摘要' },
      { id: 'local-run', source: 'cron', title: '对话运行标题', preview: '一次原生执行' }
    ])
    render(<BotAutomationPanel profile="owner" />); fireEvent.click(await screen.findByText('晨报'))
    await screen.findByText('Hermes 原生最近 20 条运行记录，本次返回 2 条。')
    expect(screen.getAllByText('相同的原生摘要')).toHaveLength(1)
    const region = screen.getByRole('region', { name: '最近运行记录' })
    expect(region.getAttribute('tabindex')).toBe('0')
    expect(region.querySelector('time')?.getAttribute('datetime')).toBe(new Date(1794866584 * 1000).toISOString())
    expect(screen.getByText('运行输出')).toBeTruthy(); expect(screen.getByText('运行对话')).toBeTruthy(); expect(screen.getByText('未提供运行时间')).toBeTruthy()
    expect(screen.queryByText('脚本运行结果')).toBeNull(); expect(screen.getByText('对话运行标题')).toBeTruthy()
  })
  it('retains editor values after a rejected save and blocks double submission', async () => {
    let fail!: (e: Error) => void; vi.mocked(cronService.update).mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
    render(<BotAutomationPanel profile="owner" />); fireEvent.click(await screen.findByText('晨报')); fireEvent.click(screen.getByRole('button', { name: '编辑任务' })); fireEvent.change(screen.getByRole('textbox', { name: '任务内容' }), { target: { value: '新内容' } }); const save = screen.getByRole('button', { name: '保存任务' }); fireEvent.click(save); fireEvent.click(save)
    expect(cronService.update).toHaveBeenCalledTimes(1); await act(async () => fail(new Error('时间格式无效'))); expect((screen.getByRole('textbox', { name: '任务内容' }) as HTMLTextAreaElement).value).toBe('新内容'); await screen.findByText('时间格式无效')
  })
  it('reports an open task editor as dirty and clears it after explicit cancellation', async () => {
    const dirty = vi.fn(); render(<BotAutomationPanel profile="owner" onDirtyChange={dirty} />); fireEvent.click(await screen.findByText('晨报')); fireEvent.click(screen.getByRole('button', { name: '编辑任务' })); expect(dirty).toHaveBeenLastCalledWith(true); fireEvent.click(screen.getByRole('button', { name: '取消编辑' })); expect(dirty).toHaveBeenLastCalledWith(false)
  })
  it.each([{ enabled: false, state: 'paused' }, { enabled: true, state: 'paused' }])('discloses native re-enablement before triggering a paused job (%j)', async paused => {
    vi.mocked(cronService.list).mockResolvedValueOnce([{ ...job, ...paused }]).mockResolvedValue([{ ...job, state: 'scheduled' }])
    vi.mocked(cronService.get).mockResolvedValue({ ...job, state: 'scheduled' })
    render(<BotAutomationPanel profile="owner" />)
    fireEvent.click(await screen.findByText('晨报'))
    const run = await screen.findByRole('button', { name: '启用并运行', exact: true })
    expect(screen.queryByRole('button', { name: '立即运行', exact: true })).toBeNull()
    expect(screen.getByText('启用并运行会解除暂停，并恢复原有定时计划。执行后如需保持暂停，请再关闭启用开关。')).toBeTruthy()
    expect(cronService.action).not.toHaveBeenCalled()
    fireEvent.click(run)
    await screen.findByRole('button', { name: '立即运行', exact: true })
    expect(cronService.action).toHaveBeenCalledExactlyOnceWith('owner', 'same', 'trigger')
    expect(screen.getAllByRole('switch', { name: '暂停任务' }).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: '编辑任务' }))
    const path = screen.getByLabelText('脚本路径')
    const help = document.getElementById(path.getAttribute('aria-describedby')!)
    expect(help?.textContent).toContain('该 BOT 的 Hermes 配置目录下 scripts 文件夹内的现有文件')
    expect(help?.textContent).toContain('绝对路径也必须在该文件夹内')
  })
  it('retains native script/skill execution fields and schedule when only renaming a task', async () => {
    vi.mocked(cronService.list).mockResolvedValue([{ ...job, prompt: '', skills: ['daily-summary'], schedule: { kind: 'interval', display: 'every 2 hours' } }]); render(<BotAutomationPanel profile="owner" />); fireEvent.click(await screen.findByText('晨报')); fireEvent.click(screen.getByRole('button', { name: '编辑任务' })); fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '改名' } }); fireEvent.click(screen.getByRole('button', { name: '保存任务' })); await waitFor(() => expect(cronService.update).toHaveBeenCalled()); const updates = vi.mocked(cronService.update).mock.calls[0][2]; expect(updates.name).toBe('改名'); expect(updates).not.toHaveProperty('prompt'); expect(updates).not.toHaveProperty('schedule'); expect(updates).not.toHaveProperty('script'); expect(updates).not.toHaveProperty('no_agent')
  })

})

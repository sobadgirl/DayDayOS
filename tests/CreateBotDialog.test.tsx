// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CreateBotDialog } from '../src/features/bot-directory/CreateBotDialog'
import { CreateBotError } from '../src/features/bot-directory/create-bot-service'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

const api = vi.hoisted(() => ({ models: vi.fn(), run: vi.fn(), verify: vi.fn(), attempt: vi.fn() }))
vi.mock('../src/features/bot-directory/create-bot-service', async original => {
  const actual = await original<typeof import('../src/features/bot-directory/create-bot-service')>()
  return { ...actual, loadCreateBotModels: api.models, createBotAttempt: api.attempt }
})
const request = vi.fn() as NativeModelRequest
beforeEach(() => {
  vi.clearAllMocks()
  api.models.mockResolvedValue({ current: { provider: 'p', model: 'model-one' }, options: [{ provider: 'p', model: 'model-one', providerName: 'Provider', current: true, unavailable: false }] })
  api.run.mockResolvedValue({ profileId: 'work-bot' }); api.verify.mockResolvedValue({ found: true, profileId: 'work-bot' })
  api.attempt.mockImplementation(() => ({ run: api.run, verify: api.verify }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
async function ready() { await waitFor(() => expect(screen.queryByText('正在读取可用模型…')).toBeNull()) }
function fill() {
  fireEvent.change(screen.getByRole('textbox', { name: 'BOT 标识' }), { target: { value: 'work-bot' } })
  fireEvent.change(screen.getByRole('textbox', { name: '显示名称' }), { target: { value: '工作 BOT' } })
  fireEvent.change(screen.getByRole('textbox', { name: '简短说明' }), { target: { value: '整理工作' } })
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

describe('BOT create dialog user flow', () => {
  it('cancels an untouched form without a native write or dirty warning', async () => {
    const close = vi.fn(), confirm = vi.spyOn(window, 'confirm').mockReturnValue(false), dirty = vi.fn()
    render(<CreateBotDialog request={request} onCreated={vi.fn()} onClose={close} onDirtyChange={dirty} />)
    await ready()
    fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }))
    expect(close).toHaveBeenCalledOnce(); expect(confirm).not.toHaveBeenCalled(); expect(api.attempt).not.toHaveBeenCalled()
    expect(dirty).toHaveBeenLastCalledWith(false)
  })
  it('explains unavailable model setup and does not permit creating an unusable BOT', async () => {
    api.models.mockResolvedValue({ options: [] })
    render(<CreateBotDialog request={request} onCreated={vi.fn()} onClose={vi.fn()} />)
    await ready()
    expect(screen.getByText(/当前没有已授权的可用模型/)).toBeTruthy()
    expect((screen.getByRole('button', { name: '创建 BOT', exact: true }) as HTMLButtonElement).disabled).toBe(true)
    expect(api.run).not.toHaveBeenCalled()
  })
  it('submits the selected real model and opens only the created profile', async () => {
    const created = vi.fn(), dirty = vi.fn()
    render(<CreateBotDialog request={request} onCreated={created} onClose={vi.fn()} onDirtyChange={dirty} />)
    await ready(); fill()
    expect(api.run).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await waitFor(() => expect(created).toHaveBeenCalledExactlyOnceWith('work-bot'))
    expect(api.attempt).toHaveBeenCalledWith(request, { name: 'work-bot', displayName: '工作 BOT', description: '整理工作', model: expect.objectContaining({ provider: 'p', model: 'model-one' }) })
    expect(dirty).toHaveBeenLastCalledWith(false)
  })
  it('keeps a failed draft editable and does not expose transport details', async () => {
    api.run.mockRejectedValueOnce(new CreateBotError('所选模型当前不可用'))
    render(<CreateBotDialog request={request} onCreated={vi.fn()} onClose={vi.fn()} />)
    await ready(); fill(); fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await screen.findByText('所选模型当前不可用')
    expect((screen.getByRole('textbox', { name: 'BOT 标识' }) as HTMLInputElement).value).toBe('work-bot')
    expect((screen.getByRole('textbox', { name: 'BOT 标识' }) as HTMLInputElement).disabled).toBe(false)
  })
  it('unknown outcome only offers read reconciliation and an explicit existing-profile review', async () => {
    api.run.mockRejectedValueOnce(new CreateBotError('创建回执尚未确认', true))
    const created = vi.fn()
    render(<CreateBotDialog request={request} onCreated={created} onClose={vi.fn()} />)
    await ready(); fill(); fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await screen.findByText('创建回执尚未确认')
    expect(screen.queryByRole('button', { name: '创建 BOT', exact: true })).toBeNull()
    expect((screen.getByRole('textbox', { name: 'BOT 标识' }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '核对创建结果' }))
    await screen.findByText(/已发现同名 BOT/)
    expect(created).not.toHaveBeenCalled(); expect(api.run).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '打开已有 BOT 核对' }))
    await waitFor(() => expect(created).toHaveBeenCalledWith('work-bot'))
    expect(api.run).toHaveBeenCalledOnce()
  })
  it('keeps an acknowledged partial BOT and lets the user open its settings without another create', async () => {
    api.run.mockResolvedValueOnce({ profileId: 'work-bot', warning: '显示名尚未保存' })
    const created = vi.fn()
    render(<CreateBotDialog request={request} onCreated={created} onClose={vi.fn()} />)
    await ready(); fill(); fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await screen.findByText('显示名尚未保存'); expect(created).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '打开新 BOT 个人资料' }))
    await waitFor(() => expect(created).toHaveBeenCalledWith('work-bot'))
    expect(api.run).toHaveBeenCalledOnce()
  })
  it('retries only the host refresh when creation succeeded but opening failed', async () => {
    const created = vi.fn().mockRejectedValueOnce(new Error('refresh failed')).mockResolvedValue(undefined)
    render(<CreateBotDialog request={request} onCreated={created} onClose={vi.fn()} />)
    await ready(); fill(); fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await screen.findByText(/列表刷新或页面跳转未完成/)
    fireEvent.click(screen.getByRole('button', { name: '打开新 BOT 个人资料' }))
    await waitFor(() => expect(created).toHaveBeenCalledTimes(2))
    expect(api.run).toHaveBeenCalledOnce()
  })
  it('aborts an old identity and does not navigate from a late creation receipt', async () => {
    const pending = deferred<{ profileId: string }>(); api.run.mockReturnValueOnce(pending.promise)
    const created = vi.fn()
    const view = render(<CreateBotDialog identityKey={1} request={request} onCreated={created} onClose={vi.fn()} />)
    await ready(); fill(); fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await waitFor(() => expect(api.run).toHaveBeenCalledOnce())
    const signal = api.run.mock.calls[0][0] as AbortSignal
    view.rerender(<CreateBotDialog identityKey={2} request={request} onCreated={created} onClose={vi.fn()} />)
    expect(signal.aborted).toBe(true)
    await act(async () => { pending.resolve({ profileId: 'work-bot' }) })
    expect(created).not.toHaveBeenCalled()
    expect((screen.getByRole('textbox', { name: 'BOT 标识' }) as HTMLInputElement).value).toBe('')
  })
})

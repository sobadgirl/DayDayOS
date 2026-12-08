// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BotSettingsPanel } from '../src/features/bot-directory/BotSettingsPanel'
import { BotSettingsError, type BotSettingsSnapshot } from '../src/features/bot-directory/settings-service'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

const api = vi.hoisted(() => ({ load: vi.fn(), create: vi.fn(), apply: vi.fn() }))
vi.mock('../src/features/bot-directory/settings-service', async importOriginal => ({
  ...await importOriginal<object>(), loadBotSettings: api.load, createBotSettingsAttempt: api.create,
}))
const request = vi.fn() as NativeModelRequest
const snapshot = (profile = 'designer'): BotSettingsSnapshot => ({
  profile, displayName: profile === 'designer' ? '设计师' : '产品经理', description: '负责产品体验', nativeTitle: '设计师',
  modelPin: { model: 'small', provider: 'native' }, model: { model: 'small', provider: 'native' },
  catalog: { current: { model: 'small', provider: 'native' }, options: [
    { model: 'small', provider: 'native', providerName: '原生服务', current: true, unavailable: false },
    { model: 'large', provider: 'native', providerName: '原生服务', current: false, unavailable: false },
    { model: 'large', provider: 'other', providerName: '另一服务', current: false, unavailable: false },
  ] },
})
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
beforeEach(() => {
  vi.clearAllMocks(); api.load.mockReset().mockImplementation(async (_request, profile) => snapshot(profile)); api.apply.mockReset().mockResolvedValue({ type: 'saved', snapshot: { ...snapshot(), displayName: '新名称' } }); api.create.mockReset().mockReturnValue({ apply: api.apply })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
async function ready() { await screen.findByRole('textbox', { name: '显示名称' }) }

describe('BOT settings form lifecycle', () => {
  it('edits real display fields without exposing an editable profile ID, cancels without a native save and reports dirty accurately', async () => {
    const dirty = vi.fn()
    render(<BotSettingsPanel profile="designer" request={request} onDirtyChange={dirty} />)
    await ready(); expect(field('显示名称').value).toBe('设计师')
    expect(screen.queryByRole('textbox', { name: /标识/ })).toBeNull()
    expect(dirty).toHaveBeenLastCalledWith(false)
    fireEvent.change(field('显示名称'), { target: { value: '新名称' } })
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '取消修改' }))
    expect(field('显示名称').value).toBe('设计师'); expect(dirty).toHaveBeenLastCalledWith(false)
    expect(api.create).not.toHaveBeenCalled(); expect(api.apply).not.toHaveBeenCalled()
  })

  it('keeps both identical model names distinguished by provider and selection alone does not save', async () => {
    render(<BotSettingsPanel profile="designer" request={request} />)
    await ready()
    fireEvent.click(screen.getByRole('combobox', { name: 'BOT 默认模型' }))
    fireEvent.click(screen.getByRole('option', { name: /large.*另一服务/ }))
    expect(api.create).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(request, expect.objectContaining({ profile: 'designer' }), expect.objectContaining({ model: { model: 'large', provider: 'other' } })))
  })

  it('prevents duplicate saves, reads back the returned snapshot and invokes the parent refresh once', async () => {
    const pending = deferred<unknown>(), dirty = vi.fn(), saved = vi.fn()
    api.apply.mockReturnValue(pending.promise)
    render(<BotSettingsPanel profile="designer" request={request} onDirtyChange={dirty} onSaved={saved} />)
    await ready(); fireEvent.change(field('显示名称'), { target: { value: '新名称' } })
    const save = screen.getByRole('button', { name: '保存资料' })
    fireEvent.click(save); fireEvent.click(save)
    expect(api.apply).toHaveBeenCalledTimes(1)
    expect(field('显示名称').disabled).toBe(true)
    await act(async () => pending.resolve({ type: 'saved', snapshot: { ...snapshot(), displayName: '新名称' } }))
    expect(saved).toHaveBeenCalledExactlyOnceWith('designer'); expect(dirty).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('status').textContent).toContain('BOT 资料已保存')
  })

  it('releases the leave guard on the confirmed write while a slow directory refresh is pending', async () => {
    const refresh = deferred<void>(), dirty = vi.fn()
    render(<BotSettingsPanel profile="designer" request={request} onDirtyChange={dirty} onSaved={() => refresh.promise} />)
    await ready()
    fireEvent.change(field('显示名称'), { target: { value: '新名称' } })
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await screen.findByText('BOT 资料已保存。正在更新目录…')
    expect(dirty).toHaveBeenLastCalledWith(false)
    await act(async () => refresh.resolve())
    expect(screen.getByRole('status').textContent).toContain('新的默认模型')
    fireEvent.change(field('简介'), { target: { value: '又一次编辑' } })
    expect(dirty).toHaveBeenLastCalledWith(true)
  })

  it('leaves the draft and permits an explicit retry after a definite no-write failure', async () => {
    api.apply.mockRejectedValueOnce(new BotSettingsError('原生拒绝保存')).mockResolvedValueOnce({ type: 'saved', snapshot: { ...snapshot(), displayName: '新名称' } })
    render(<BotSettingsPanel profile="designer" request={request} />)
    await ready(); fireEvent.change(field('显示名称'), { target: { value: '新名称' } }); fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    expect((await screen.findByRole('alert')).textContent).toContain('原生拒绝保存')
    expect(field('显示名称').value).toBe('新名称')
    fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(2))
  })

  it('locks unknown saves until explicit successful re-read and a cancelled re-read preserves the draft', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    api.apply.mockRejectedValue(new BotSettingsError('回执未确认，请核对', true, true))
    render(<BotSettingsPanel profile="designer" request={request} />)
    await ready(); fireEvent.change(field('显示名称'), { target: { value: '新名称' } }); fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await screen.findByRole('alert')
    expect(screen.getByRole('button', { name: '保存资料' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '重新读取资料' }))
    expect(confirm).toHaveBeenCalled(); expect(api.load).toHaveBeenCalledTimes(1); expect(field('显示名称').value).toBe('新名称')
    confirm.mockReturnValue(true); api.load.mockResolvedValue({ ...snapshot(), displayName: '原生已保存名称' })
    fireEvent.click(screen.getByRole('button', { name: '重新读取资料' }))
    await waitFor(() => expect(field('显示名称').value).toBe('原生已保存名称'))
    expect(field('显示名称').disabled).toBe(false); expect(api.apply).toHaveBeenCalledTimes(1)
  })

  it('presents the native model warning, cancellation preserves edits, and only explicit confirmation applies again', async () => {
    api.apply.mockResolvedValueOnce({ type: 'confirmation', message: '费用较高，是否继续？' }).mockResolvedValueOnce({ type: 'confirmation', message: '费用较高，是否继续？' }).mockResolvedValueOnce({ type: 'saved', snapshot: { ...snapshot(), displayName: '新名称' } })
    render(<BotSettingsPanel profile="designer" request={request} />)
    await ready(); fireEvent.change(field('显示名称'), { target: { value: '新名称' } }); fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await screen.findByRole('alertdialog', { name: '确认更换默认模型' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '确认更换并保存' }))
    fireEvent.click(screen.getByRole('button', { name: '暂不更换' }))
    expect(api.apply).toHaveBeenCalledTimes(1); expect(field('显示名称').value).toBe('新名称')
    fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: '确认更换并保存' }))
    await waitFor(() => expect(api.apply).toHaveBeenLastCalledWith(true, expect.any(AbortSignal)))
    expect(api.apply).toHaveBeenCalledTimes(3)
  })

  it('aborts an old BOT save on profile switch and ignores its late success callback and content', async () => {
    const pending = deferred<unknown>(), saved = vi.fn()
    api.apply.mockReturnValue(pending.promise)
    const view = render(<BotSettingsPanel profile="designer" request={request} onSaved={saved} />)
    await ready(); fireEvent.change(field('显示名称'), { target: { value: '旧BOT草稿' } }); fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    const signal = api.apply.mock.calls[0][1] as AbortSignal
    view.rerender(<BotSettingsPanel profile="product" request={request} onSaved={saved} />)
    await waitFor(() => expect(field('显示名称').value).toBe('产品经理'))
    expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve({ type: 'saved', snapshot: { ...snapshot(), displayName: '旧BOT晚到' } }))
    expect(field('显示名称').value).toBe('产品经理'); expect(saved).not.toHaveBeenCalled()
  })

  it('clears a draft on identity change and rejects a late read after unmount', async () => {
    const dirty = vi.fn(), late = deferred<BotSettingsSnapshot>()
    const view = render(<BotSettingsPanel profile="designer" request={request} identityKey={1} onDirtyChange={dirty} />)
    await ready(); fireEvent.change(field('简介'), { target: { value: '旧身份草稿' } })
    api.load.mockReturnValueOnce(late.promise)
    view.rerender(<BotSettingsPanel profile="designer" request={request} identityKey={2} onDirtyChange={dirty} />)
    expect(screen.queryByRole('textbox', { name: '简介' })).toBeNull()
    const signal = api.load.mock.calls.at(-1)![2] as AbortSignal
    view.unmount(); expect(signal.aborted).toBe(true)
    await act(async () => late.resolve(snapshot()))
    expect(dirty).toHaveBeenLastCalledWith(false)
  })

  it('shows a retryable read failure without stale or made-up values and distinguishes parent refresh failure after a successful save', async () => {
    api.load.mockRejectedValueOnce(new BotSettingsError('资料读取失败'))
    const saved = vi.fn().mockRejectedValue(new Error('parent failed'))
    render(<BotSettingsPanel profile="designer" request={request} onSaved={saved} />)
    await screen.findByRole('alert'); expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重新读取资料' })); await ready()
    fireEvent.change(field('显示名称'), { target: { value: '新名称' } }); fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('BOT 资料已保存，但目录刷新失败'))
    expect(screen.getByRole('button', { name: '保存资料' }).hasAttribute('disabled')).toBe(true)
    expect(field('显示名称').value).toBe('新名称')
  })
})

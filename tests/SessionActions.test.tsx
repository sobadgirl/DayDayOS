// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionActions } from '../src/features/session-management/SessionActions'
import { useState } from 'react'
import { SessionManagementError } from '../src/features/session-management/service'
import type { SessionManagementRequest, SessionManagementResult } from '../src/features/session-management/service'

const api = vi.hoisted(() => ({ read: vi.fn(), attempt: vi.fn(), run: vi.fn() }))
vi.mock('../src/features/session-management/service', async original => ({ ...await original<typeof import('../src/features/session-management/service')>(), readSessionManagementState: api.read, createSessionManagementAttempt: api.attempt }))
const request = vi.fn() as SessionManagementRequest
const state = { profile: 'designer', sessionId: 'stored-id', title: '原会话', archived: false, revision: 2, generation: 1 }
const saved = (action: SessionManagementResult['action']): SessionManagementResult => ({ profile: state.profile, sessionId: state.sessionId, action, ...(action === 'rename' ? { title: '手动标题' } : action === 'delete' ? { deletedIds: ['stored-id', 'ancestor'] } : { archived: action === 'archive' }) })
beforeEach(() => { vi.clearAllMocks(); api.read.mockResolvedValue(state); api.run.mockResolvedValue(saved('rename')); api.attempt.mockImplementation(() => ({ run: api.run })) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const props = { profile: state.profile, sessionId: state.sessionId, title: state.title, request }
async function open(label: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: '会话操作' }), { key: 'Enter' })
  if (label === '修改标题') {
    const renameTrigger = await screen.findByRole('menuitem', { name: '修改标题' })
    renameTrigger.focus()
    fireEvent.keyDown(renameTrigger, { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitem', { name: '编辑标题' }))
  } else {
    fireEvent.click(await screen.findByRole('menuitem', { name: label }))
  }
  await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
  await waitFor(() => expect(screen.queryByText('正在核对会话状态…')).toBeNull())
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

describe('ordinary session action journeys', () => {
  it('supports manual rename and clears dirty before the host navigates/refreshes', async () => {
    const dirty = vi.fn(), changed = vi.fn(() => { expect(dirty).toHaveBeenLastCalledWith(false) })
    render(<SessionActions {...props} onChanged={changed} onDirtyChange={dirty} />)
    await open('修改标题')
    fireEvent.change(screen.getByRole('textbox', { name: '会话标题' }), { target: { value: '手动标题' } })
    expect(api.run).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    await waitFor(() => expect(changed).toHaveBeenCalledExactlyOnceWith(saved('rename')))
    expect(api.attempt).toHaveBeenCalledWith(expect.any(Function), state, 'rename', '手动标题')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '会话操作' })))
  })
  it('never deletes before explicit confirmation; cancel keeps the original conversation', async () => {
    const deleted = vi.fn(); render(<SessionActions {...props} onDeleted={deleted} />)
    await open('删除会话')
    expect(screen.getByText(/压缩历史和派生会话/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }))
    expect(api.run).not.toHaveBeenCalled(); expect(deleted).not.toHaveBeenCalled()
    await open('删除会话'); api.run.mockResolvedValueOnce(saved('delete'))
    fireEvent.click(screen.getByRole('button', { name: '确认删除会话' }))
    await waitFor(() => expect(deleted).toHaveBeenCalledWith(['stored-id', 'ancestor']))
  })
  it('offers archive or restore according to the native archived state and publishes the result', async () => {
    const archived = vi.fn(); api.run.mockResolvedValueOnce(saved('archive'))
    const view = render(<SessionActions {...props} onArchived={archived} />)
    await open('归档会话'); expect(screen.getByText(/不会停止正在执行/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '确认归档会话' }))
    await waitFor(() => expect(archived).toHaveBeenCalledWith(true))
    view.rerender(<SessionActions {...props} archived onArchived={archived} />)
    api.read.mockResolvedValue({ ...state, archived: true }); api.run.mockResolvedValueOnce(saved('restore'))
    await open('恢复会话'); fireEvent.click(screen.getByRole('button', { name: '确认恢复会话' }))
    await waitFor(() => expect(archived).toHaveBeenCalledWith(false))
  })
  it('keeps a failed rename draft and requires a state refresh before a new confirmed attempt', async () => {
    api.run.mockRejectedValueOnce(new SessionManagementError('会话状态已变化', false, true))
    render(<SessionActions {...props} />)
    await open('修改标题'); fireEvent.change(screen.getByRole('textbox', { name: '会话标题' }), { target: { value: '保留草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    await screen.findByText('会话状态已变化')
    expect((screen.getByRole('textbox', { name: '会话标题' }) as HTMLInputElement).value).toBe('保留草稿')
    expect((screen.getByRole('button', { name: '保存标题' }) as HTMLButtonElement).disabled).toBe(true)
    api.read.mockResolvedValue({ ...state, revision: 3, title: '外部标题' })
    fireEvent.click(screen.getByRole('button', { name: '刷新会话状态' }))
    await waitFor(() => expect((screen.getByRole('button', { name: '保存标题' }) as HTMLButtonElement).disabled).toBe(false))
    expect((screen.getByRole('textbox', { name: '会话标题' }) as HTMLInputElement).value).toBe('保留草稿')
    expect(api.run).toHaveBeenCalledOnce()
  })
  it('opens the shared rename flow from an external title-menu nonce and stays closed while the nonce is unchanged', async () => {
    const changed = vi.fn()
    const view = render(<SessionActions {...props} renameRequest={0} onChanged={changed} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    view.rerender(<SessionActions {...props} renameRequest={1} onChanged={changed} />)
    await waitFor(() => expect(screen.queryByText('正在核对会话状态…')).toBeNull())
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: '会话标题' }), { target: { value: '手动标题' } })
    fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    await waitFor(() => expect(changed).toHaveBeenCalledExactlyOnceWith(saved('rename')))
    expect(screen.queryByRole('dialog')).toBeNull()
    view.rerender(<SessionActions {...props} renameRequest={1} onChanged={changed} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('retains an unknown intent across dialog close and explicitly reconciles the same attempt', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    api.run.mockRejectedValueOnce(new SessionManagementError('回执未确认', true)).mockResolvedValueOnce(saved('delete'))
    const deleted = vi.fn(); render(<SessionActions {...props} onDeleted={deleted} />)
    await open('删除会话'); fireEvent.click(screen.getByRole('button', { name: '确认删除会话' }))
    await screen.findByText('回执未确认'); fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '核对未确认操作' })))
    fireEvent.click(screen.getByRole('button', { name: '核对未确认操作' }))
    fireEvent.click(screen.getByRole('button', { name: '核对同一次操作' }))
    await waitFor(() => expect(deleted).toHaveBeenCalled())
    expect(api.attempt).toHaveBeenCalledOnce(); expect(api.read).toHaveBeenCalledOnce(); expect(api.run).toHaveBeenCalledTimes(2)
  })
  it('retries only the list callback after an acknowledged mutation', async () => {
    const changed = vi.fn().mockRejectedValueOnce(new Error('reload failed')).mockResolvedValue(undefined)
    render(<SessionActions {...props} onChanged={changed} />)
    await open('修改标题'); fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    await screen.findByText(/操作已保存，但列表刷新未完成/)
    fireEvent.click(screen.getByRole('button', { name: '重试刷新列表' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
    expect(api.run).toHaveBeenCalledOnce()
  })
  it('ignores an old profile receipt after identity/session switch and aborts further work', async () => {
    const pending = deferred<SessionManagementResult>(); api.run.mockReturnValueOnce(pending.promise)
    const changed = vi.fn(), view = render(<SessionActions {...props} onChanged={changed} identityKey={1} />)
    await open('修改标题'); fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    await waitFor(() => expect(api.run).toHaveBeenCalled())
    const signal = api.run.mock.calls[0][0] as AbortSignal
    view.rerender(<SessionActions {...props} profile="default" onChanged={changed} identityKey={2} />)
    expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve(saved('rename')))
    expect(changed).not.toHaveBeenCalled(); expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the dirty dialog when discard is rejected, then returns to the visible action entry after accepted cancellation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<SessionActions {...props} />)
    await open('修改标题')
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: '会话标题' })
    fireEvent.change(input, { target: { value: '未保存的标题' } })
    const cancel = screen.getByRole('button', { name: '取消', exact: true })
    cancel.focus(); fireEvent.click(cancel)
    expect(confirm).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    expect(input.value).toBe('未保存的标题')
    // Capture the stable trigger before accepting the native discard prompt;
    // the page is currently inert, so use its actual DOM node rather than ARIA.
    const entry = document.querySelector<HTMLButtonElement>('.session-management button[aria-label="会话操作"]')!
    const focus = vi.spyOn(entry, 'focus')
    fireEvent.click(cancel)
    await waitFor(() => expect(document.activeElement).toBe(entry))
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(entry.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull()
    expect(api.attempt).not.toHaveBeenCalled(); expect(api.run).not.toHaveBeenCalled()
    expect(document.body.style.overflow).not.toBe('hidden')
  })

  it('does not restore old controls after a successful operation navigates to another object', async () => {
    function Host() {
      const [navigated, setNavigated] = useState(false)
      return navigated ? <input aria-label="新对象输入" autoFocus /> : <SessionActions {...props} onChanged={() => setNavigated(true)} />
    }
    render(<Host />)
    await open('修改标题')
    const oldEntry = document.querySelector<HTMLButtonElement>('.session-management button[aria-label="会话操作"]')!
    const oldFocus = vi.spyOn(oldEntry, 'focus')
    fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    const destination = await screen.findByRole('textbox', { name: '新对象输入' })
    await act(async () => {})
    expect(document.activeElement).toBe(destination)
    expect(oldFocus).not.toHaveBeenCalled()
  })

  it('does not steal the new identity focus when the old management dialog unmounts', async () => {
    const view = render(<SessionActions {...props} identityKey={1} />)
    await open('修改标题')
    const oldEntry = document.querySelector<HTMLButtonElement>('.session-management button[aria-label="会话操作"]')!
    const oldFocus = vi.spyOn(oldEntry, 'focus')
    view.rerender(<><input aria-label="另一个身份输入" autoFocus /><SessionActions {...props} profile="writer" identityKey={2} /></>)
    await act(async () => {})
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '另一个身份输入' }))
    expect(oldFocus).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('exposes the 修改标题 submenu with regenerate and edit entries plus 复制会话 ID', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } })
    const onRegenerate = vi.fn()
    const view = render(<SessionActions {...props} titleRegenerate={{ label: '重新生成标题', hint: '根据当前对话重新生成标题', disabled: false, onSelect: onRegenerate }} />)

    fireEvent.keyDown(screen.getByRole('button', { name: '会话操作' }), { key: 'Enter' })
    const renameTrigger = await screen.findByRole('menuitem', { name: '修改标题' })
    renameTrigger.focus()
    fireEvent.keyDown(renameTrigger, { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitem', { name: '重新生成标题' }))
    expect(onRegenerate).toHaveBeenCalledOnce()

    fireEvent.keyDown(screen.getByRole('button', { name: '会话操作' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: '复制会话 ID' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('stored-id'))
    expect(await screen.findByText('已复制会话 ID。')).toBeTruthy()

    // Still allows copying session ID when disconnected, while mutation items are disabled.
    writeText.mockRejectedValueOnce(new Error('denied'))
    view.rerender(<SessionActions {...props} disabled />)
    fireEvent.keyDown(screen.getByRole('button', { name: '会话操作' }), { key: 'Enter' })
    expect((await screen.findByRole('menuitem', { name: '修改标题' })).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: '复制会话 ID' }))
    expect((await screen.findByRole('alert')).textContent).toContain('复制会话 ID 失败')
  })

  it('does not move focus into a hidden management surface after the host changes panels', async () => {
    const view = render(<div><SessionActions {...props} /></div>)
    await open('删除会话')
    const oldEntry = document.querySelector<HTMLButtonElement>('.session-management button[aria-label="会话操作"]')!
    const oldFocus = vi.spyOn(oldEntry, 'focus')
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }))
      view.rerender(<div hidden><SessionActions {...props} /></div>)
    })
    await act(async () => {})
    expect(oldFocus).not.toHaveBeenCalled()
    expect(document.activeElement?.closest('[hidden]')).toBeNull()
    expect(api.run).not.toHaveBeenCalled()
  })
})

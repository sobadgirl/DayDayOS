// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesAuthDialog } from '../src/components/HermesAuthDialog'
import { HermesConnectionNotice } from '../src/components/HermesConnectionNotice'
import { HermesAuthError, preferredLogin } from '../src/services/auth'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const password = { name: 'basic', displayName: '本地账号', supportsPassword: true }
const oauth = { name: 'company/sso', displayName: '公司账号', supportsPassword: false }
const origin = 'https://hermes.example.com'

async function fillForm(login: (user: string, password: string) => Promise<void>) {
  const close = vi.fn()
  render(<HermesAuthDialog currentOrigin={origin} onLogin={login} onClose={close} />)
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'test-user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test-password' } })
  return { close, dialog, button: screen.getByRole('button', { name: '登录并连接' }) }
}

describe('工作台登录', () => {
  it('密码与外部登录同时可用时只显示登录按钮，单一外部账号保留明确的授权入口', () => {
    const login = preferredLogin([oauth, password])
    const view = render(<HermesConnectionNotice status={{ phase: 'auth_required', login }} onOpenAuth={vi.fn()} onReconnect={vi.fn()} />)
    expect(screen.getAllByRole('button')).toEqual([screen.getByText('登录')])
    expect(screen.queryByRole('link')).toBeNull()
    view.rerender(<HermesConnectionNotice status={{ phase: 'auth_required', login: preferredLogin([oauth]) }} onOpenAuth={vi.fn()} />)
    const link = screen.getByRole('link', { name: '使用公司账号登录' })
    expect(link.getAttribute('href')).toBe('/auth/login?provider=company%2Fsso&next=%2F')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('不为多个未知来源猜测账号归属', () => {
    expect(preferredLogin([])).toBeUndefined()
    expect(preferredLogin([oauth, { ...oauth, name: 'other' }])).toBeUndefined()
    expect(preferredLogin([{ ...password, name: 'local' }, password])).toBe(password)
  })

  it('单次提交、保留用户名并清除失败密码，错误不显示后端原文', async () => {
    let reject!: (cause: Error) => void
    const login = vi.fn(() => new Promise<void>((_, fail) => { reject = fail }))
    const { button, close, dialog } = await fillForm(login)
    expect(screen.getByText(origin)).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText('切换 Hermes 后台')).toBeNull()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(login).toHaveBeenCalledExactlyOnceWith('test-user', 'test-password')
    expect((screen.getByLabelText('用户名') as HTMLInputElement).disabled).toBe(true)
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(close).not.toHaveBeenCalled()
    await act(async () => reject(new HermesAuthError('internal provider details', 401)))
    expect(screen.getByRole('alert').textContent).toBe('用户名或密码不正确，请重新输入。')
    expect((screen.getByLabelText('用户名') as HTMLInputElement).value).toBe('test-user')
    expect((screen.getByLabelText('密码') as HTMLInputElement).value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(close).toHaveBeenCalledOnce()
  })

  it('登录网络异常时不自动重放密码', async () => {
    const login = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { button } = await fillForm(login)
    fireEvent.click(button)
    expect((await screen.findByRole('alert')).textContent).toContain('暂时无法确认登录结果')
    expect(login).toHaveBeenCalledOnce()
  })

  it('需要安装人员处理时只复制固定问题描述', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    render(<HermesConnectionNotice status={{ phase: 'plugin_missing', origin, error: 'private logs' }} onReconnect={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '复制求助信息' }))
    await waitFor(() => expect(screen.getByText(/已复制/)).toBeTruthy())
    expect(writeText).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('工作台组件没有加载'))
    expect(writeText.mock.calls.flat().join('')).not.toMatch(/private logs|example.com/)
  })
})

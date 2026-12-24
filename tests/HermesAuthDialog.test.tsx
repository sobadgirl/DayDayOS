// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesAuthDialog, HermesAuthForm } from '../src/components/HermesAuthDialog'

afterEach(cleanup)
const password = { name: 'local', displayName: '本地账号', supportsPassword: true }
const oauth = { name: 'company/sso', displayName: '公司账号', supportsPassword: false }
function credentials() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'test-user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test-password' } })
}

describe('Hermes auth dialog and form', () => {
  it('shows password and external providers together without changing the external return route', () => {
    render(<HermesAuthForm providers={[password, oauth]} currentOrigin="https://hermes.example.com" onLogin={vi.fn()} />)
    expect(screen.getByRole('heading', { name: '认证当前 Hermes 后端' })).toBeTruthy()
    expect(screen.getByText('https://hermes.example.com')).toBeTruthy()
    expect(screen.getByLabelText('用户名')).toBeTruthy()
    expect(screen.getByRole('link', { name: '使用 公司账号 登录' }).getAttribute('href')).toBe('/auth/login?provider=company%2Fsso&next=%2F')
    expect(screen.queryByText(/HttpOnly/)).toBeNull()
  })

  it('updates parent errors and keeps external-only auth reachable', () => {
    const view = render(<HermesAuthForm providers={[oauth]} onLogin={vi.fn()} />)
    expect(screen.queryByLabelText('密码')).toBeNull()
    view.rerender(<HermesAuthForm providers={[oauth]} initialError="认证状态读取失败" onLogin={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toBe('认证状态读取失败')
    expect(screen.getByRole('link', { name: '使用 公司账号 登录' })).toBeTruthy()
    view.rerender(<HermesAuthForm providers={[oauth]} onLogin={vi.fn()} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers fallback link to Hermes login page when providers are empty', () => {
    render(<HermesAuthForm providers={[]} initialError="无法连接 Hermes" onLogin={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toBe('无法连接 Hermes')
    expect(screen.getByRole('link', { name: '打开 Hermes 登录页' }).getAttribute('href')).toBe('/login')
  })

  it('prevents duplicate password submissions and retains input after a rejected auth attempt', async () => {
    let reject!: (error: Error) => void
    const login = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    render(<HermesAuthForm providers={[password, oauth]} onLogin={login} />)
    credentials()
    const button = screen.getByRole('button', { name: '登录 Hermes' })
    fireEvent.click(button); fireEvent.click(button)
    expect(login).toHaveBeenCalledExactlyOnceWith('local', 'test-user', 'test-password')
    expect((screen.getByLabelText('用户名') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByRole('link', { name: '使用 公司账号 登录' }).getAttribute('aria-disabled')).toBe('true')
    await act(async () => reject(new Error('账号或密码不正确')))
    expect(screen.getByRole('alert').textContent).toBe('账号或密码不正确')
    expect((screen.getByLabelText('用户名') as HTMLInputElement).value).toBe('test-user')
    expect((screen.getByRole('button', { name: '登录 Hermes' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('surfaces friendly message on network TypeError', async () => {
    const login = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<HermesAuthForm providers={[password]} onLogin={login} />)
    credentials()
    fireEvent.click(screen.getByRole('button', { name: '登录 Hermes' }))
    expect((await screen.findByRole('alert')).textContent).toBe('无法连接到 Hermes 服务，请检查网络或确认网关已启动。')
  })

  it('uses the remaining password provider after a provider refresh', async () => {
    const login = vi.fn().mockResolvedValue(undefined)
    const view = render(<HermesAuthForm providers={[password]} onLogin={login} />)
    credentials()
    view.rerender(<HermesAuthForm providers={[{ ...password, name: 'replacement' }]} onLogin={login} />)
    fireEvent.click(screen.getByRole('button', { name: '登录 Hermes' }))
    await waitFor(() => expect(login).toHaveBeenCalledExactlyOnceWith('replacement', 'test-user', 'test-password'))
  })

  it('renders switch backend and return-to-home controls inside HermesAuthDialog', async () => {
    const onSwitchBackend = vi.fn()
    const onClose = vi.fn()
    render(<HermesAuthDialog providers={[password]} onLogin={vi.fn()} onSwitchBackend={onSwitchBackend} onClose={onClose} />)
    fireEvent.click(await screen.findByRole('button', { name: '切换 Hermes 后台' }))
    expect(onSwitchBackend).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '暂不认证，返回首页' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})

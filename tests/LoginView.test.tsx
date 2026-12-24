// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoginView } from '../src/components/LoginView'

afterEach(cleanup)
const password = { name: 'local', displayName: '本地账号', supportsPassword: true }
const oauth = { name: 'company/sso', displayName: '公司账号', supportsPassword: false }
function credentials() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'test-user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test-password' } })
}

describe('Hermes login view', () => {
  it('shows password and external providers together without changing the external return route', () => {
    render(<LoginView providers={[password, oauth]} onLogin={vi.fn()} />)
    expect(screen.getByRole('heading', { name: '认证当前 Hermes 后端' })).toBeTruthy()
    expect(screen.getByLabelText('用户名')).toBeTruthy()
    expect(screen.getByRole('link', { name: '使用 公司账号 登录' }).getAttribute('href')).toBe('/auth/login?provider=company%2Fsso&next=%2F')
    expect(screen.queryByText(/HttpOnly/)).toBeNull()
  })

  it('updates parent errors and keeps external-only login reachable', () => {
    const view = render(<LoginView providers={[oauth]} onLogin={vi.fn()} />)
    expect(screen.queryByLabelText('密码')).toBeNull()
    view.rerender(<LoginView providers={[oauth]} initialError="登录状态读取失败" onLogin={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toBe('登录状态读取失败')
    expect(screen.getByRole('link', { name: '使用 公司账号 登录' })).toBeTruthy()
    view.rerender(<LoginView providers={[oauth]} onLogin={vi.fn()} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers fallback link to Hermes login page when providers are empty', () => {
    render(<LoginView providers={[]} initialError="无法连接 Hermes" onLogin={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toBe('无法连接 Hermes')
    expect(screen.getByRole('link', { name: '打开 Hermes 登录页' }).getAttribute('href')).toBe('/login')
    expect(screen.queryByRole('button', { name: '重新读取登录方式' })).toBeNull()
  })

  it('prevents duplicate password submissions and retains input after a rejected login', async () => {
    let reject!: (error: Error) => void
    const login = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    render(<LoginView providers={[password, oauth]} onLogin={login} />)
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

  it('uses the remaining password provider after a provider refresh', async () => {
    const login = vi.fn().mockResolvedValue(undefined)
    const view = render(<LoginView providers={[password]} onLogin={login} />)
    credentials()
    view.rerender(<LoginView providers={[{ ...password, name: 'replacement' }]} onLogin={login} />)
    fireEvent.click(screen.getByRole('button', { name: '登录 Hermes' }))
    await waitFor(() => expect(login).toHaveBeenCalledExactlyOnceWith('replacement', 'test-user', 'test-password'))
  })

  it('reveals the remote Hermes URL field at the top with the default local API address when toggled', async () => {
    const login = vi.fn().mockResolvedValue(undefined)
    render(<LoginView providers={[password]} onLogin={login} />)
    expect(screen.queryByLabelText('远程 Hermes 地址')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '登录远程 Hermes' }))
    const remoteInput = screen.getByLabelText('远程 Hermes 地址') as HTMLInputElement
    expect(remoteInput.value).toBe('http://127.0.0.1:9120')

    const form = remoteInput.closest('form')!
    const inputs = Array.from(form.querySelectorAll('input'))
    expect(inputs[0]).toBe(remoteInput)

    fireEvent.change(remoteInput, { target: { value: 'https://hermes.example.com:9120/' } })
    credentials()
    fireEvent.click(screen.getByRole('button', { name: '登录 Hermes' }))
    await waitFor(() => expect(login).toHaveBeenCalledExactlyOnceWith('local', 'test-user', 'test-password', 'https://hermes.example.com:9120/'))

    fireEvent.click(screen.getByRole('button', { name: '收起远程 Hermes 地址' }))
    expect(screen.queryByLabelText('远程 Hermes 地址')).toBeNull()
  })
})

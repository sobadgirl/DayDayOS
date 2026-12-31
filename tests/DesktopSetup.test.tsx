// @vitest-environment jsdom
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DesktopSetup } from '../src/features/setup/DesktopSetup'
import { useDesktopSetup } from '../src/features/setup/useDesktopSetup'
import type { DesktopBridge, SetupInspection, SetupProgress } from '../src/services/desktop'
import type { HermesStatusSnapshot } from '../src/components/HermesStatusPopover'
import type { NativeModelRequest } from '../src/features/chat-composer/model-service'

const origin = 'http://127.0.0.1:9120'
const signedIn = { origin, phase: 'connected' as const }
const pinned = { provider: 'gemini', model: 'fast' }
const button = (name: RegExp | string) => screen.findByRole('button', { name })
const click = async (name: RegExp | string) => fireEvent.click(await button(name))
function mount(initial: SetupInspection = { state: 'running', origin }, configured = false) {
  let saved = configured, connected = configured
  let progress: ((update: SetupProgress) => void) | undefined
  let release!: (value: Response) => void
  const poll = new Promise<Response>(resolve => { release = resolve })
  const enter = vi.fn(), reconnect = vi.fn(), login = vi.fn()
  const setup = {
    required: vi.fn(async () => true),
    inspect: vi.fn(async () => initial),
    install: vi.fn(async (): Promise<SetupInspection> => ({ state: 'running', origin })),
    stop: vi.fn(async () => ({ ok: true })),
    onProgress: vi.fn(listener => { progress = listener; return () => { progress = undefined } }),
    complete: vi.fn(async () => ({ ok: true })),
  }
  const bridge: DesktopBridge = {
    setup, pickFolder: vi.fn(), connectApi: vi.fn(async () => ({ error: '地址无法连接' })),
    startLocalConnection: vi.fn(async () => ({ ok: true })),
  }
  vi.stubGlobal('hermesLiteDesktop', bridge)
  const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (method === 'profiles.list') return { profiles: [{ name: 'default', ...(saved ? pinned : {}) }] }
    if (method === 'setup.runtime_check') return saved ? { ...pinned, ok: true } : { ok: true, free_tier_route: true, provider: 'nous', model: 'nous/welcome' }
    if (method === 'model.options') return { providers: [
      { slug: 'gemini', auth_type: 'api_key', key_env: 'GEMINI_API_KEY', authenticated: connected, models: ['classic', 'fast'] },
      { slug: 'cloud-test', name: 'Cloud Test', authenticated: false },
    ] }
    if (method === 'profiles.configure') {
      expect(params).toMatchObject({ name: 'default', profile: 'default', ...pinned })
      saved = true
      return { ok: true, applied: { model: true } }
    }
    if (method === 'runtime.describe') {
      return { capabilities: ['durable-admission-v1'], session_create: { sources: ['oneshot'] }, authority_epoch: 1, profile_id: 'default' }
    }
    if (method === 'session.create') {
      return { session_id: 'greeting-session', subscription_id: 'greeting-sub', authority_epoch: 1, running: false, messages: [] }
    }
    if (method === 'prompt.submit') {
      return { admission_id: 'adm-1', ref: { session_id: 'greeting-session', profile_id: 'default' } }
    }
    if (method === 'prompt.receipt') {
      return {
        admission_id: 'adm-1',
        status: 'terminal',
        outcome: 'completed',
        ref: { session_id: 'greeting-session', profile_id: 'default' },
        result: { completed: true, api_calls: 1, final_response: '你好，我是你的默认助手。', provider: pinned.provider, model: pinned.model },
      }
    }
    if (method === 'session.detach') return { ok: true }
    throw new Error('unexpected request')
  })
  const network = vi.fn(async (input: string, init: RequestInit) => {
    const { pathname } = new URL(input, origin)
    if (pathname === '/api/providers/oauth') return Response.json({ providers: ['nous', 'minimax-oauth', 'openai-codex'].map(id =>
      ({ id, flow: 'device_code', status: { logged_in: false } })) })
    if (pathname.endsWith('/start')) return Response.json({ session_id: 'sample', verification_url: 'https://auth.openai.com/codex/device',
      flow: 'device_code', user_code: 'DEMO-0000', expires_in: 60 })
    if (pathname.includes('/poll/')) return poll
    if (pathname.includes('/sessions/')) return Response.json({ ok: true })
    if (pathname === '/api/env') {
      if (init.method === 'PUT') {
        connected = true
        return Response.json({ ok: true, key: 'GEMINI_API_KEY' })
      }
      return Response.json({ GEMINI_API_KEY: { provider: 'gemini', provider_primary: true, category: 'provider', is_password: true, is_set: connected } })
    }
    if (pathname === '/api/providers/validate') return Response.json({ ok: true, reachable: true })
    if (pathname === '/api/model/recommended-default') return Response.json({ provider: 'gemini', model: 'classic' })
    throw new Error('unexpected request')
  })
  vi.stubGlobal('fetch', network)
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  const submitLogin = vi.fn(async () => undefined)
  function Root({ status }: { status: HermesStatusSnapshot }) {
    const controller = useDesktopSetup(bridge)
    return <DesktopSetup controller={controller} defaultAvailable status={status} request={request as NativeModelRequest}
      onReconnect={reconnect} onOpenAuth={login} onLogin={submitLogin} onComplete={enter} />
  }
  const view = render(<StrictMode><Root status={signedIn} /></StrictMode>)
  return { setup, bridge, request, network, open, enter, login, submitLogin, release, progress: (line: SetupProgress) => progress?.(line),
    update: (status: HermesStatusSnapshot) => view.rerender(<StrictMode><Root status={status} /></StrictMode>) }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('原安装界面的本机与远程入口', () => {
  it('安装前只有一个主操作，远程地址在点开后显示，取消/连接失败不安装', async () => {
    const { setup, bridge, request } = mount({ state: 'missing' })
    expect((await button('立即安装')).classList.contains('primary-action')).toBe(true)
    expect(document.querySelectorAll('.primary-action')).toHaveLength(1)
    expect(screen.queryByRole('textbox')).toBeNull()
    await click('连接远程工作台')
    const dialog = within(await screen.findByRole('dialog'))
    const input = dialog.getByRole('textbox')
    expect((input as HTMLInputElement).value).toBe('')
    fireEvent.change(input, { target: { value: origin } })
    fireEvent.click(dialog.getByRole('button', { name: '连接远程工作台' }))
    expect((await dialog.findByRole('alert')).textContent).toContain('这是本机地址')
    expect(bridge.connectApi).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'https://example.test' } })
    fireEvent.click(dialog.getByRole('button', { name: '连接远程工作台' }))
    await dialog.findByText('地址无法连接')
    expect(bridge.connectApi).toHaveBeenCalledExactlyOnceWith('https://example.test')
    fireEvent.click(dialog.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(setup.install).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(setup.complete).not.toHaveBeenCalled()
  })
  it('显示安装进度，出错只重新检查，安装需再次点击', async () => {
    const { setup, progress } = mount({ state: 'needsSetup' })
    let finish!: (result: SetupInspection) => void
    setup.install.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await click('立即安装')
    act(() => {
      progress({ type: 'stage', id: 'plugin', status: 'running' })
      progress({ type: 'log', line: '正在准备工作台组件' })
    })
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('2')
    expect(screen.getByRole('status').textContent).toMatch('正在准备工作台组件')
    await act(async () => finish({ state: 'blocked', error: '请检查网络连接。' }))
    await screen.findByText('请检查网络连接。')
    expect(setup.install).toHaveBeenCalledOnce()
    await click('重新检查')
    await waitFor(() => expect(setup.install).toHaveBeenCalledTimes(2))
    expect(setup.complete).not.toHaveBeenCalled()
  })
  it('已安装但未运行只提供启动操作，工作台密码在原窗口登录', async () => {
    const { setup, bridge, submitLogin, update, request } = mount({ state: 'stopped', origin })
    update({ origin, phase: 'auth_required', login: { name: 'local', displayName: '本地账号', supportsPassword: true } })
    await button('立即安装')
    expect(bridge.startLocalConnection).not.toHaveBeenCalled()
    await click('立即安装')
    fireEvent.change(await screen.findByLabelText('用户名'), { target: { value: 'local' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'pw' } })
    await click('登录并连接')
    expect(submitLogin).toHaveBeenCalledExactlyOnceWith('local', 'pw')
    expect(bridge.startLocalConnection).toHaveBeenCalledOnce()
    expect(setup.install).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(setup.complete).not.toHaveBeenCalled()
  })
})

describe('为默认助手选择 AI 服务', () => {
  it('三项常用服务在最前，其余全可见，支持按名称搜索，未选择不发起授权', async () => {
    const { network, setup, open } = mount()
    await click('立即安装')
    const list = within(await screen.findByRole('list', { name: 'AI 服务' }))
    expect(list.getAllByRole('button').slice(0, 3).map(row => row.querySelector('strong')?.textContent))
      .toEqual(['ChatGPT / Codex', 'MiniMax', 'Gemini'])
    expect(list.getByText('Nous Portal')).toBeTruthy()
    expect(list.getByText('Cloud Test')).toBeTruthy()
    expect(list.getByText('本地或自定义服务')).toBeTruthy()
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: 'MINIMAX' } })
    expect(screen.getByRole('list', { name: 'AI 服务' }).children).toHaveLength(1)
    fireEvent.change(input, { target: { value: '' } })
    await click(/Cloud Test/)
    expect((await screen.findByRole('alert')).textContent).toContain('这台电脑暂时无法连接这项服务')
    await click('重新选择 AI 服务')
    await button(/本地或自定义服务/)
    expect(network.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
    expect(open).not.toHaveBeenCalled()
    expect(setup.complete).not.toHaveBeenCalled()
  })
  it('明确选择模型，密钥不留在界面，写标记失败时不重写密钥和模型', async () => {
    const { setup, enter, request, network } = mount()
    setup.complete.mockResolvedValueOnce({ ok: false })
    await click('立即安装')
    await click(/Gemini/)
    const password = await screen.findByLabelText('API 密钥')
    fireEvent.change(password, { target: { value: 'isolated-test-value' } })
    await click('验证并连接')
    const select = await screen.findByRole('combobox')
    expect((password as HTMLInputElement).value).toBe('')
    expect((select as HTMLSelectElement).value).toBe('classic')
    fireEvent.change(select, { target: { value: 'fast' } })
    expect(setup.complete).not.toHaveBeenCalled()
    await click('设为默认并继续')
    await button('发送')
    expect(setup.complete).not.toHaveBeenCalled()
    await click('发送')
    await screen.findByRole('button', { name: '重新保存' })
    expect(enter).not.toHaveBeenCalled()
    await click('重新保存')
    await screen.findByText('设置完成')
    await waitFor(() => expect(enter).toHaveBeenCalledOnce(), { timeout: 5000 })
    expect(network.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1)
    expect(request.mock.calls.filter(([method]) => method === 'profiles.configure')).toHaveLength(1)
    expect(request.mock.calls.filter(([method]) => method === 'prompt.submit')).toHaveLength(1)
    expect(setup.complete).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(localStorage) + document.body.innerHTML).not.toContain('isolated-test-value')
    expect(enter).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(pinned))
  })
  it('撤销只取消当次授权，迟到回执不覆盖选择页', async () => {
    const { network, setup, open, release } = mount()
    await click('立即安装')
    await click(/ChatGPT/)
    expect(open).not.toHaveBeenCalled()
    await click(/登录 ChatGPT/)
    await screen.findByText('DEMO-0000')
    expect(open).toHaveBeenCalledOnce()
    await click('取消授权并返回')
    await button(/MiniMax/)
    expect(network.mock.calls.some(([path, init]) => path.includes('/sessions/sample') && init.method === 'DELETE')).toBe(true)
    await act(async () => release(Response.json({ session_id: 'sample', status: 'approved' })))
    expect(screen.queryByText('DEMO-0000')).toBeNull()
    expect(setup.complete).not.toHaveBeenCalled()
  })
  it('掉线时清除待授权界面，忽略随后返回的结果', async () => {
    const { update, setup, release } = mount()
    await click('立即安装')
    await click(/ChatGPT/)
    await click(/登录 ChatGPT/)
    await screen.findByText('DEMO-0000')
    update({ phase: 'error', origin })
    await button('重新连接')
    await act(async () => release(Response.json({ session_id: 'sample', status: 'approved' })))
    expect(screen.queryByText('DEMO-0000')).toBeNull()
    expect(setup.complete).not.toHaveBeenCalled()
  })
  it('已有可用配置时直接选中当前服务，未确认前不重选也不发测试消息', async () => {
    const { enter, setup, network, request } = mount({ state: 'running', origin }, true)
    await click('立即安装')
    await screen.findByRole('heading', { name: '已有 AI 服务' })
    expect(screen.getByText('当前默认')).toBeTruthy()
    await click('下一步')
    await button('发送')
    expect(setup.complete).not.toHaveBeenCalled()
    expect(enter).not.toHaveBeenCalled()
    expect(network).not.toHaveBeenCalled()
    expect(request.mock.calls.every(([method]) => ['profiles.list', 'setup.runtime_check', 'model.options'].includes(method))).toBe(true)
  })
})

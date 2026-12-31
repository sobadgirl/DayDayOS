// @vitest-environment jsdom
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { GroupMessage, SessionResumeState } from '../src/domain/types'

// Fake transport is test-only. App, route hook and conversation hook are real.
const backend = vi.hoisted(() => {
  const eventHandlers = new Set<(event: unknown) => void>()
  const stateHandlers = new Set<(state: string) => void>()
  const api = {
    listBots: vi.fn(), listSessions: vi.fn(), listSessionPage: vi.fn(), listProjects: vi.fn(), listGroups: vi.fn(),
    getSessionSummary: vi.fn(), getProjectForCwd: vi.fn(), getWorkspacePath: vi.fn(), listBoards: vi.fn(), loadProjectMembers: vi.fn(),
    resumeSession: vi.fn(), createSession: vi.fn(), history: vi.fn(), submit: vi.fn(),
    getProjectBoard: vi.fn(), listFiles: vi.fn(), readFileContent: vi.fn(), writeFile: vi.fn(), getBoard: vi.fn(),
    interrupt: vi.fn(), getSessionStatus: vi.fn(), groupLog: vi.fn(), sendGroupMessage: vi.fn(),
  }
  const gateway = {
    state: 'open',
    connect: vi.fn(async () => { for (const callback of stateHandlers) callback('open') }),
    onEvent: vi.fn((callback: (event: unknown) => void) => { eventHandlers.add(callback); return () => eventHandlers.delete(callback) }),
    onState: vi.fn((callback: (state: string) => void) => { stateHandlers.add(callback); return () => stateHandlers.delete(callback) }),
    close: vi.fn(), request: vi.fn(),
  }
  return { api, gateway, config: {} as { wsUrl?: string }, currentUser: vi.fn(), pluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })), eventHandlers, stateHandlers }
})
vi.mock('../src/services/gateway/client', () => ({
  gatewayConfigFromEnv: () => backend.config,
  HermesLiteGateway: class { constructor() { return backend.gateway } },
}))
vi.mock('../src/services/gateway/domain-api', () => ({
  HermesDomainApi: class { constructor() { return backend.api } },
}))
vi.mock('../src/services/auth', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/services/auth')>()),
  currentHermesUser: backend.currentUser,
  listAuthProviders: vi.fn(async () => [{ name: 'local', displayName: '本地账号', supportsPassword: true }]),
  logoutHermes: vi.fn(async () => undefined), passwordLogin: vi.fn(async () => undefined),
}))
vi.mock('../src/services/plugin-health', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/services/plugin-health')>()),
  checkPluginHealth: backend.pluginHealth,
}))
import { App } from '../src/app/App'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const bots = [
  { id: 'default', name: '开发 BOT', group: '产品部', subtitle: '开发', description: '实现产品功能', emoji: 'D', accent: '#345678', online: true, lastSeen: '' },
  { id: 'designer', name: '设计 BOT', group: '产品部', subtitle: '设计', description: '设计产品界面', emoji: 'A', accent: '#987654', online: true, lastSeen: '' },
]
const sessionRows = {
  default: [{ id: 'shared', profile: 'default', title: '实现登录页面', preview: '开发进展', lastActive: 100 }],
  designer: [{ id: 'shared', profile: 'designer', title: '设计登录页面', preview: '设计进展', lastActive: 200 }],
}
const groups = [
  { roomId: 'planning', ownerProfile: 'default', name: '产品规划群', members: [{ profile: 'default' }, { profile: 'designer' }] },
  { roomId: 'planning', ownerProfile: 'designer', name: '设计评审群', members: [{ profile: 'designer' }] },
]
const resume = (profile: string, id: string): SessionResumeState => ({
  sessionId: `runtime-${profile}-${id}`, storedSessionId: id, running: false,
  messages: [{ id: `history-${profile}`, role: 'assistant', text: `${profile} 的历史消息`, createdAt: '2026-01-01T00:00:00Z' }],
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(complete => { resolve = complete })
  return { promise, resolve }
}
async function ready() { await screen.findByRole('button', { name: '工作台已连接' }) }
function list() { return screen.getByRole('complementary', { name: '会话列表与筛选' }) }

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '#/bots')
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  backend.currentUser.mockResolvedValue(true)
  backend.pluginHealth.mockResolvedValue({ ok: true, plugin: 'daydayos', version: '1.0.0' })
  backend.api.listBots.mockResolvedValue(bots)
  backend.api.listSessions.mockImplementation(async (profile: keyof typeof sessionRows) => sessionRows[profile] ?? [])
  backend.api.listSessionPage.mockImplementation(async (profile: keyof typeof sessionRows) => { const sessions = await backend.api.listSessions(profile); return { sessions, total: sessions.length } })
  backend.api.getProjectForCwd.mockResolvedValue(null)
  backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => {
    const rows = await backend.api.listSessions(profile)
    const indexed = rows.find((row: { id: string; profile?: string }) => row.id === id && (!row.profile || row.profile === profile))
    if (indexed) return { ...indexed, profile }
    // Project-only rows and newly created rows are genuine fixtures even when
    // they are absent from the first index page. Do not invent unknown rows.
    for (let i = backend.api.getProjectBoard.mock.calls.length - 1; i >= 0; i--) {
      if (backend.api.getProjectBoard.mock.calls[i][0] !== profile) continue
      const board = await backend.api.getProjectBoard.mock.results[i]?.value
      const projectRow = [...(board?.lanes?.flatMap((lane: { sessions: unknown[] }) => lane.sessions) ?? []), ...(board?.previewSessions ?? [])].find((row: { id: string; profile?: string }) => row.id === id && (!row.profile || row.profile === profile))
      if (projectRow) return { ...projectRow, profile }
    }
    for (let i = backend.api.createSession.mock.calls.length - 1; i >= 0; i--) {
      const [owner, options] = backend.api.createSession.mock.calls[i]
      if (owner !== profile || backend.api.createSession.mock.results[i]?.type !== 'return') continue
      const created = await backend.api.createSession.mock.results[i].value
      if (created?.storedSessionId === id) return { id, profile, title: options?.title ?? '未命名会话', preview: '', cwd: options?.cwd, source: 'gui' }
    }
    throw new Error(`No native metadata fixture for ${profile}:${id}`)
  })
  backend.api.listProjects.mockResolvedValue([])
  backend.api.listGroups.mockImplementation(async (profile: string) => groups.filter(group => group.ownerProfile === profile))
  backend.api.getWorkspacePath.mockResolvedValue({ cwd: '/workspace' })
  backend.api.listBoards.mockResolvedValue([])
  backend.api.loadProjectMembers.mockResolvedValue({})
  backend.api.getProjectBoard.mockResolvedValue({ id: 'project', label: '原生项目', sessionCount: 1, previewSessions: [], lanes: [{ id: 'native', label: 'worktree', sessions: [{ id: 'outside', profile: 'default', title: '原生工作树会话', preview: '', cwd: '/outside/project' }] }] })
  backend.api.listFiles.mockResolvedValue([{ name: 'a.md', path: '/workspace/a.md', kind: 'file', meta: '1 KB' }, { name: 'sub', path: '/workspace/sub', kind: 'folder', meta: '文件夹' }])
  backend.api.readFileContent.mockImplementation(async (path: string) => ({ path, text: '磁盘原文', binary: false, truncated: false }))
  backend.api.writeFile.mockResolvedValue({ path: '/workspace/a.md' })
  backend.api.getBoard.mockResolvedValue({ columns: [] })
  backend.api.resumeSession.mockImplementation(async (profile: string, id: string) => resume(profile, id))
  backend.api.createSession.mockResolvedValue({ sessionId: 'runtime-created', storedSessionId: 'created' })
  backend.api.history.mockResolvedValue([])
  backend.api.submit.mockResolvedValue(undefined)
  backend.api.interrupt.mockResolvedValue({ interrupted: true })
  backend.api.getSessionStatus.mockResolvedValue({ running: false })
  backend.api.groupLog.mockImplementation(async (profile: string) => [{ id: `group-${profile}`, role: 'assistant', text: `${profile} 群聊消息` }])
  backend.api.sendGroupMessage.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  clearConversationDrafts()
  delete backend.config.wsUrl
  vi.useRealTimers()
  window.localStorage.removeItem('daydayos.hermesOrigin')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})


import { EditorView } from '@codemirror/view'
import { HermesAuthError, listAuthProviders, passwordLogin } from '../src/services/auth'
import { PluginMissingError } from '../src/services/plugin-health'

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

describe('App authentication lifecycle and unsaved work', () => {
  it('retains a dirty file through auth expiry until the blocked save is resolved', async () => {
    backend.api.writeFile.mockRejectedValueOnce(Object.assign(new Error('认证已失效'), { status: 401 })).mockResolvedValue({ path: '/workspace/a.md' })
    window.history.replaceState(null, '', '#/files?profile=default&file=%2Fworkspace%2Fa.md')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }, { timeout: 3000 }))
    const editorDom = await screen.findByRole('textbox', { name: '编辑文件 /workspace/a.md' }, { timeout: 3000 })
    const view = EditorView.findFromDOM(editorDom)!
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '未保存但必须保留的草稿' } }) })
    await waitFor(() => expect(screen.getByRole('button', { name: '立即重试' })).toBeTruthy(), { timeout: 3000 })
    act(() => { for (const callback of backend.stateHandlers) callback('error') })
    backend.gateway.connect.mockRejectedValueOnce(new HermesAuthError('登录状态已失效', 401))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true })) })
    expect(screen.queryByRole('heading', { name: '登录工作台' })).toBeNull()
    expect(view.state.doc.toString()).toBe('未保存但必须保留的草稿')
    expect(backend.api.writeFile).toHaveBeenCalledTimes(1)
    // Once the failed draft is saved on retry, dirty clears and auth expiry enters auth_required on the shell.
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    await screen.findByText(/已自动保存/)
    backend.gateway.connect.mockRejectedValueOnce(new HermesAuthError('登录状态已失效', 401))
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await screen.findByRole('button', { name: '登录' })
  })

  it('cancels a first send whose workspace lookup resolves after logout and a new login', async () => {
    const cwd = deferred<{ cwd: string }>()
    backend.api.getWorkspacePath.mockImplementation((profile: string) => profile === 'designer' ? cwd.promise : Promise.resolve({ cwd: '/default/workspace' }))
    window.history.replaceState(null, '', '#/sessions/designer/new?profile=designer')
    render(<App />)
    const input = await screen.findByRole('textbox', { name: '发送消息给 设计 BOT' })
    fireEvent.change(input, { target: { value: '旧登录发起的消息' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.getWorkspacePath).toHaveBeenCalledWith('designer'))
    fireEvent.click(screen.getByRole('button', { name: '工作台已连接' }))
    fireEvent.click(await screen.findByRole('button', { name: '退出登录' }))
    const authBtn = await screen.findByRole('button', { name: '登录' })
    expect(backend.api.createSession).not.toHaveBeenCalled()
    fireEvent.click(authBtn)
    await screen.findByRole('heading', { name: '登录工作台' })
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'alice' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: '登录并连接' }))
    await ready()
    window.history.replaceState(null, '', '#/sessions/designer/new?profile=designer')
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await screen.findByRole('textbox', { name: '发送消息给 设计 BOT' })
    await screen.findByRole('textbox', { name: '发送消息给 设计 BOT' })
    await act(async () => cwd.resolve({ cwd: '/designer/workspace' }))
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
    // The cancelled old lifecycle must also release the creation lock, so the
    // newly authenticated user's deliberate send works normally.
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' }), { target: { value: '新登录确认发送的消息' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledExactlyOnceWith('designer', 'runtime-created', '新登录确认发送的消息'))
    expect(backend.api.createSession).toHaveBeenCalledExactlyOnceWith('designer', { cwd: '/designer/workspace' })
  })

  it('keeps the home route and a single sign-in action without offering a task before connecting', async () => {
    backend.currentUser.mockResolvedValueOnce(false)
    window.history.replaceState(null, '', '#/home')
    render(<App />)
    await screen.findByRole('button', { name: '请登录工作台' })
    expect(window.location.hash).toBe('#/home')
    expect(within(screen.getByRole('main')).getAllByRole('button')).toEqual([screen.getByRole('button', { name: '登录' })])
    expect(screen.queryByRole('textbox', { name: '新的工作任务' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '登录工作台' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    await screen.findByRole('heading', { name: '登录工作台' })
    expect(screen.getByRole('button', { name: '关闭' })).toBeTruthy()
  })

  it('reports plugin missing without redirecting to authentication', async () => {
    backend.pluginHealth.mockRejectedValueOnce(new PluginMissingError())
    window.history.replaceState(null, '', '#/home')
    render(<App />)
    await screen.findByRole('button', { name: '工作台暂不可用' })
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
  })
})

// 让 App 使用真实的健康检查、会话检查及登录决策。仅替换 HTTP、主进程和 Gateway 传输。
async function desktopSession() {
  const auth = await vi.importActual<typeof import('../src/services/auth')>('../src/services/auth')
  backend.currentUser.mockImplementation(auth.currentHermesUser)
  const state = { origin: 'http://127.0.0.1:9120', signedIn: false, required: false }
  const me = vi.fn(() => state.signedIn
    ? Response.json({ provider: 'loopback', user_id: 'local', display_name: 'Local' })
    : new Response(null, { status: 401 }))
  const health = vi.fn(async () => Response.json({ ok: true, auth_required: state.required }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/health') return health()
    if (url === '/api/auth/me') return me()
    return new Response(null, { status: 404 })
  }))
  const authenticateLocal = vi.fn(async () => {
    state.signedIn = true
    return { native: true, ok: true }
  })
  let switchBackend!: () => void
  vi.stubGlobal('hermesLiteDesktop', {
    authenticateLocal,
    getApiOrigin: async () => state.origin,
    onOpenBackendSwitch: (show: () => void) => { switchBackend = show },
    connectApi: async (url: string) => {
      state.origin = url
      state.signedIn = false
      state.required = true
      return { ok: true, url }
    },
  })
  window.history.replaceState(null, '', '#/home')
  return { state, me, health, authenticateLocal, switchBackend: () => switchBackend() }
}

describe('Desktop 首次设置与工作台交接', () => {
  afterEach(() => { backend.gateway.request.mockReset() })
  it('点击前不访问工作台，连接本机并核对默认助手后才保存标志，进入桌面不重复登录', async () => {
    const { state, health, authenticateLocal } = await desktopSession()
    const complete = vi.fn(async () => ({ ok: true }))
    const install = vi.fn(async () => ({ state: 'stopped', origin: state.origin }))
    const start = vi.fn(async () => ({ ok: true }))
    Object.assign(window.hermesLiteDesktop!, { setup: {
      required: async () => true,
      stop: async () => ({ ok: true }),
      inspect: async () => ({ state: 'needsSetup' }), onProgress: () => () => {}, install, complete,
    }, startLocalConnection: start })
    backend.gateway.request.mockImplementation(async method => {
      const choice = { model: 'fast', provider: 'gemini' }
      if (method === 'profiles.list') return { profiles: [{ name: 'default', ...choice }] }
      if (method === 'setup.runtime_check') return { ok: true, ...choice }
      if (method === 'model.options') return { providers: [{ slug: 'gemini', authenticated: true, models: ['fast'] }] }
      if (method === 'runtime.describe') return { capabilities: ['durable-admission-v1'], session_create: { sources: ['oneshot'] }, authority_epoch: 1, profile_id: 'default' }
      if (method === 'session.create') return { session_id: 'greeting-session', subscription_id: 'greeting-sub', authority_epoch: 1, running: false, messages: [] }
      if (method === 'prompt.submit') return { admission_id: 'adm-1', ref: { session_id: 'greeting-session', profile_id: 'default' } }
      if (method === 'prompt.receipt') return {
        admission_id: 'adm-1',
        status: 'terminal',
        outcome: 'completed',
        ref: { session_id: 'greeting-session', profile_id: 'default' },
        result: { completed: true, api_calls: 1, final_response: '你好，我是你的默认助手。', ...choice },
      }
      if (method === 'session.detach') return { ok: true }
    })
    render(<StrictMode><App /></StrictMode>)
    const button = await screen.findByRole('button', { name: '立即安装' })
    for (const fn of [install, start, health, authenticateLocal, backend.pluginHealth, backend.gateway.connect, complete]) {
      expect(fn).not.toHaveBeenCalled()
    }
    fireEvent.click(button)
    const next = await screen.findByRole('button', { name: '下一步' })
    expect(install).toHaveBeenCalledOnce()
    expect(start).toHaveBeenCalledOnce()
    expect(complete).not.toHaveBeenCalled()
    fireEvent.click(next)
    const send = await screen.findByRole('button', { name: '发送' })
    expect(backend.gateway.request).toHaveBeenCalledWith('setup.runtime_check', { profile: 'default', provider: 'gemini' })
    expect(complete).not.toHaveBeenCalled()
    const pluginChecks = backend.pluginHealth.mock.calls.length
    expect(pluginChecks).toBeGreaterThan(0)
    fireEvent.click(send)
    await screen.findByText('设置完成')
    expect(complete).toHaveBeenCalledExactlyOnceWith(state.origin)
    await waitFor(() => expect(screen.getByRole('button', { name: '工作台已连接' })).toBeTruthy(), { timeout: 5000 })
    expect(authenticateLocal).toHaveBeenCalledOnce()
    expect(backend.pluginHealth).toHaveBeenCalledTimes(pluginChecks)
    expect(backend.gateway.connect).toHaveBeenCalledOnce()
  })
  it('已完成引导只走工作台启动检查，不再次枚举 AI 或安装', async () => {
    await desktopSession()
    const setup = { required: async () => false, stop: async () => ({ ok: true }), inspect: async () => ({ state: 'skip' }), complete: vi.fn(), install: vi.fn() }
    Object.assign(window.hermesLiteDesktop!, { setup })
    render(<App />)
    await ready()
    expect(setup.install).not.toHaveBeenCalled()
    expect(setup.complete).not.toHaveBeenCalled()
    expect(backend.gateway.request.mock.calls.map(([method]) => method)).not.toContain('setup.runtime_check')
  })
  it('插件未就绪时停在连接步骤，不能保存完成标志或发起模型设置', async () => {
    const { state } = await desktopSession()
    const setup = { required: async () => true, stop: async () => ({ ok: true }), onProgress: () => () => {}, inspect: async () => ({ state: 'running', origin: state.origin }), complete: vi.fn() }
    Object.assign(window.hermesLiteDesktop!, { setup })
    backend.pluginHealth.mockRejectedValue(new PluginMissingError())
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '立即安装' }))
    expect((await screen.findByRole('alert')).textContent).toContain('重新打开 Hermes')
    expect(setup.complete).not.toHaveBeenCalled()
    expect(backend.gateway.request).not.toHaveBeenCalled()
  })
})

describe('Desktop 免登录与重连', () => {
  it('启动时只交换一次，拿到真实本机身份后才检查插件和 Gateway', async () => {
    const { me, authenticateLocal } = await desktopSession()
    render(<StrictMode><App /></StrictMode>)
    await ready()
    expect(authenticateLocal).toHaveBeenCalledOnce()
    expect(me).toHaveBeenCalledTimes(2)
    expect(backend.pluginHealth.mock.invocationCallOrder[0]).toBeGreaterThan(me.mock.invocationCallOrder[1])
    expect(backend.gateway.connect).toHaveBeenCalledOnce()
    expect(backend.api.listBots).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '工作台已连接' }))
    fireEvent.click(await screen.findByText('连接设置'))
    expect(await screen.findByText('本机免登录')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '退出登录' })).toBeNull()
  })

  it('本机交换失败只展示安全的连接错误，手动重连可以恢复', async () => {
    const { authenticateLocal } = await desktopSession()
    authenticateLocal.mockRejectedValueOnce(new Error('private-ipc-detail'))
    render(<App />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('暂时连不上这台电脑上的工作台')
    expect(document.body.textContent).not.toMatch(/private-ipc-detail|密码|认证 Hermes 后端/)
    expect(backend.pluginHealth).not.toHaveBeenCalled()
    expect(backend.gateway.connect).not.toHaveBeenCalled()
    fireEvent.click(within(alert).getByRole('button', { name: '重新连接' }))
    await ready()
    expect(authenticateLocal).toHaveBeenCalledTimes(2)
    expect(backend.gateway.connect).toHaveBeenCalledOnce()
  })

  it('已启用强制认证的本机服务保留原有登录入口', async () => {
    const { state, authenticateLocal } = await desktopSession()
    state.required = true
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '登录' }))
    await screen.findByRole('heading', { name: '登录工作台' })
    expect(authenticateLocal).not.toHaveBeenCalled()
    expect(backend.gateway.connect).not.toHaveBeenCalled()
  })

  it('显式 wsUrl 不请求 Webapp 会话或本机认证', async () => {
    const { me, authenticateLocal } = await desktopSession()
    backend.config.wsUrl = 'ws://localhost:9120/api/ws'
    render(<App />)
    await ready()
    expect(me).not.toHaveBeenCalled()
    expect(authenticateLocal).not.toHaveBeenCalled()
  })

  it('切换后台不等待旧的 IPC，迟到成功不能读取或登录新目标', async () => {
    const { switchBackend, me, authenticateLocal } = await desktopSession()
    const old = deferred<{ native: boolean; ok: boolean }>()
    authenticateLocal.mockReturnValueOnce(old.promise)
    render(<App />)
    await waitFor(() => expect(authenticateLocal).toHaveBeenCalledOnce())
    act(switchBackend)
    fireEvent.change(await screen.findByLabelText('工作台地址'), { target: { value: 'https://remote.example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '连接并切换' }))
    await screen.findByRole('button', { name: '请登录工作台' })
    await act(async () => old.resolve({ native: true, ok: true }))
    expect(me).toHaveBeenCalledTimes(2)
    expect(backend.pluginHealth).not.toHaveBeenCalled()
    expect(backend.gateway.connect).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '登录' })).toBeTruthy()
  })

  it('自动重连等待慢速健康检查完成，重取票据仍为 401 时停止并提供手动重连', async () => {
    const { state, health, authenticateLocal } = await desktopSession()
    state.signedIn = true
    render(<App />)
    await ready()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const wait = deferred<Response>()
    health.mockReturnValueOnce(wait.promise)
    state.signedIn = false
    const expired = new HermesAuthError('不应回显的密码提示', 401)
    backend.gateway.connect.mockRejectedValueOnce(expired).mockRejectedValueOnce(expired)
    act(() => { for (const callback of backend.stateHandlers) callback('closed') })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(health).toHaveBeenCalledTimes(2)
    expect(backend.gateway.connect).toHaveBeenCalledOnce()
    await act(async () => wait.resolve(Response.json({ ok: true, auth_required: false })))
    expect(authenticateLocal).toHaveBeenCalledOnce()
    expect(backend.gateway.connect).toHaveBeenCalledTimes(3)
    expect(screen.getByText(/暂时连不上这台电脑上的工作台/).closest('[role="alert"]')).toBeTruthy()
    expect(document.body.textContent).not.toContain('不应回显的密码提示')
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(backend.gateway.connect).toHaveBeenCalledTimes(3)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重新连接' })) })
    expect(screen.getByRole('button', { name: '工作台已连接' })).toBeTruthy()
  })

  it('连接票据过期时只重取一次，保留编辑器中的草稿且不自动重放失败的保存', async () => {
    const { state, authenticateLocal } = await desktopSession()
    state.signedIn = true
    backend.api.writeFile.mockRejectedValueOnce(Object.assign(new Error('认证已失效'), { status: 401 }))
    window.history.replaceState(null, '', '#/files?profile=default&file=%2Fworkspace%2Fa.md')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }, { timeout: 3000 }))
    const editor = await screen.findByRole('textbox', { name: '编辑文件 /workspace/a.md' }, { timeout: 3000 })
    const view = EditorView.findFromDOM(editor)!
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '只保留不重放' } }))
    await screen.findByRole('button', { name: '立即重试' }, { timeout: 3000 })
    state.signedIn = false
    backend.gateway.connect.mockRejectedValueOnce(new HermesAuthError('票据过期', 401))
    act(() => { for (const callback of backend.stateHandlers) callback('closed') })
    fireEvent.click(screen.getByRole('button', { name: '重新连接' }))
    await ready()
    expect(authenticateLocal).toHaveBeenCalledOnce()
    expect(backend.gateway.connect).toHaveBeenCalledTimes(3)
    expect(backend.api.writeFile).toHaveBeenCalledOnce()
    expect(editor.isConnected).toBe(true)
    expect(view.state.doc.toString()).toBe('只保留不重放')
    expect(screen.getByRole('button', { name: '立即重试' })).toBeTruthy()
  })
})

describe('从打开 DayDayOS 到连接工作台', () => {
  it('连接已打开但尚未取得 BOT 时不提前报成功', async () => {
    const directory = deferred<typeof bots>()
    backend.api.listBots.mockReturnValueOnce(directory.promise)
    render(<App />)
    await waitFor(() => expect(backend.api.listBots).toHaveBeenCalledOnce())
    expect(screen.queryByRole('button', { name: '工作台已连接' })).toBeNull()
    await act(async () => directory.resolve(bots))
    await ready()
  })

  it('检查本机服务时已恢复，自动继续连接，不需要再点一次', async () => {
    const { health } = await desktopSession()
    health.mockResolvedValueOnce(new Response(null, { status: 502 }))
    const start = vi.fn()
    Object.assign(window.hermesLiteDesktop!, { localConnection: async () => 'running', startLocalConnection: start })
    render(<App />)
    await ready()
    expect(health).toHaveBeenCalledTimes(2)
    expect(start).not.toHaveBeenCalled()
  })

  it('无法确认已停机时不启动，用户重新连接仍不可用时给出可转交的求助信息', async () => {
    const { health } = await desktopSession()
    health.mockImplementation(async () => new Response(null, { status: 502 }))
    const start = vi.fn()
    Object.assign(window.hermesLiteDesktop!, { localConnection: async () => 'unavailable', startLocalConnection: start })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '重新连接' }))
    await screen.findByRole('button', { name: '复制求助信息' })
    expect(start).not.toHaveBeenCalled()
    expect(listAuthProviders).not.toHaveBeenCalled()
    expect(within(screen.getByRole('main')).getAllByRole('button')).toHaveLength(1)
  })

  it('明确启动一次仍连不上时提供求助，避免反复启动', async () => {
    const { health } = await desktopSession()
    health.mockImplementation(async () => new Response(null, { status: 502 }))
    const start = vi.fn(async () => ({ ok: false }))
    Object.assign(window.hermesLiteDesktop!, { localConnection: async () => 'stopped', startLocalConnection: start })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '启动并连接' }))
    await screen.findByRole('button', { name: '复制求助信息' })
    expect(start).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: '启动并连接' })).toBeNull()
    expect(listAuthProviders).not.toHaveBeenCalled()
  })

  it('密码已被接受但会话没有保存，说明原因并停止索要密码', async () => {
    backend.currentUser.mockResolvedValue(false)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '登录' }))
    await screen.findByRole('dialog')
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'fixture' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test' } })
    fireEvent.click(screen.getByRole('button', { name: '登录并连接' }))
    await screen.findByRole('button', { name: '复制求助信息' })
    expect(screen.getByRole('alert').textContent).toContain('没有保存登录状态')
    expect(passwordLogin).toHaveBeenCalledOnce()
    expect(listAuthProviders).toHaveBeenCalledOnce()
  })

  it('登录回执丢失时先复核身份，不会再发一次密码', async () => {
    backend.currentUser.mockResolvedValueOnce(false)
    vi.mocked(passwordLogin).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '登录' }))
    await screen.findByRole('dialog')
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'fixture' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test' } })
    fireEvent.click(screen.getByRole('button', { name: '登录并连接' }))
    await ready()
    expect(passwordLogin).toHaveBeenCalledOnce()
    expect(backend.currentUser).toHaveBeenCalledTimes(2)
  })

  it('本机私有网页只给桌面入口，不显示密码或跳到 Hermes 登录页', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, auth_required: false })))
    backend.currentUser.mockResolvedValue(false)
    render(<App />)
    const link = await screen.findByRole('link', { name: '打开 DayDayOS 桌面版' })
    expect(link.getAttribute('href')).toBe('daydayos://open')
    expect(listAuthProviders).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('密码')).toBeNull()
    expect(document.querySelector('a[href="/login"]')).toBeNull()
    expect(within(link.closest('[role="alert"]')!).queryAllByRole('button')).toHaveLength(0)
  })

  it('读取登录方式失败只允许重新连接，复检拿到密码方式才显示表单', async () => {
    backend.currentUser.mockResolvedValue(false)
    vi.mocked(listAuthProviders).mockRejectedValueOnce(new Error('internal error'))
    render(<App />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('暂时无法读取登录方式')
    expect(alert.textContent).not.toContain('internal error')
    expect(within(alert).queryByRole('link')).toBeNull()
    fireEvent.click(within(alert).getByRole('button', { name: '重新连接' }))
    fireEvent.click(await screen.findByRole('button', { name: '登录' }))
    expect(await screen.findByLabelText('密码')).toBeTruthy()
    expect(listAuthProviders).toHaveBeenCalledTimes(2)
  })

  it('确认没有登录方式或服务拒绝访问时不建议用户输入密码', async () => {
    backend.currentUser.mockResolvedValueOnce(false).mockRejectedValueOnce(new HermesAuthError('access denied', 403))
    vi.mocked(listAuthProviders).mockResolvedValueOnce([])
    const first = render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain('还没有可用的登录方式')
    expect(screen.getByRole('button', { name: '复制求助信息' })).toBeTruthy()
    first.unmount()
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain('没有访问工作台的权限')
    expect(listAuthProviders).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
  })

  it('密码登录后复核到组件缺失，不要求重复登录', async () => {
    backend.currentUser.mockResolvedValueOnce(false)
    backend.pluginHealth.mockRejectedValueOnce(new PluginMissingError())
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '登录' }))
    await screen.findByRole('dialog')
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'fixture' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test' } })
    fireEvent.click(screen.getByRole('button', { name: '登录并连接' }))
    await screen.findByRole('button', { name: '复制求助信息' })
    expect(passwordLogin).toHaveBeenCalledOnce()
    expect(backend.currentUser).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(backend.gateway.connect).not.toHaveBeenCalled()
  })

  it('本机服务确认停机，点击一次后自动完成身份、插件、连接和 BOT 检查', async () => {
    const { health, authenticateLocal } = await desktopSession()
    health.mockResolvedValueOnce(new Response(null, { status: 502 }))
    const launch = deferred<{ ok: boolean }>()
    const start = vi.fn(() => launch.promise)
    Object.assign(window.hermesLiteDesktop!, { localConnection: async () => 'stopped', startLocalConnection: start })
    render(<App />)
    const button = await screen.findByRole('button', { name: '启动并连接' })
    expect(start).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(screen.getByText(/正在启动工作台/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '工作台已连接' })).toBeNull()
    await act(async () => launch.resolve({ ok: true }))
    await ready()
    expect(start).toHaveBeenCalledOnce()
    expect(authenticateLocal).toHaveBeenCalledOnce()
    expect(backend.api.listBots).toHaveBeenCalledOnce()
  })

  it('切换连接后上一次读取的密码方式不会覆盖新目标', async () => {
    const { state, switchBackend } = await desktopSession()
    state.required = true
    const providers = deferred<Awaited<ReturnType<typeof listAuthProviders>>>()
    vi.mocked(listAuthProviders).mockReturnValueOnce(providers.promise).mockResolvedValueOnce([])
    render(<App />)
    await waitFor(() => expect(listAuthProviders).toHaveBeenCalledOnce())
    act(switchBackend)
    fireEvent.change(await screen.findByLabelText('工作台地址'), { target: { value: 'https://remote.example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '连接并切换' }))
    await screen.findByRole('button', { name: '复制求助信息' })
    await act(async () => providers.resolve([{ name: 'basic', displayName: 'Basic', supportsPassword: true }]))
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
    expect(screen.getByRole('button', { name: '复制求助信息' })).toBeTruthy()
  })
})

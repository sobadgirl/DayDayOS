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
  return { api, gateway, currentUser: vi.fn(), pluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })), eventHandlers, stateHandlers }
})
vi.mock('../src/services/gateway/client', () => ({
  gatewayConfigFromEnv: () => ({}),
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
async function ready() { await screen.findByRole('button', { name: '已连接 Hermes' }) }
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
afterEach(() => { cleanup(); clearConversationDrafts(); vi.restoreAllMocks() })


import { EditorView } from '@codemirror/view'
import { HermesAuthError } from '../src/services/auth'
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
    expect(screen.queryByRole('heading', { name: '认证当前 Hermes 后端' })).toBeNull()
    expect(view.state.doc.toString()).toBe('未保存但必须保留的草稿')
    expect(backend.api.writeFile).toHaveBeenCalledTimes(1)
    // Once the failed draft is saved on retry, dirty clears and auth expiry enters auth_required on the shell.
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    await screen.findByText(/已自动保存/)
    backend.gateway.connect.mockRejectedValueOnce(new HermesAuthError('登录状态已失效', 401))
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await screen.findByRole('button', { name: '认证 Hermes 后端' })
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
    fireEvent.click(screen.getByRole('button', { name: '已连接 Hermes' }))
    fireEvent.click(await screen.findByRole('button', { name: '退出后端认证' }))
    const authBtn = await screen.findByRole('button', { name: '认证 Hermes 后端' })
    expect(backend.api.createSession).not.toHaveBeenCalled()
    fireEvent.click(authBtn)
    await screen.findByRole('heading', { name: '认证当前 Hermes 后端' })
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'alice' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: '登录 Hermes' }))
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

  it('lands directly on home when webapp auth is required instead of blocking with a plugin login screen', async () => {
    backend.currentUser.mockResolvedValueOnce(false)
    window.history.replaceState(null, '', '#/home')
    render(<App />)
    await screen.findByRole('heading', { name: /今天做点什么/ })
    await screen.findByRole('button', { name: 'Hermes 需要认证' })
    expect(screen.queryByRole('heading', { name: '认证当前 Hermes 后端' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '认证 Hermes 后端' }))
    await screen.findByRole('heading', { name: '认证当前 Hermes 后端' })
    expect(screen.getByRole('button', { name: '暂不认证，返回首页' })).toBeTruthy()
  })

  it('reports plugin missing without redirecting to authentication', async () => {
    backend.pluginHealth.mockRejectedValueOnce(new PluginMissingError())
    window.history.replaceState(null, '', '#/home')
    render(<App />)
    await screen.findByRole('heading', { name: /今天做点什么/ })
    await screen.findByRole('button', { name: '插件未就绪' })
    expect(screen.queryByRole('button', { name: '认证 Hermes 后端' })).toBeNull()
  })
})

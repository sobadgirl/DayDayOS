// @vitest-environment jsdom
import { StrictMode } from 'react'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { GroupMessage, SessionResumeState, SessionSummary } from '../src/domain/types'

// Fake transport is test-only. App, route hook and conversation hook are real.
const backend = vi.hoisted(() => {
  const eventHandlers = new Set<(event: unknown) => void>()
  const stateHandlers = new Set<(state: string) => void>()
  const api = {
    listBots: vi.fn(), listSessions: vi.fn(), listSessionPage: vi.fn(), listDirectorySessionsPage: vi.fn(), listProjects: vi.fn(), listGroups: vi.fn(),
    getSessionSummary: vi.fn(), getProjectForCwd: vi.fn(), getWorkspacePath: vi.fn(), listBoards: vi.fn(), loadProjectMembers: vi.fn(),
    resumeSession: vi.fn(), createSession: vi.fn(), history: vi.fn(), submit: vi.fn(),
    getRecentSessionProjects: vi.fn(), getProjectBoard: vi.fn(), listFiles: vi.fn(), readFileContent: vi.fn(), writeFile: vi.fn(), getBoard: vi.fn(),
    interrupt: vi.fn(), getSessionStatus: vi.fn(), groupLog: vi.fn(), sendGroupMessage: vi.fn(),
    assertDirectory: vi.fn(), createProject: vi.fn(),
  }
  const gateway = {
    state: 'open',
    connect: vi.fn(async () => { for (const callback of stateHandlers) callback('open') }),
    onEvent: vi.fn((callback: (event: unknown) => void) => { eventHandlers.add(callback); return () => eventHandlers.delete(callback) }),
    onState: vi.fn((callback: (state: string) => void) => { stateHandlers.add(callback); return () => stateHandlers.delete(callback) }),
    close: vi.fn(), request: vi.fn(),
  }
  return { api, gateway, currentUser: vi.fn(), eventHandlers, stateHandlers }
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
  checkPluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })),
}))

Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList }
Range.prototype.getBoundingClientRect ??= function () { return new DOMRect() }
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

const openCompactDetails = () => {
  fireEvent.keyDown(screen.getByRole('button', { name: '对话菜单' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: /^会话详情/ }))
}
import { App } from '../src/app/App'
import { clearConversationDrafts, prepareDraftInsertion } from '../src/app/hooks/useConversationDraft'
import { clearGroupCreationIntents } from '../src/features/groups'
import { HermesAuthError } from '../src/services/auth'
import { parseRoute, routeHref } from '../src/app/routing/routes'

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
  window.localStorage?.clear()
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://test.local')
    if (url.pathname === '/api/plugins/daydayos/app-config') {
      return new Response(JSON.stringify({ chatMode: 'session' }), { headers: { 'Content-Type': 'application/json' } })
    }
    return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
  }))
  backend.gateway.request.mockReset()
  clearGroupCreationIntents()
  window.history.replaceState(null, '', '#/bots')
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  backend.currentUser.mockResolvedValue(true)
  backend.api.listBots.mockResolvedValue(bots)
  backend.api.listSessions.mockImplementation(async (profile: keyof typeof sessionRows) => sessionRows[profile] ?? [])
  backend.api.listSessionPage.mockImplementation(async (profile: keyof typeof sessionRows) => { const sessions = await backend.api.listSessions(profile); return { sessions, total: sessions.length } })
  backend.api.listDirectorySessionsPage.mockResolvedValue({ sessions: [], total: 0 })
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
  backend.api.getRecentSessionProjects.mockResolvedValue(new Map())
  backend.api.listProjects.mockResolvedValue([])
  backend.api.listGroups.mockImplementation(async (profile: string) => groups.filter(group => group.ownerProfile === profile))
  backend.api.getWorkspacePath.mockResolvedValue({ cwd: '/workspace' })
  backend.api.listBoards.mockResolvedValue([])
  backend.api.loadProjectMembers.mockResolvedValue({})
  Object.assign(backend.api, { listPinnedProjects: vi.fn(async () => new Set(['default:project'])), setProjectPinned: vi.fn(async () => new Set<string>()) })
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
afterEach(() => { cleanup(); clearConversationDrafts(); clearGroupCreationIntents(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('native group creation entry and connection fencing', () => {
  it('creates a native group from the group plus, with owner separate from its members, without creating a single chat', async () => {
    const owner = { ...bots[0], id: 'coordinator', name: '协调 BOT' }
    backend.api.listBots.mockResolvedValue([...bots, owner])
    backend.gateway.request.mockImplementation(async (method: string, frame: Record<string, unknown>) => {
      if (method === 'groups.capabilities') return { methods: ['groups.create'], driver: true, seatable_profiles: ['default', 'designer'] }
      if (method === 'groups.create') return { room: { room_id: frame.room_id, name: frame.name, members: frame.members } }
      throw new Error(`Unexpected native group method: ${method}`)
    })
    window.history.replaceState(null, '', '#/groups')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '新建群聊', exact: true }))
    expect(window.location.hash).toBe('#/groups?create=1')
    expect(backend.api.createSession).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('textbox', { name: '群名称' }), { target: { value: '团队评审' } })
    fireEvent.click(screen.getByRole('combobox', { name: '群创建者' }))
    fireEvent.click(screen.getByRole('option', { name: /协调 BOT/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /开发 BOT/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /设计 BOT/ }))
    fireEvent.click(screen.getByRole('button', { name: '创建群聊', exact: true }))
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/groups\/coordinator\//))
    const creates = backend.gateway.request.mock.calls.filter(([method]) => method === 'groups.create')
    expect(creates).toHaveLength(1)
    const frame = creates[0][1]
    expect(frame.profile).toBe('coordinator')
    expect(frame.members.map((member: { profile: string }) => member.profile)).toEqual(['default', 'designer'])
    expect(window.location.hash).toBe(`#/groups/coordinator/${frame.room_id}`)
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
    expect(within(list()).getByRole('button', { name: /团队评审/ })).toBeTruthy()
  })

  it('retains a pending group intent on disconnect and requires explicit reopening of a late successful result', async () => {
    const creation = deferred<unknown>()
    let submitted: Record<string, unknown> | undefined
    backend.gateway.request.mockImplementation(async (method: string, frame: Record<string, unknown>) => {
      if (method === 'groups.capabilities') return { methods: ['groups.create'], driver: true, seatable_profiles: ['default', 'designer'] }
      if (method === 'groups.create') { submitted = frame; return creation.promise }
      throw new Error(`Unexpected native group method: ${method}`)
    })
    window.history.replaceState(null, '', '#/groups?create=1')
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '群名称' }), { target: { value: '连接围栏测试群' } })
    // Select default explicitly after session mode finishes loading so initial bot-mode default does not stick.
    fireEvent.click(screen.getByRole('combobox', { name: '群创建者' }))
    fireEvent.click(await screen.findByRole('option', { name: /开发 BOT/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /开发 BOT/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /设计 BOT/ }))
    fireEvent.click(screen.getByRole('button', { name: '创建群聊', exact: true }))
    await waitFor(() => expect(submitted).toBeDefined())
    act(() => { for (const callback of backend.stateHandlers) callback('error') })
    await act(async () => creation.resolve({ room: { room_id: submitted!.room_id, name: submitted!.name, members: submitted!.members } }))
    expect(window.location.hash).toBe('#/groups?create=1')
    expect(screen.getByRole('heading', { name: '新建群聊', exact: true })).toBeTruthy()
    act(() => { for (const callback of backend.stateHandlers) callback('open') })
    expect(window.location.hash).toBe('#/groups?create=1')
    fireEvent.click(await screen.findByRole('button', { name: '打开已创建的群聊' }))
    await waitFor(() => expect(window.location.hash).toBe(`#/groups/default/${submitted!.room_id}`))
    expect(backend.gateway.request.mock.calls.filter(([method]) => method === 'groups.create')).toHaveLength(1)
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('keeps an unknown group creation across a same-identity reconnect and retries the identical native frame', async () => {
    const frames: Array<Record<string, unknown>> = []
    backend.gateway.request.mockImplementation(async (method: string, frame: Record<string, unknown>) => {
      if (method === 'groups.capabilities') return { methods: ['groups.create'], driver: true, seatable_profiles: ['default', 'designer'] }
      if (method === 'groups.create') {
        frames.push(frame)
        if (frames.length === 1) throw new Error('connection lost after native admission')
        return { room: { room_id: frame.room_id, name: frame.name, members: frame.members } }
      }
      throw new Error(`Unexpected native group method: ${method}`)
    })
    window.history.replaceState(null, '', '#/groups?create=1')
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '群名称' }), { target: { value: '保留未知回执的群' } })
    // Select default explicitly after session mode finishes loading so initial bot-mode default does not stick.
    fireEvent.click(screen.getByRole('combobox', { name: '群创建者' }))
    fireEvent.click(await screen.findByRole('option', { name: /开发 BOT/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /开发 BOT/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /设计 BOT/ }))
    fireEvent.click(screen.getByRole('button', { name: '创建群聊', exact: true }))
    await screen.findByText(/尚未确认群聊是否创建成功/)
    act(() => { for (const callback of backend.stateHandlers) callback('error') })
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await waitFor(() => expect(backend.gateway.connect).toHaveBeenCalledTimes(2))
    const retry = await screen.findByRole('button', { name: '重试确认创建结果' })
    await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false))
    expect((screen.getByRole('textbox', { name: '群名称' }) as HTMLInputElement).value).toBe('保留未知回执的群')
    expect(frames).toHaveLength(1)
    expect(window.location.hash).toBe('#/groups?create=1')
    fireEvent.click(retry)
    await waitFor(() => expect(window.location.hash).toBe(`#/groups/default/${frames[0].room_id}`))
    expect(frames).toHaveLength(2)
    expect(frames[1]).toEqual(frames[0])
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })
})

/** 对话页头部的文件入口（右侧产物栏另有一个同名按钮）。 */
const headerFiles = () => document.querySelector<HTMLButtonElement>('button.chat-file-action')
const projectTab = (name: string) => within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name, exact: true })

function nativeContextFixtures() {
  const cwd = (profile: string) => `/native/${profile}/session-work`
  backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => ({ id, profile, title: `${profile} 的完整标题`, preview: '', cwd: cwd(profile), startedAt: 1_700_000_123, messageCount: 345 }))
  backend.api.getProjectForCwd.mockImplementation(async (profile: string, path: string) => ({ id: `native-${profile}`, ownerProfile: profile, name: `${profile} 的原生项目`, description: '', primaryPath: path, folders: 1, sessions: 1, color: '#345678' }))
  backend.api.listFiles.mockImplementation(async (profile: string, path: string) => [{ name: `${profile}.md`, path: `${path}/${profile}.md`, kind: 'file', meta: '1 KB' }])
  backend.api.readFileContent.mockImplementation(async (path: string) => ({ path, text: `真实文件正文：${path}`, binary: false, truncated: false }))
  return cwd
}

describe('ordinary conversation native metadata and file context', () => {
  it('keeps an unknown cold-link directory distinct, then retains the actual runtime path while metadata is verified', async () => {
    const summary = deferred<SessionSummary>(), runtime = deferred<SessionResumeState>()
    backend.api.getSessionSummary.mockReturnValue(summary.promise)
    backend.api.resumeSession.mockReturnValue(runtime.promise)
    window.history.replaceState(null, '', '#/sessions/default/context-cold?layout=detail')
    render(<App />)
    await screen.findByRole('heading', { name: '正在读取会话…' })
    expect(screen.getByRole('button', { name: /^会话详情/ }).textContent).toContain('正在核实工作目录')
    expect(headerFiles()).toBeNull()
    const reads = backend.api.getSessionSummary.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).queryByText('未设置工作目录')).toBeNull()
    expect(within(details).queryByText('未关联项目')).toBeNull()
    expect(backend.api.getSessionSummary).toHaveBeenCalledTimes(reads)
    await act(async () => runtime.resolve({ ...resume('default', 'context-cold'), cwd: '/runtime/context' }))
    const draft = await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })
    fireEvent.change(draft, { target: { value: '等资料核实后继续' } })
    expect(within(details).getByText('/runtime/context', { selector: 'code' })).toBeTruthy()
    await act(async () => summary.resolve({ id: 'context-cold', profile: 'default', title: '核实中的真实会话', preview: '', cwd: '/stored/context' }))
    expect(screen.getByRole('heading', { name: '核实中的真实会话' })).toBeTruthy()
    expect(within(details).getByText('/runtime/context', { selector: 'code' })).toBeTruthy()
    expect(draft).toHaveProperty('value', '等资料核实后继续')
    fireEvent.click(screen.getByRole('button', { name: '收起详情' }))
    // 项目之外的对话只有产物，不读目录；归属按实际运行目录核实。
    fireEvent.click(headerFiles()!)
    await waitFor(() => expect(backend.api.getProjectForCwd).toHaveBeenCalledWith('default', '/runtime/context'))
    expect(backend.api.getProjectForCwd).not.toHaveBeenCalledWith('default', '/stored/context')
    expect(backend.api.listFiles).not.toHaveBeenCalled()
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('ends the cold-link title loading state after metadata failure and recovers without replacing its draft', async () => {
    const recovered = deferred<SessionSummary>()
    // Runtime readiness may refresh metadata too; keep the failure present until
    // the user's explicit retry, rather than only rejecting the first attempt.
    backend.api.getSessionSummary.mockRejectedValue(new Error('会话资料读取失败'))
    window.history.replaceState(null, '', '#/sessions/default/context-retry?layout=detail')
    render(<App />)
    await screen.findByRole('heading', { name: '会话资料暂不可用' })
    const draft = await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })
    await waitFor(() => expect(draft).toHaveProperty('disabled', false))
    fireEvent.change(draft, { target: { value: '失败期间也保留我的问题' } })
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).queryByText('未设置工作目录')).toBeNull()
    expect(headerFiles()).toBeNull()
    backend.api.getSessionSummary.mockReturnValue(recovered.promise)
    fireEvent.click(screen.getByRole('button', { name: '重试信息', exact: true }))
    await screen.findByRole('heading', { name: '正在读取会话…' })
    expect(draft).toHaveProperty('value', '失败期间也保留我的问题')
    await act(async () => recovered.resolve({ id: 'context-retry', profile: 'default', title: '恢复后的真实标题', preview: '', cwd: '/recovered/context' }))
    await screen.findByRole('heading', { name: '恢复后的真实标题' })
    expect(within(details).getByText('/recovered/context', { selector: 'code' })).toBeTruthy()
    expect(draft).toHaveProperty('value', '失败期间也保留我的问题')
    expect(window.location.hash).toBe('#/sessions/default/context-retry?layout=detail')
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('keeps the known working directory available when only project attribution fails', async () => {
    const cwd = nativeContextFixtures()
    backend.api.getProjectForCwd.mockRejectedValue(new Error('项目归属暂时无法读取'))
    window.history.replaceState(null, '', '#/sessions/default/project-lookup-failure?layout=detail')
    render(<App />)
    await screen.findByText('项目归属暂时无法读取')
    expect(screen.getByRole('button', { name: /^会话详情/ }).textContent).toContain('session-work')
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).getByText(cwd('default'), { selector: 'code' })).toBeTruthy()
    expect(within(details).queryByText('未关联项目')).toBeNull()
    fireEvent.click(headerFiles()!)
    expect(await screen.findByText('项目信息暂不可用，请稍后重试。')).toBeTruthy()
    expect(backend.api.listFiles).not.toHaveBeenCalled()
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('shows full metadata, opens cwd files in place, and restores the selected file from the deep link', async () => {
    const cwd = nativeContextFixtures()
    // This exact stored row is deliberately outside the loaded index page.
    window.history.replaceState(null, '', '#/sessions/default/older-not-in-index')
    const view = render(<App />)
    const heading = await screen.findByRole('heading', { name: 'default 的完整标题' })
    expect(heading.closest('header')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).getByText('345 条消息')).toBeTruthy()
    expect(details.querySelector('time')?.getAttribute('datetime')).toBe(new Date(1_700_000_123 * 1000).toISOString())
    const context = screen.getByLabelText('会话工作上下文')
    expect(await within(context).findByRole('button', { name: 'default 的原生项目' })).toBeTruthy()
    expect(within(context).getByText(cwd('default'), { selector: 'code' })).toBeTruthy()
    fireEvent.click(headerFiles()!)
    fireEvent.click(await within(screen.getByRole('region', { name: '会话侧栏' })).findByRole('button', { name: 'default.md', exact: true }))
    const file = `${cwd('default')}/default.md`
    await screen.findByText(`真实文件正文：${file}`)
    expect(backend.api.listFiles).toHaveBeenCalledWith('default', cwd('default'))
    expect(backend.api.readFileContent).toHaveBeenCalledWith(file, 'default')
    expect(window.location.hash).toContain(`file=${encodeURIComponent(file)}`)
    expect(window.location.hash).toContain('/sessions/default/older-not-in-index')
    const hash = window.location.hash
    view.unmount()
    render(<App />)
    await screen.findByText(`真实文件正文：${file}`)
    expect(window.location.hash).toBe(hash)
    expect(screen.getByRole('heading', { name: 'default 的完整标题' })).toBeTruthy()
  })

  it('switches owner and cwd without retaining the previous file or directory in the URL', async () => {
    const cwd = nativeContextFixtures()
    const oldFile = `${cwd('default')}/nested/old.md`
    window.history.replaceState(null, '', `#/sessions/default/shared?path=${encodeURIComponent(`${cwd('default')}/nested`)}&file=${encodeURIComponent(oldFile)}`)
    render(<App />)
    await screen.findByText(`真实文件正文：${oldFile}`)
    fireEvent.click(within(list()).getByRole('button', { name: /设计登录页面/ }))
    await screen.findByRole('heading', { name: 'designer 的完整标题' })
    expect(window.location.hash).toBe('#/sessions/designer/shared')
    await waitFor(() => expect(headerFiles()).toBeTruthy())
    fireEvent.click(headerFiles()!)
    await waitFor(() => expect(backend.api.listFiles).toHaveBeenCalledWith('designer', cwd('designer')))
    expect(screen.queryByText(`真实文件正文：${oldFile}`)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    expect(within(screen.getByLabelText('会话工作上下文')).getByText(cwd('designer'), { selector: 'code' })).toBeTruthy()
    expect(backend.api.listFiles).not.toHaveBeenCalledWith('designer', `${cwd('default')}/nested`)
  })

  it('shows a conversation file read-only and changes session without a discard prompt', async () => {
    const cwd = nativeContextFixtures(), confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const file = `${cwd('default')}/default.md`
    window.history.replaceState(null, '', `#/sessions/default/shared?file=${encodeURIComponent(file)}`)
    render(<App />)
    await screen.findByRole('textbox', { name: `查看文件 ${file}` }, { timeout: 3000 })
    await screen.findByText(`真实文件正文：${file}`)
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    fireEvent.click(within(list()).getByRole('button', { name: /设计登录页面/ }))
    await screen.findByRole('heading', { name: 'designer 的完整标题' })
    expect(window.location.hash).toBe('#/sessions/designer/shared')
    expect(confirm).not.toHaveBeenCalled()
    expect(backend.api.writeFile).not.toHaveBeenCalled()
  })

  it('preserves an edited file on the files page across a same-identity reconnect', async () => {
    window.history.replaceState(null, '', '#/files?profile=default&path=%2Fworkspace&file=%2Fworkspace%2Fa.md')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }, { timeout: 3000 }))
    const editorDom = await screen.findByRole('textbox', { name: '编辑文件 /workspace/a.md' }, { timeout: 3000 })
    const view = EditorView.findFromDOM(editorDom)!
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '重连期间也不能丢失的草稿' } }) })
    act(() => { for (const callback of backend.stateHandlers) callback('error') })
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await waitFor(() => expect(backend.gateway.connect).toHaveBeenCalledTimes(2))
    expect(view.state.doc.toString()).toBe('重连期间也不能丢失的草稿')
    expect(backend.api.writeFile).not.toHaveBeenCalled()
  })

  it('keeps a files-page draft on auth expiry until blocked save resolves', async () => {
    backend.api.writeFile.mockRejectedValueOnce(Object.assign(new Error('暂时不可写'), { status: 400 })).mockResolvedValueOnce({ path: '/workspace/a.md' })
    window.history.replaceState(null, '', '#/files?profile=default&path=%2Fworkspace&file=%2Fworkspace%2Fa.md')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }, { timeout: 3000 }))
    const editorDom = await screen.findByRole('textbox', { name: '编辑文件 /workspace/a.md' }, { timeout: 3000 })
    const view = EditorView.findFromDOM(editorDom)!
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '登录失效也要保留的文件草稿' } }) })
    await screen.findByRole('button', { name: '立即重试' }, { timeout: 3000 })
    act(() => { for (const callback of backend.stateHandlers) callback('error') })
    backend.gateway.connect.mockRejectedValueOnce(new HermesAuthError('登录状态已失效', 401))
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await screen.findByText(/登录已过期。请先复制未保存的内容，再退出编辑并重新登录/)
    expect(screen.queryByRole('heading', { name: '登录 Hermes' })).toBeNull()
    expect(view.state.doc.toString()).toBe('登录失效也要保留的文件草稿')
    expect(backend.api.writeFile).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    await screen.findByText(/已自动保存/)
    backend.gateway.connect.mockRejectedValueOnce(new HermesAuthError('登录状态已失效', 401))
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await screen.findByRole('button', { name: '登录' })
    expect(backend.api.writeFile).toHaveBeenCalledTimes(2)
  })

  it('waits for a slow reconnect before native project lookup while retaining known context', async () => {
    nativeContextFixtures()
    window.history.replaceState(null, '', '#/sessions/default/shared')
    render(<App />)
    const context = await screen.findByLabelText('会话工作上下文')
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    await within(context).findByRole('button', { name: 'default 的原生项目' })
    const connection = deferred<void>(), lookup = backend.api.getProjectForCwd.getMockImplementation()!
    let connected = false
    const premature: string[] = []
    backend.api.getProjectForCwd.mockImplementation(async (profile: string, path: string) => {
      if (!connected) { premature.push(path); throw new Error('Hermes Gateway 尚未连接') }
      return lookup(profile, path)
    })
    backend.gateway.connect.mockImplementationOnce(async () => {
      await connection.promise
      connected = true
      for (const callback of backend.stateHandlers) callback('open')
    })
    act(() => { for (const callback of backend.stateHandlers) callback('error') })
    fireEvent.click(screen.getByRole('button', { name: '重新连接', exact: true }))
    await waitFor(() => expect(backend.gateway.connect).toHaveBeenCalledTimes(2))
    expect(within(context).getByRole('button', { name: 'default 的原生项目' })).toBeTruthy()
    expect(premature).toEqual([])
    await act(async () => connection.resolve(undefined))
    await waitFor(() => expect(backend.api.getProjectForCwd.mock.calls.length).toBeGreaterThan(1))
    expect(within(context).getByRole('button', { name: 'default 的原生项目' })).toBeTruthy()
    expect(within(context).queryByRole('button', { name: '重试信息' })).toBeNull()
  })
})

describe('App navigation with backend responses', () => {
  it('opens a BOT profile, then its filtered session list without opening or creating a conversation', async () => {
    render(<StrictMode><App /></StrictMode>)
    await ready()
    await screen.findByRole('heading', { name: 'BOT', exact: true })
    fireEvent.click(within(document.querySelector('.bot-directory') as HTMLElement).getByRole('button', { name: '查看 设计 BOT 的资料' }))
    expect(window.location.hash).toBe('#/bots')
    const preview = screen.getByRole('dialog', { name: '设计 BOT' })
    expect(within(preview).getByText('设计产品界面')).toBeTruthy()
    expect(backend.api.resumeSession).not.toHaveBeenCalled()
    fireEvent.click(within(preview).getByRole('button', { name: '查看详情' }))
    await waitFor(() => expect(window.location.hash).toBe('#/bots/designer?tab=soul'))
    expect(screen.getByRole('heading', { name: '设计 BOT', exact: true })).toBeTruthy()
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['人设与记忆', '技能与连接', '定时任务', '工作区与项目'])
    expect(screen.getByRole('tab', { name: '人设与记忆', exact: true }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: '人设与准则', exact: true }).getAttribute('aria-current')).toBe('page')
    expect(screen.queryByRole('tab', { name: '概览', exact: true })).toBeNull()
    expect(backend.api.resumeSession).not.toHaveBeenCalled()
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: /发送消息给/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /去聊天/ }))
    expect(window.location.hash).toBe('#/sessions?profile=designer')
    expect(screen.getByRole('combobox', { name: '筛选 BOT' }).textContent).toBe('设计 BOT')
    expect(within(list()).getByRole('button', { name: /设计登录页面/ })).toBeTruthy()
    expect(within(list()).queryByRole('button', { name: /实现登录页面/ })).toBeNull()
    expect(screen.getByText('从左侧选择一个会话，或新建会话开始聊天。')).toBeTruthy()
    expect(backend.api.resumeSession).not.toHaveBeenCalled()
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.gateway.connect).toHaveBeenCalledTimes(1)
  })

  it('keeps history on the active Sessions action, uses explicit filters to clear selection, and restores with Back', async () => {
    window.history.replaceState(null, '', '#/sessions?profile=designer')
    render(<App />)
    await ready()
    fireEvent.click(await within(list()).findByRole('button', { name: /设计登录页面/ }))
    await screen.findByText('designer 的历史消息')
    expect(window.location.hash).toBe('#/sessions/designer/shared?profile=designer')
    expect(backend.api.resumeSession).toHaveBeenCalledWith('designer', 'shared')
    expect(list()).toBeTruthy()
    expect(screen.getByRole('combobox', { name: '筛选 BOT' }).textContent).toBe('设计 BOT')
    expect(screen.queryByRole('button', { name: '返回', exact: true })).toBeNull()

    const historyLength = window.history.length
    fireEvent.click(screen.getByRole('button', { name: '对话', exact: true }))
    expect(window.location.hash).toBe('#/sessions/designer/shared?profile=designer')
    expect(window.history.length).toBe(historyLength)
    expect(screen.getByText('designer 的历史消息')).toBeTruthy()
    fireEvent.click(screen.getByRole('combobox', { name: '筛选 BOT' }))
    fireEvent.click(screen.getByRole('option', { name: '全部 BOT', exact: true }))
    expect(window.location.hash).toBe('#/sessions')
    expect(screen.queryByText('designer 的历史消息')).toBeNull()
    expect(screen.getByText('从左侧选择一个会话，或新建会话开始聊天。')).toBeTruthy()
    expect(within(list()).getByRole('button', { name: /实现登录页面/ })).toBeTruthy()
    act(() => window.history.back())
    await waitFor(() => expect(window.location.hash).toBe('#/sessions/designer/shared?profile=designer'))
    await screen.findByText('designer 的历史消息')
    expect(list()).toBeTruthy()
  })

  it('restores a selected conversation and filters from the URL on remount', async () => {
    const hash = '#/sessions/designer/shared?profile=designer&q=%E7%99%BB%E5%BD%95'
    window.history.replaceState(null, '', hash)
    const first = render(<App />)
    await screen.findByText('designer 的历史消息')
    expect((screen.getByRole('textbox', { name: '搜索会话' }) as HTMLInputElement).value).toBe('登录')
    first.unmount()
    render(<App />)
    await screen.findByText('designer 的历史消息')
    expect(window.location.hash).toBe(hash)
    expect(screen.getByRole('combobox', { name: '筛选 BOT' }).textContent).toBe('设计 BOT')
    expect(within(list()).getByRole('button', { name: /设计登录页面/ }).getAttribute('aria-current')).toBe('true')
  })

  it('keeps a late session history response scoped to its own profile', async () => {
    const slow = deferred<SessionResumeState>()
    backend.api.resumeSession.mockImplementation((profile: string, id: string) => profile === 'default' ? slow.promise : Promise.resolve(resume(profile, id)))
    window.history.replaceState(null, '', '#/sessions')
    render(<App />)
    await ready()
    fireEvent.click(await within(list()).findByRole('button', { name: /实现登录页面/ }))
    expect((screen.getByRole('textbox', { name: '发送消息给 开发 BOT' }) as HTMLTextAreaElement).disabled).toBe(true)
    fireEvent.click(within(list()).getByRole('button', { name: /设计登录页面/ }))
    await screen.findByText('designer 的历史消息')
    await act(async () => slow.resolve(resume('default', 'shared')))
    expect(window.location.hash).toBe('#/sessions/designer/shared')
    expect(screen.getByText('designer 的历史消息')).toBeTruthy()
    expect(screen.queryByText('default 的历史消息')).toBeNull()
    expect(within(list()).getByRole('button', { name: /设计登录页面/ }).getAttribute('aria-current')).toBe('true')
  })

  it('does not let a late group log overwrite a newly selected group with the same room ID', async () => {
    const slow = deferred<GroupMessage[]>()
    backend.api.groupLog.mockImplementation((profile: string) => profile === 'default' ? slow.promise : Promise.resolve([{ id: 'designer-group', role: 'assistant', text: '设计群的新消息' }]))
    window.history.replaceState(null, '', '#/groups')
    render(<App />)
    await ready()
    fireEvent.click(await within(list()).findByRole('button', { name: /产品规划群/ }))
    fireEvent.click(within(list()).getByRole('button', { name: /设计评审群/ }))
    await screen.findByText('设计群的新消息')
    await act(async () => slow.resolve([{ id: 'default-group', role: 'assistant', text: '产品群的迟到消息', createdAt: '2026-01-01T00:00:00Z' }]))
    expect(window.location.hash).toBe('#/groups/designer/planning')
    expect(screen.getByText('设计群的新消息')).toBeTruthy()
    expect(screen.queryByText('产品群的迟到消息')).toBeNull()
    expect(within(list()).getByRole('button', { name: /设计评审群/ }).getAttribute('aria-current')).toBe('true')
    expect(within(list()).getByRole('button', { name: /产品规划群/ }).getAttribute('aria-current')).toBeNull()
    expect(list()).toBeTruthy()
  })
})

const project = { id: 'project', ownerProfile: 'default', name: '原生项目', description: '', folders: 2, sessions: 1, color: '#345678', primaryPath: '/workspace', folderPaths: ['/workspace', '/docs'], boardSlug: 'native-board' }

describe('starting with another BOT and finding the discussion again from its project', () => {
  const outsideRow: SessionSummary = { id: 'outside', profile: 'default', title: '原生工作树会话', preview: '', cwd: '/outside/project' }
  beforeEach(() => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    backend.api.listDirectorySessionsPage.mockImplementation(async (profile: string, root: string) => profile === 'default' && root === '/workspace'
      ? { sessions: [outsideRow], total: 1 } : { sessions: [], total: 0 })
    // 项目详情只做展示；对话与文件编辑在项目工作区（沉浸模式）中进行。
    window.history.replaceState(null, '', '#/projects/default/project?immersive=1&file=%2Fworkspace%2Fa.md')
    backend.api.loadProjectMembers.mockImplementation(async (owner: string, ids: string[]) => Object.fromEntries(ids.map(id => [`${owner}:${id}`,
      owner === 'default' && id === 'project' ? [{ id: 'default:project:designer', profileId: 'designer', addedAt: '2026-11-16T00:00:00Z' }] : []])))
  })
  const chooseRecipient = async (name: string) => {
    fireEvent.click(await screen.findByRole('combobox', { name: '选择新对话 BOT' }))
    fireEvent.click(screen.getByRole('option', { name: new RegExp(name) }))
  }

  it('hands navigation focus to the new same-kind entry after an accepted project choice in the project workspace', async () => {
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '选定协作者后继续' } })
    await chooseRecipient('设计 BOT')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '选择新对话 BOT' })))
    expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('value', '选定协作者后继续')
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    fireEvent.keyDown(screen.getByRole('searchbox', { name: '搜索项目对话' }), { key: 'Escape', code: 'Escape', keyCode: 27 })
    expect(screen.queryByRole('dialog', { name: '选择项目中的对话' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '切换项目对话' }))
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    fireEvent.click(await screen.findByRole('option', { name: /原生工作树会话/ }))
    await waitFor(() => expect(parseRoute(window.location.hash).chatSession).toBe('outside'))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '切换项目对话' })))
    expect(backend.api.resumeSession).toHaveBeenCalledWith('default', 'outside')
    expect(backend.api.createSession).not.toHaveBeenCalled(); expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('moves a new draft to the chosen BOT without leaving its file, changing ownership or creating a session', async () => {
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '核对这些项目材料' } })
    await chooseRecipient('设计 BOT')
    expect(parseRoute(window.location.hash)).toMatchObject({ profile: 'default', projectId: 'project', chatProfile: 'designer', file: '/workspace/a.md' })
    expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('value', '核对这些项目材料')
    expect(screen.getByLabelText('原生项目 沉浸工作区')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: '选择新对话 BOT' })).toBeTruthy()
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
    expect(backend.api.writeFile).not.toHaveBeenCalled()
  })

  it('cancels an existing-draft conflict without changing either draft, then restores rather than overwrites', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    prepareDraftInsertion({ kind: 'session', profile: 'designer', scope: JSON.stringify(['default', 'project']) })('设计 BOT 已有稿')
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '开发 BOT 当前稿' } })
    const original = window.location.hash
    await chooseRecipient('设计 BOT')
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('已有未发送的草稿'))
    expect(window.location.hash).toBe(original)
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '选择新对话 BOT' }))
    expect(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' })).toHaveProperty('value', '开发 BOT 当前稿')
    confirm.mockReturnValue(true)
    await chooseRecipient('设计 BOT')
    expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('value', '设计 BOT 已有稿')
    await chooseRecipient('开发 BOT')
    expect(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' })).toHaveProperty('value', '开发 BOT 当前稿')
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('discovers a first-send conversation after a fresh mount without its old route or recent-list shortcut', async () => {
    const created: SessionSummary = { id: 'created', profile: 'designer', title: '跨 BOT 材料讨论', preview: '', cwd: '/workspace', lastActive: 1 }
    const initial = Array.from({ length: 100 }, (_, i) => ({ id: `later-${i}`, profile: 'designer', title: `其他目录讨论 ${i}`, preview: '', cwd: '/workspace', lastActive: 1000 - i }))
    backend.api.listSessions.mockImplementation(async (profile: keyof typeof sessionRows) => profile === 'designer' ? initial : sessionRows[profile])
    backend.api.listDirectorySessionsPage.mockImplementation(async (profile: string, root: string, offset = 0) => root === '/docs'
      ? { sessions: [], total: 0 }
      : profile === 'default' ? { sessions: [outsideRow], total: 1 }
      : offset === 0 ? { sessions: initial, total: 101, nextOffset: 100 } : { sessions: [created], total: 101 })
    const metadata = backend.api.getSessionSummary.getMockImplementation()!
    backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => profile === 'designer' && id === created.id ? created : metadata(profile, id))
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '第一次跨 BOT 讨论' } })
    await chooseRecipient('设计 BOT')
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-created', '第一次跨 BOT 讨论'))
    expect(backend.api.createSession).toHaveBeenCalledExactlyOnceWith('designer', { cwd: '/workspace' })
    expect(screen.queryByRole('combobox', { name: '选择新对话 BOT' })).toBeNull()
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    fireEvent.click(await screen.findByRole('option', { name: /原生工作树会话/ }))
    await waitFor(() => expect(parseRoute(window.location.hash).chatSession).toBe('outside'))
    cleanup()
    window.history.replaceState(null, '', '#/projects/default/project?immersive=1')
    render(<App />)
    await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })
    expect(parseRoute(window.location.hash).chatSession).toBeUndefined()
    // 沉浸模式下侧栏隐藏但仍挂载；按文本查找同样覆盖侧栏的最近对话。
    expect(screen.queryByText(created.title)).toBeNull()
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    expect(screen.queryByRole('option', { name: new RegExp(created.title) })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: '加载更多对话' }))
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(created.title) }))
    await waitFor(() => expect(backend.api.resumeSession).toHaveBeenCalledWith('designer', 'created'))
    expect(parseRoute(window.location.hash)).toMatchObject({ profile: 'default', projectId: 'project', chatProfile: 'designer', chatSession: 'created' })
    await screen.findByText('designer 的历史消息')
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' }), { target: { value: '继续原来的讨论' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenLastCalledWith('designer', 'runtime-designer-created', '继续原来的讨论'))
    expect(backend.api.createSession).toHaveBeenCalledTimes(1)
    expect(backend.api.listDirectorySessionsPage).toHaveBeenCalledWith('designer', '/workspace', 100, expect.any(AbortSignal))
  }, 20_000) // 两次完整挂载应用，机器繁忙时超过默认 5 秒

  it('keeps an available directory result selectable when another root fails, with exact profile identity', async () => {
    const found = { id: 'outside', profile: 'designer', title: '同 ID 的设计讨论', preview: '', cwd: '/workspace' }
    backend.api.listDirectorySessionsPage.mockImplementation(async (profile: string, root: string) => {
      if (root === '/docs') throw new Error('这个材料目录暂时无法读取')
      return profile === 'default' ? { sessions: [outsideRow], total: 1 } : { sessions: [found], total: 1 }
    })
    const metadata = backend.api.getSessionSummary.getMockImplementation()!
    backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => profile === 'designer' && id === found.id ? found : metadata(profile, id))
    render(<App />)
    fireEvent.click(await screen.findByRole('combobox', { name: '切换项目对话' }))
    expect((await screen.findAllByText(/这个材料目录暂时无法读取/)).length).toBeGreaterThan(0)
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.resumeSession).not.toHaveBeenCalled()
    expect(screen.getByRole('option', { name: /原生工作树会话/ })).toBeTruthy()
    fireEvent.click(await screen.findByRole('option', { name: /同 ID 的设计讨论/ }))
    await waitFor(() => expect(backend.api.resumeSession).toHaveBeenCalledWith('designer', 'outside'))
    expect(parseRoute(window.location.hash)).toMatchObject({ profile: 'default', chatProfile: 'designer', chatSession: 'outside' })
    expect(backend.api.resumeSession).not.toHaveBeenCalledWith('default', 'outside')
  })

  it('excludes non-member BOTs and nested child-project sessions from project conversation discovery', async () => {
    const teacher = { id: 'teacher-grading', name: '考试管理 | 独立教师', group: '教师', subtitle: '', description: '', emoji: 'T', accent: '#aa3333', online: true, lastSeen: '' }
    const parentProject = { ...project, id: 'p_parent', ownerProfile: 'default', nativeAgents: ['default'], primaryPath: '/workspace/parent', folderPaths: ['/workspace/parent'] }
    const childProject = { ...project, id: 'p_child', name: '琳琳老师工作台', ownerProfile: 'teacher-grading', nativeAgents: ['teacher-grading'], primaryPath: '/workspace/parent/teacher-demo', folderPaths: ['/workspace/parent/teacher-demo'] }
    backend.api.listBots.mockResolvedValue([...bots, teacher])
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [parentProject] : profile === 'teacher-grading' ? [childProject] : [])
    backend.api.listDirectorySessionsPage.mockImplementation(async (profile: string, root: string) => {
      if (root !== '/workspace/parent') return { sessions: [], total: 0 }
      if (profile === 'default') return { sessions: [
        { id: 'own-root', profile: 'default', title: '父项目自己会话', preview: '', cwd: '/workspace/parent', lastActive: 500 },
        { id: 'own-in-child', profile: 'default', title: '误放子项目的成员会话', preview: '', cwd: '/workspace/parent/teacher-demo', lastActive: 600 },
      ], total: 2 }
      if (profile === 'teacher-grading') return { sessions: [
        { id: 'child-grading', profile: 'teacher-grading', title: '批改昨天函数班试卷', preview: '', cwd: '/workspace/parent/teacher-demo', lastActive: 700 },
      ], total: 1 }
      return { sessions: [], total: 0 }
    })
    window.history.replaceState(null, '', '#/projects/default/p_parent?immersive=1')
    render(<App />)
    await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })
    fireEvent.click(await screen.findByRole('combobox', { name: '切换项目对话' }))
    expect(await screen.findByRole('option', { name: /父项目自己会话/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /批改昨天函数班试卷/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /误放子项目的成员会话/ })).toBeNull()
    expect(backend.api.listDirectorySessionsPage.mock.calls.every(([profile]) => profile === 'default')).toBe(true)
  })
})

describe('section navigation restores the last accepted working location', () => {
  beforeEach(() => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
  })

  it.each([
    ['details', '项目详情'],
  ] as const)('keeps a direct %s project panel ahead of routed file loading', async (panel, visibleRegion) => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
    const hash = `#/projects/default/project?file=${encodeURIComponent('/workspace/a.md')}&panel=${panel}&chatProfile=default&chatSession=outside`
    window.history.replaceState(null, '', hash)
    render(<App />)
    await screen.findByRole('region', { name: '项目工作区' })
    await screen.findByText('磁盘原文')
    expect(parseRoute(window.location.hash).workspacePanel).toBe(panel)
    expect(screen.getAllByRole('region', { name: visibleRegion, exact: true }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('region', { name: '文件预览', exact: true })).toBeNull()
  })

  it('returns from a project to the same BOT workbench tab instead of the BOT index', async () => {
    window.history.replaceState(null, '', '#/bots/default?tab=files')
    render(<App />)
    await screen.findByRole('heading', { name: '开发 BOT', exact: true })
    const nav = within(screen.getByRole('navigation', { name: '主导航' }))
    fireEvent.click(nav.getByRole('button', { name: '项目', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: /原生项目.*workspace/ }))
    await screen.findByRole('region', { name: '项目工作区' })
    expect(window.location.hash).toBe('#/projects/default/project?panel=details')
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    expect(window.location.hash).toBe('#/bots/default?tab=files')
    expect(screen.getByRole('heading', { name: '开发 BOT', exact: true })).toBeTruthy()
  })

  it('restores the exact BOT tab after switching to a project and does not reset an already selected section', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://test.local')
      if (url.pathname === '/api/plugins/daydayos/app-config') {
        return new Response(JSON.stringify({ chatMode: 'session' }), { headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify({ cwd: '/workspace/default' }), { headers: { 'Content-Type': 'application/json' } })
    })
    window.history.replaceState(null, '', '#/bots/default?tab=workspace')
    render(<App />)
    await screen.findByRole('heading', { name: '开发 BOT', exact: true })
    expect(screen.getByRole('tab', { name: '工作区与项目' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: '工作空间' }).getAttribute('aria-current')).toBe('page')
    const nav = within(screen.getByRole('navigation', { name: '主导航' }))
    fireEvent.click(nav.getByRole('button', { name: '项目', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: /原生项目.*workspace/ }))
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    expect(window.location.hash).toBe('#/bots/default?tab=workspace')
    expect(screen.getByRole('tab', { name: '工作区与项目' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: '工作空间' }).getAttribute('aria-current')).toBe('page')
    const length = window.history.length
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    expect(window.location.hash).toBe('#/bots/default?tab=workspace')
    expect(window.history.length).toBe(length)
  })

  it('returns to the project file and details after visiting its owner BOT', async () => {
    const hash = '#/projects/default/project?chatProfile=default&chatSession=outside&path=%2Fworkspace&file=%2Fworkspace%2Fa.md'
    window.history.replaceState(null, '', hash)
    render(<App />)
    await screen.findByText('磁盘原文', {}, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    const expectedReturn = routeHref({ ...parseRoute(hash), workspacePanel: 'members' })
    expect(window.location.hash).toBe(expectedReturn)
    fireEvent.click(screen.getByRole('button', { name: '负责人 · 开发 BOT' }))
    const dialog = await screen.findByRole('dialog', { name: '开发 BOT 详情' })
    expect(within(dialog).getByRole('heading', { name: '开发 BOT', exact: true })).toBeTruthy()
    expect(window.location.hash).toBe(expectedReturn)
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭 BOT 详情' }))
    expect(screen.getByRole('region', { name: '项目成员面板', exact: true })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: 'BOT', exact: true }))
    await screen.findByRole('heading', { name: 'BOT', exact: true })
    const lateFile = deferred<{ path: string; text: string; binary: boolean; truncated: boolean }>()
    backend.api.readFileContent.mockClear()
    backend.api.readFileContent.mockReturnValueOnce(lateFile.promise)
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '项目', exact: true }))
    expect(window.location.hash).toBe(expectedReturn)
    expect(screen.getByRole('region', { name: '项目成员面板', exact: true })).toBeTruthy()
    await waitFor(() => expect(backend.api.readFileContent).toHaveBeenCalledWith('/workspace/a.md', 'default'))
    await act(async () => lateFile.resolve({ path: '/workspace/a.md', text: '磁盘原文', binary: false, truncated: false }))
    expect(window.location.hash).toBe(expectedReturn)
    expect(screen.getByRole('region', { name: '项目成员面板', exact: true })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '文件预览', exact: true })).toBeNull()
    await screen.findByText('磁盘原文', {}, { timeout: 3000 })
    const length = window.history.length
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '项目', exact: true }))
    expect(window.location.hash).toBe(expectedReturn)
    expect(window.history.length).toBe(length)
  })

  it('uses explicit all-BOT and all-project actions to return to their indexes and remembers those choices', async () => {
    window.history.replaceState(null, '', '#/bots/default')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '全部 BOT', exact: true }))
    expect(window.location.hash).toBe('#/bots')
    expect(screen.getByRole('heading', { name: 'BOT', exact: true })).toBeTruthy()
    const nav = within(screen.getByRole('navigation', { name: '主导航' }))
    fireEvent.click(nav.getByRole('button', { name: '项目', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: /原生项目.*workspace/ }))
    expect(window.location.hash).toBe('#/projects/default/project?panel=details')
    fireEvent.click(screen.getByRole('button', { name: '全部项目', exact: true }))
    expect(window.location.hash).toBe('#/projects')
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    expect(window.location.hash).toBe('#/bots')
    fireEvent.click(nav.getByRole('button', { name: '项目', exact: true }))
    expect(window.location.hash).toBe('#/projects')
    expect(screen.queryByRole('region', { name: '项目聊天' })).toBeNull()
  })

  it('restores the BOT index search after leaving its section and after reloading', async () => {
    const view = render(<App />)
    const query = await screen.findByRole('textbox', { name: '搜索 BOT' })
    fireEvent.change(query, { target: { value: '设计' } })
    expect(new URLSearchParams(window.location.hash.split('?')[1]).get('q')).toBe('设计')
    const nav = within(screen.getByRole('navigation', { name: '主导航' }))
    fireEvent.click(nav.getByRole('button', { name: '项目', exact: true }))
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    expect((screen.getByRole('textbox', { name: '搜索 BOT' }) as HTMLInputElement).value).toBe('设计')
    expect(within(document.querySelector('.bot-directory') as HTMLElement).queryByRole('button', { name: '查看 开发 BOT 的资料' })).toBeNull()
    expect(within(document.querySelector('.bot-directory') as HTMLElement).getByRole('button', { name: '查看 设计 BOT 的资料' })).toBeTruthy()
    const hash = window.location.hash
    view.unmount(); render(<App />)
    expect((await screen.findByRole('textbox', { name: '搜索 BOT' }) as HTMLInputElement).value).toBe('设计')
    expect(window.location.hash).toBe(hash)
  })

  it('restores project directory search and the details tab after visiting another section', async () => {
    window.history.replaceState(null, '', '#/projects/default/project')
    render(<App />)
    await screen.findByRole('region', { name: '项目工作区' })
    fireEvent.click(projectTab('文件'))
    await screen.findByRole('button', { name: 'a.md', exact: true })
    fireEvent.change(screen.getByRole('textbox', { name: '搜索项目目录文件' }), { target: { value: 'a.md' } })
    fireEvent.click(screen.getByRole('button', { name: '项目详情', exact: true }))
    const expected = routeHref({ view: 'projects', profile: 'default', projectId: 'project', query: 'a.md', workspacePanel: 'details' })
    expect(window.location.hash).toBe(expected)
    const nav = within(screen.getByRole('navigation', { name: '主导航' }))
    fireEvent.click(nav.getByRole('button', { name: 'BOT', exact: true }))
    fireEvent.click(nav.getByRole('button', { name: '项目', exact: true }))
    expect(window.location.hash).toBe(expected)
    expect(screen.getByRole('region', { name: '项目详情', exact: true })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('navigation', { name: '项目栏目' })).getByRole('button', { name: '文件', exact: true }))
    expect((screen.getByRole('textbox', { name: '搜索项目目录文件' }) as HTMLInputElement).value).toBe('a.md')
    await screen.findByRole('button', { name: 'a.md', exact: true })
    expect(screen.queryByRole('button', { name: 'sub 文件夹', exact: true })).toBeNull()
  })
})

describe('integrated native workspaces', () => {
  it('uses native project sessions and exposes the owner and bound board routes', async () => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    backend.api.listBoards.mockResolvedValue([{ id: 'native-board', slug: 'native-board', name: '产品看板', color: '#345678', description: '', projectCount: 1 }])
    window.history.replaceState(null, '', '#/projects/default/project')
    render(<App />)
    await waitFor(() => expect(backend.api.getProjectBoard).toHaveBeenCalledWith('default', 'project', 5000))
    expect(await screen.findByRole('button', { name: /继续上次对话/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '项目成员', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '负责人 · 开发 BOT' }))
    const dialog = await screen.findByRole('dialog', { name: '开发 BOT 详情' })
    expect(within(dialog).getByRole('heading', { name: '开发 BOT', exact: true })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭 BOT 详情' }))
    await screen.findByRole('region', { name: '项目成员面板', exact: true })
    expect(screen.getByRole('heading', { name: '原生项目' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '项目看板', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: '在看板页打开' }))
    expect(window.location.hash).toBe('#/boards/native-board')
    await waitFor(() => expect(backend.api.getBoard).toHaveBeenCalledWith('native-board'))
  })

  it('protects dirty file edits from closing, folder changes and global navigation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    backend.api.writeFile.mockRejectedValueOnce(Object.assign(new Error('暂时不可写'), { status: 400 })).mockResolvedValueOnce({ path: '/workspace/a.md' })
    window.history.replaceState(null, '', '#/files?profile=default&path=%2Fworkspace%2Fsub&file=%2Fworkspace%2Fa.md')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }, { timeout: 3000 }))
    const editorDom = await screen.findByRole('textbox', { name: '编辑文件 /workspace/a.md' }, { timeout: 3000 })
    const view = EditorView.findFromDOM(editorDom)!
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '未保存草稿' } }) })
    await screen.findByRole('button', { name: '立即重试' }, { timeout: 3000 })
    const originalHash = window.location.hash
    fireEvent.click(screen.getByRole('button', { name: '关闭文件' }))
    fireEvent.click(screen.getByRole('button', { name: '上一级', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '项目', exact: true }))
    expect(confirm).toHaveBeenCalledTimes(3)
    expect(window.location.hash).toBe(originalHash)
    expect(view.state.doc.toString()).toBe('未保存草稿')
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    await screen.findByText(/已自动保存/)
    expect(backend.api.writeFile).toHaveBeenLastCalledWith('/workspace/a.md', '未保存草稿', 'default')
    fireEvent.click(screen.getByRole('button', { name: '关闭文件' }))
    expect(window.location.hash).toBe('#/files?profile=default&path=%2Fworkspace%2Fsub')
    expect(confirm).toHaveBeenCalledTimes(3)
    confirm.mockRestore()
  })

  it('preserves edited content on an external modification conflict without issuing a write', async () => {
    window.history.replaceState(null, '', '#/files?profile=default&file=%2Fworkspace%2Fa.md')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }, { timeout: 3000 }))
    const editorDom = await screen.findByRole('textbox', { name: '编辑文件 /workspace/a.md' }, { timeout: 3000 })
    const view = EditorView.findFromDOM(editorDom)!
    backend.api.readFileContent.mockResolvedValue({ path: '/workspace/a.md', text: 'Agent的新内容', binary: false, truncated: false })
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '我的草稿' } }) })
    await screen.findByText(/外部修改和你的修改有/, {}, { timeout: 3000 })
    expect(backend.api.writeFile).not.toHaveBeenCalled()
    expect(view.state.doc.toString()).toBe('我的草稿')
  })
})


describe('authentication and first-send recovery', () => {
  it('can recover from a transient authentication check without exposing internal errors or asking for a password', async () => {
    backend.currentUser.mockRejectedValueOnce(new Error('Failed to fetch'))
    render(<App />)
    await screen.findByText('暂时无法连接工作台，请稍后重试。')
    expect(screen.queryByText('Failed to fetch')).toBeNull()
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: '重新连接' }))
    await ready()
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: 'BOT', exact: true }))
    await screen.findByRole('heading', { name: 'BOT', exact: true })
  })

  it('uses the chosen BOT workspace and preserves the first failed message in the created session', async () => {
    backend.api.getWorkspacePath.mockImplementation(async (profile: string) => ({ cwd: `/${profile}/workspace` }))
    backend.api.submit.mockRejectedValueOnce(new Error('发送暂不可用'))
    window.history.replaceState(null, '', '#/sessions/designer/new?profile=designer')
    render(<App />)
    const input = await screen.findByRole('textbox', { name: '发送消息给 设计 BOT' })
    fireEvent.change(input, { target: { value: '第一次发送的草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(window.location.hash).toBe('#/sessions/designer/created?profile=designer'))
    await screen.findByText('发送暂不可用')
    expect(backend.api.createSession).toHaveBeenCalledWith('designer', { cwd: '/designer/workspace' })
    expect((screen.getByRole('textbox', { name: '发送消息给 设计 BOT' }) as HTMLTextAreaElement).value).toBe('第一次发送的草稿')
    expect(backend.api.createSession).toHaveBeenCalledTimes(1)
  })
})

describe('native group send state across navigation', () => {
  it('does not allow a second send after leaving and reopening a group whose first send is pending', async () => {
    const pending = deferred<unknown>()
    backend.api.sendGroupMessage.mockReturnValue(pending.promise)
    window.history.replaceState(null, '', '#/groups/default/planning')
    render(<App />)
    await screen.findByText('default 群聊消息')
    fireEvent.change(screen.getByRole('textbox', { name: '发送群聊消息' }), { target: { value: '只发送一次' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    expect(backend.api.sendGroupMessage).toHaveBeenCalledTimes(1)
    fireEvent.click(within(list()).getByRole('button', { name: /设计评审群/ }))
    await screen.findByText('designer 群聊消息')
    fireEvent.click(within(list()).getByRole('button', { name: /产品规划群/ }))
    await screen.findByText('default 群聊消息')
    try {
      expect((screen.getByRole('button', { name: '发送', exact: true }) as HTMLButtonElement).disabled).toBe(true)
      expect(within(list()).getByRole('button', { name: /产品规划群/ }).textContent).toContain('发送中')
    } finally { await act(async () => pending.resolve(undefined)) }
  })

  it('marks the exact group list row as failed after its send is rejected', async () => {
    backend.api.sendGroupMessage.mockRejectedValueOnce(new Error('群消息发送失败'))
    window.history.replaceState(null, '', '#/groups/default/planning')
    render(<App />)
    await screen.findByText('default 群聊消息')
    fireEvent.change(screen.getByRole('textbox', { name: '发送群聊消息' }), { target: { value: '保留失败的文字' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await screen.findByText('群消息发送失败')
    expect(within(list()).getByRole('button', { name: /产品规划群/ }).textContent).toContain('出错')
    expect(within(list()).getByRole('button', { name: /设计评审群/ }).textContent).not.toContain('出错')
  })
})


describe('original project and directory workspace requirements', () => {
  it('switches project chat in place without losing the selected file', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    backend.api.getRecentSessionProjects.mockResolvedValue(new Map([['outside', 'project']]))
    backend.api.listDirectorySessionsPage.mockImplementation(async (profile: string, root: string) => profile === 'default' && root === '/workspace'
      ? { sessions: [{ id: 'outside', profile: 'default', title: '原生工作树会话', preview: '', lastActive: 400 }], total: 1 } : { sessions: [], total: 0 })
    backend.api.listSessions.mockImplementation(async (profile: keyof typeof sessionRows) => profile === 'default'
      ? [...sessionRows.default, { id: 'outside', profile, title: '原生工作树会话', preview: '', lastActive: 400 }] : sessionRows[profile])
    backend.api.listFiles.mockImplementation(async (_profile: string, path: string) => path === '/workspace/sub'
      ? [{ name: 'nested.md', path: '/workspace/sub/nested.md', kind: 'file', meta: '1 KB' }]
      : [{ name: 'a.md', path: '/workspace/a.md', kind: 'file', meta: '1 KB' }, { name: 'sub', path: '/workspace/sub', kind: 'folder', meta: '文件夹' }])
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    window.history.replaceState(null, '', '#/projects/default/project?immersive=1&file=%2Fworkspace%2Fa.md')
    render(<App />)
    await screen.findByLabelText('原生项目 沉浸工作区')
    await waitFor(() => expect((screen.getByRole('combobox', { name: '切换项目对话' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    fireEvent.click(screen.getByRole('option', { name: /原生工作树会话/ }))
    await screen.findByText('default 的历史消息')
    expect(window.location.hash).toContain('#/projects/default/project?')
    expect(window.location.hash).toContain('chatSession=outside')
    expect(window.location.hash).toContain('file=%2Fworkspace%2Fa.md')
    expect(backend.api.resumeSession).toHaveBeenCalledWith('default', 'outside')
    expect(screen.queryByRole('region', { name: '项目清单' })).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
    expect(window.location.hash).toContain('file=%2Fworkspace%2Fa.md')
    expect(window.location.hash).toContain('chatSession=outside')
  })

  it('opens a recent conversation globally and carries its exact identity into its project in place of a previously selected chat', async () => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    backend.api.getRecentSessionProjects.mockImplementation(async (profile: string) =>
      new Map(profile === 'default' ? [['shared', project.id]] : []))
    window.history.replaceState(null, '', '#/projects/default/project?file=%2Fworkspace%2Fa.md&chatProfile=default&chatSession=outside')
    render(<App />)
    await screen.findByText('磁盘原文')
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: 'BOT', exact: true }))
    const recents = within(screen.getByRole('region', { name: '快速访问' }))
    fireEvent.click(await recents.findByRole('button', { name: '原生项目', exact: true }))
    fireEvent.click(await recents.findByRole('button', { name: /实现登录页面/ }))
    await screen.findByRole('heading', { name: '实现登录页面' })
    expect(parseRoute(window.location.hash)).toMatchObject({ view: 'sessions', profile: 'default', sessionId: 'shared' })
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '保持这条对话的草稿' } })
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    fireEvent.click(await within(screen.getByLabelText('会话工作上下文')).findByRole('button', { name: '原生项目' }))
    await screen.findByText('磁盘原文')
    expect(parseRoute(window.location.hash)).toMatchObject({ view: 'projects', profile: 'default', projectId: 'project',
      file: '/workspace/a.md', chatProfile: 'default', chatSession: 'shared' })
    expect(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' })).toHaveProperty('value', '保持这条对话的草稿')
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('isolates unsent project chats under the same owner and restores the file when choosing its project again', async () => {
    const other = { ...project, id: 'second', name: '第二个项目', primaryPath: '/second' }
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project, other] : [])
    window.history.replaceState(null, '', '#/projects/default/project?immersive=1&file=%2Fworkspace%2Fa.md')
    render(<App />)
    await screen.findByText('磁盘原文')
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '项目一的想法' } })
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    fireEvent.click(screen.getByRole('button', { name: '全部项目' }))
    fireEvent.click(await screen.findByRole('button', { name: /第二个项目.*second/ }))
    fireEvent.click(await screen.findByRole('button', { name: '沉浸工作' }))
    expect(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })).toHaveProperty('value', '')
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '另一份草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    fireEvent.click(screen.getByRole('button', { name: '全部项目' }))
    fireEvent.click(await screen.findByRole('button', { name: /原生项目.*workspace/ }))
    await screen.findByText('磁盘原文')
    fireEvent.click(screen.getByRole('button', { name: '沉浸工作' }))
    expect(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })).toHaveProperty('value', '项目一的想法')
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('creates a project chat using the project cwd and retains the chat through immersive entry and exit', async () => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    window.history.replaceState(null, '', '#/projects/default/project?immersive=1')
    render(<App />)
    fireEvent.change(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '项目内开始工作' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(window.location.hash).toContain('chatSession=created'))
    expect(window.location.hash).toContain('#/projects/default/project')
    expect(backend.api.createSession).toHaveBeenCalledWith('default', { cwd: '/workspace' })
    expect(screen.queryByRole('navigation', { name: '主导航' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    expect(window.location.hash).not.toContain('immersive=1')
    expect(window.location.hash).toContain('chatSession=created')
    expect(screen.queryByRole('region', { name: '项目聊天' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '沉浸工作' }))
    await screen.findByLabelText('原生项目 沉浸工作区')
    expect(window.location.hash).toContain('chatSession=created')
  })

  it('keeps the current BOT for a new project draft while preserving the project owner and prior conversation draft', async () => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    // 新建项目对话只能由负责人或成员发起，这里的设计 BOT 是项目成员。
    backend.api.loadProjectMembers.mockResolvedValue({ 'default:project': [{ id: 'default:project:designer', profileId: 'designer', addedAt: '2026-11-16T00:00:00Z' }] })
    window.history.replaceState(null, '', '#/projects/default/project?immersive=1&file=%2Fworkspace%2Fa.md&chatProfile=designer&chatSession=shared')
    render(<App />)
    await screen.findByText('designer 的历史消息')
    expect(screen.getByText('项目所属 BOT：开发 BOT（default）')).toBeTruthy()
    const beforeDetails = window.location.hash
    const draft = screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })
    fireEvent.change(draft, { target: { value: '核对归属后继续' } })
    openCompactDetails()
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).getByText('项目所属 BOT')).toBeTruthy()
    expect(within(details).getByText('开发 BOT（default）')).toBeTruthy()
    expect(within(details).getByText('对话 BOT')).toBeTruthy()
    fireEvent.click(within(details).getByRole('button', { name: '收起详情' }))
    expect(window.location.hash).toBe(beforeDetails)
    expect(draft).toHaveProperty('value', '核对归属后继续')
    expect(backend.api.createSession).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '新建对话', exact: true }))
    expect(parseRoute(window.location.hash)).toMatchObject({ profile: 'default', projectId: 'project', chatProfile: 'designer', file: '/workspace/a.md' })
    expect(parseRoute(window.location.hash).chatSession).toBeUndefined()
    expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('value', '')
    expect(screen.getByRole('combobox', { name: '选择新对话 BOT' })).toBeTruthy()
    expect(screen.getByText('项目所属 BOT：开发 BOT（default）')).toBeTruthy()
    act(() => window.history.back())
    await waitFor(() => expect(parseRoute(window.location.hash).chatSession).toBe('shared'))
    expect(screen.queryByRole('combobox', { name: '选择新对话 BOT' })).toBeNull()
    expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('value', '核对归属后继续')
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('opens an ordinary directory in immersive mode and creates its real-profile session there', async () => {
    window.history.replaceState(null, '', '#/files?profile=designer&path=%2Fwork%2Fdesign')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '沉浸式工作' }))
    await screen.findByLabelText('/work/design 沉浸工作区')
    expect(window.location.hash).toContain('cwd=%2Fwork%2Fdesign')
    expect(screen.queryByRole('navigation', { name: '主导航' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' }), { target: { value: '在当前目录开始' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(window.location.hash).toContain('chatSession=created'))
    expect(backend.api.createSession).toHaveBeenCalledWith('designer', { cwd: '/work/design' })
    expect(window.location.hash).toContain('#/files?')
    expect(backend.api.listProjects).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    expect(window.location.hash).not.toContain('immersive=1')
    expect(window.location.hash).toContain('path=%2Fwork%2Fdesign')
    expect(screen.getByRole('region', { name: '文件工作区' })).toBeTruthy()
  })

  it('returns to the origin route when exiting immersive mode entered from project list or quick access', async () => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default'
      ? [{ id: 'project', ownerProfile: 'default', name: '产品项目', description: '', color: '#345678', primaryPath: '/workspace', folderPaths: ['/workspace'], folders: 1, sessions: 0 }]
      : [])
    window.history.replaceState(null, '', '#/projects')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '沉浸式工作：产品项目' }))
    await screen.findByLabelText('产品项目 沉浸工作区')
    expect(window.location.hash).toContain('#/projects/default/project?immersive=1')
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    expect(window.location.hash).toBe('#/projects')
    expect(await screen.findByRole('region', { name: '项目清单' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '首页', exact: true }))
    await waitFor(() => expect(window.location.hash).toBe('#/home'))
    fireEvent.click(await screen.findByRole('button', { name: '进入 产品项目 沉浸式工作' }))
    await screen.findByLabelText('产品项目 沉浸工作区')
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    expect(window.location.hash).toBe('#/home')
  })

  it('remembers the last opened file per project across reloads', async () => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default'
      ? [{ id: 'project', ownerProfile: 'default', name: '产品项目', description: '', color: '#345678', primaryPath: '/workspace', folderPaths: ['/workspace'], folders: 1, sessions: 0 }]
      : [])
    window.history.replaceState(null, '', '#/projects')
    const first = render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '沉浸式工作：产品项目' }))
    await screen.findByLabelText('产品项目 沉浸工作区')
    fireEvent.click(await screen.findByRole('button', { name: 'a.md' }))
    await waitFor(() => expect(window.location.hash).toContain('file=%2Fworkspace%2Fa.md'))
    first.unmount()

    window.history.replaceState(null, '', '#/projects')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '沉浸式工作：产品项目' }))
    await screen.findByLabelText('产品项目 沉浸工作区')
    expect(window.location.hash).toContain('file=%2Fworkspace%2Fa.md')
    expect(await screen.findByText('磁盘原文')).toBeTruthy()
  })

  it('returns to the conversation when exiting immersive mode entered from a session chat', async () => {
    backend.api.getSessionSummary.mockResolvedValue({ id: 'shared', profile: 'default', title: '实现登录页面', preview: '开发进展', cwd: '/workspace', lastActive: 100 })
    backend.api.getProjectForCwd.mockResolvedValue({ id: 'project', ownerProfile: 'default', name: '产品项目', description: '', color: '#345678', primaryPath: '/workspace', folderPaths: ['/workspace'], folders: 1, sessions: 1 })
    window.history.replaceState(null, '', '#/sessions/default/shared')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '沉浸工作' }))
    await screen.findByLabelText('产品项目 沉浸工作区')
    expect(window.location.hash).toContain('#/projects/default/project?immersive=1')
    fireEvent.click(screen.getByRole('button', { name: '退出沉浸式工作模式' }))
    expect(window.location.hash).toBe('#/sessions/default/shared')
    fireEvent.click(screen.getByRole('button', { name: '项目', exact: true }))
    expect(window.location.hash).toBe('#/projects')
    expect(await screen.findByRole('region', { name: '项目清单' })).toBeTruthy()
  })

  it('restores a directory immersive deep link and exposes reconnect without leaving it', async () => {
    window.history.replaceState(null, '', '#/files?profile=designer&path=%2Fwork%2Fdesign&cwd=%2Fwork%2Fdesign&immersive=1&chatProfile=designer&chatSession=shared')
    const first = render(<App />)
    await screen.findByText('designer 的历史消息')
    expect(screen.getByLabelText('/work/design 沉浸工作区')).toBeTruthy()
    first.unmount()
    render(<App />)
    await screen.findByText('designer 的历史消息')
    act(() => { for (const callback of backend.stateHandlers) callback('closed') })
    expect(screen.getByRole('button', { name: '重新连接', exact: true })).toBeTruthy()
    expect(screen.getByText(/连接已中断，正在自动重连/)).toBeTruthy()
  })
})


it('waits for the file owner directory without promising the different chat BOT default', async () => {
  const workspace = deferred<{ cwd: string }>()
  // Bootstrap reads the default BOT's reference path before this route loads.
  backend.api.getWorkspacePath.mockResolvedValueOnce({ cwd: '/boot/reference' }).mockReturnValue(workspace.promise)
  window.history.replaceState(null, '', '#/files?profile=default&immersive=1&chatProfile=designer')
  render(<App />)
  const status = await screen.findByText(/正在读取文件工作目录/)
  expect(status.textContent).not.toContain('发送时使用 BOT 默认目录')
  expect(backend.api.createSession).not.toHaveBeenCalled()
  expect(backend.api.getWorkspacePath).toHaveBeenCalledWith('default')
  expect(backend.api.getWorkspacePath).not.toHaveBeenCalledWith('designer')
  await act(async () => workspace.resolve({ cwd: '/default/workspace' }))
  openCompactDetails()
  expect(within(screen.getByRole('region', { name: '会话详情' })).getByText('/default/workspace', { selector: 'code' })).toBeTruthy()
  expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('disabled', false)
  expect(backend.api.createSession).not.toHaveBeenCalled()
})

it('identifies a project without a working directory and preserves its draft when starting is refused', async () => {
  backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [{ ...project, primaryPath: undefined, folderPaths: [] }] : [])
  window.history.replaceState(null, '', '#/projects/default/project?immersive=1')
  render(<App />)
  const draft = await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })
  expect(screen.getByText(/项目工作目录暂不可用/)).toBeTruthy()
  const workspaceReadsBeforeSend = backend.api.getWorkspacePath.mock.calls.length
  fireEvent.change(draft, { target: { value: '补上项目位置后继续' } })
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await screen.findByText('请先在 Hermes 中为项目添加工作目录，再开始对话。')
  expect(draft).toHaveProperty('value', '补上项目位置后继续')
  expect(backend.api.createSession).not.toHaveBeenCalled()
  expect(backend.api.getWorkspacePath).toHaveBeenCalledTimes(workspaceReadsBeforeSend)
})

it('uses the file owner directory when an immersive deep link chooses a different chat profile', async () => {
  backend.api.getWorkspacePath.mockImplementation(async (profile: string) => ({ cwd: `/${profile}/workspace` }))
  window.history.replaceState(null, '', '#/files?profile=default&immersive=1&chatProfile=designer')
  render(<App />)
  await screen.findByLabelText('/default/workspace 沉浸工作区')
  const composer = screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })
  await waitFor(() => expect((composer as HTMLTextAreaElement).disabled).toBe(false))
  fireEvent.change(composer, { target: { value: '在当前可见的目录工作' } })
  expect(screen.getByText('文件所属 BOT：开发 BOT（default）')).toBeTruthy()
  const beforeDetails = window.location.hash
  openCompactDetails()
  const details = screen.getByRole('region', { name: '会话详情' })
  expect(within(details).getByText('文件所属 BOT')).toBeTruthy()
  expect(within(details).getByText('开发 BOT（default）')).toBeTruthy()
  expect(within(details).getByText('/default/workspace', { selector: 'code' })).toBeTruthy()
  fireEvent.click(within(details).getByRole('button', { name: '收起详情' }))
  expect(window.location.hash).toBe(beforeDetails)
  expect(composer).toHaveProperty('value', '在当前可见的目录工作')
  expect(backend.api.createSession).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledWith('designer', { cwd: '/default/workspace' }))
  expect(backend.api.getWorkspacePath).not.toHaveBeenCalledWith('designer')
})

describe('recent conversations open focused native details', () => {
  it.each(['#/home', '#/bots/designer', '#/sessions/default/shared', '#/projects/default/project'])('opens the same single detail from %s without a second list or session creation', async origin => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    backend.api.getRecentSessionProjects.mockImplementation(async (profile: string) => new Map(profile === 'default' ? [['shared', project.id]] : []))
    window.history.replaceState(null, '', origin)
    render(<App />)
    await ready()
    const recentList = within(screen.getByRole('region', { name: '快速访问' }))
    fireEvent.click(await recentList.findByRole('button', { name: '原生项目', exact: true }))
    fireEvent.click(await recentList.findByRole('button', { name: /实现登录页面/ }))
    await screen.findByText('default 的历史消息')
    expect(parseRoute(window.location.hash)).toMatchObject({ view: 'sessions', mode: 'single', layout: 'detail', profile: 'default', sessionId: 'shared' })
    expect(screen.getByRole('region', { name: '独立对话详情' })).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: '会话列表与筛选' })).toBeNull()
    expect(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' })).toBeTruthy()
    expect(backend.api.resumeSession).toHaveBeenCalledWith('default', 'shared')
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it.each(['#/home', '#/bots/designer', '#/groups', '#/projects/default/project'])('opens the exact owner group detail from %s', async origin => {
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
    backend.api.listGroups.mockImplementation(async (profile: string) => groups.filter(group => group.ownerProfile === profile).map(group => ({ ...group, updatedAt: 500 })))
    window.history.replaceState(null, '', origin)
    render(<App />)
    await ready()
    fireEvent.click(await within(screen.getByRole('region', { name: '快速访问' })).findByRole('button', { name: /设计评审群/ }))
    await screen.findByText('designer 群聊消息')
    expect(parseRoute(window.location.hash)).toMatchObject({ view: 'sessions', mode: 'group', layout: 'detail', profile: 'designer', groupId: 'planning' })
    expect(screen.queryByRole('complementary', { name: '会话列表与筛选' })).toBeNull()
    expect(backend.api.groupLog).toHaveBeenCalledWith('designer', 'planning')
    expect(backend.api.createSession).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('textbox', { name: '发送群聊消息' }), { target: { value: '留给这个群的草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '全部对话' }))
    expect(screen.getByRole('complementary', { name: '会话列表与筛选' })).toBeTruthy()
    fireEvent.click(await within(screen.getByRole('region', { name: '快速访问' })).findByRole('button', { name: /设计评审群/ }))
    expect(await screen.findByRole('textbox', { name: '发送群聊消息' })).toHaveProperty('value', '留给这个群的草稿')
  })

  it('returns from detail via primary navigation to the previous filtered browse and restores each chat draft', async () => {
    window.history.replaceState(null, '', '#/sessions/designer/shared?profile=designer&q=设计')
    render(<App />)
    await screen.findByText('designer 的历史消息')
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' }), { target: { value: '设计草稿' } })
    const browseHash = window.location.hash
    fireEvent.click(await within(screen.getByRole('region', { name: '快速访问' })).findByRole('button', { name: /实现登录页面/ }))
    await screen.findByText('default 的历史消息')
    fireEvent.change(screen.getByRole('textbox', { name: '发送消息给 开发 BOT' }), { target: { value: '开发草稿' } })
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '对话', exact: true }))
    expect(window.location.hash).toBe(browseHash)
    expect(within(list()).getByRole('textbox', { name: '搜索会话' })).toHaveProperty('value', '设计')
    expect(screen.getByRole('textbox', { name: '发送消息给 设计 BOT' })).toHaveProperty('value', '设计草稿')
    fireEvent.click(await within(screen.getByRole('region', { name: '快速访问' })).findByRole('button', { name: /实现登录页面/ }))
    expect(await screen.findByRole('textbox', { name: '发送消息给 开发 BOT' })).toHaveProperty('value', '开发草稿')
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('restores a focused conversation file deep link as a read-only preview', async () => {
    backend.api.getSessionSummary.mockResolvedValue({ ...sessionRows.default[0], cwd: '/workspace' })
    backend.api.getProjectForCwd.mockResolvedValue(project)
    window.history.replaceState(null, '', '#/sessions/default/shared?layout=detail&file=%2Fworkspace%2Fa.md')
    render(<App />)
    await screen.findByRole('textbox', { name: '查看文件 /workspace/a.md' }, { timeout: 3000 })
    await screen.findByText('磁盘原文')
    expect(screen.getByRole('region', { name: '独立对话详情' })).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: '会话列表与筛选' })).toBeNull()
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(backend.api.readFileContent).toHaveBeenCalled()
  })
})

it('returns from a focused conversation file to the same browse layout without a prompt', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  backend.api.getSessionSummary.mockResolvedValue({ ...sessionRows.default[0], cwd: '/workspace' })
  backend.api.getProjectForCwd.mockResolvedValue(project)
  const browse = '#/sessions/default/shared?file=%2Fworkspace%2Fa.md'
  window.history.replaceState(null, '', browse)
  render(<App />)
  await screen.findByText('磁盘原文')
  act(() => { window.location.hash = '#/sessions/default/shared?layout=detail&file=%2Fworkspace%2Fa.md' })
  await screen.findByRole('region', { name: '独立对话详情' })
  fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '对话', exact: true }))
  expect(window.location.hash).toBe(browse)
  expect(screen.getByRole('complementary', { name: '会话列表与筛选' })).toBeTruthy()
  expect(confirm).not.toHaveBeenCalled()
  expect(backend.api.writeFile).not.toHaveBeenCalled()
})

it('enters the project immersive workspace from the conversation top bar with the same conversation, and offers nothing for a non-project one', async () => {
  nativeContextFixtures()
  window.history.replaceState(null, '', '#/sessions/designer/shared?profile=designer')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '沉浸工作' }))
  await waitFor(() => expect(parseRoute(window.location.hash)).toMatchObject({
    view: 'projects', projectId: 'native-designer', immersive: true, chatProfile: 'designer', chatSession: 'shared',
  }))
  expect(screen.queryByRole('button', { name: '沉浸工作' })).toBeNull()
  expect(backend.api.createSession).not.toHaveBeenCalled()
  expect(backend.api.submit).not.toHaveBeenCalled()
  cleanup()
  backend.api.getProjectForCwd.mockResolvedValue(null)
  window.history.replaceState(null, '', '#/sessions/designer/shared?profile=designer')
  render(<App />)
  await screen.findByRole('heading', { name: 'designer 的完整标题' })
  await waitFor(() => expect(backend.api.getProjectForCwd).toHaveBeenCalled())
  expect(screen.queryByRole('button', { name: '沉浸工作' })).toBeNull()
})

describe('creating a project from the project list', () => {
  const fresh = { id: 'p_new', ownerProfile: 'default', name: '新项目', description: '', folders: 1, sessions: 0, color: '#345678', primaryPath: '/work/new', folderPaths: ['/work/new'] }
  const fill = async () => {
    window.history.replaceState(null, '', '#/projects')
    render(<App />)
    await ready()
    fireEvent.click(await screen.findByRole('button', { name: '新建项目' }))
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '新项目' } })
    fireEvent.click(screen.getByRole('button', { name: '选择文件夹' }))
    await waitFor(() => expect((screen.getByRole('button', { name: '选择当前文件夹' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '选择当前文件夹' }))
    fireEvent.click(screen.getByRole('button', { name: '创建项目' }))
  }
  beforeEach(() => {
    backend.api.assertDirectory.mockResolvedValue(undefined); backend.api.listProjects.mockResolvedValue([])
    Object.assign(backend.api, { browseDirectory: vi.fn(async () => ({ path: '/work/new', folders: [] })) })
  })

  it('enters the new native project and keeps it in the list', async () => {
    backend.api.createProject.mockResolvedValue(fresh)
    await fill()
    await waitFor(() => expect(parseRoute(window.location.hash).projectId).toBe('p_new'))
    expect(parseRoute(window.location.hash).profile).toBe('default')
    expect(screen.queryByRole('dialog', { name: '新建项目' })).toBeNull()
    expect(await screen.findByRole('heading', { name: '新项目' })).toBeTruthy()
    expect(backend.api.createProject).toHaveBeenCalledExactlyOnceWith({ owner: 'default', name: '新项目', path: '/work/new', description: '' })
  })

  it('adopts a project whose receipt was lost instead of submitting again', async () => {
    backend.api.createProject.mockImplementation(async () => {
      backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [fresh] : [])
      throw new Error('timeout')
    })
    await fill()
    await waitFor(() => expect(parseRoute(window.location.hash).projectId).toBe('p_new'))
    expect(backend.api.createProject).toHaveBeenCalledOnce()
  })

  it('keeps the dialog and explains a folder that already belongs to a project', async () => {
    backend.api.createProject.mockRejectedValue(new Error("folder already belongs to project 'old' (p_old)"))
    await fill()
    expect((await screen.findByRole('alert')).textContent).toContain('已经是另一个项目的主目录')
    expect(screen.getByRole('dialog', { name: '新建项目' })).toBeTruthy()
    expect(parseRoute(window.location.hash).projectId).toBeUndefined()
  })
})

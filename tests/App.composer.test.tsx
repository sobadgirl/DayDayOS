// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The App, real composer/model adapters and conversation controller are exercised;
// only native transport and startup data are isolated in this test.
const backend = vi.hoisted(() => {
  const events = new Set<(event: unknown) => void>(), states = new Set<(state: string) => void>()
  const api = Object.fromEntries(['getSessionSummary', 'getProjectForCwd', 'listBots', 'listSessions', 'listSessionPage', 'listProjects', 'listGroups', 'getWorkspacePath', 'listBoards', 'loadProjectMembers', 'resumeSession', 'createSession', 'history', 'submit', 'getProjectBoard', 'listFiles', 'readFileContent', 'writeFile', 'getBoard', 'interrupt', 'getSessionStatus', 'groupLog', 'sendGroupMessage'].map(name => [name, vi.fn()]))
  const gateway = { state: 'open', connect: vi.fn(async () => { for (const fn of states) fn('open') }), close: vi.fn(), request: vi.fn(),
    onEvent: vi.fn((fn: (event: unknown) => void) => { events.add(fn); return () => events.delete(fn) }),
    onState: vi.fn((fn: (state: string) => void) => { states.add(fn); return () => states.delete(fn) }) }
  return { api, gateway, events, states }
})
vi.mock('../src/services/gateway/client', () => ({ gatewayConfigFromEnv: () => ({}), HermesLiteGateway: class { constructor() { return backend.gateway } } }))
vi.mock('../src/services/gateway/domain-api', () => ({ HermesDomainApi: class { constructor() { return backend.api } } }))
vi.mock('../src/services/auth', async original => ({ ...await original<typeof import('../src/services/auth')>(), currentHermesUser: vi.fn(async () => true), listAuthProviders: vi.fn(async () => []), logoutHermes: vi.fn(async () => undefined), passwordLogin: vi.fn(async () => undefined) }))
vi.mock('../src/services/plugin-health', async original => ({ ...await original<typeof import('../src/services/plugin-health')>(), checkPluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })) }))
import { App } from '../src/app/App'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const catalog = { pairs: [['/goal', '设定目标'], ['/new', '新建会话'], ['/model', '选择模型'], ['/reasoning', '推理强度'], ['/design-review', '设计审阅']], canon: { '/goal': '/goal', '/new': '/new', '/model': '/model', '/reasoning': '/reasoning' }, commands: { '/goal': { argument_mode: 'mixed' } }, sub: {}, skills: { '/design-review': {} } }
function nativeResponse(method: string, params: Record<string, unknown> = {}) {
  if (method === 'commands.catalog') return catalog
  if (method === 'complete.slash' || method === 'complete.path') return { items: [] }
  if (method === 'model.options') return { providers: [{ slug: 'configured', name: '原生服务商', models: ['Claude'] }] }
  if (method === 'session.resume') return { session_id: params.session_id, revision: 9, execution_generation: 3 }
  if (method === 'session.mutate') return { session_id: params.session_id, operation: params.operation, status: 'applied', revision: 10, ...(params.payload as object) }
  if (method === 'command.dispatch') return { type: 'skill', name: 'design-review', message: 'EXPANDED_NATIVE_SKILL\n审阅首页', display: '/design-review 审阅首页' }
  throw new Error(`Unexpected native method: ${method}`)
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { resolve, promise } }
function input() { return screen.getByRole('textbox', { name: '发送消息给 设计 BOT' }) as HTMLTextAreaElement }
async function open(hash = '#/sessions/designer/shared?profile=designer&q=登录') {
  window.history.replaceState(null, '', hash); render(<App />)
  await screen.findByRole('button', { name: '工作台已连接' })
  await waitFor(() => expect(input().disabled).toBe(false))
  await waitFor(() => expect(backend.gateway.request).toHaveBeenCalledWith('commands.catalog', expect.objectContaining({ profile: 'designer' })))
}
function send(text: string) { fireEvent.change(input(), { target: { value: text } }); fireEvent.click(screen.getByRole('button', { name: '发送', exact: true })) }

beforeEach(() => {
  vi.resetAllMocks(); clearConversationDrafts()
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  backend.gateway.connect.mockImplementation(async () => { for (const fn of backend.states) fn('open') })
  backend.gateway.request.mockImplementation(async (method: string, params: Record<string, unknown>) => nativeResponse(method, params))
  backend.api.listBots.mockResolvedValue([{ id: 'designer', name: '设计 BOT', group: '产品部', subtitle: '设计', description: '设计界面', emoji: 'D', accent: '#765432', online: true, lastSeen: '' }])
  const sessions = [{ id: 'shared', profile: 'designer', title: '设计登录页面', preview: '', lastActive: 100 }]
  backend.api.listSessions.mockResolvedValue(sessions); backend.api.listSessionPage.mockResolvedValue({ sessions, total: 1 })
  backend.api.getProjectForCwd.mockResolvedValue(null)
  backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => {
    const row = (await backend.api.listSessions(profile)).find((item: { id: string; profile: string }) => item.id === id && item.profile === profile)
    if (row) return row
    for (let i = backend.api.createSession.mock.calls.length - 1; i >= 0; i--) {
      const [owner, options] = backend.api.createSession.mock.calls[i]
      if (owner !== profile || backend.api.createSession.mock.results[i]?.type !== 'return') continue
      const created = await backend.api.createSession.mock.results[i].value
      if (created?.storedSessionId === id) return { id, profile, title: options?.title ?? '未命名会话', preview: '', cwd: options?.cwd, source: 'gui' }
    }
    throw new Error(`No native metadata fixture for ${profile}:${id}`)
  })
  backend.api.listProjects.mockResolvedValue([]); backend.api.listGroups.mockResolvedValue([]); backend.api.listBoards.mockResolvedValue([])
  backend.api.getWorkspacePath.mockResolvedValue({ cwd: '/designer/workspace' }); backend.api.listFiles.mockResolvedValue([])
  backend.api.loadProjectMembers.mockResolvedValue({})
  backend.api.resumeSession.mockImplementation(async (_profile: string, id: string) => ({ sessionId: `runtime-${id}`, storedSessionId: id, running: false, messages: [{ id: 'history', role: 'assistant', text: '原生历史' }] }))
  backend.api.createSession.mockResolvedValue({ sessionId: 'runtime-created', storedSessionId: 'created' })
  backend.api.submit.mockResolvedValue(undefined); backend.api.history.mockResolvedValue([]); backend.api.getSessionStatus.mockResolvedValue({ running: false })
})
afterEach(() => { cleanup(); clearConversationDrafts(); vi.restoreAllMocks() })

describe('App native composer integration', () => {
  it('completes a teammate and submits once in the current session with a separate agent prompt', async () => {
    const [owner] = await backend.api.listBots()
    backend.api.listBots.mockResolvedValue([owner, { ...owner, id: 'mini', name: '小助手' }])
    await open()
    fireEvent.click(screen.getByTitle('提及 BOT 或引用文件'))
    fireEvent.click(await screen.findByRole('option', { name: /@mini.*小助手/ }))
    expect(input().value).toBe('@mini ')
    expect(backend.api.submit).not.toHaveBeenCalled()
    send('@mini 请帮忙核对')
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledExactlyOnceWith(
      'designer', 'runtime-shared', '@mini 请帮忙核对', { apiText: expect.stringContaining('agent profile "mini"') }
    ))
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })
  it('/new opens a draft in the same BOT/filter without creating or submitting a backend conversation', async () => {
    await open(); send('/new')
    await waitFor(() => expect(window.location.hash).toBe('#/sessions/designer/new?profile=designer&q=%E7%99%BB%E5%BD%95'))
    expect(input().value).toBe(''); expect(backend.api.createSession).not.toHaveBeenCalled(); expect(backend.api.submit).not.toHaveBeenCalled()
    expect(backend.gateway.request.mock.calls.some(call => call[0] === 'command.dispatch')).toBe(false)
  })
  it('carries a new title through the draft into exactly one native creation', async () => {
    await open()
    send('/new 本周设计评审')
    await screen.findByText(/新会话标题：本周设计评审/)
    expect(backend.api.createSession).not.toHaveBeenCalled()
    send('开始核对')
    await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledWith('designer', expect.objectContaining({ title: '本周设计评审' })))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-created', '开始核对'))
    expect(backend.api.createSession).toHaveBeenCalledTimes(1)
  })
  it('creates the selected BOT session first and kicks off a goal only from the native send directive', async () => {
    const kickoff = deferred<undefined>()
    backend.api.submit.mockReturnValue(kickoff.promise)
    backend.gateway.request.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'slash.exec') return { type: 'send', message: 'ping', notice: 'Goal set: ping' }
      return nativeResponse(method, params)
    })
    await open('#/sessions/designer/new?profile=designer')
    send('/goal ping')
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledExactlyOnceWith('designer', 'runtime-created', 'ping'))
    expect(backend.api.createSession).toHaveBeenCalledTimes(1)
    expect(backend.gateway.request.mock.calls.filter(([method]) => method === 'slash.exec')).toEqual([['slash.exec', { profile: 'designer', session_id: 'runtime-created', command: 'goal ping' }]])
    const log = within(screen.getByRole('region', { name: '对话记录' }))
    expect(log.getByText('Goal set: ping')).toBeTruthy()
    expect(log.getByText('goal').getAttribute('data-ref')).toBe('command')
    expect(log.getByText('ping')).toBeTruthy()
    await act(async () => kickoff.resolve(undefined))
    await waitFor(() => expect(input().value).toBe(''))
  })
  it('shows a first command result without submitting a prompt, then reuses its runtime', async () => {
    backend.gateway.request.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'slash.exec') return { type: 'exec', output: 'No active goal' }
      return nativeResponse(method, params)
    })
    await open('#/sessions/designer/new?profile=designer')
    send('/goal status')
    await screen.findByText('No active goal')
    await waitFor(() => expect(input().value).toBe(''))
    expect(backend.api.submit).not.toHaveBeenCalled()
    send('继续测试')
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-created', '继续测试'))
    expect(backend.api.createSession).toHaveBeenCalledTimes(1)
  })
  it.each(['/session_id', '/session-id'])('rejects the removed spelling %s without executing or submitting', async text => {
    await open()
    send(text)
    await screen.findByText(/不会作为普通消息发送/)
    expect(input().value).toBe(text)
    expect(backend.api.submit).not.toHaveBeenCalled()
    expect(backend.gateway.request.mock.calls.some(([method]) => ['session.status', 'slash.exec', 'command.dispatch'].includes(method))).toBe(false)
  })
  it('shows the official status from the active runtime even if the catalog omits the action', async () => {
    backend.gateway.request.mockImplementation(async (method: string, params: Record<string, unknown>) =>
      method === 'session.status' ? { output: 'Current session · native-key-19' } : nativeResponse(method, params))
    await open()
    send('/status')
    await screen.findByText(/Current session · native-key-19/)
    expect(backend.gateway.request).toHaveBeenCalledWith('session.status', { profile: 'designer', session_id: 'runtime-shared' })
    expect(backend.api.submit).not.toHaveBeenCalled()
  })
  it('queues the argument only on an idle session, preserving the slash draft until submit', async () => {
    await open()
    send('/q 核对历史')
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-shared', '核对历史'))
    expect(backend.api.submit).toHaveBeenCalledTimes(1)
  })
  it('expands a skill against the actual runtime owner and shows the original invocation while sending native content', async () => {
    const submission = deferred<undefined>(); backend.api.submit.mockReturnValue(submission.promise)
    await open(); send('/design-review 审阅首页')
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-shared', 'EXPANDED_NATIVE_SKILL\n审阅首页'))
    expect(backend.gateway.request).toHaveBeenCalledWith('command.dispatch', { profile: 'designer', session_id: 'runtime-shared', name: 'design-review', arg: '审阅首页' })
    expect(within(screen.getByRole('region', { name: '对话记录' })).getByText('/design-review 审阅首页')).toBeTruthy()
    expect(screen.queryByText(/EXPANDED_NATIVE_SKILL/)).toBeNull()
    expect(input().value).toBe('/design-review 审阅首页')
    await act(async () => submission.resolve(undefined)); await waitFor(() => expect(input().value).toBe(''))
  })
  it('retains the typed skill on native expansion refusal and never sends it as an ordinary prompt', async () => {
    backend.gateway.request.mockImplementation(async (method: string) => { if (method === 'command.dispatch') throw new Error('unknown command'); return nativeResponse(method) })
    await open(); send('/design-review 审阅首页')
    await screen.findByText('unknown command')
    expect(input().value).toBe('/design-review 审阅首页'); expect(backend.api.submit).not.toHaveBeenCalled()
    expect(window.location.hash).toContain('/sessions/designer/shared')
  })
  it('chooses a model for a new draft without writing config and includes model/provider only when creating its conversation', async () => {
    await open('#/sessions/designer/new?profile=designer')
    fireEvent.change(input(), { target: { value: '/model Cla' } })
    fireEvent.click(await screen.findByRole('option', { name: /Claude/ }))
    expect(input().value.trim()).toBe('/model Claude --provider configured')
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.gateway.request.mock.calls.some(call => ['config.set', 'session.mutate'].includes(call[0]))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(input().value).toBe(''))
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.gateway.request.mock.calls.some(call => ['config.set', 'session.mutate'].includes(call[0]))).toBe(false)
    send('开始设计')
    await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledWith('designer', { cwd: '/designer/workspace', model: 'Claude', provider: 'configured' }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-created', '开始设计'))
  })
  it('applies a reasoning command only on send against the actual runtime without sending a chat prompt', async () => {
    await open()
    fireEvent.change(input(), { target: { value: '/reasoning ultra' } })
    expect(backend.gateway.request.mock.calls.some(call => call[0] === 'session.mutate')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.gateway.request).toHaveBeenCalledWith('session.mutate', expect.objectContaining({
      profile: 'designer', session_id: 'runtime-shared', operation: 'reasoning', payload: { effort: 'ultra' }, expected_revision: 9, expected_generation: 3
    })))
    await waitFor(() => expect(input().value).toBe(''))
    expect(backend.api.submit).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('keeps new-conversation reasoning local until the first real message creates its native session', async () => {
    await open('#/sessions/designer/new?profile=designer'); send('/reasoning ultra')
    await waitFor(() => expect(input().value).toBe(''))
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.gateway.request.mock.calls.some(call => ['config.set', 'session.mutate'].includes(call[0]))).toBe(false)
    send('按这个强度开始设计')
    await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledWith('designer', { cwd: '/designer/workspace', reasoning: 'ultra' }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-created', '按这个强度开始设计'))
  })
  it('keeps a first skill draft in the created session if native expansion fails, then retries the same runtime', async () => {
    let fail = true
    backend.gateway.request.mockImplementation(async (method: string) => { if (method === 'command.dispatch' && fail) throw new Error('技能暂时不可用'); return nativeResponse(method) })
    await open('#/sessions/designer/new?profile=designer'); send('/design-review 审阅首页')
    await waitFor(() => expect(window.location.hash).toBe('#/sessions/designer/created?profile=designer'))
    await waitFor(() => expect(backend.gateway.request).toHaveBeenCalledWith('command.dispatch', { profile: 'designer', session_id: 'runtime-created', name: 'design-review', arg: '审阅首页' }))
    expect(input().value).toBe('/design-review 审阅首页'); expect(backend.api.submit).not.toHaveBeenCalled()
    await screen.findByText('技能暂时不可用')
    fail = false; fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledWith('designer', 'runtime-created', 'EXPANDED_NATIVE_SKILL\n审阅首页'))
    expect(backend.api.createSession).toHaveBeenCalledTimes(1)
  })
  it('cancels an in-flight skill expansion after reconnect identity changes without sending the late result', async () => {
    const expansion = deferred<unknown>()
    backend.gateway.request.mockImplementation(async (method: string) => method === 'command.dispatch' ? expansion.promise : nativeResponse(method))
    await open(); send('/design-review 审阅首页')
    await waitFor(() => expect(backend.gateway.request.mock.calls.some(call => call[0] === 'command.dispatch')).toBe(true))
    act(() => { for (const fn of backend.states) fn('closed') })
    fireEvent.click(await screen.findByRole('button', { name: '重新连接', exact: true }))
    await screen.findByRole('button', { name: '工作台已连接' })
    await act(async () => expansion.resolve(nativeResponse('command.dispatch')))
    await screen.findByText('登录或连接已变化，本次发送已取消。')
    expect(backend.api.submit).not.toHaveBeenCalled(); expect(input().value).toBe('/design-review 审阅首页')
  })
})

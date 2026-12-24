// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Exercise the real App, file editor, reference adapter and conversation drafts.
// Only the native transport/data boundary is replaced by isolated fixtures.
const backend = vi.hoisted(() => {
  const events = new Set<(event: unknown) => void>(), states = new Set<(state: string) => void>()
  const api = Object.fromEntries(['getSessionSummary', 'getProjectForCwd', 'listBots', 'listSessions', 'listSessionPage', 'listProjects', 'listGroups', 'getWorkspacePath', 'listBoards', 'loadProjectMembers', 'resumeSession', 'createSession', 'history', 'submit', 'getProjectBoard', 'listFiles', 'readFileContent', 'writeFile', 'getBoard', 'interrupt', 'getSessionStatus', 'groupLog', 'sendGroupMessage', 'getRecentSessionProjects', 'getRecentSessionWindow'].map(name => [name, vi.fn()]))
  const gateway = { state: 'open', connect: vi.fn(), close: vi.fn(), request: vi.fn(),
    onEvent: vi.fn((fn: (event: unknown) => void) => { events.add(fn); return () => events.delete(fn) }),
    onState: vi.fn((fn: (state: string) => void) => { states.add(fn); return () => states.delete(fn) }) }
  return { api, gateway, events, states }
})
vi.mock('../src/services/gateway/client', () => ({ gatewayConfigFromEnv: () => ({}), HermesLiteGateway: class { constructor() { return backend.gateway } } }))
vi.mock('../src/services/gateway/domain-api', () => ({ HermesDomainApi: class { constructor() { return backend.api } } }))
vi.mock('../src/services/auth', async original => ({ ...await original<typeof import('../src/services/auth')>(), currentHermesUser: vi.fn(async () => true), listAuthProviders: vi.fn(async () => []), logoutHermes: vi.fn(async () => undefined), passwordLogin: vi.fn(async () => undefined) }))
vi.mock('../src/services/plugin-health', async original => ({ ...await original<typeof import('../src/services/plugin-health')>(), checkPluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })) }))
import { EditorView } from '@codemirror/view'
import { App } from '../src/app/App'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const path = '/workspace/资料 方案.md'
const reference = '@file:`资料 方案.md` '
const project = { id: 'project', ownerProfile: 'default', name: '原生项目', primaryPath: '/workspace', folders: 1, sessions: 2, description: '', color: '' }
const rows = ['default', 'designer'].map(profile => ({ id: 'shared', profile, title: `${profile} 的项目讨论`, preview: '', cwd: '/workspace', lastActive: 100, messageCount: 1 }))
// 项目详情只做展示；文件引用到对话的流程在项目工作区（沉浸模式）中进行。
const projectHash = (profile?: string) => `#/projects/default/project?immersive=1&file=${encodeURIComponent(path)}${profile ? `&chatProfile=${profile}&chatSession=shared` : ''}`
const directoryHash = (root: string, includeCwd = true) => `#/files?profile=default&path=${encodeURIComponent(root)}${includeCwd ? `&cwd=${encodeURIComponent(root)}` : ''}&file=${encodeURIComponent(`${root}/资料 方案.md`)}&immersive=1`
function draft(profile = 'designer') { return screen.getByRole<HTMLTextAreaElement>('textbox', { name: `发送消息给 ${profile === 'designer' ? '设计' : '开发'} BOT` }) }
const clickReference = () => fireEvent.click(screen.getByRole('button', { name: '加入对话', exact: true }))
const completions = () => backend.gateway.request.mock.calls.filter(([method]) => method === 'complete.path')
function nativeResponse(method: string) {
  if (method === 'commands.catalog') return { pairs: [], canon: {}, commands: {}, sub: {}, skills: {} }
  if (method === 'complete.path') return { items: [{ text: '@file:资料 方案.md' }] }
  if (method === 'complete.slash') return { items: [] }
  if (method === 'model.options') return { providers: [] }
  throw new Error(`Unexpected native method: ${method}`)
}
// 沉浸工作区的实时编辑器是 CodeMirror，它在 jsdom 里测量文本需要 Range 的几何方法。
Range.prototype.getClientRects ??= function () { return { length: 0, item: () => null, [Symbol.iterator]: function* () { /* 无 */ } } as unknown as DOMRectList }
Range.prototype.getBoundingClientRect ??= function () { return new DOMRect() }
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { resolve, promise } }
async function open(hash = projectHash('designer'), profile = 'designer') {
  window.history.replaceState(null, '', hash); render(<App />)
  if (!hash.includes('immersive=1')) await screen.findByText('已连接 Hermes', { selector: '.connection-pill' })
  // 会话文件区按只读打开，沉浸工作区默认可编辑，均由 CodeMirror 按需加载。
  await waitFor(() => expect(screen.queryByRole('textbox', { name: /^(查看|编辑)文件 .*资料 方案\.md$/ })).not.toBeNull(), { timeout: 5000 })
  await waitFor(() => expect(draft(profile).disabled).toBe(false))
  await waitFor(() => expect((screen.getByRole('button', { name: '加入对话' }) as HTMLButtonElement).disabled).toBe(false))
}
async function navigate(hash: string) {
  act(() => { window.history.replaceState(null, '', hash); window.dispatchEvent(new HashChangeEvent('hashchange')) })
}
function expectNoWrite() {
  expect(backend.api.submit).not.toHaveBeenCalled()
  expect(backend.api.createSession).not.toHaveBeenCalled()
  expect(backend.api.writeFile).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.resetAllMocks(); clearConversationDrafts()
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  backend.gateway.connect.mockImplementation(async () => { for (const fn of backend.states) fn('open') })
  backend.gateway.request.mockImplementation(async (method: string) => nativeResponse(method))
  backend.api.listBots.mockResolvedValue([
    { id: 'default', name: '开发 BOT', group: '产品部', subtitle: '开发', description: '实现功能', emoji: 'D', accent: '#345678', online: true, lastSeen: '' },
    { id: 'designer', name: '设计 BOT', group: '产品部', subtitle: '设计', description: '设计界面', emoji: 'A', accent: '#765432', online: true, lastSeen: '' },
  ])
  backend.api.listSessions.mockImplementation(async (profile: string) => rows.filter(row => row.profile === profile))
  backend.api.listSessionPage.mockImplementation(async (profile: string) => ({ sessions: rows.filter(row => row.profile === profile), total: 1 }))
  backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => {
    const row = rows.find(item => item.profile === profile && item.id === id)
    if (row) return row
    if (id === 'created') return { id, profile, title: '新讨论', preview: '', cwd: '/workspace', source: 'gui' }
    throw new Error(`No metadata fixture for ${profile}:${id}`)
  })
  backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [project] : [])
  backend.api.getProjectForCwd.mockResolvedValue(project)
  backend.api.getRecentSessionProjects.mockResolvedValue(new Map([['shared', project]]))
  backend.api.getRecentSessionWindow.mockResolvedValue([])
  backend.api.listGroups.mockResolvedValue([]); backend.api.listBoards.mockResolvedValue([]); backend.api.loadProjectMembers.mockResolvedValue({})
  backend.api.getWorkspacePath.mockResolvedValue({ cwd: '/workspace' })
  backend.api.getProjectBoard.mockResolvedValue({ id: 'project', label: '原生项目', sessionCount: 2, previewSessions: [], lanes: [{ id: 'native', label: 'worktree', sessions: rows }] })
  backend.api.listFiles.mockResolvedValue([{ name: '资料 方案.md', path, kind: 'file', meta: '1 KB' }])
  backend.api.readFileContent.mockImplementation(async (filePath: string) => ({ path: filePath, text: '# 已保存材料\n\n正文仍在磁盘文件中。', binary: false, truncated: false }))
  backend.api.resumeSession.mockImplementation(async (profile: string, id: string) => ({ sessionId: `runtime-${profile}-${id}`, storedSessionId: id, running: false, cwd: '/workspace', messages: [{ id: `history-${profile}`, role: 'assistant', text: `${profile} 原生历史` }] }))
  backend.api.createSession.mockResolvedValue({ sessionId: 'runtime-created', storedSessionId: 'created' })
  backend.api.submit.mockResolvedValue(undefined); backend.api.history.mockResolvedValue([]); backend.api.getSessionStatus.mockResolvedValue({ running: false })
})
afterEach(() => { cleanup(); clearConversationDrafts(); vi.restoreAllMocks() })

describe('App opened file to native conversation draft', () => {
  it('offers move only in a project file tree and names the project and owner to the plugin', async () => {
    const requests: { url: string; body: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, body: String(init?.body ?? '') })
      return { ok: false, status: 404, json: async () => ({ detail: 'Not Found' }) } as Response
    }))
    await open()
    fireEvent.keyDown(screen.getAllByRole('button', { name: '资料 方案.md' })[0].parentElement!.querySelector('.hl-file-tree-menu')!, { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '移动到…' }))
    fireEvent.change(await screen.findByLabelText('新位置'), { target: { value: '归档/方案.md' } })
    fireEvent.click(screen.getByRole('button', { name: '预览' }))
    await screen.findByText(/没有启用 daydayos 插件/)
    // 打开项目时还会由客户端触发三类独立对账（reconcile/index、dbase、trash）；这里只看移动请求。
    expect(requests.some(item => item.url === '/api/plugins/daydayos/projects/project/docs/reconcile/index')).toBe(true)
    expect(requests.some(item => item.url === '/api/plugins/daydayos/projects/project/docs/reconcile/dbase')).toBe(true)
    expect(requests.some(item => item.url === '/api/plugins/daydayos/projects/project/docs/reconcile/trash')).toBe(true)
    const request = requests.find(item => item.url.includes('/api/plugins/') && !item.url.includes('/docs/'))!
    expect(request.url).toBe('/api/plugins/daydayos/projects/project/move/preview')
    expect(JSON.parse(request.body)).toEqual({ owner: 'default', source: path, target: '/workspace/归档/方案.md' })
    vi.unstubAllGlobals()
  })

  it('does not offer move outside a project', async () => {
    await open(directoryHash('/workspace'), 'default')
    fireEvent.contextMenu(screen.getAllByRole('button', { name: '资料 方案.md' })[0])
    expect(screen.queryByRole('menuitem', { name: '移动到…' })).toBeNull()
  })

  it('checks the actual cross-owner runtime, retains the draft and adds only a quoted token without sending', async () => {
    await open()
    fireEvent.change(draft(), { target: { value: '请核对材料中的结论' } }); clickReference()
    await waitFor(() => expect(draft().value).toBe(`请核对材料中的结论\n\n${reference}`))
    const chip = draft().querySelector<HTMLElement>('[data-ref-kind="file"]')
    expect(chip?.dataset.refId).toBe('资料 方案.md')
    expect(chip?.textContent).toBe('资料 方案.md')
    expect(backend.gateway.request).toHaveBeenCalledWith('complete.path', { profile: 'designer', session_id: 'runtime-designer-shared', cwd: '/workspace', word: `@file:${path}` })
    expect(backend.api.readFileContent).toHaveBeenCalledWith(path, 'default')
    expect(draft().value).not.toContain('正文仍在磁盘文件中')
    await waitFor(() => expect(document.activeElement).toBe(draft()))
    expectNoWrite()
  })

  it('refuses an unconfirmed cross-owner file instead of trusting the owner file read', async () => {
    backend.gateway.request.mockImplementation(async (method: string) => method === 'complete.path' ? { items: [] } : nativeResponse(method))
    await open(); fireEvent.change(draft(), { target: { value: '保留我的问题' } }); clickReference()
    await screen.findByText(/Hermes 未能在当前对话中确认这个文件/)
    expect(draft().value).toBe('保留我的问题'); expect(completions()).toHaveLength(1); expectNoWrite()
  })

  it('uses the current stored conversation file panel without changing its cwd', async () => {
    await open(`#/sessions/designer/shared?file=${encodeURIComponent(path)}`)
    clickReference()
    await waitFor(() => expect(draft().value).toBe(reference))
    expect(backend.api.readFileContent).toHaveBeenCalledWith(path, 'designer')
    expect(backend.gateway.request).toHaveBeenCalledWith('complete.path', { profile: 'designer', session_id: 'runtime-designer-shared', cwd: '/workspace', word: `@file:${path}` })
    expect(window.location.hash).toBe(`#/sessions/designer/shared?file=${encodeURIComponent(path)}`)
    expectNoWrite()
  })

  it('prepares a new project draft without native creation and sends its token only on explicit send', async () => {
    await open(projectHash(), 'default')
    fireEvent.change(draft('default'), { target: { value: '依据材料继续工作' } }); clickReference()
    await waitFor(() => expect(draft('default').value).toBe(`依据材料继续工作\n\n${reference}`))
    expect(completions()).toHaveLength(0); expectNoWrite()
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledExactlyOnceWith('default', { cwd: '/workspace' }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledExactlyOnceWith('default', 'runtime-created', `依据材料继续工作\n\n${reference.trimEnd()}`))
    expect(backend.api.writeFile).not.toHaveBeenCalled()
  })

  it('live-edits the workspace file without a save step and keeps the chat draft', async () => {
    backend.api.writeFile.mockImplementation(async (filePath: string) => ({ path: filePath }))
    await open(); fireEvent.change(draft(), { target: { value: '保留我的问题' } })
    expect(screen.queryByRole('button', { name: '编辑文件', exact: true })).toBeNull()
    expect(screen.queryByRole('button', { name: '保存文件', exact: true })).toBeNull()
    // Markdown 默认进入实时预览，直接可改。
    expect(screen.getByRole('button', { name: '编辑', exact: true }).getAttribute('aria-pressed')).toBe('true')
    const content = await screen.findByRole('textbox', { name: `编辑文件 ${path}` })
    const editor = EditorView.findFromDOM(content)!
    act(() => { editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: '# 实时修改' } }) })
    // 停止输入后自动写回：先重读磁盘确认没有外部修改，再写入。
    await waitFor(() => expect(backend.api.writeFile).toHaveBeenCalledWith(path, '# 实时修改', 'default'), { timeout: 3000 })
    await screen.findByText(/已自动保存/)
    clickReference()
    await waitFor(() => expect(completions()).toHaveLength(1))
    expect(screen.queryByText(/请先保存文件/)).toBeNull()
    expect(draft().value).toContain('保留我的问题')
    expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('discards a late native result after switching to another BOT with the same stored session id', async () => {
    const pending = deferred<unknown>()
    backend.gateway.request.mockImplementation(async (method: string) => method === 'complete.path' ? pending.promise : nativeResponse(method))
    await open(); fireEvent.change(draft(), { target: { value: '设计讨论草稿' } }); clickReference()
    await waitFor(() => expect(completions()).toHaveLength(1))
    await navigate(projectHash('default'))
    await waitFor(() => expect(draft('default').disabled).toBe(false))
    fireEvent.change(draft('default'), { target: { value: '开发讨论草稿' } })
    await act(async () => pending.resolve({ items: [{ text: '@file:资料 方案.md' }] }))
    expect(draft('default').value).toBe('开发讨论草稿')
    await navigate(projectHash('designer'))
    await waitFor(() => expect(draft().value).toBe('设计讨论草稿'))
    expectNoWrite()
  })

  it('appends to text edited while native verification was pending', async () => {
    const pending = deferred<unknown>()
    backend.gateway.request.mockImplementation(async (method: string) => method === 'complete.path' ? pending.promise : nativeResponse(method))
    await open(); fireEvent.change(draft(), { target: { value: '最初问题' } }); clickReference()
    fireEvent.change(draft(), { target: { value: '等待时补充的问题' } })
    await act(async () => pending.resolve({ items: [{ text: '@file:资料 方案.md' }] }))
    expect(draft().value).toBe(`等待时补充的问题\n\n${reference}`); expectNoWrite()
  })

  it('isolates new directory drafts from another directory and ordinary new chat, restoring each on return', async () => {
    await open(directoryHash('/work/A'), 'default')
    fireEvent.change(draft('default'), { target: { value: '目录 A 的问题' } }); clickReference()
    const expectedA = '目录 A 的问题\n\n@file:`资料 方案.md` '
    await waitFor(() => expect(draft('default').value).toBe(expectedA))
    await navigate(directoryHash('/work/B'))
    await waitFor(() => expect(draft('default').value).toBe(''))
    fireEvent.change(draft('default'), { target: { value: '目录 B 的问题' } })
    await navigate('#/sessions/default/new')
    await waitFor(() => expect(draft('default').value).toBe(''))
    fireEvent.change(draft('default'), { target: { value: '普通新聊天的问题' } })
    await navigate(directoryHash('/work/A'))
    await waitFor(() => expect(draft('default').value).toBe(expectedA))
    await navigate(directoryHash('/work/B'))
    await waitFor(() => expect(draft('default').value).toBe('目录 B 的问题'))
    await navigate('#/sessions/default/new')
    await waitFor(() => expect(draft('default').value).toBe('普通新聊天的问题'))
    expectNoWrite()
  })

  it('pins a legacy directory deep link root so navigating folders keeps its draft and eventual create cwd', async () => {
    await open(directoryHash('/work/A', false), 'default')
    await waitFor(() => expect(new URLSearchParams(window.location.hash.split('?')[1]).get('cwd')).toBe('/work/A'))
    fireEvent.change(draft('default'), { target: { value: '仍在目录 A 中工作' } })
    const root = new URLSearchParams(window.location.hash.split('?')[1])
    root.set('path', '/work/A/sub'); root.delete('file')
    await navigate(`#/files?${root}`)
    expect(draft('default').value).toBe('仍在目录 A 中工作')
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledExactlyOnceWith('default', { cwd: '/work/A' }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledExactlyOnceWith('default', 'runtime-created', '仍在目录 A 中工作'))
  })

  it('moves a directory reference draft into its created conversation and preserves it after a failed first send', async () => {
    backend.api.submit.mockRejectedValueOnce(new Error('原生发送暂时失败'))
    await open(directoryHash('/work/A'), 'default')
    fireEvent.change(draft('default'), { target: { value: '按目录 A 材料继续' } }); clickReference()
    const expected = '按目录 A 材料继续\n\n@file:`资料 方案.md` '
    await waitFor(() => expect(draft('default').value).toBe(expected))
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(window.location.hash).toContain('chatSession=created'))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledOnce())
    await waitFor(() => expect(draft('default').value).toBe(expected.trimEnd()))
    expect(backend.api.createSession).toHaveBeenCalledExactlyOnceWith('default', { cwd: '/work/A' })
    await waitFor(() => expect((screen.getByRole('button', { name: '发送', exact: true }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(backend.api.submit).toHaveBeenCalledTimes(2))
    expect(backend.api.submit).toHaveBeenLastCalledWith('default', 'runtime-created', expected.trimEnd())
    expect(backend.api.createSession).toHaveBeenCalledOnce()
    await waitFor(() => expect(draft('default').value).toBe(''))
  })
})

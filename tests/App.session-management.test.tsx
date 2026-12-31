// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SessionSummary } from '../src/domain/types'

// App, routing, indexes, editor, BOT forms and mutation services are real.
// Only native transports/bootstrap adapters are replaced with isolated test data.
const backend = vi.hoisted(() => {
  const events = new Set<(event: unknown) => void>(), states = new Set<(state: string) => void>()
  return {
    api: Object.fromEntries(['listBots', 'listSessionPage', 'getSessionSummary', 'listProjects', 'listGroups', 'listBoards', 'loadProjectMembers', 'getWorkspacePath', 'getProjectForCwd', 'getProjectBoard', 'listFiles', 'readFileContent', 'writeFile', 'resumeSession', 'branchSession', 'createSession', 'history', 'submit', 'interrupt', 'getSessionStatus'].map(name => [name, vi.fn()])),
    gateway: {
      connect: vi.fn(async () => { for (const cb of states) cb('open') }),
      onEvent: vi.fn((cb: (event: unknown) => void) => { events.add(cb); return () => events.delete(cb) }),
      onState: vi.fn((cb: (state: string) => void) => { states.add(cb); return () => states.delete(cb) }),
      close: vi.fn(), request: vi.fn(),
    },
    http: vi.fn(), currentUser: vi.fn(),
  }
})
vi.mock('../src/services/gateway/client', () => ({ gatewayConfigFromEnv: () => ({}), HermesLiteGateway: class { constructor() { return backend.gateway } } }))
vi.mock('../src/services/gateway/domain-api', () => ({ HermesDomainApi: class { constructor() { return backend.api } } }))
vi.mock('../src/services/auth', async original => ({ ...await original<object>(), currentHermesUser: backend.currentUser, listAuthProviders: vi.fn(async () => []), logoutHermes: vi.fn(async () => undefined), passwordLogin: vi.fn(async () => undefined) }))
vi.mock('../src/services/plugin-health', async original => ({ ...await original<typeof import('../src/services/plugin-health')>(), checkPluginHealth: vi.fn(async () => ({ ok: true, plugin: 'daydayos', version: '1.0.0' })) }))
import { App } from '../src/app/App'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

type NativeSession = SessionSummary & { revision: number; generation: number }
type ProfileRow = { name: string; description: string; model: string; provider: string; ui_meta: Record<string, Record<string, unknown>>; ui_meta_revisions: Record<string, number> }
let sessions: NativeSession[], profiles: ProfileRow[]
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
const list = () => within(screen.getByRole('complementary', { name: '会话列表与筛选' }))
// Modal removal precedes its passive cleanup restoring background accessibility.
// Continue only when the session list is available to users again.
const readyList = async () => within(await screen.findByRole('complementary', { name: '会话列表与筛选' }))
const writes = () => backend.gateway.request.mock.calls.filter(([method]) => method === 'session.mutate')
const nativeRow = (profile: string, id: string) => sessions.find(row => row.profile === profile && row.id === id)
const changeRoute = (hash: string) => act(() => { window.history.replaceState(null, '', hash); window.dispatchEvent(new HashChangeEvent('hashchange')) })
const filePath = '/workspace/a.md'
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

beforeEach(() => {
  vi.clearAllMocks(); backend.gateway.request.mockReset(); clearConversationDrafts()
  window.history.replaceState(null, '', '#/sessions/designer/shared?profile=designer')
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  profiles = ['default', 'designer'].map((name, index) => ({ name, description: index ? '设计界面' : '开发产品', model: 'small', provider: 'native', ui_meta: { 'hermes-bots': { title: index ? '设计 BOT' : '开发 BOT' } }, ui_meta_revisions: { 'hermes-bots': 1 } }))
  sessions = ['default', 'designer'].map((profile, index) => ({ id: 'shared', profile, title: index ? '设计原标题' : '开发原标题', preview: '', cwd: '/workspace', messageCount: 2, lastActive: index + 1, archived: false, revision: 4, generation: 2 }))
  backend.currentUser.mockResolvedValue(true)
  backend.api.listBots.mockImplementation(async () => profiles.map(row => ({ id: row.name, name: row.ui_meta['hermes-bots'].title ?? row.name, group: '', subtitle: '', description: row.description, emoji: 'B', accent: '#345678', online: true, lastSeen: '', model: row.model })))
  backend.api.listSessionPage.mockImplementation(async (profile: string, _offset?: number, _signal?: AbortSignal, archived?: string) => {
    const rows = sessions.filter(row => row.profile === profile && Boolean(row.archived) === (archived === 'only'))
    return { sessions: structuredClone(rows), total: rows.length }
  })
  backend.api.getSessionSummary.mockImplementation(async (profile: string, id: string) => { const row = nativeRow(profile, id); if (!row) throw new Error('会话已删除'); return structuredClone(row) })
  backend.api.listProjects.mockResolvedValue([]); backend.api.listGroups.mockResolvedValue([]); backend.api.listBoards.mockResolvedValue([]); backend.api.loadProjectMembers.mockResolvedValue({})
  backend.api.getWorkspacePath.mockResolvedValue({ cwd: '/workspace' }); backend.api.getProjectForCwd.mockResolvedValue(null)
  backend.api.getProjectBoard.mockImplementation(async () => ({ id: 'work', label: '协作项目', sessionCount: sessions.length, previewSessions: structuredClone(sessions), lanes: [] }))
  backend.api.listFiles.mockResolvedValue([{ name: 'a.md', path: filePath, kind: 'file', meta: '1 KB' }])
  backend.api.readFileContent.mockResolvedValue({ path: filePath, text: '磁盘内容', binary: false, truncated: false })
  backend.api.writeFile.mockResolvedValue({ path: filePath })
  backend.api.resumeSession.mockImplementation(async (profile: string, id: string) => {
    if (!nativeRow(profile, id)) throw new Error('会话已删除')
    return { sessionId: `runtime-${profile}-${id}`, storedSessionId: id, running: false, cwd: '/workspace', messages: [{ id: 'history', rowId: 719, role: 'assistant', text: `${profile} 的原生历史`, createdAt: '2026-01-01T00:00:00Z' }] }
  })
  backend.api.history.mockResolvedValue([]); backend.api.getSessionStatus.mockResolvedValue({ running: false })
  backend.gateway.request.mockImplementation(async (method: string, params: Record<string, unknown>) => {
    if (method === 'model.options') {
      const row = profiles.find(row => row.name === params.profile)!
      return { model: row.model, provider: row.provider, providers: [{ slug: 'native', name: '原生服务', authenticated: true, models: ['small', 'large'] }] }
    }
    if (method === 'profiles.list') return { profiles: structuredClone(profiles) }
    if (method === 'profiles.create') {
      profiles.push({ name: String(params.name), description: String(params.description), model: String(params.model), provider: String(params.provider), ui_meta: { 'hermes-bots': {} }, ui_meta_revisions: { 'hermes-bots': 0 } })
      return { ok: true, name: params.name, soul_written: true, model_set: true }
    }
    if (method === 'profiles.configure') {
      const row = profiles.find(row => row.name === params.name)!
      if (params.ui_meta) { row.ui_meta = { ...row.ui_meta, ...(params.ui_meta as ProfileRow['ui_meta']) }; row.ui_meta_revisions['hermes-bots']++ }
      if (params.description !== undefined) row.description = String(params.description)
      if (params.model !== undefined) { row.model = String(params.model); row.provider = String(params.provider) }
      return { applied: { ...(params.ui_meta ? { ui_meta: true } : {}), ...(params.description !== undefined ? { description: true } : {}), ...(params.model !== undefined ? { model: true } : {}) } }
    }
    if (method === 'session.mutate') {
      const row = nativeRow(String(params.profile), String(params.session_id))
      if (!row) throw new Error('Wrong persisted mutation target')
      expect(params.expected_revision).toBe(row.revision)
      expect(params.expected_generation).toBe(row.generation)
      row.revision++
      const payload = params.payload as Record<string, unknown>
      if (params.operation === 'delete') {
        sessions = sessions.filter(item => item !== row)
        return { session_id: row.id, operation: 'delete', revision: row.revision, deleted_ids: [row.id] }
      }
      expect(params.operation).toBe('sidebar')
      if (typeof payload.title === 'string') row.title = payload.title
      if (typeof payload.archived === 'boolean') row.archived = payload.archived
      if (typeof payload.pinned === 'boolean') row.pinned = payload.pinned
      if (typeof payload.unread === 'boolean') row.unread = payload.unread
      return { session_id: row.id, operation: 'sidebar', revision: row.revision, title: row.title, archived: row.archived, pinned: Boolean(row.pinned), unread: Boolean(row.unread) }
    }
    if (method === 'projects.update' || method === 'projects.delete') return {}
    throw new Error(`Unexpected RPC ${method}`)
  })
  backend.http.mockImplementation(async (input: string) => {
    const url = new URL(input, 'http://test.local'), profile = url.searchParams.get('profile') ?? ''
    if (url.pathname === '/api/health') return new Response('{}', { status: 404 })
    if (url.pathname === '/api/plugins/daydayos/app-config') return new Response(JSON.stringify({ chatMode: 'session' }), { headers: { 'Content-Type': 'application/json' } })
    if (url.pathname === '/api/plugins/daydayos/hub/managed-status') return new Response(JSON.stringify({ loggedIn: false, offline: true, checkedRemote: false, profiles: {} }), { headers: { 'Content-Type': 'application/json' } })
    if (url.pathname === '/api/skills') return new Response(JSON.stringify({ skills: [] }))
    const match = url.pathname.match(/^\/api\/sessions\/([^/]+)(\/mutation-snapshot)?$/)
    if (!match) throw new Error(`Unexpected HTTP ${input}`)
    const row = nativeRow(profile, decodeURIComponent(match[1]))
    if (!row) return new Response('{}', { status: 404 })
    return new Response(JSON.stringify(match[2] ? { session_id: row.id, exists: true, runtime_revision: row.revision, runtime_generation: row.generation }
      : { id: row.id, profile, title: row.title, source: 'gui', archived: row.archived, runtime_revision: row.revision, runtime_generation: row.generation }))
  })
  vi.stubGlobal('fetch', backend.http)
})
afterEach(() => { cleanup(); clearConversationDrafts(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function openAction(label: string) {
  fireEvent.keyDown(await screen.findByRole('button', { name: '会话操作' }), { key: 'Enter' })
  if (label === '修改标题') {
    const renameTrigger = await screen.findByRole('menuitem', { name: '修改标题' })
    renameTrigger.focus()
    fireEvent.keyDown(renameTrigger, { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitem', { name: '编辑标题' }))
  } else {
    fireEvent.click(await screen.findByRole('menuitem', { name: label, exact: true }))
  }
  await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
  await waitFor(() => expect(screen.queryByText('正在核对会话状态…')).toBeNull())
}
async function rename(title: string) {
  await openAction('修改标题')
  fireEvent.change(field('会话标题'), { target: { value: title } })
  fireEvent.click(screen.getByRole('button', { name: '保存标题', exact: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await screen.findByRole('heading', { name: title, exact: true })
}

describe('App persisted session management integration', () => {
  it('branches by owning BOT and durable row, then loads the returned child without sending a prompt', async () => {
    backend.api.branchSession.mockImplementationOnce(async () => {
      sessions.push({ ...nativeRow('designer', 'shared')!, id: 'child', title: '历史分支' })
      return 'child'
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '在新对话中分支' }))
    await waitFor(() => expect(backend.api.resumeSession).toHaveBeenCalledWith('designer', 'child'))
    expect(backend.api.branchSession).toHaveBeenCalledExactlyOnceWith('designer', 'shared', 719, expect.any(AbortSignal))
    expect(window.location.hash).toBe('#/sessions/designer/child?profile=designer')
    expect(backend.api.createSession).not.toHaveBeenCalled()
    expect(backend.api.submit).not.toHaveBeenCalled()
    expect(nativeRow('designer', 'shared')).toBeDefined()
  })

  it('does not steal navigation when a different conversation opens before the branch receipt', async () => {
    const receipt = deferred<string>()
    backend.api.branchSession.mockReturnValueOnce(receipt.promise)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '在新对话中分支' }))
    changeRoute('#/sessions/default/shared?profile=default')
    await screen.findByText('default 的原生历史')
    await act(async () => { receipt.resolve('child'); await receipt.promise })
    expect(window.location.hash).toBe('#/sessions/default/shared?profile=default')
    expect(backend.api.resumeSession).not.toHaveBeenCalledWith('designer', 'child')
  })


  it('renames, archives, restores and deletes the exact BOT-owned row with synchronized lists and no accidental runtime mutation', async () => {
    render(<App />)
    await screen.findByText('designer 的原生历史')
    await rename('设计交付计划')
    expect(list().getByRole('button', { name: /设计交付计划/ })).toBeTruthy()
    expect(nativeRow('default', 'shared')?.title).toBe('开发原标题')

    await openAction('归档会话')
    fireEvent.click(screen.getByRole('button', { name: '确认归档会话' }))
    await waitFor(() => expect(window.location.hash).toBe('#/sessions/designer/shared?profile=designer&archived=1'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const archivedList = await readyList()
    expect(archivedList.getByRole('button', { name: '返回常规会话', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(await archivedList.findByRole('button', { name: /设计交付计划/ })).toBeTruthy()
    expect(backend.api.listSessionPage).toHaveBeenCalledWith('designer', 0, expect.any(AbortSignal), 'only')

    await openAction('恢复会话'); fireEvent.click(screen.getByRole('button', { name: '确认恢复会话' }))
    await waitFor(() => expect(window.location.hash).toBe('#/sessions/designer/shared?profile=designer'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await (await readyList()).findByRole('button', { name: /设计交付计划/ })).toBeTruthy()

    await openAction('删除会话'); fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }))
    expect(writes()).toHaveLength(3)
    await openAction('删除会话'); fireEvent.click(screen.getByRole('button', { name: '确认删除会话' }))
    await waitFor(() => expect(window.location.hash).toBe('#/sessions?profile=designer'))
    expect((await readyList()).queryByRole('button', { name: /设计交付计划/ })).toBeNull()
    expect(nativeRow('designer', 'shared')).toBeUndefined()
    expect(nativeRow('default', 'shared')).toBeDefined()
    expect(writes()).toHaveLength(4)
    expect(writes().every(([, params]) => params.profile === 'designer' && params.session_id === 'shared')).toBe(true)
    expect(backend.api.createSession).not.toHaveBeenCalled(); expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('keeps archived rows out of ordinary lists after manual renaming and hides archive controls for groups', async () => {
    nativeRow('designer', 'shared')!.archived = true
    window.history.replaceState(null, '', '#/sessions/designer/shared?profile=designer&archived=1')
    render(<App />); await rename('归档后的新标题')
    fireEvent.click(list().getByRole('button', { name: '返回常规会话', exact: true }))
    expect(list().queryByRole('button', { name: /归档后的新标题/ })).toBeNull()
    fireEvent.click(list().getByRole('button', { name: '查看已归档会话', exact: true }))
    expect(await list().findByRole('button', { name: /归档后的新标题/ })).toBeTruthy()
    fireEvent.click(list().getByRole('button', { name: '群聊', exact: true }))
    expect(window.location.hash).toBe('#/groups?profile=designer')
    expect(list().queryByRole('button', { name: /已归档/ })).toBeNull()
  })

  it('keeps the read-only conversation file open while the title changes and the conversation is archived', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    window.history.replaceState(null, '', `#/sessions/designer/shared?profile=designer&file=${encodeURIComponent(filePath)}`)
    render(<App />)
    await screen.findByRole('button', { name: '返回文件树' })
    expect(screen.queryByRole('button', { name: '编辑文件' })).toBeNull()
    await rename('保留文件的会话')
    await openAction('归档会话'); fireEvent.click(screen.getByRole('button', { name: '确认归档会话' }))
    await waitFor(() => expect(window.location.hash).toContain('archived=1'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(window.location.hash).toContain(`file=${encodeURIComponent(filePath)}`)
    expect(screen.getByRole('button', { name: '返回文件树' })).toBeTruthy()
    expect(confirm).not.toHaveBeenCalled()
    expect(backend.api.writeFile).not.toHaveBeenCalled(); expect(writes()).toHaveLength(2)
  })

  it('guards an unsaved title when only the project chat changes while preserving the original file context', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    backend.api.listProjects.mockImplementation(async (profile: string) => profile === 'default' ? [{ id: 'work', ownerProfile: 'default', name: '协作项目', description: '', primaryPath: '/workspace', folders: 1, sessions: 2, color: '#345678' }] : [])
    const original = `#/projects/default/work?immersive=1&chatProfile=designer&chatSession=shared&file=${encodeURIComponent(filePath)}`
    window.history.replaceState(null, '', original); render(<App />)
    await screen.findByRole('heading', { name: '设计原标题', exact: true })
    await openAction('修改标题'); fireEvent.change(field('会话标题'), { target: { value: '不能丢弃的标题' } })
    changeRoute(`#/projects/default/work?immersive=1&chatProfile=default&chatSession=shared&file=${encodeURIComponent(filePath)}`)
    expect(confirm).toHaveBeenCalledOnce(); expect(window.location.hash).toBe(original)
    expect(field('会话标题').value).toBe('不能丢弃的标题'); expect(writes()).toHaveLength(0)
  })

  it('does not revive a deleted transcript from the conversation cache when its old deep link is revisited', async () => {
    render(<App />); await screen.findByText('designer 的原生历史')
    await openAction('删除会话'); fireEvent.click(screen.getByRole('button', { name: '确认删除会话' }))
    await waitFor(() => expect(window.location.hash).toBe('#/sessions?profile=designer'))
    changeRoute('#/sessions/designer/shared?profile=designer')
    await waitFor(() => expect(screen.getAllByText(/会话已删除/).length).toBeGreaterThan(0))
    expect(screen.queryByText('designer 的原生历史')).toBeNull()
    expect(screen.queryByText('正在加载会话…')).toBeNull()
    // A native-confirmed deletion is remembered in this identity scope; reopening
    // must not resume or recreate its former runtime as a side effect.
    expect(backend.api.resumeSession.mock.calls.filter(([profile]) => profile === 'designer')).toHaveLength(1)
    expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('does not pull the user back after a successful delete finishes refreshing in the background', async () => {
    render(<App />); await screen.findByText('designer 的原生历史')
    const refresh = deferred<{ sessions: NativeSession[]; total: number }>()
    const read = backend.api.listSessionPage.getMockImplementation()!
    backend.api.listSessionPage.mockImplementation((profile: string, ...rest: unknown[]) => profile === 'designer' ? refresh.promise : read(profile, ...rest))
    await openAction('删除会话'); fireEvent.click(screen.getByRole('button', { name: '确认删除会话' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    changeRoute('#/groups')
    expect(window.location.hash).toBe('#/groups')
    await act(async () => refresh.resolve({ sessions: [], total: 0 }))
    expect(window.location.hash).toBe('#/groups')
    expect(screen.getByRole('button', { name: '新建群聊', exact: true })).toBeTruthy()
  })
})

describe('App BOT create/settings entry integration', () => {
  it('creates through the native form then opens its new profile after directory refresh without a false unsaved-draft prompt', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    window.history.replaceState(null, '', '#/bots'); render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '新建 BOT', exact: true }))
    await waitFor(() => expect(screen.queryByText('正在读取可用模型…')).toBeNull())
    fireEvent.change(field('BOT 标识'), { target: { value: 'research-work' } })
    fireEvent.change(field('显示名称'), { target: { value: '研究伙伴' } })
    fireEvent.change(field('简短说明'), { target: { value: '研究用户需求' } })
    fireEvent.click(screen.getByRole('button', { name: '创建 BOT', exact: true }))
    await waitFor(() => expect(window.location.hash).toBe('#/bots/research-work?tab=soul'))
    expect(await screen.findByRole('heading', { name: '研究伙伴', exact: true })).toBeTruthy()
    expect(confirm).not.toHaveBeenCalled(); expect(screen.queryByRole('dialog')).toBeNull()
    const creates = backend.gateway.request.mock.calls.filter(([method]) => method === 'profiles.create')
    expect(creates).toHaveLength(1); expect(creates[0][1]).toMatchObject({ name: 'research-work', clone_from: 'default', clone_channels: false, clone_all: false })
    expect(backend.api.createSession).not.toHaveBeenCalled(); expect(backend.api.submit).not.toHaveBeenCalled()
  })

  it('persists BOT settings and refreshes the visible profile and model without touching other BOTs or sessions', async () => {
    window.history.replaceState(null, '', '#/bots/designer?tab=settings'); render(<App />)
    await screen.findByRole('textbox', { name: '显示名称' })
    const dialog = screen.getByRole('dialog', { name: '设计 BOT 基本设置' })
    expect(within(dialog).getAllByRole('heading', { name: '基本设置' })[0]).toBeTruthy()
    fireEvent.change(field('显示名称'), { target: { value: '体验设计师' } })
    fireEvent.change(field('简介'), { target: { value: '负责完整的产品体验' } })
    fireEvent.click(screen.getByRole('combobox', { name: 'BOT 默认模型' }))
    fireEvent.click(screen.getByRole('option', { name: /large/ }))
    fireEvent.click(screen.getByRole('button', { name: '保存资料' }))
    await screen.findByText(/BOT 资料已保存。新的默认模型/)
    expect(await screen.findByRole('heading', { name: '体验设计师', level: 1, exact: true })).toBeTruthy()
    expect(field('显示名称').value).toBe('体验设计师')
    expect(profiles.find(row => row.name === 'designer')).toMatchObject({ description: '负责完整的产品体验', model: 'large' })
    expect(profiles.find(row => row.name === 'default')).toMatchObject({ description: '开发产品', model: 'small' })
    const unload = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(false)
    expect(screen.getByRole('dialog', { name: '体验设计师 基本设置' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'BOT 默认模型' }).textContent).toContain('large')
    expect(backend.gateway.request.mock.calls.filter(([method]) => method === 'profiles.configure').every(([, params]) => params.profile === 'designer' && params.name === 'designer')).toBe(true)
    expect(writes()).toHaveLength(0)
  })
})

describe('App sidebar row menus', () => {
  const quick = () => within(screen.getByRole('region', { name: '快速访问' }))
  const openMenu = async (title: string) => fireEvent.keyDown(await screen.findByTitle(title), { key: 'Enter' })
  const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name, exact: true }))

  it('pins, marks unread, renames and deletes the exact row without leaving the page on screen', async () => {
    window.history.replaceState(null, '', '#/home')
    render(<App />)
    await openMenu('设计原标题 的对话操作'); choose('置顶')
    await waitFor(() => expect(nativeRow('designer', 'shared')?.pinned).toBe(true))
    expect(await quick().findByRole('button', { name: '已置顶' })).toBeTruthy()

    await openMenu('设计原标题 的对话操作'); choose('标记为未读')
    expect(await quick().findByRole('img', { name: '未读' })).toBeTruthy()

    await openMenu('设计原标题 的对话操作'); choose('重命名')
    const input = await screen.findByRole('textbox', { name: '会话标题' })
    await waitFor(() => expect(screen.queryByText('正在核对会话状态…')).toBeNull())
    fireEvent.change(input, { target: { value: '侧栏改名' } })
    fireEvent.click(screen.getByRole('button', { name: '保存标题' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(quick().getByRole('button', { name: /^侧栏改名/ })).toBeTruthy())

    await openMenu('侧栏改名 的对话操作'); choose('删除…')
    await waitFor(() => expect((screen.getByRole('button', { name: '确认删除会话' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '确认删除会话' }))
    await waitFor(() => expect(nativeRow('designer', 'shared')).toBeUndefined())
    await waitFor(() => expect(quick().queryByRole('button', { name: /^侧栏改名/ })).toBeNull())

    expect(window.location.hash).toBe('#/home')
    expect(nativeRow('default', 'shared')?.title).toBe('开发原标题')
    expect(writes().map(([, params]) => params.profile)).toEqual(['designer', 'designer', 'designer', 'designer'])
    expect(backend.api.createSession).not.toHaveBeenCalled()
  })

  it('opens a project draft, renames and deletes the native project record from its heading', async () => {
    let projects = [{ id: 'work', ownerProfile: 'default', name: '协作项目', description: '', primaryPath: '/workspace', folderPaths: ['/workspace'], folders: 1, sessions: 1, color: '#345678' }]
    backend.api.listProjects.mockImplementation(async (profile: string) => structuredClone(projects.filter(project => project.ownerProfile === profile)))
    Object.assign(nativeRow('default', 'shared')!, { projectId: 'work' })
    Object.assign(backend.api, {
      renameProject: vi.fn(async (_profile: string, id: string, name: string) => { projects = projects.map(project => project.id === id ? { ...project, name } : project) }),
      deleteProject: vi.fn(async (_profile: string, id: string) => { projects = projects.filter(project => project.id !== id) }),
      replaceProjectMembers: vi.fn(async () => []),
      // 侧栏只为固定到快速访问的项目成组。
      listPinnedProjects: vi.fn(async () => new Set(['default:work'])), setProjectPinned: vi.fn(async () => new Set<string>()),
    })
    window.history.replaceState(null, '', '#/home')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '在 协作项目 中新建对话' }))
    expect(window.location.hash).toBe('#/sessions/default/new?layout=detail&cwd=%2Fworkspace')
    expect(backend.api.createSession).not.toHaveBeenCalled()

    window.history.replaceState(null, '', '#/projects/default/work'); await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await openMenu('协作项目 的项目操作'); choose('重命名')
    fireEvent.change(await screen.findByRole('textbox', { name: '项目名称' }), { target: { value: '新项目名' } })
    fireEvent.click(screen.getByRole('button', { name: '保存', exact: true }))
    expect(await screen.findByTitle('新项目名 的项目操作')).toBeTruthy()

    await openMenu('新项目名 的项目操作'); choose('删除项目…')
    const confirmDelete = await screen.findByRole('button', { name: '确认删除' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消', exact: true })))
    fireEvent.click(confirmDelete)
    await waitFor(() => expect(window.location.hash).toBe('#/projects'))
    expect((backend.api as any).deleteProject).toHaveBeenCalledExactlyOnceWith('default', 'work')
    expect((backend.api as any).replaceProjectMembers).toHaveBeenCalledWith('default:work', [])
    await waitFor(() => expect(screen.queryByTitle('新项目名 的项目操作')).toBeNull())
    expect(nativeRow('default', 'shared')).toBeDefined()
  })
})

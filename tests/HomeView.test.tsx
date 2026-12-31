// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HomeView } from '../src/components/HomeView'
import type { Bot, ProjectItem } from '../src/domain/types'
import type { ComposerApi, ComposerRequest } from '../src/features/chat-composer/types'

afterEach(() => {
  cleanup()
  delete (globalThis as { hermesLiteDesktop?: unknown }).hermesLiteDesktop
})
const defaultBot: Bot = { id: 'default', name: '助理', group: '', subtitle: '', description: '', emoji: 'A', accent: '#6755df', online: true, lastSeen: '' }
const designer: Bot = { ...defaultBot, id: 'designer', name: '设计师' }
const project: ProjectItem = { id: 'p', ownerProfile: 'default', name: '共同项目', description: '', color: '', folders: 1, sessions: 0, primaryPath: '/shared-project' }
const base = { bots: [defaultBot, designer], defaultBot, defaultCwd: '/default-work', projects: [project], recentSessions: [], onOpenSession: vi.fn(), onOpenProject: vi.fn() }
/** Composer pills read settings on mount; only these other calls would change anything. */
const writes = (request: { mock: { calls: unknown[][] } }) => request.mock.calls.filter(([method]) => !['config.get', 'model.options'].includes(method as string))
const composerApi = (): ComposerApi => ({ catalog: vi.fn(async () => ({ pairs: [['/new', 'New session'], ['/model', 'Choose model'], ['/reasoning', 'Reasoning'], ['/review', 'Review']], canon: { '/new': '/new', '/model': '/model', '/reasoning': '/reasoning' }, skills: { '/review': {} }, commands: {}, sub: {} })), models: vi.fn(async () => ({ options: [{ model: 'gpt-5', provider: 'openai', providerName: 'OpenAI', unavailable: false, current: false }] })), completeSlash: vi.fn(async () => ({ items: [] })), completeReferences: vi.fn(async () => []), prepareSkillSubmission: vi.fn() })

it('does not carry the previous BOT default directory into a new BOT conversation', async () => {
  const start = vi.fn()
  render(<HomeView {...base} onStart={start} />)
  expect(screen.getByTitle('/default-work')).toBeTruthy()
  expect(screen.queryByText(/\/default-work/)).toBeNull()
  expect(screen.queryByRole('textbox', { name: '工作目录' })).toBeNull()
  fireEvent.click(screen.getByRole('combobox', { name: '选择 BOT' })); fireEvent.click(screen.getByRole('option', { name: /设计师/ }))
  expect(screen.queryByTitle('/default-work')).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '设计首页' } })
  fireEvent.click(screen.getByRole('button', { name: '开始工作' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(designer, '设计首页', undefined, undefined))
})

it('places the 工作目录 trigger in the composer footer and shows each BOT default path when expanded', async () => {
  const resolveDefaultCwd = vi.fn(async (owner: string) => owner === 'designer' ? '/designer-work' : '/default-work')
  render(<HomeView {...base} composerApi={composerApi()} resolveDefaultCwd={resolveDefaultCwd} onStart={vi.fn()} />)
  const trigger = screen.getByRole('button', { name: '工作目录' })
  expect(trigger.textContent?.trim()).toBe('工作目录')
  expect(document.querySelector('.home-composer-toolbar')?.contains(trigger)).toBe(false)
  expect(document.querySelector('.native-composer-footer')?.contains(trigger)).toBe(true)

  fireEvent.click(trigger)
  expect(await screen.findByText('/default-work')).toBeTruthy()

  fireEvent.click(screen.getByRole('combobox', { name: '选择 BOT' }))
  fireEvent.click(screen.getByRole('option', { name: /设计师/ }))
  expect(await screen.findByText('/designer-work')).toBeTruthy()
  expect(resolveDefaultCwd).toHaveBeenCalledExactlyOnceWith('designer')
})

it('keeps an explicitly selected project directory when switching BOT', () => {
  render(<HomeView {...base} onStart={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' })); fireEvent.click(screen.getByRole('option', { name: /共同项目/ }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择 BOT' })); fireEvent.click(screen.getByRole('option', { name: /设计师/ }))
  expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/shared-project')
  expect(screen.queryByRole('textbox', { name: '工作目录' })).toBeNull()
})

it('uses one native composer send entry and preserves the ordinary four-argument call', async () => {
  const start = vi.fn(), api = composerApi()
  render(<HomeView {...base} composerApi={api} onStart={start} />)
  expect(screen.queryByRole('button', { name: '开始工作' })).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '开始设计' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '开始设计', undefined, undefined))
})

it('forwards selected profile/project/cwd and a real skill intent without expanding in the draft runtime', async () => {
  const start = vi.fn(), api = composerApi()
  render(<HomeView {...base} composerApi={api} onStart={start} />)
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' })); fireEvent.click(screen.getByRole('option', { name: /共同项目/ }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择 BOT' })); fireEvent.click(screen.getByRole('option', { name: /设计师/ }))
  await waitFor(() => expect(api.catalog).toHaveBeenLastCalledWith({ profile: 'designer', newSession: true, cwd: '/shared-project' }))
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '/review 检查项目' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(designer, '/review 检查项目', '/shared-project', project, { skill: true }))
  expect(api.prepareSkillSubmission).not.toHaveBeenCalled() // App creates runtime before dispatch.
})

it('fills model text on selection, executes on send, and passes the draft override only on the next real message', async () => {
  const start = vi.fn(), api = composerApi()
  const request = vi.fn(async () => ({ providers: [{ slug: 'openai', name: 'OpenAI', authenticated: true, models: ['gpt-5'] }], model: 'old', provider: 'openai' }))
  render(<HomeView {...base} composerApi={api} request={request as ComposerRequest} onStart={start} />)
  await waitFor(() => expect(api.catalog).toHaveBeenCalled())
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '/model' } })
  fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }))
  expect(writes(request)).toEqual([])
  expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe('/model gpt-5 --provider openai ')
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe(''))
  expect(start).not.toHaveBeenCalled()
  expect(request).toHaveBeenCalledWith('model.options', { profile: 'default', explicit_only: true })
  expect(writes(request)).toEqual([])
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '开始工作' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '开始工作', undefined, undefined, { model: { model: 'gpt-5', provider: 'openai' } }))
})

it('stages reasoning only after sending the command and passes it with the next new task', async () => {
  const start = vi.fn(), api = composerApi(), request = vi.fn(async () => ({}))
  render(<HomeView {...base} composerApi={api} request={request as ComposerRequest} onStart={start} />)
  await waitFor(() => expect(api.catalog).toHaveBeenCalled())
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '/reasoning ultra' } })
  expect(writes(request)).toEqual([]); expect(start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe(''))
  expect(writes(request)).toEqual([])
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '分析设计' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '分析设计', undefined, undefined, { reasoning: 'ultra' }))
})

it('handles /new locally and keeps project context without creating a backend session', async () => {
  const start = vi.fn(), api = composerApi()
  render(<HomeView {...base} composerApi={api} onStart={start} />)
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' })); fireEvent.click(screen.getByRole('option', { name: /共同项目/ }))
  await waitFor(() => expect(api.catalog).toHaveBeenLastCalledWith({ profile: 'default', newSession: true, cwd: '/shared-project' }))
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '/new' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe(''))
  expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/shared-project')
  expect(screen.queryByRole('textbox', { name: '工作目录' })).toBeNull()
  expect(start).not.toHaveBeenCalled()
})

it('retries a failed skill with its skill option and never retries changed slash text as ordinary prose', async () => {
  const start = vi.fn().mockRejectedValue(new Error('Native skill dispatch failed')), api = composerApi()
  render(<HomeView {...base} composerApi={api} onStart={start} />)
  await waitFor(() => expect(api.catalog).toHaveBeenCalled())
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '/review inspect' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2))
  expect(start).toHaveBeenLastCalledWith(defaultBot, '/review inspect', undefined, undefined, { skill: true })
  await waitFor(() => expect((screen.getByRole('button', { name: '重试' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '/unknown' } })
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(start).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('alert').textContent).toContain('重新确认')
})

it('keeps shortcut suggestions as editable text in the shared composer', async () => {
  render(<HomeView {...base} composerApi={composerApi()} onStart={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: '总结最近工作' }))
  expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe('帮我总结最近的工作内容')
})

it('switches between project and custom directory via picker without mixing their launch context or losing the task', async () => {
  const start = vi.fn()
  const browseDirectory = vi.fn(async (_owner: string, target?: string) => target === '/another-workspace'
    ? { path: '/another-workspace', folders: [] }
    : { path: '/root', folders: [{ name: 'another-workspace', path: '/another-workspace' }] })
  render(<HomeView {...base} browseDirectory={browseDirectory} onStart={start} />)
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '保留这份计划' } })
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' }))
  fireEvent.click(screen.getByRole('option', { name: /共同项目/ }))
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '指定文件夹' }))
  expect(screen.queryByRole('textbox', { name: '工作目录' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '选择文件夹' }))
  const picker = await screen.findByRole('dialog', { name: '选择文件夹' })
  fireEvent.click(await within(picker).findByRole('button', { name: 'another-workspace' }))
  fireEvent.click(await within(picker).findByRole('button', { name: '选择当前文件夹' }))
  expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/another-workspace')
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/shared-project')
  fireEvent.click(screen.getByRole('button', { name: '指定文件夹' }))
  expect(screen.getByText('/another-workspace')).toBeTruthy()
  expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe('保留这份计划')
  fireEvent.click(screen.getByRole('button', { name: '开始工作' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '保留这份计划', '/another-workspace', undefined))
})

it('uses the native system folder picker in desktop mode and falls back to the virtual picker for remote backends', async () => {
  const start = vi.fn()
  const pickFolder = vi.fn()
    .mockResolvedValueOnce({ native: true, path: '/native-folder' })
    .mockResolvedValueOnce({ native: false })
  ;(globalThis as { hermesLiteDesktop?: unknown }).hermesLiteDesktop = { pickFolder }
  const browseDirectory = vi.fn(async () => ({ path: '/remote-root', folders: [] }))
  render(<HomeView {...base} composerApi={composerApi()} browseDirectory={browseDirectory} onStart={start} />)

  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '指定文件夹' }))
  fireEvent.click(screen.getByRole('button', { name: '选择文件夹' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/native-folder'))
  expect(screen.queryByRole('dialog', { name: '选择文件夹' })).toBeNull()

  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '桌面任务' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '桌面任务', '/native-folder', undefined))

  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '更换文件夹' }))
  const picker = await screen.findByRole('dialog', { name: '选择文件夹' })
  fireEvent.click(await within(picker).findByRole('button', { name: '选择当前文件夹' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/remote-root'))
})

it('returns to the native BOT default after leaving a project context', async () => {
  const start = vi.fn()
  render(<HomeView {...base} onStart={start} />)
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' }))
  fireEvent.click(screen.getByRole('option', { name: /共同项目/ }))
  fireEvent.click(screen.getByRole('button', { name: '恢复默认工作目录', exact: true }))
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '独立任务' } })
  fireEvent.click(screen.getByRole('button', { name: '开始工作' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '独立任务', undefined, undefined))
})

it('does not reuse the previous project directory for a project without a primary directory', async () => {
  const start = vi.fn(), unconfigured = { ...project, id: 'empty', name: '未配置项目', primaryPath: undefined }
  render(<HomeView {...base} projects={[project, unconfigured]} onStart={start} />)
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '关联项目' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' }))
  fireEvent.click(screen.getByRole('option', { name: /共同项目/ }))
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('combobox', { name: '选择项目' }))
  fireEvent.click(screen.getByRole('option', { name: /未配置项目/ }))
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '不能丢失这段输入' } })
  fireEvent.click(screen.getByRole('button', { name: '开始工作' }))
  expect(start).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toContain('还没有关联文件夹')
  expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBeNull()
  expect((screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement).value).toBe('不能丢失这段输入')
})

it('keeps typing available and blocks native creation until a chosen custom directory is provided', async () => {
  const start = vi.fn()
  const browseDirectory = vi.fn(async () => ({ path: '/work', folders: [] }))
  render(<HomeView {...base} composerApi={composerApi()} browseDirectory={browseDirectory} onStart={start} />)
  fireEvent.click(screen.getByRole('button', { name: '工作目录' }))
  fireEvent.click(screen.getByRole('button', { name: '指定文件夹' }))
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '我的任务' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '选择文件夹' }))
  const picker = await screen.findByRole('dialog', { name: '选择文件夹' })
  fireEvent.click(await within(picker).findByRole('button', { name: '选择当前文件夹' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '工作目录' }).getAttribute('title')).toBe('/work'))
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(defaultBot, '我的任务', '/work', undefined))
})

it('appends a suggestion to existing work and focuses the composer without sending', () => {
  const start = vi.fn()
  render(<HomeView {...base} composerApi={composerApi()} onStart={start} />)
  const input = screen.getByRole('textbox', { name: '新的工作任务' }) as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '先核对产品需求' } })
  fireEvent.click(screen.getByRole('button', { name: '总结最近工作' }))
  expect(input.value).toBe('先核对产品需求\n\n帮我总结最近的工作内容')
  expect(document.activeElement).toBe(input)
  expect(start).not.toHaveBeenCalled()
})

// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectCreateDialog } from '../src/components/ProjectCreateDialog'
import { ProjectWorkspaceView } from '../src/components/ProjectWorkspaceView'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { Bot } from '../src/domain/types'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const bot = (id: string): Bot => ({ id, name: id, group: '', subtitle: '', description: '', emoji: 'A', accent: '', online: true, lastSeen: '' })
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: '创建项目' }))
const folders: Record<string, string[]> = { '/home/me': ['work'], '/home/me/work': ['app'], '/home/me/work/app': [] }
const browse = vi.fn(async (_owner: string, path = '/home/me') => ({ path, folders: (folders[path] ?? []).map(name => ({ name, path: `${path}/${name}` })) }))
const choose = async () => {
  fireEvent.click(screen.getByRole('button', { name: '选择文件夹' }))
  fireEvent.click(await screen.findByRole('button', { name: 'work' }))
  fireEvent.click(await screen.findByRole('button', { name: 'app' }))
  await screen.findByText('这个文件夹里没有子文件夹。')
  fireEvent.click(screen.getByRole('button', { name: '选择当前文件夹' }))
}
const open = (onSubmit = vi.fn().mockResolvedValue(undefined), onClose = vi.fn()) => {
  render(<ProjectCreateDialog owners={[bot('default'), bot('coder')]} defaultOwner="default" browseDirectory={browse} onSubmit={onSubmit} onClose={onClose} />)
  return { onSubmit, onClose }
}

it('offers creation from the project list, including an empty one', () => {
  const onCreateProject = vi.fn()
  const view = render(<ProjectWorkspaceView {...{ projects: [], members: [], bots: [], files: [] } as any} onCreateProject={onCreateProject} />)
  fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
  expect(onCreateProject).toHaveBeenCalledOnce()
  view.rerender(<ProjectWorkspaceView {...{ projects: [], members: [], bots: [], files: [] } as any} onCreateProject={onCreateProject} createDisabled />)
  expect((screen.getByRole('button', { name: '新建项目' }) as HTMLButtonElement).disabled).toBe(true)
})

it('requires a name and a chosen folder before writing; the folder cannot be typed', () => {
  const { onSubmit } = open()
  submit()
  expect(screen.getByText('请填写项目名称。')).toBeTruthy()
  expect(screen.getByText('请选择项目主目录。')).toBeTruthy()
  expect(screen.getAllByRole('textbox')).toHaveLength(2) // 只有名称和简介
  expect(onSubmit).not.toHaveBeenCalled()
})

it('uses the system folder dialog in the desktop app, and the page chooser when it cannot see the Hermes machine', async () => {
  const pickFolder = vi.fn()
    .mockResolvedValueOnce({ native: true, path: '/home/me/native' })
    .mockResolvedValueOnce({ native: true })
    .mockResolvedValueOnce({ native: false })
  vi.stubGlobal('hermesLiteDesktop', { pickFolder })
  open()
  fireEvent.click(screen.getByRole('button', { name: '选择文件夹' }))
  await screen.findByText('/home/me/native')
  expect(pickFolder).toHaveBeenCalledWith('/home/me')
  expect(screen.queryByRole('dialog', { name: '选择文件夹' })).toBeNull()
  const change = () => screen.getByRole('button', { name: '更换文件夹' }) as HTMLButtonElement
  fireEvent.click(change())
  await waitFor(() => expect(pickFolder).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(change().disabled).toBe(false))
  expect(screen.getByText('/home/me/native')).toBeTruthy() // cancelled: keeps the choice
  fireEvent.click(change())
  expect(await screen.findByRole('dialog', { name: '选择文件夹' })).toBeTruthy()
})

it('submits trimmed fields once and closes on success', async () => {
  const { onSubmit, onClose } = open()
  type('项目名称', ' 小程序 ')
  fireEvent.change(screen.getByLabelText('负责人'), { target: { value: 'coder' } })
  await choose()
  expect(browse).toHaveBeenCalledWith('coder', '/home/me/work/app')
  const button = screen.getByRole('button', { name: '创建项目' })
  fireEvent.click(button); fireEvent.click(button)
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ owner: 'coder', name: '小程序', path: '/home/me/work/app', description: '' })
})

it('keeps the draft and shows why a write failed; cancel writes nothing', async () => {
  const { onSubmit, onClose } = open(vi.fn().mockRejectedValue(new Error('目录已被占用')))
  type('项目名称', '小程序'); await choose()
  submit()
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('目录已被占用'))
  expect((screen.getByLabelText('项目名称') as HTMLInputElement).value).toBe('小程序')
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onSubmit).toHaveBeenCalledOnce()
})

it('sends the native projects.create shape and reads the new row back', async () => {
  const request = vi.fn(async (method: string, _params?: unknown) => method === 'projects.create' ? { project: { id: 'p_1' } }
    : { projects: [{ id: 'p_1', name: '小程序', primary_path: '/work/app' }], active_id: null })
  const api = new HermesDomainApi({ request } as any)
  const created = await api.createProject({ owner: 'coder', name: '小程序', path: '/work/app', description: '' })
  expect(request).toHaveBeenNthCalledWith(1, 'projects.create', { profile: 'coder', name: '小程序', folders: ['/work/app'], primary_path: '/work/app', use: false })
  expect(created).toMatchObject({ id: 'p_1', ownerProfile: 'coder', primaryPath: '/work/app' })
  request.mockResolvedValueOnce({ project: null } as any)
  await expect(api.createProject({ owner: 'coder', name: 'x', path: '/x' })).rejects.toThrow('没有返回')
})

it('refuses a folder the native listing cannot read', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ entries: [], error: 'ENOENT' }) })
  vi.stubGlobal('fetch', fetch)
  const api = new HermesDomainApi({ request: vi.fn() } as any)
  await expect(api.assertDirectory('coder', '/missing')).rejects.toThrow('ENOENT')
  expect(fetch.mock.calls[0][0]).toBe('/api/fs/list?profile=coder&path=%2Fmissing')
  fetch.mockResolvedValue({ ok: true, json: async () => ({ entries: [] }) })
  await expect(api.assertDirectory('coder', '/empty')).resolves.toBeUndefined()
})

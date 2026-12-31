// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectActionDialog } from '../src/components/ProjectActionDialog'
import { ProjectWorkspaceView } from '../src/components/ProjectWorkspaceView'
import { FILE_TABS_STORAGE_KEY, readFileTabs, removeStoredFileTabs, writeFileTabs } from '../src/features/file-tabs/file-tabs'
import type { Bot, ProjectItem } from '../src/domain/types'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const bot = (id: string, name = id): Bot => ({ id, name, group: '', subtitle: '', description: '', emoji: name[0], accent: '', online: true, lastSeen: '' })
const project: ProjectItem = {
  id: 'p_old',
  ownerProfile: 'default',
  name: '协作项目',
  description: '用于验证项目管理与删除入口',
  color: '#345678',
  folders: 1,
  sessions: 0,
  primaryPath: '/work/demo',
  folderPaths: ['/work/demo'],
}

describe('removeStoredFileTabs', () => {
  it('removes only the targeted project tab bucket', () => {
    writeFileTabs('project:default:p_old', { activeId: 't1', tabs: [{ id: 't1', path: '/a.md', source: 'tree', history: ['/a.md'], historyIndex: 0 }] })
    writeFileTabs('project:other:p_x', { activeId: 't2', tabs: [{ id: 't2', path: '/b.md', source: 'tree', history: ['/b.md'], historyIndex: 0 }] })

    removeStoredFileTabs('project:default:p_old')
    expect(readFileTabs('project:default:p_old').tabs).toEqual([])
    expect(readFileTabs('project:other:p_x').tabs.map(tab => tab.path)).toEqual(['/b.md'])
    expect(Object.keys(JSON.parse(localStorage.getItem(FILE_TABS_STORAGE_KEY)!))).toEqual(['project:other:p_x'])
  })
})

describe('ProjectActionDialog and ProjectWorkspaceView management entries', () => {
  it('focuses cancel and uses accurate member storage wording in the delete confirmation dialog', async () => {
    render(<ProjectActionDialog action="delete" name="协作项目" onSubmit={vi.fn()} onClose={vi.fn()} />)
    await screen.findByRole('button', { name: '确认删除' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消' })))
    expect(screen.getByText(/项目记录和成员名单将被删除/)).toBeTruthy()
    expect(screen.queryByText(/本站点/)).toBeNull()
  })

  it('exposes rename and delete actions from project cards and detail view without change-owner entries', () => {
    const onProjectAction = vi.fn()
    const baseProps: any = {
      projects: [project],
      members: [],
      bots: [bot('default', '主 BOT'), bot('coder', '开发 BOT')],
      files: [],
      onSelectProject: vi.fn(),
      onOpenFile: vi.fn(),
      onCloseFile: vi.fn(),
      onOpenFolder: vi.fn(),
      onEnterImmersive: vi.fn(),
      onAddMember: vi.fn(),
      onRemoveMember: vi.fn(),
      onProjectAction,
    }
    const view = render(<ProjectWorkspaceView {...baseProps} />)
    fireEvent.pointerDown(screen.getByRole('button', { name: '协作项目 的项目操作' }), { button: 0, ctrlKey: false })
    expect(screen.getAllByRole('menuitem').map(node => node.textContent)).toEqual(['重命名', '删除项目…'])
    fireEvent.click(screen.getByRole('menuitem', { name: '删除项目…' }))
    expect(onProjectAction).toHaveBeenLastCalledWith(project, 'delete')

    view.rerender(<ProjectWorkspaceView {...baseProps} selectedProject={project} panelState={{ active: 'details', collapsed: {} }} />)
    expect(screen.getByRole('region', { name: '项目管理' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /修改负责/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重命名' }))
    expect(onProjectAction).toHaveBeenLastCalledWith(project, 'rename')
    fireEvent.click(screen.getByRole('button', { name: '删除项目…' }))
    expect(onProjectAction).toHaveBeenLastCalledWith(project, 'delete')

    view.rerender(<ProjectWorkspaceView {...baseProps} selectedProject={project} panelState={{ active: 'members', collapsed: {} }} />)
    expect(screen.queryByRole('button', { name: /修改负责/ })).toBeNull()
    expect(screen.queryByText(/成员随负责人保存在 Hermes 配置中/)).toBeNull()
  })
})

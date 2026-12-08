// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BotProfileView } from '../src/components/BotProfileView'
import type { Bot } from '../src/domain/types'
import type { BotProfileManagementApi, BotDocument, BotDocumentSection } from '../src/features/bot-profile/types'

const bot = (id = 'designer'): Bot => ({ id, name: id, group: '设计', description: '', subtitle: '', emoji: '✦', accent: '#7155bb', online: true, lastSeen: '' })
const docs = (profile: string, section: BotDocumentSection): BotDocument[] => ({
  soul: [{ id: 'SOUL.md', label: 'SOUL.md · 人格', kind: 'soul', path: `/${profile}/SOUL.md` }],
  memories: [{ id: 'memories/USER.md', label: 'memories/USER.md', kind: 'memory', path: `/${profile}/memories/USER.md` }],
  journal: [{ id: 'journal/2026-11-21.md', label: '2026-11-21.md', kind: 'journal', path: `/${profile}/journal/2026-11-21.md` }],
  files: [
    { id: 'AGENTS.md', label: 'AGENTS.md', kind: 'file', path: `/${profile}/AGENTS.md` },
    { id: 'README.md', label: 'README.md', kind: 'file', path: `/${profile}/README.md` },
  ],
})[section]
const api = () => ({
  listDocuments: vi.fn(async (profile: string, section: BotDocumentSection = 'soul') => docs(profile, section)),
  readDocument: vi.fn(async (profile: string, document: BotDocument) => ({ path: document.path, text: `${profile} ${document.id} original`, binary: false, truncated: false })),
  saveDocument: vi.fn(async () => {}), getWorkspace: vi.fn(async (profile: string) => `/${profile}/workspace`), setWorkspace: vi.fn(async () => {}),
  listFiles: vi.fn(async (_profile: string, path: string) => path.endsWith('/references')
    ? [{ name: 'guide.md', path: `${path}/guide.md`, kind: 'file' as const, meta: '文件', color: '#8f7dfb' }]
    : [
        { name: 'SKILL.md', path: `${path}/SKILL.md`, kind: 'file' as const, meta: '技能定义', color: '#765fbe' },
        { name: 'references', path: `${path}/references`, kind: 'folder' as const, meta: '文件夹', color: '#6d5dfc' },
      ]),
  readFileContent: vi.fn(async (path: string) => ({ path, text: `support file ${path}`, binary: false, truncated: false })),
  writeFile: vi.fn(async (path: string) => ({ path })),
  listSkills: vi.fn(async () => [{ name: 'writer', description: '写作技能', category: 'writing', enabled: true, locked: false }]),
  getSkillDocument: vi.fn(async (profile: string, name: string) => ({ document: { id: `skill:${name}`, label: name, kind: 'skill' as const, skillName: name, path: `/${profile}/skills/${name}/SKILL.md` }, file: { path: `/${profile}/skills/${name}/SKILL.md`, text: '---\nname: writer\n---\nOriginal skill', truncated: false, binary: false } })),
  setSkillEnabled: vi.fn(async () => {}), setSkillLocked: vi.fn(async () => {})
})
const props = (managementApi: BotProfileManagementApi, id = 'designer') => ({ bot: bot(id), managementApi, onChat: vi.fn() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
async function edit(text: string) {
  fireEvent.click(await screen.findByRole('button', { name: '编辑文件', exact: true }))
  // The document is loaded asynchronously and its editor subscribes to an
  // external store on mount. Wait for the edit surface before typing into it.
  fireEvent.change(await screen.findByRole('textbox', { name: /^编辑文件 / }), { target: { value: text } })
}

describe('BOT profile management', () => {
  it('opens directly into the native management workbench without restoring the former cover page', async () => {
    const service = api(); const input = { ...props(service), onAllBots: vi.fn() }
    render(<BotProfileView {...input} />)
    expect(document.querySelector('.hl-profile-view.is-workbench')).toBeTruthy()
    expect(document.querySelector('.hl-profile-card')).toBeNull()
    expect(screen.queryByRole('tab', { name: '概览', exact: true })).toBeNull()
    expect(screen.getByRole('tab', { name: '人设与记忆', exact: true }).getAttribute('aria-selected')).toBe('true')
    const fixedBack = screen.getByRole('button', { name: '全部 BOT' })
    expect(await screen.findByText('designer SOUL.md original')).toBeTruthy()
    expect(service.listDocuments).toHaveBeenCalledExactlyOnceWith('designer', 'soul')
    fireEvent.click(screen.getByRole('button', { name: /去聊天/ }))
    expect(input.onChat).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('tab', { name: '工作区与项目', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '工作空间', exact: true }))
    await screen.findByRole('textbox', { name: '工作目录路径' })
    expect(screen.getByRole('button', { name: '全部 BOT' })).toBe(fixedBack)
  })

  it('loads memories and journal as independent workbench sections', async () => {
    const service = api()
    render(<BotProfileView {...props(service)} />)
    fireEvent.click(screen.getByRole('tab', { name: '记忆', exact: true }))
    expect(await screen.findByText('designer memories/USER.md original')).toBeTruthy()
    expect(service.listDocuments).toHaveBeenCalledWith('designer', 'memories')
    fireEvent.click(screen.getByRole('tab', { name: '日记', exact: true }))
    expect(await screen.findByText('designer journal/2026-11-21.md original')).toBeTruthy()
    expect(service.listDocuments).toHaveBeenCalledWith('designer', 'journal')
    expect(screen.queryByText('designer memories/USER.md original')).toBeNull()
  })

  it('renders nested profile-local memory files as an expandable document tree', async () => {
    const service = api()
    service.listDocuments.mockImplementation(async (profile: string, section: BotDocumentSection) => section === 'memories'
      ? [
          { id: 'memories/MEMORY.md', label: 'MEMORY.md', kind: 'memory', path: `/${profile}/memories/MEMORY.md` },
          { id: 'memories/USER.md', label: 'USER.md', kind: 'memory', path: `/${profile}/memories/USER.md` },
          { id: 'memories/user/habits.md', label: 'user/habits.md', kind: 'memory', path: `/${profile}/memories/user/habits.md` },
        ]
      : docs(profile, section))
    render(<BotProfileView {...props(service)} />)
    fireEvent.click(screen.getByRole('tab', { name: '记忆', exact: true }))
    expect(await screen.findByText('designer memories/MEMORY.md original')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'user 文件夹' }))
    fireEvent.click(await screen.findByRole('button', { name: 'habits.md' }))
    expect(await screen.findByText('designer memories/user/habits.md original')).toBeTruthy()
  })

  it('shows a missing SOUL as an editable creation state', async () => {
    const service = api()
    service.readDocument.mockResolvedValueOnce({
      path: '/designer/SOUL.md',
      text: '',
      binary: false,
      truncated: false,
      exists: false,
    })
    render(<BotProfileView {...props(service)} />)
    expect(await screen.findByText(/这个文件尚未创建/)).toBeTruthy()
    await edit('created soul')
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    await screen.findByText('已保存')
    expect(screen.queryByText(/这个文件尚未创建/)).toBeNull()
  })

  it('protects a file draft when changing files or standalone tabs', async () => {
    const service = api(); const dirty = vi.fn(); const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<BotProfileView {...props(service)} onDirtyChange={dirty} />)
    fireEvent.click(screen.getByRole('tab', { name: '文件', exact: true }))
    await edit('must keep draft')
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: 'README.md' }))
    fireEvent.click(screen.getByRole('tab', { name: '工作空间' }))
    expect((screen.getByRole('textbox', { name: /^编辑文件 / }) as HTMLTextAreaElement).value).toBe('must keep draft')
    expect(service.getWorkspace).not.toHaveBeenCalled()
    expect(confirm).toHaveBeenCalledTimes(2)
    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'README.md' }))
    expect(await screen.findByText('designer README.md original')).toBeTruthy()
    expect(dirty).toHaveBeenLastCalledWith(false)
  })

  it('delegates controlled tab changes to the route guard without confirming or clearing dirty itself', async () => {
    const service = api(); const dirty = vi.fn(); const change = vi.fn(); const confirm = vi.spyOn(window, 'confirm')
    render(<BotProfileView {...props(service)} activeTab="files" onTabChange={change} onDirtyChange={dirty} />)
    await edit('route-guarded draft')
    fireEvent.click(screen.getByRole('tab', { name: '工作空间' }))
    expect(change).toHaveBeenCalledExactlyOnceWith('workspace')
    expect(confirm).not.toHaveBeenCalled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    expect((screen.getByRole('textbox', { name: /^编辑文件 / }) as HTMLTextAreaElement).value).toBe('route-guarded draft')
  })

  it('keeps failed saves editable and retries the same captured BOT document', async () => {
    const service = api(); service.saveDocument.mockRejectedValueOnce(new Error('磁盘暂时不可写'))
    render(<BotProfileView {...props(service)} activeTab="files" />)
    await edit('new document')
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    expect(await screen.findByText('磁盘暂时不可写')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: /^编辑文件 / }) as HTMLTextAreaElement).value).toBe('new document')
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    await screen.findByText('已保存')
    expect(service.saveDocument).toHaveBeenLastCalledWith('designer', docs('designer', 'files')[0], 'new document', expect.objectContaining({ path: '/designer/AGENTS.md', text: 'designer AGENTS.md original' }))
  })

  it('fences late profile reads instead of painting another BOT content', async () => {
    const service = api(); let finish!: (value: ReturnType<typeof docs>) => void
    service.listDocuments.mockImplementationOnce((_profile, _section) => new Promise(resolve => { finish = resolve }))
    const view = render(<BotProfileView {...props(service, 'old-owner')} activeTab="files" />)
    view.rerender(<BotProfileView {...props(service, 'new-owner')} activeTab="files" />)
    await screen.findByText('new-owner AGENTS.md original')
    await act(async () => finish(docs('old-owner', 'files')))
    expect(screen.queryByText('old-owner AGENTS.md original')).toBeNull()
    expect(service.readDocument).toHaveBeenCalledExactlyOnceWith('new-owner', docs('new-owner', 'files')[0])
  })

  it('saves a workspace once with its captured owner and retains the draft on failure', async () => {
    const service = api(); const dirty = vi.fn(); let fail!: (reason: Error) => void
    service.setWorkspace.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
    render(<BotProfileView {...props(service)} activeTab="workspace" onDirtyChange={dirty} />)
    const path = await screen.findByRole('textbox', { name: '工作目录路径' })
    fireEvent.change(path, { target: { value: '/new work' } })
    expect(dirty).toHaveBeenLastCalledWith(true)
    const save = screen.getByRole('button', { name: '保存工作目录' })
    fireEvent.click(save); fireEvent.click(save)
    expect(service.setWorkspace).toHaveBeenCalledExactlyOnceWith('designer', '/new work')
    await act(async () => fail(new Error('不可访问')))
    expect(await screen.findByText('不可访问')).toBeTruthy()
    expect((path as HTMLInputElement).value).toBe('/new work')
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '取消修改' }))
    expect((path as HTMLInputElement).value).toBe('/designer/workspace')
    expect(dirty).toHaveBeenLastCalledWith(false)
  })

  it('does not apply a late workspace save to the next BOT', async () => {
    const service = api(); let finish!: () => void
    service.setWorkspace.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const view = render(<BotProfileView {...props(service, 'owner')} activeTab="workspace" />)
    fireEvent.change(await screen.findByRole('textbox', { name: '工作目录路径' }), { target: { value: '/owner/new' } })
    fireEvent.click(screen.getByRole('button', { name: '保存工作目录' }))
    view.rerender(<BotProfileView {...props(service, 'member')} activeTab="workspace" />)
    await screen.findByDisplayValue('/member/workspace')
    await act(async () => finish())
    expect((screen.getByRole('textbox', { name: '工作目录路径' }) as HTMLInputElement).value).toBe('/member/workspace')
    expect(screen.queryByText('工作目录已保存。')).toBeNull()
  })

  it('loads full skill detail and separately toggles enablement and Agent-edit protection', async () => {
    const service = api()
    render(<BotProfileView {...props(service)} activeTab="skills" />)
    fireEvent.click(await screen.findByRole('button', { name: '查看技能 writer' }))
    await screen.findByText(/Original skill/)
    expect(screen.getByRole('button', { name: '全部技能' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: '概述', exact: true })).toBeNull()
    expect(screen.queryByRole('button', { name: 'references 文件夹' })).toBeNull()
    expect(service.getSkillDocument).toHaveBeenCalledExactlyOnceWith('designer', 'writer')
    fireEvent.click(screen.getByRole('button', { name: '停用技能 writer' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '启用技能 writer' })).toBeTruthy())
    expect(service.setSkillEnabled).toHaveBeenCalledExactlyOnceWith('designer', 'writer', false)
    fireEvent.click(screen.getByRole('button', { name: '保护技能 writer' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '取消保护技能 writer' })).toBeTruthy())
    expect(service.setSkillLocked).toHaveBeenCalledExactlyOnceWith('designer', 'writer', true)
    fireEvent.click(screen.getByRole('tab', { name: '查看技能文件' }))
    fireEvent.click(await screen.findByRole('button', { name: 'SKILL.md' }))
    await edit('updated skill')
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    await screen.findByText('已保存')
    expect(service.saveDocument).toHaveBeenLastCalledWith('designer', expect.objectContaining({ kind: 'skill', skillName: 'writer' }), 'updated skill', expect.objectContaining({ path: '/designer/skills/writer/SKILL.md' }))
  })

  it('defaults to a rendered README overview when the skill provides one', async () => {
    const service = api()
    service.listFiles.mockImplementation(async (_profile: string, path: string) => path.endsWith('/references')
      ? [{ name: 'guide.md', path: `${path}/guide.md`, kind: 'file' as const, meta: '文件', color: '#8f7dfb' }]
      : [
          { name: 'README.md', path: `${path}/README.md`, kind: 'file' as const, meta: '文件', color: '#8f7dfb' },
          { name: 'SKILL.md', path: `${path}/SKILL.md`, kind: 'file' as const, meta: '技能定义', color: '#765fbe' },
          { name: 'references', path: `${path}/references`, kind: 'folder' as const, meta: '文件夹', color: '#6d5dfc' },
        ])
    service.readFileContent.mockImplementation(async (path: string) => ({
      path,
      text: path.endsWith('/README.md') ? '# Writer overview\n\nHow to use the writer skill.' : `support file ${path}`,
      binary: false,
      truncated: false,
    }))
    render(<BotProfileView {...props(service)} activeTab="skills" />)
    fireEvent.click(await screen.findByRole('button', { name: '查看技能 writer' }))
    const overview = await screen.findByRole('tab', { name: '概述', exact: true })
    expect(overview.getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByText('How to use the writer skill.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Skill', exact: true }))
    expect(screen.getByRole('tab', { name: 'Skill', exact: true }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByText(/Original skill/)).toBeTruthy()
  })

  it('browses and edits a support file inside the selected skill directory', async () => {
    const service = api()
    render(<BotProfileView {...props(service)} activeTab="skills" />)
    fireEvent.click(await screen.findByRole('button', { name: '查看技能 writer' }))
    fireEvent.click(await screen.findByRole('tab', { name: '查看技能文件' }))
    fireEvent.click(await screen.findByRole('button', { name: 'references 文件夹' }))
    fireEvent.click(await screen.findByRole('button', { name: 'guide.md' }))
    await screen.findByText(/support file .*references\/guide\.md/)
    await edit('updated reference')
    fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
    await screen.findByText('已保存')
    expect(service.writeFile).toHaveBeenLastCalledWith('/designer/skills/writer/references/guide.md', 'updated reference', 'designer')
  })

  it('supports separately owned automation and MCP tabs without coupling their protocols', () => {
    const service = api()
    render(<BotProfileView {...props(service)} activeTab="automation" extraTabs={[{ id: 'automation', label: '定时任务', content: <div>Owner automation module</div> }]} />)
    expect(screen.getByText('Owner automation module')).toBeTruthy()
    expect(service.listDocuments).not.toHaveBeenCalled()
    expect(service.listSkills).not.toHaveBeenCalled()
  })
})

it('moves keyboard focus among BOT tabs without discarding dirty content until activation is confirmed', async () => {
  const service = api(); const dirty = vi.fn(); const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<BotProfileView {...props(service)} onDirtyChange={dirty} />)
  fireEvent.click(screen.getByRole('tab', { name: '文件', exact: true }))
  await edit('keyboard must keep draft')
  const fileTab = screen.getByRole('tab', { name: '文件', exact: true })
  act(() => fileTab.focus())
  fireEvent.keyDown(fileTab, { key: 'ArrowRight' })
  const workspaceTab = screen.getByRole('tab', { name: '工作空间' })
  expect(document.activeElement).toBe(workspaceTab)
  expect(fileTab.getAttribute('aria-selected')).toBe('true')
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.click(workspaceTab)
  expect(confirm).toHaveBeenCalledOnce()
  expect((screen.getByRole('textbox', { name: /^编辑文件 / }) as HTMLTextAreaElement).value).toBe('keyboard must keep draft')
  expect(dirty).toHaveBeenLastCalledWith(true)
  expect(service.getWorkspace).not.toHaveBeenCalled()
})

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ProjectConversationPicker } from '../src/components/ProjectConversationPicker'
import type { ProjectChatHistory } from '../src/components/ChatView'
import type { Bot } from '../src/domain/types'

const owner: Bot = { id: 'owner', name: '项目 BOT', emoji: 'P', group: '', subtitle: '', description: '', accent: '#6755df', online: true, lastSeen: '' }
const peer: Bot = { ...owner, id: 'writer', name: '撰稿 BOT' }
const native = { bot: owner, session: { id: 'same', profile: owner.id, title: '部署计划', preview: '', cwd: '/work/project' } }
const other = { bot: peer, session: { ...native.session, profile: peer.id, cwd: '/work/project/docs' } }
const directory = (): NonNullable<ProjectChatHistory['directory']> => ({ sessions: [], started: false, loading: false, hasMore: false, issues: [], onStart: vi.fn(), onLoadMore: vi.fn(), onRetry: vi.fn(), onRefresh: vi.fn() })
const history = (): ProjectChatHistory => ({ scopeKey: 'owner/project', sessions: [native], onSelect: vi.fn(), directory: directory() })
const open = () => fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
afterEach(cleanup)

describe('project conversation discovery', () => {
  it('opens without starting directory discovery and returns focus on Escape', () => {
    const h = history()
    render(<ProjectConversationPicker history={h} bot={owner} session={native.session} />)
    open()
    expect(screen.getByRole('heading', { name: '项目对话', exact: true })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '同目录其他 BOT 对话' })).toBeTruthy()
    expect(screen.queryByText('这些目录中没有其他 BOT 对话')).toBeNull()
    expect(h.directory!.onStart).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '查找其他BOT对话' }))
    expect(h.directory!.onStart).toHaveBeenCalledOnce()
    expect(h.onSelect).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('dialog', { name: '选择项目中的对话' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '切换项目对话' }))
  })

  it('deduplicates exact identities with native precedence and keeps the same ID from another BOT selectable', () => {
    const h = history(); h.directory = { ...directory(), started: true, sessions: [{ ...native, session: { ...native.session, title: '目录副本' } }, other] }
    render(<ProjectConversationPicker history={h} bot={owner} session={native.session} />)
    open()
    expect(screen.queryByRole('option', { name: /目录副本/ })).toBeNull()
    expect(screen.getAllByRole('option')).toHaveLength(2)
    const peerOption = screen.getByRole('option', { name: /撰稿 BOT.*部署计划/ })
    fireEvent.click(peerOption)
    expect(h.onSelect).toHaveBeenCalledExactlyOnceWith(peer, other.session)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('labels a linked current conversation separately instead of claiming either discovery source', () => {
    const h = history(), linked = { id: 'linked', title: '尚未列入的当前讨论', preview: '', cwd: '/other' }
    render(<ProjectConversationPicker history={h} bot={peer} session={linked} />)
    open()
    const current = screen.getByRole('listbox', { name: '当前对话' })
    expect(within(current).getByRole('option', { name: /尚未列入的当前讨论/ })).toBeTruthy()
    expect(within(screen.getByRole('listbox', { name: '项目对话' })).queryByText(linked.title)).toBeNull()
    fireEvent.click(within(current).getByRole('option'))
    expect(h.onSelect).not.toHaveBeenCalled()
  })

  it('searches the loaded title, BOT and real path while keeping the load-more boundary visible', () => {
    const h = history(); h.directory = { ...directory(), started: true, hasMore: true, sessions: [other] }
    render(<ProjectConversationPicker history={h} bot={owner} />)
    open()
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索项目对话' }), { target: { value: '/docs' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option').textContent).not.toContain('/work/project/docs')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '更早的讨论' } })
    expect(screen.queryByRole('option')).toBeNull()
    expect(screen.getByText('只搜索已加载的对话；仍有更早记录可加载。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '加载更多目录对话' }))
    expect(h.directory.onLoadMore).toHaveBeenCalledOnce()
    expect(h.directory.onStart).not.toHaveBeenCalled(); expect(h.onSelect).not.toHaveBeenCalled()
  })

  it('keeps successful rows visible beside partial failures and exposes retry and refresh separately', () => {
    const h = history(); h.directory = { ...directory(), started: true, sessions: [other], issues: [{ profile: 'reviewer', root: '/work/project', message: '读取失败' }] }
    render(<ProjectConversationPicker history={h} bot={owner} />)
    open()
    expect(screen.getByRole('alert').textContent).toContain('reviewer')
    expect(screen.getByRole('alert').textContent).toContain('/work/project')
    expect(screen.getByRole('option', { name: /撰稿 BOT/ })).toBeTruthy()
    expect(screen.queryByText('这些目录中没有其他 BOT 对话')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试未完成的目录查询' }))
    fireEvent.click(screen.getByRole('button', { name: '刷新目录对话' }))
    expect(h.directory.onRetry).toHaveBeenCalledOnce(); expect(h.directory.onRefresh).toHaveBeenCalledOnce()
    expect(h.onSelect).not.toHaveBeenCalled()
  })

  it('distinguishes loading, confirmed empty and unavailable directory sources', () => {
    const h = history(); h.directory = { ...directory(), started: true, loading: true }
    const view = render(<ProjectConversationPicker history={h} bot={owner} />)
    open()
    expect(screen.getByText('正在读取目录对话…')).toBeTruthy()
    expect(screen.queryByText('这些目录中没有其他 BOT 对话')).toBeNull()
    view.rerender(<ProjectConversationPicker history={{ ...h, directory: { ...h.directory, loading: false } }} bot={owner} />)
    expect(screen.getByText('这些目录中没有其他 BOT 对话')).toBeTruthy()
    view.rerender(<ProjectConversationPicker history={{ ...h, directory: { ...directory(), unavailable: '项目还没有可用目录。' } }} bot={owner} />)
    expect(screen.getByText('项目还没有可用目录。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '查找其他BOT对话' })).toBeNull()
  })

  it('keeps the current identity and finder open when navigation is refused', () => {
    const h = history(); h.onSelect = vi.fn(() => false); h.directory = { ...directory(), started: true, sessions: [other] }
    render(<ProjectConversationPicker history={h} bot={owner} session={native.session} />)
    open(); fireEvent.click(screen.getByRole('option', { name: /撰稿 BOT/ }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('option', { name: /项目 BOT/ }).getAttribute('aria-selected')).toBe('true')
    expect(h.onSelect).toHaveBeenCalledOnce()
  })

  it('lets keyboard users choose an exact loaded row without treating search or IME confirmation as selection', () => {
    const h = history(); h.directory = { ...directory(), started: true, sessions: [other] }
    render(<ProjectConversationPicker history={h} bot={owner} />)
    open()
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: '撰稿' } })
    fireEvent.keyDown(search, { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(h.onSelect).not.toHaveBeenCalled()
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('option', { name: /撰稿 BOT/ }))
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(h.onSelect).toHaveBeenCalledExactlyOnceWith(peer, other.session)
  })

  it('clears popup and search across project scopes, including A → B → A', () => {
    const h = history()
    const view = render(<ProjectConversationPicker history={h} bot={owner} />)
    open(); fireEvent.change(screen.getByRole('searchbox'), { target: { value: '旧项目文字' } })
    view.rerender(<ProjectConversationPicker history={{ ...h, scopeKey: 'project-B' }} bot={owner} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    view.rerender(<ProjectConversationPicker history={h} bot={owner} />)
    open(); expect(screen.getByRole('searchbox')).toHaveProperty('value', '')
    expect(h.directory!.onStart).not.toHaveBeenCalled()
  })

  it('labels native archived rows and keeps earlier results available offline while disabling new queries', () => {
    const h = history(); h.directory = { ...directory(), started: true, disabled: true, hasMore: true,
      sessions: [{ ...other, session: { ...other.session, archived: true } }], issues: [{ profile: 'reviewer', root: '/work/project', message: '连接中断' }] }
    const view = render(<ProjectConversationPicker history={h} bot={owner} />)
    open()
    expect(screen.getByRole('option', { name: /撰稿 BOT.*归档/ })).toBeTruthy()
    expect(screen.getByText('连接恢复后可继续查找。')).toBeTruthy()
    for (const name of ['刷新目录对话', '加载更多目录对话', '重试未完成的目录查询']) {
      const button = screen.getByRole<HTMLButtonElement>('button', { name })
      expect(button.disabled).toBe(true); fireEvent.click(button)
    }
    expect(h.directory.onLoadMore).not.toHaveBeenCalled(); expect(h.directory.onRetry).not.toHaveBeenCalled(); expect(h.directory.onRefresh).not.toHaveBeenCalled()
    view.rerender(<ProjectConversationPicker history={{ ...h, directory: { ...h.directory, started: false } }} bot={owner} />)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '查找其他BOT对话' }).disabled).toBe(true)
    expect(h.directory.onStart).not.toHaveBeenCalled()
  })

  it('keeps keyboard recovery inside the same finder when a completed query removes its focused action', () => {
    const h = history()
    const view = render(<ProjectConversationPicker history={h} bot={owner} />)
    open()
    const start = screen.getByRole('button', { name: '查找其他BOT对话' }); start.focus(); fireEvent.click(start)
    view.rerender(<ProjectConversationPicker history={{ ...h, directory: { ...h.directory!, started: true, loading: true } }} bot={owner} />)
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '切换项目对话' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('hides workspace path in rows and reveals profile and project on avatar hover', () => {
    const h = history(); h.directory = { ...directory(), started: true, sessions: [other] }
    render(<ProjectConversationPicker history={h} bot={owner} session={native.session} projectName="沉浸式项目" />)
    open()
    const nativeOption = screen.getByRole('option', { name: /项目 BOT.*部署计划/ })
    expect(nativeOption.textContent).not.toContain('/work/project')
    const avatar = nativeOption.querySelector('.bot-avatar') as HTMLElement
    expect(avatar).toBeTruthy()
    fireEvent.mouseEnter(avatar)
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toContain('项目 BOT · owner')
    expect(tip.textContent).toContain('沉浸式项目')
    fireEvent.mouseLeave(avatar)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('copies the row session id from the row action menu', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } })
    const h = { ...history(), onSessionAction: vi.fn() }
    render(<ProjectConversationPicker history={h} bot={owner} session={native.session} />)
    open()
    fireEvent.click(screen.getByRole('button', { name: '会话操作：部署计划' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '复制会话 ID' }))
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('same'))
    vi.unstubAllGlobals()
  })
})

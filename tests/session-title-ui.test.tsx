// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionTitleAction, type SessionTitleActionProps } from '../src/features/session-title/SessionTitleAction'
import { TitleRegenerationError } from '../src/features/session-title/service'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import type { ChatMessage } from '../src/domain/types'
const native = vi.hoisted(() => ({ create: vi.fn(), run: vi.fn() }))
vi.mock('../src/features/session-title/service', () => ({
  createTitleRegeneration: native.create,
  hasTitleSource: (messages: ChatMessage[]) => messages.some(row => !row.streaming && !row.toolResultOnly && ['user', 'assistant'].includes(row.role) && row.text.trim()),
  TitleRegenerationError: class extends Error { conflict = false; uncertain = true }
}))
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (cause: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const props = (): SessionTitleActionProps => ({ request: vi.fn(), profile: 'designer', sessionId: 'runtime', storedId: 'stored', title: '原来的标题', messages: [{ id: 'user', role: 'user', text: '设计一个首页', createdAt: '' }], onTitleChanged: vi.fn() })
const chatProps = (p: SessionTitleActionProps): ChatViewProps => ({
  bot: { id: p.profile, name: '设计师', emoji: 'D', accent: '#6755df', group: '', subtitle: '', description: '', online: true, lastSeen: '' },
  request: p.request, runtimeSessionId: p.sessionId, session: { id: p.storedId!, title: p.title, preview: '' }, sessions: [],
  messages: p.messages, isStreaming: false, showSessionSwitcher: false, onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn(), onTitleChanged: p.onTitleChanged,
})
const trigger = () => screen.getByRole('button', { name: '会话标题操作' })
const entry = (name: string | RegExp) => screen.getByRole('menuitem', { name })
const openMenu = () => { if (!screen.queryByRole('menu')) fireEvent.click(trigger()) }
const choose = (name: string | RegExp) => { openMenu(); fireEvent.click(entry(name)) }
beforeEach(() => { vi.clearAllMocks(); native.create.mockImplementation(() => ({ run: native.run })); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)
describe('session title regeneration UI', () => {
  it('opens one title menu offering regenerate and edit, and closes it on Escape or an outside click', () => {
    const p = props(); render(<SessionTitleAction {...p} />)
    expect(screen.queryByRole('menu')).toBeNull()
    openMenu()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('menuitem').map(node => node.textContent)).toEqual(['重新生成标题', '编辑'])
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    openMenu(); fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(native.run).not.toHaveBeenCalled()
  })
  it('enables 编辑 only when the host provides an editor', () => {
    const p = props(), edit = vi.fn(), view = render(<SessionTitleAction {...p} />)
    openMenu()
    expect((entry('编辑') as HTMLButtonElement).disabled).toBe(true)
    view.rerender(<SessionTitleAction {...p} onEdit={edit} />)
    fireEvent.click(entry('编辑'))
    expect(edit).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })
  it('disables regeneration without a runtime, during restoration, or without final public prose, and never creates a session', () => {
    const p = props()
    const view = render(<SessionTitleAction {...p} sessionId={undefined} />)
    openMenu()
    expect((entry('重新生成标题') as HTMLButtonElement).disabled).toBe(true)
    view.rerender(<SessionTitleAction {...p} disabled />)
    openMenu()
    expect((entry('重新生成标题') as HTMLButtonElement).disabled).toBe(true)
    view.rerender(<SessionTitleAction {...p} messages={[{ id: 'tool', role: 'assistant', text: '', reasoning: 'thinking', toolCalls: [{ id: 't', name: 'terminal', status: 'complete' }], createdAt: '' }]} />)
    openMenu()
    expect((entry('重新生成标题') as HTMLButtonElement).disabled).toBe(true)
    expect(native.create).not.toHaveBeenCalled()
    expect(p.request).not.toHaveBeenCalled()
  })
  it('deduplicates generation and commits the title only after confirmation', async () => {
    const pending = deferred<{ title: string; storedId: string }>(); native.run.mockReturnValue(pending.promise)
    const p = props(); render(<SessionTitleAction {...p} />)
    choose('重新生成标题')
    expect(native.create).toHaveBeenCalledExactlyOnceWith(p.request, { profile: 'designer', sessionId: 'runtime', storedId: 'stored', title: '原来的标题', messages: p.messages })
    expect(native.run).toHaveBeenCalledTimes(1)
    expect(trigger().getAttribute('aria-busy')).toBe('true')
    openMenu()
    expect((entry('生成中…') as HTMLButtonElement).disabled).toBe(true)
    expect(native.run).toHaveBeenCalledTimes(1)
    expect(p.onTitleChanged).not.toHaveBeenCalled()
    await act(async () => pending.resolve({ title: '首页设计方案', storedId: 'stored' }))
    expect(p.onTitleChanged).toHaveBeenCalledExactlyOnceWith('首页设计方案')
    expect(trigger().getAttribute('aria-busy')).toBe('false')
  })
  it('keeps the original header title on failure and retries the same native attempt', async () => {
    native.run.mockRejectedValueOnce(new Error('尚未确认标题是否保存，请重试核对。')).mockResolvedValueOnce({ title: '新标题', storedId: 'stored' })
    const p = props()
    render(<ChatView bot={{ id: p.profile, name: '设计师', emoji: 'D', accent: '#fff', group: '', subtitle: '', description: '', online: true, lastSeen: '' }} request={p.request} runtimeSessionId={p.sessionId} session={{ id: 'stored', title: p.title, preview: '' }} sessions={[]} messages={p.messages} isStreaming={false} onSend={vi.fn()} onStop={vi.fn()} onSessionChange={vi.fn()} onNewSession={vi.fn()} onTitleChanged={p.onTitleChanged} />)
    choose('重新生成标题')
    expect((await screen.findByRole('alert')).textContent).toContain('尚未确认标题是否保存')
    expect(screen.getByText('原来的标题', { selector: '.chat-session-title' })).toBeTruthy()
    expect(p.onTitleChanged).not.toHaveBeenCalled()
    choose('重新生成标题')
    await waitFor(() => expect(p.onTitleChanged).toHaveBeenCalledWith('新标题'))
    expect(native.create).toHaveBeenCalledTimes(1)
    expect(native.run).toHaveBeenCalledTimes(2)
  })
  it('aborts the old owner scope and ignores a late result after switching BOT/session', async () => {
    const pending = deferred<{ title: string; storedId: string }>(); native.run.mockReturnValue(pending.promise)
    const old = props(), next = { ...props(), profile: 'developer', storedId: 'other', sessionId: 'other-runtime' }
    const view = render(<SessionTitleAction {...old} />)
    choose('重新生成标题')
    const signal = native.run.mock.calls[0][0] as AbortSignal
    view.rerender(<SessionTitleAction {...next} />)
    expect(signal.aborted).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
    await act(async () => pending.resolve({ title: '旧会话迟到标题', storedId: 'stored' }))
    expect(old.onTitleChanged).not.toHaveBeenCalled()
    expect(next.onTitleChanged).not.toHaveBeenCalled()
    expect((trigger() as HTMLButtonElement).disabled).toBe(false)
    expect(trigger().getAttribute('aria-busy')).toBe('false')
  })
  it('retries only cache refresh after a confirmed rename', async () => {
    native.run.mockResolvedValue({ title: '已保存标题', storedId: 'stored' })
    const onTitleChanged = vi.fn().mockRejectedValueOnce(new Error('refresh failed')).mockResolvedValueOnce(undefined)
    const p = props(); const view = render(<SessionTitleAction {...p} onTitleChanged={onTitleChanged} />)
    choose('重新生成标题')
    expect((await screen.findByRole('alert')).textContent).toContain('标题已保存，但列表刷新失败')
    choose('重试刷新')
    await waitFor(() => expect(onTitleChanged).toHaveBeenCalledTimes(2))
    expect(native.run).toHaveBeenCalledTimes(1)
    view.unmount()
  })
  it('aborts an outstanding generation when unmounted and never updates its title afterward', async () => {
    const pending = deferred<{ title: string; storedId: string }>(); native.run.mockReturnValue(pending.promise)
    const p = props(); const view = render(<SessionTitleAction {...p} />)
    choose('重新生成标题')
    const signal = native.run.mock.calls[0][0] as AbortSignal
    view.unmount(); expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve({ title: '迟到', storedId: 'stored' }))
    expect(p.onTitleChanged).not.toHaveBeenCalled()
  })
  it('requires a refreshed title after a native conflict and starts a fresh attempt only then', async () => {
    const conflict = Object.assign(new TitleRegenerationError('标题已变化，请刷新会话后重新生成。'), { conflict: true })
    native.run.mockRejectedValueOnce(conflict).mockResolvedValueOnce({ title: '重新生成后的标题', storedId: 'stored' })
    const p = props(); const view = render(<SessionTitleAction {...p} />)
    choose('重新生成标题')
    expect((await screen.findByRole('alert')).textContent).toContain('请刷新会话')
    openMenu()
    expect((entry('重新生成标题') as HTMLButtonElement).disabled).toBe(true)
    view.rerender(<SessionTitleAction {...p} title="另一个客户端改过的标题" />)
    expect((entry('重新生成标题') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(entry('重新生成标题'))
    await waitFor(() => expect(p.onTitleChanged).toHaveBeenCalledWith('重新生成后的标题'))
    expect(native.create).toHaveBeenCalledTimes(2)
  })
  it('cancels a generation if an external title update arrives and does not lock the refreshed header', async () => {
    const pending = deferred<{ title: string; storedId: string }>(); native.run.mockReturnValueOnce(pending.promise)
    const p = props(); const view = render(<SessionTitleAction {...p} />)
    choose('重新生成标题')
    const signal = native.run.mock.calls[0][0] as AbortSignal
    view.rerender(<SessionTitleAction {...p} title="外部修改" />)
    expect(signal.aborted).toBe(true)
    expect((trigger() as HTMLButtonElement).disabled).toBe(false)
    expect(trigger().getAttribute('aria-busy')).toBe('false')
    await act(async () => pending.resolve({ title: '旧提议', storedId: 'stored' }))
    expect(p.onTitleChanged).not.toHaveBeenCalled()
  })

  it('keeps pending and failed title feedback visible after closing details, and reopening retries only on an explicit click', async () => {
    const pending = deferred<{ title: string; storedId: string }>()
    native.run.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ title: '核对后的标题', storedId: 'stored' })
    const p = props(); render(<ChatView {...chatProps(p)} />)
    const disclosure = screen.getByRole('button', { name: /^会话详情/ })
    fireEvent.click(disclosure)
    choose('重新生成标题')
    fireEvent.click(screen.getByRole('button', { name: '收起详情' }))
    expect(screen.getByText('正在重新生成会话标题…').closest('[hidden]')).toBeNull()
    expect((native.run.mock.calls[0][0] as AbortSignal).aborted).toBe(false)
    await act(async () => pending.reject(new Error('保存回执尚未确认，请重试核对。')))
    expect(screen.getByRole('alert').textContent).toContain('保存回执尚未确认')
    expect(disclosure.getAttribute('aria-expanded')).toBe('false')
    expect(native.run).toHaveBeenCalledOnce()
    choose('重新生成标题')
    await waitFor(() => expect(p.onTitleChanged).toHaveBeenCalledExactlyOnceWith('核对后的标题'))
    expect(native.create).toHaveBeenCalledOnce()
    expect(native.run).toHaveBeenCalledTimes(2)
  })

  it('hands the edit entry to the host that owns the title editor', () => {
    const p = props(), onEditTitle = vi.fn()
    render(<ChatView {...chatProps(p)} sessionActions={<span />} onEditTitle={onEditTitle} />)
    choose('编辑')
    expect(onEditTitle).toHaveBeenCalledOnce()
  })
  it('keeps 编辑 disabled when the page has no title editor host', () => {
    const p = props()
    render(<ChatView {...chatProps(p)} onEditTitle={vi.fn()} />)
    openMenu()
    expect((entry('编辑') as HTMLButtonElement).disabled).toBe(true)
  })

  it.each(['profile', 'stored', 'runtime'] as const)('clears external title status for a changed %s identity and ignores its late failure', async changed => {
    const pending = deferred<{ title: string; storedId: string }>(); native.run.mockReturnValueOnce(pending.promise)
    const p = props(), initial = chatProps(p), view = render(<ChatView {...initial} />)
    fireEvent.click(screen.getByRole('button', { name: /^会话详情/ }))
    choose('重新生成标题')
    expect(screen.getByText('正在重新生成会话标题…')).toBeTruthy()
    const next = { ...initial, ...(changed === 'profile' ? { bot: { ...initial.bot, id: 'writer' } } : changed === 'stored' ? { session: { ...initial.session!, id: 'other-stored' } } : { runtimeSessionId: 'other-runtime' }) }
    view.rerender(<ChatView {...next} />)
    expect(screen.queryByText('正在重新生成会话标题…')).toBeNull()
    expect((native.run.mock.calls[0][0] as AbortSignal).aborted).toBe(true)
    await act(async () => pending.reject(new Error('旧身份的迟到失败')))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(p.onTitleChanged).not.toHaveBeenCalled()
  })

})

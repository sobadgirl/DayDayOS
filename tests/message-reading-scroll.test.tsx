// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { GroupChatView, type GroupChatViewProps } from '../src/components/GroupChatView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const longText = '这是用户完整消息，含发送时材料，但没有推断材料边界。\n'.repeat(45)
const user = { id: 'history-17', rowId: 17, role: 'user' as const, text: longText, createdAt: '' }
const reply = { id: 'live-reply', role: 'assistant' as const, text: '正在回答', streaming: true, createdAt: '' }
function props(): ChatViewProps {
  return { bot: { id: 'dev', name: '开发', group: '', subtitle: '', description: '', emoji: 'D', accent: '#fff', online: true, lastSeen: '' },
    session: { id: 'same', profile: 'dev', title: '继续工作', preview: '' }, messages: [user, reply], isStreaming: true,
    sessions: [], onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn() }
}
function pending<T>() { let resolve!: (value: T) => void, reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const open = () => fireEvent.click(screen.getByRole('button', { name: '展开完整消息', exact: true }))
const close = () => fireEvent.click(screen.getAllByRole('button', { name: '收起完整消息', exact: true })[0])

// jsdom has no layout: mock only geometry. The App's real MessageList/UserMessageContent
// determines whether the message is expanded; no reading callbacks are substituted.
function geometry(region: HTMLElement) {
  const dimensions = { prepend: 0, suffix: 0, messageTop: 100 }
  Object.defineProperties(region, {
    scrollTop: { configurable: true, writable: true, value: 25 },
    clientHeight: { configurable: true, value: 500 },
    scrollHeight: { configurable: true, get: () => 1400 + dimensions.prepend + dimensions.suffix
      + (region.querySelector('[data-reading-state="expanded"]') ? 600 : 0)
      + (region.querySelector('.user-message-source-recovery') ? 300 : 0) },
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    const top = this.matches('.user-message-toggle') ? dimensions.messageTop + dimensions.prepend - region.scrollTop : 0
    return { top, bottom: top + 32, left: 0, right: 400, width: 400, height: 32, x: 0, y: top, toJSON() {} }
  })
  return dimensions
}
beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(() => { cleanup(); clearConversationDrafts(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('complete message reading in the conversation viewport', () => {
  it.each(['expand', 'collapse'] as const)('does not count a %s height change twice while an older page is pending', action => {
    const p = props(), request = pending<void>(), onLoadOlder = vi.fn(() => request.promise)
    const view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' }), size = geometry(region)
    if (action === 'collapse') { region.scrollTop = 200; open(); region.scrollTop = 25 }
    fireEvent.scroll(region)
    expect(onLoadOlder).toHaveBeenCalledOnce()
    action === 'expand' ? open() : close()
    expect(region.scrollTop).toBe(25)
    size.prepend = 700
    vi.mocked(Element.prototype.scrollTo).mockClear()
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'history-1', rowId: 1, role: 'assistant', text: '更早消息', createdAt: '' }, ...p.messages]} />)
    expect(region.scrollTop).toBe(725)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    expect(screen.getAllByRole('button', { name: action === 'expand' ? '收起完整消息' : '展开完整消息', exact: true })).not.toHaveLength(0)
  })

  it('keeps both the reading choice and prepend anchor when a streamed suffix arrives between them', () => {
    const p = props(), request = pending<void>(), onLoadOlder = vi.fn(() => request.promise)
    const view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' }), size = geometry(region)
    fireEvent.scroll(region); open()
    size.suffix = 100
    const updated = [user, { ...reply, text: '继续生成，但阅读不移动' }]
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={updated} />)
    expect(region.scrollTop).toBe(25)
    size.prepend = 700
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'old', role: 'assistant', text: '旧页', createdAt: '' }, ...updated]} />)
    expect(region.scrollTop).toBe(725)
    expect(screen.getAllByRole('button', { name: '收起完整消息', exact: true })).toHaveLength(2)
  })

  it('compensates once when expansion and an older-page prepend commit in the same React batch', () => {
    const p = props(), request = pending<void>(), onLoadOlder = vi.fn(() => request.promise)
    const view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' })
    geometry(region)
    // Measure from committed DOM, so before sees the original page and the child
    // layout effect after sees both changes even though they share one commit.
    const prependHeight = () => region.querySelector('[data-message-id="history-1"]') ? 700 : 0
    Object.defineProperty(region, 'scrollHeight', { configurable: true, get: () => 1400 + prependHeight()
      + (region.querySelector('[data-reading-state="expanded"]') ? 600 : 0) })
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function () {
      const top = this.matches('.user-message-toggle') ? 100 + prependHeight() - region.scrollTop : 0
      return { top, bottom: top + 32, left: 0, right: 400, width: 400, height: 32, x: 0, y: top, toJSON() {} }
    })
    fireEvent.scroll(region)
    vi.mocked(Element.prototype.scrollTo).mockClear()
    const originalToggle = screen.getByRole('button', { name: '展开完整消息', exact: true })
    act(() => {
      view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'history-1', rowId: 1, role: 'assistant', text: '同批次旧页', createdAt: '' }, ...p.messages]} />)
      expect(region.querySelector('[data-message-id="history-1"]')).toBeNull()
      fireEvent.click(originalToggle)
    })
    expect(region.scrollTop).toBe(725)
    expect(region.scrollHeight).toBe(2700)
    expect(screen.getAllByRole('button', { name: '收起完整消息', exact: true })[0]).toBe(originalToggle)
    expect(onLoadOlder).toHaveBeenCalledOnce()
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
  })

  it('does not let layout-generated scroll trigger older history or restore following, until explicitly requested', () => {
    const p = props(), onLoadOlder = vi.fn(() => new Promise<void>(() => {}))
    const view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' })
    geometry(region); open()
    fireEvent.scroll(region)
    expect(onLoadOlder).not.toHaveBeenCalled()
    region.scrollTop = 1500 // Even a near-bottom event is not consent to stop reading.
    fireEvent.scroll(region)
    vi.mocked(Element.prototype.scrollTo).mockClear()
    view.rerender(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} messages={[user, { ...reply, text: '又一段回复' }]} />)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '回到最新消息 ↓' }))
    expect(Element.prototype.scrollTo).toHaveBeenCalledWith({ top: 2000, behavior: 'auto' })
    vi.mocked(Element.prototype.scrollTo).mockClear()
    view.rerender(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} messages={[user, { ...reply, text: '恢复跟随后继续' }]} />)
    expect(Element.prototype.scrollTo).toHaveBeenCalledOnce()
  })

  it('keeps manual older-page loading available after the reading control moved the viewport', () => {
    const onLoadOlder = vi.fn(() => new Promise<void>(() => {}))
    render(<ChatView {...props()} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' })
    geometry(region); open(); fireEvent.scroll(region)
    expect(onLoadOlder).not.toHaveBeenCalled()
    region.scrollTop = 10; fireEvent.scroll(region)
    expect(onLoadOlder).toHaveBeenCalledOnce()
  })

  it('returns the stable top control into view when collapsing from the bottom of a long message', () => {
    render(<ChatView {...props()} />)
    const region = screen.getByRole('region', { name: '对话记录' })
    geometry(region); open(); region.scrollTop = 650
    fireEvent.click(screen.getAllByRole('button', { name: '收起完整消息', exact: true }).at(-1)!)
    expect(region.scrollTop).toBe(100)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '展开完整消息', exact: true }))
  })

  it.each(['profile', 'session', 'draftScope'] as const)('resets local reading and following when %s changes without an outer remount', change => {
    const p = { ...props(), ...(change === 'draftScope' ? { session: undefined, draftScope: 'directory:A' } : {}) }
    const view = render(<ChatView {...p} />)
    geometry(screen.getByRole('region', { name: '对话记录' })); open()
    const next = change === 'profile' ? { ...p, bot: { ...p.bot, id: 'other' } }
      : change === 'session' ? { ...p, session: { ...p.session!, id: 'other' } } : { ...p, draftScope: 'directory:B' }
    vi.mocked(Element.prototype.scrollTo).mockClear()
    view.rerender(<ChatView {...next} />)
    expect(screen.getByRole('button', { name: '展开完整消息', exact: true })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '回到最新消息 ↓' })).toBeNull()
    expect(Element.prototype.scrollTo).toHaveBeenCalledOnce()
  })

  it('keeps an expanded message and draft mounted while a narrow workspace hides and restores its chat pane', () => {
    const p = props(), view = render(<div hidden={false}><ChatView {...p} /></div>)
    const region = screen.getByRole('region', { name: '对话记录' }), input = screen.getByRole('textbox', { name: '发送消息给 开发' })
    geometry(region); open(); fireEvent.change(input, { target: { value: '正在核对的后续问题' } })
    view.rerender(<div hidden><ChatView {...p} /></div>)
    view.rerender(<div hidden={false}><ChatView {...p} /></div>)
    expect(screen.getByRole('region', { name: '对话记录' })).toBe(region)
    expect(screen.getByRole('textbox', { name: '发送消息给 开发' })).toBe(input)
    expect(input).toHaveProperty('value', '正在核对的后续问题')
    expect(screen.getAllByRole('button', { name: '收起完整消息', exact: true })).toHaveLength(2)
  })

  it('fences an old page rejection after switching conversation while the new page is still pending', async () => {
    const p = props(), first = pending<void>(), second = pending<void>()
    const view = render(<ChatView {...p} hasOlder onLoadOlder={() => first.promise} />)
    const region = screen.getByRole('region', { name: '对话记录' }), size = geometry(region)
    fireEvent.scroll(region)
    const next = { ...p, session: { ...p.session!, id: 'second' } }
    view.rerender(<ChatView {...next} hasOlder onLoadOlder={() => second.promise} />)
    region.scrollTop = 25; fireEvent.scroll(region)
    await act(async () => first.reject(new Error('旧会话读取失败')))
    size.prepend = 700
    view.rerender(<ChatView {...next} hasOlder loadingOlder onLoadOlder={() => second.promise} messages={[{ id: 'old', role: 'assistant', text: '新会话旧页', createdAt: '' }, ...p.messages]} />)
    expect(region.scrollTop).toBe(725)
  })

  it('leaves following active when the user jumps to latest before an older request settles', () => {
    const p = props(), request = pending<void>(), onLoadOlder = () => request.promise
    const view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' }), size = geometry(region)
    fireEvent.scroll(region); open()
    fireEvent.click(screen.getByRole('button', { name: '回到最新消息 ↓' }))
    vi.mocked(Element.prototype.scrollTo).mockClear(); size.prepend = 700
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'old', role: 'assistant', text: '旧页', createdAt: '' }, ...p.messages]} />)
    expect(Element.prototype.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 2700, behavior: 'auto' })
  })

  it('synchronizes the pending page baseline when clipboard failure adds a manual-copy surface', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('not allowed')) } })
    const p = props(), request = pending<void>(), onLoadOlder = () => request.promise
    const view = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' }), size = geometry(region)
    fireEvent.scroll(region)
    fireEvent.click(screen.getByRole('button', { name: '复制完整原文' }))
    await screen.findByRole('textbox', { name: '完整公开原文' })
    size.prepend = 700
    view.rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={[{ id: 'old', role: 'assistant', text: '旧页', createdAt: '' }, ...p.messages]} />)
    expect(region.scrollTop).toBe(725)
  })

  it('pauses group updates while reading and resets same-ID message state for another native owner', () => {
    const p: GroupChatViewProps = { group: { ownerProfile: 'owner-a', roomId: 'shared', name: '群讨论', members: [] }, messages: [user, { ...reply, author: '设计师' }], onSend: vi.fn() }
    const view = render(<GroupChatView {...p} />)
    const region = screen.getByRole('region', { name: '群聊记录' })
    geometry(region); open(); region.scrollTop = 1500; fireEvent.scroll(region)
    vi.mocked(Element.prototype.scrollTo).mockClear()
    view.rerender(<GroupChatView {...p} messages={[user, { ...reply, text: '群回复更新', author: '设计师' }]} />)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    expect(screen.getByText('设计师')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '回到最新消息 ↓' }))
    expect(Element.prototype.scrollTo).toHaveBeenCalledOnce()
    view.rerender(<GroupChatView {...p} group={{ ...p.group, ownerProfile: 'owner-b' }} />)
    expect(screen.getByRole('button', { name: '展开完整消息', exact: true })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '回到最新消息 ↓' })).toBeNull()
  })
})

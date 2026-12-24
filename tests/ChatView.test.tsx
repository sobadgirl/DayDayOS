// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { ImmersiveWorkspaceView } from '../src/components/ImmersiveWorkspaceView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'
import type { ComposerApi } from '../src/features/chat-composer/types'

const draftComposerApi = (): ComposerApi => ({
  catalog: vi.fn(async () => ({ pairs: [], canon: {}, commands: {}, skills: {}, sub: {} })),
  models: vi.fn(async () => ({ options: [] })),
  completeSlash: vi.fn(async () => ({ items: [] })),
  completeReferences: vi.fn(async () => []),
  prepareSkillSubmission: vi.fn(),
})

const props = (): ChatViewProps => ({
  bot: { id: 'designer', name: '设计师', group: '设计', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' },
  messages: [], isStreaming: false, sessions: [], onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn()
})

describe('project chat', () => {
  it('keeps the recipient and working directory available without a second session switcher', () => {
    const p = props()
    const openBot = vi.fn()
    const openProject = vi.fn()
    render(<ChatView {...p} workspace projectName="小程序" cwd="/repo/miniprogram" onOpenBot={openBot} onOpenProject={openProject} />)
    expect(screen.getByRole('heading', { name: '新对话' })).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: '选择会话' })).toBeNull()
    expect(screen.queryByRole('button', { name: '新建会话' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('button', { name: '对话菜单' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '查看 设计师 资料' }))
    expect(openBot).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('button', { name: '对话菜单' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '会话详情' }))
    expect(screen.getByText('/repo/miniprogram', { selector: 'code' }).closest('[hidden]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '小程序' }))
    expect(openProject).toHaveBeenCalledOnce()
    expect(p.onSend).not.toHaveBeenCalled()
  })

  it('switches an immersive project to the selected BOT when two sessions share a stored ID and title', () => {
    const p = props()
    const peer = { ...p.bot, id: 'writer', name: '撰稿人' }
    const first = { id: 'same', title: '计划', preview: '' }
    const second = { ...first }
    const select = vi.fn()
    const retry = vi.fn()
    render(<ImmersiveWorkspaceView {...p} title="项目" files={[]} fileContent={null} onOpenFile={vi.fn()} onOpenFolder={vi.fn()} onSaveFile={vi.fn()} onExit={vi.fn()}
      session={first} projectHistory={{ sessions: [{ bot: p.bot, session: first }, { bot: peer, session: second }], onSelect: select, error: '历史暂不可用', onRetry: retry }} />)
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    const current = screen.getByRole('option', { name: /设计师.*计划/ })
    expect(current.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('option', { name: /撰稿人.*计划/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith(peer, second)
    expect(p.onSessionChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '重试对话列表' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('opens an empty project draft without sending or creating history', () => {
    const p = props()
    render(<ChatView {...p} workspace projectName="小程序" projectHistory={{ sessions: [], onSelect: vi.fn() }} />)
    expect(screen.getByRole<HTMLButtonElement>('combobox', { name: '切换项目对话' }).disabled).toBe(true)
    const draft = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.click(screen.getByRole('button', { name: '新建对话' }))
    expect(p.onNewSession).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(draft)
    expect(p.onSend).not.toHaveBeenCalled()
    expect(screen.getByText('使用项目工作目录与此 BOT 开始对话。')).toBeTruthy()
  })

  it('preserves the finder, selected identity and draft when the immersive wrapper refuses project navigation', () => {
    const p = props(), peer = { ...p.bot, id: 'writer', name: '撰稿人' }
    const first = { id: 'same', title: '计划', preview: '' }, second = { ...first }
    const select = vi.fn(() => false)
    render(<ImmersiveWorkspaceView {...p} title="项目" files={[]} fileContent={null} onOpenFile={vi.fn()} onOpenFolder={vi.fn()} onSaveFile={vi.fn()} onExit={vi.fn()}
      session={first} projectHistory={{ sessions: [{ bot: p.bot, session: first }, { bot: peer, session: second }], onSelect: select }} />)
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '拒绝离开时保留这段原稿' } })
    fireEvent.click(screen.getByRole('combobox', { name: '切换项目对话' }))
    fireEvent.click(screen.getByRole('option', { name: /撰稿人.*计划/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith(peer, second)
    expect(screen.getByRole('dialog', { name: '选择项目中的对话' })).toBeTruthy()
    expect(screen.getByRole('option', { name: /设计师.*计划/ }).getAttribute('aria-selected')).toBe('true')
    expect(input.value).toBe('拒绝离开时保留这段原稿')
    expect(p.onSessionChange).not.toHaveBeenCalled(); expect(p.onSend).not.toHaveBeenCalled()
  })

  it('offers a BOT choice only for the draft and preserves input when the host refuses a switch', () => {
    const p = props(), peer = { ...p.bot, id: 'writer', name: '撰稿人' }, select = vi.fn(() => false), openBot = vi.fn()
    render(<ChatView {...p} workspace projectName="小程序" cwd="/repo/miniprogram" onOpenBot={openBot}
      composerApi={draftComposerApi()} draftBotSelection={{ bots: [p.bot, peer], onSelect: select }} />)
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '需要保留的项目问题' } })
    fireEvent.click(screen.getByRole('combobox', { name: '选择新对话 BOT' }))
    fireEvent.click(screen.getByRole('option', { name: /撰稿人/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith(peer)
    expect(input.value).toBe('需要保留的项目问题')
    expect(screen.getByRole('combobox', { name: '选择新对话 BOT' }).getAttribute('title')).toContain('设计师')
    fireEvent.keyDown(screen.getByRole('button', { name: '对话菜单' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '会话详情' }))
    expect(screen.getByText('/repo/miniprogram', { selector: 'code' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '查看 BOT 资料' }))
    expect(openBot).toHaveBeenCalledOnce()
    expect(p.onSend).not.toHaveBeenCalled(); expect(p.onNewSession).not.toHaveBeenCalled()
  })

  it('never offers a recipient switch for an existing native conversation', () => {
    const p = props(), select = vi.fn(), session = { id: 'stored', title: '已有对话', preview: '' }
    render(<ChatView {...p} workspace session={session} draftBotSelection={{ bots: [p.bot], onSelect: select }} />)
    expect(screen.queryByRole('combobox', { name: '选择新对话 BOT' })).toBeNull()
    expect(screen.getByRole('heading', { name: '已有对话' })).toBeTruthy()
    expect(select).not.toHaveBeenCalled()
  })

  it('disables draft recipient selection while creating and retains the chosen BOT label', () => {
    const p = props(), select = vi.fn()
    render(<ChatView {...p} workspace loading composerApi={draftComposerApi()} draftBotSelection={{ bots: [p.bot], onSelect: select }} />)
    const choice = screen.getByRole<HTMLButtonElement>('combobox', { name: '选择新对话 BOT' })
    expect(choice.disabled).toBe(true)
    expect(choice.getAttribute('title')).toContain('设计师')
    fireEvent.click(choice)
    expect(screen.queryByRole('option')).toBeNull()
    expect(select).not.toHaveBeenCalled()
  })
})
beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)

describe('explicit workspace navigation focus handoff', () => {
  const removedSource = () => {
    const origin = document.createElement('button')
    document.body.append(origin); origin.focus(); origin.remove()
    return origin
  }
  const frame = () => act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())) })

  it('focuses the new entry once with preventScroll while retaining draft selection and subsequent user focus', async () => {
    const p = props(), handled = vi.fn(), request = { token: 1, target: 'draft-bot' as const, origin: removedSource() }
    const selection = { bots: [p.bot], onSelect: vi.fn() }
    const composerApi = draftComposerApi()
    const view = render(<ChatView {...p} composerApi={composerApi} draftBotSelection={selection} navigationFocus={request} onNavigationFocusHandled={handled} />)
    const trigger = screen.getByRole('combobox', { name: '选择新对话 BOT' }), focus = vi.spyOn(trigger, 'focus')
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '保住这段原稿与光标' } })
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(input.value).toBe('保住这段原稿与光标')
    input.focus()
    input.setSelectionRange(2, 5)
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5])
    view.rerender(<ChatView {...p} composerApi={composerApi} bot={{ ...p.bot, description: '资料异步补齐' }} draftBotSelection={selection} navigationFocus={request} onNavigationFocusHandled={handled} />)
    await frame()
    expect(document.activeElement).toBe(input); expect(handled).toHaveBeenCalledExactlyOnceWith(1)
    expect(input.value).toBe('保住这段原稿与光标')
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5])
    focus.mockRestore()
  })

  it('does not move focus when the source control still exists', async () => {
    const p = props(), handled = vi.fn()
    const origin = document.createElement('button'); document.body.append(origin); origin.focus()
    try {
      render(<ChatView {...p} draftBotSelection={{ bots: [p.bot], onSelect: vi.fn() }} navigationFocus={{ token: 2, target: 'draft-bot', origin }} onNavigationFocusHandled={handled} />)
      await waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith(2))
      expect(document.activeElement).toBe(origin)
    } finally { origin.remove() }
  })

  it('does not steal a newer external focus after an accepted choice', async () => {
    const p = props(), handled = vi.fn(), origin = removedSource()
    render(<><input aria-label="另一个明确操作" /><ChatView {...p} draftBotSelection={{ bots: [p.bot], onSelect: vi.fn() }} navigationFocus={{ token: 3, target: 'draft-bot', origin }} onNavigationFocusHandled={handled} /></>)
    const outside = screen.getByRole('textbox', { name: '另一个明确操作' }); outside.focus()
    await waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith(3))
    expect(document.activeElement).toBe(outside)
  })

  it.each(['hidden', 'disabled'])('consumes the handoff without focusing an unavailable %s target', async state => {
    const p = props(), handled = vi.fn(), origin = removedSource()
    render(<div hidden={state === 'hidden'}><ChatView {...p} loading={state === 'disabled'} draftBotSelection={{ bots: [p.bot], onSelect: vi.fn() }} navigationFocus={{ token: 4, target: 'draft-bot', origin }} onNavigationFocusHandled={handled} /></div>)
    await waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith(4))
    expect(document.activeElement).toBe(document.body)
  })

  it('cancels a superseded request and never autofocuses an initial or external destination', async () => {
    const p = props(), handled = vi.fn(), origin = removedSource()
    const view = render(<ChatView {...p} draftBotSelection={{ bots: [p.bot], onSelect: vi.fn() }} navigationFocus={{ token: 5, target: 'draft-bot', origin }} onNavigationFocusHandled={handled} />)
    view.rerender(<><input aria-label="外部导航目的地" /><ChatView {...p} draftBotSelection={{ bots: [p.bot], onSelect: vi.fn() }} /></>)
    const destination = screen.getByRole('textbox', { name: '外部导航目的地' }); destination.focus()
    await frame()
    expect(document.activeElement).toBe(destination); expect(handled).not.toHaveBeenCalled()
  })
})

describe('chat composer', () => {
  it('does not send the Enter used to confirm Chinese input', async () => {
    const p = props(); render(<ChatView {...p} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '设计页面' } })
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(p.onSend).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(p.onSend).toHaveBeenCalledExactlyOnceWith('设计页面'))
  })
  it('retains the message on rejected submission and retries the same text', async () => {
    const p = props(); p.onSend = vi.fn().mockRejectedValueOnce(new Error('发送失败')).mockResolvedValueOnce(undefined)
    render(<ChatView {...p} />)
    const input = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '请继续' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await screen.findByText('发送失败')
    expect(input.value).toBe('请继续')
    fireEvent.click(screen.getByRole('button', { name: '重试发送' }))
    await waitFor(() => expect(input.value).toBe(''))
    expect(p.onSend).toHaveBeenCalledTimes(2)
  })
  it('blocks submission while restoring history and forwards stop without clearing content', () => {
    const p = props(); const result = render(<ChatView {...p} loading />)
    const input = screen.getByRole('textbox') as HTMLTextAreaElement
    expect(input.disabled).toBe(true)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(p.onSend).not.toHaveBeenCalled()
    result.rerender(<ChatView {...p} isStreaming messages={[{ id: 'reply', role: 'assistant', text: '正在生成的内容', streaming: true, createdAt: '' }]} />)
    fireEvent.click(screen.getByRole('button', { name: '停止回复' }))
    expect(p.onStop).toHaveBeenCalledOnce()
    expect(screen.getByText('正在生成的内容')).toBeTruthy()
  })

  it('preserves the reading position during streaming and resumes following only when requested', () => {
    const p = props()
    const message = { id: 'reply', role: 'assistant' as const, text: '开始回复', streaming: true, createdAt: '' }
    const { rerender } = render(<ChatView {...p} isStreaming messages={[message]} />)
    const history = screen.getByRole('region', { name: '对话记录' })
    Object.defineProperties(history, {
      scrollHeight: { configurable: true, value: 1600 },
      clientWidth: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: 500 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    })
    fireEvent.scroll(history)
    vi.mocked(Element.prototype.scrollTo).mockClear()
    rerender(<ChatView {...p} isStreaming messages={[{ ...message, text: '继续回复但用户正在阅读上方' }]} />)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    expect(history.scrollTop).toBe(100)
    fireEvent.click(screen.getByRole('button', { name: '回到最新消息 ↓' }))
    expect(Element.prototype.scrollTo).toHaveBeenCalledWith({ top: 1600, behavior: 'auto' })
    vi.mocked(Element.prototype.scrollTo).mockClear()
    rerender(<ChatView {...p} isStreaming messages={[{ ...message, text: '最新的后续回复' }]} />)
    expect(Element.prototype.scrollTo).toHaveBeenCalledOnce()
  })

  it('follows incoming text when the user scrolls back near the bottom', () => {
    const p = props()
    const { rerender } = render(<ChatView {...p} />)
    const history = screen.getByRole('region', { name: '对话记录' })
    Object.defineProperties(history, {
      scrollHeight: { configurable: true, value: 1500 }, clientWidth: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: 500 },
      scrollTop: { configurable: true, writable: true, value: 980 },
    })
    fireEvent.scroll(history)
    vi.mocked(Element.prototype.scrollTo).mockClear()
    rerender(<ChatView {...p} messages={[{ id: 'new', role: 'assistant', text: '新消息', createdAt: '' }]} />)
    expect(Element.prototype.scrollTo).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: '回到最新消息 ↓' })).toBeNull()
  })
})

describe('focused conversation', () => {
  it('shows the selected history with a working composer and project link without list or file controls', async () => {
    const p = props()
    const project = vi.fn()
    const bot = vi.fn()
    const session = { id: 'named', title: '发布准备', preview: '' }
    render(<ChatView {...p} focused session={session} sessions={[session]}
      messages={[{ id: 'm', role: 'user', text: '之前的讨论', createdAt: '' }]}
      projectHistory={{ sessions: [{ bot: p.bot, session }], onSelect: vi.fn() }}
      onOpenBot={bot} projectName="小程序" onOpenProject={project}
      cwd="/work/repo" onOpenFiles={vi.fn()} sessionActions={<button>管理会话</button>} />)
    expect(screen.getByRole('heading', { name: '发布准备' })).toBeTruthy()
    expect(screen.getByText('之前的讨论')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: /新建|查看文件|管理会话/ })).toBeNull()
    expect(screen.queryByText('/work/repo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '小程序' }))
    fireEvent.click(screen.getByTitle('查看 BOT 资料'))
    expect(project).toHaveBeenCalledOnce()
    expect(bot).toHaveBeenCalledOnce()
    const input = screen.getByRole('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '继续之前的讨论' } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(p.onSend).toHaveBeenCalledExactlyOnceWith('继续之前的讨论'))
  })

  it('shows the background status stack above the composer even after the LLM turn is idle', () => {
    const p = props()
    const onStopProc = vi.fn(async () => {})
    render(<ChatView {...p} isStreaming={false} session={{ id: 's1', title: '长任务', preview: '' }}
      backgroundWork={{
        processes: [{ id: 'proc_1', command: 'claude -p "refactor"', status: 'running' }],
        subagents: [],
        killingIds: [],
        error: '',
        onStop: onStopProc,
        onDismiss: vi.fn(),
      }} />)
    const stack = screen.getByRole('region', { name: '后台运行状态' })
    const input = screen.getByRole('textbox', { name: '发送消息给 设计师' })
    expect(stack.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('1 个后台任务运行中')).toBeTruthy()
    expect(screen.getByText('claude -p "refactor"')).toBeTruthy()
  })
})

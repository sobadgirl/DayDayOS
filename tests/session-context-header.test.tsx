// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { deriveSessionContextPresentation, type SessionContextPresentationInput } from '../src/features/session-context/presentation'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'

const metadata = { id: 'stored', profile: 'designer', title: '继续原来的工作', preview: '', cwd: '/work/design' }
const p = (): ChatViewProps => ({
  bot: { id: 'designer', name: '设计师', group: '', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' },
  session: metadata, sessions: [], runtimeSessionId: 'runtime', messages: [{ id: 'original', role: 'assistant', text: '已确认的讨论线索', createdAt: '' }],
  isStreaming: false, showSessionSwitcher: false, request: vi.fn(), onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn(),
})
const model = (input: Partial<SessionContextPresentationInput> = {}) => deriveSessionContextPresentation({ existingSession: true, phase: 'ready', session: metadata, effectiveCwd: metadata.cwd, project: null, projectPhase: 'ready', ...input })
const detailsTrigger = () => screen.getByRole('button', { name: /^会话详情/ })
beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)

describe('session context confidence in the conversation header', () => {
  it('replaces first-read uncertainty with the actual directory without remounting discussion or changing the existing draft', () => {
    const props = p(), onFiles = vi.fn()
    const view = render(<ChatView {...props} cwd={undefined} onOpenFiles={onFiles} contextPresentation={model({ phase: 'pending', session: undefined, effectiveCwd: undefined, project: undefined, projectPhase: 'idle' })} />)
    expect(detailsTrigger().textContent).toContain('正在核实工作目录…')
    expect(screen.queryByText('未设置工作目录')).toBeNull()
    expect(screen.queryByText('未关联项目')).toBeNull()
    expect(screen.queryByRole('button', { name: '查看文件', exact: true })).toBeNull()
    const message = screen.getByText('已确认的讨论线索')
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '核实以后继续原稿' } }); input.setSelectionRange(2, 5)
    fireEvent.click(detailsTrigger())
    const details = screen.getByRole('region', { name: '会话详情' })
    expect(within(details).getByText(/尚未确认这段会话是否记录了工作目录/)).toBeTruthy()
    view.rerender(<ChatView {...props} cwd={metadata.cwd} onOpenFiles={onFiles} contextPresentation={model()} />)
    expect(detailsTrigger().getAttribute('aria-expanded')).toBe('true')
    expect(within(details).getByText(metadata.cwd, { selector: 'code' })).toBeTruthy()
    expect(screen.getByText('已确认的讨论线索')).toBe(message)
    expect(screen.getByRole('textbox', { name: '发送消息给 设计师' })).toBe(input)
    expect(input.value).toBe('核实以后继续原稿'); expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5])
    expect(onFiles).not.toHaveBeenCalled(); expect(props.request).not.toHaveBeenCalled(); expect(props.onSend).not.toHaveBeenCalled()
  })

  it('keeps a known path and existing file action during refresh and puts verification feedback outside the truncated summary', () => {
    const props = p(), onFiles = vi.fn(), view = render(<ChatView {...props} cwd={metadata.cwd} onOpenFiles={onFiles} contextPresentation={model()} />)
    view.rerender(<ChatView {...props} cwd={metadata.cwd} onOpenFiles={onFiles} contextPresentation={model({ phase: 'pending' })} />)
    expect(detailsTrigger().textContent).toContain('工作目录 · design')
    const notice = screen.getByText('目录：正在核对')
    expect(notice.closest('[hidden]')).toBeNull()
    expect(detailsTrigger().contains(notice)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '查看文件', exact: true }))
    expect(onFiles).toHaveBeenCalledOnce()
    fireEvent.click(detailsTrigger())
    expect(within(screen.getByRole('region', { name: '会话详情' })).getByText(metadata.cwd, { selector: 'code' })).toBeTruthy()
    expect(props.request).not.toHaveBeenCalled(); expect(props.onNewSession).not.toHaveBeenCalled()
  })

  it('does not hide the verified directory when only project lookup fails, and exposes only the existing retry callback', () => {
    const props = p(), retry = vi.fn(), files = vi.fn()
    render(<ChatView {...props} cwd={metadata.cwd} onOpenFiles={files} onRetryContext={retry} contextError="项目查询暂时失败"
      contextPresentation={model({ project: undefined, projectPhase: 'error', projectError: '项目查询暂时失败' })} />)
    expect(detailsTrigger().textContent).toContain('工作目录 · design')
    expect(detailsTrigger().textContent).not.toContain('工作上下文暂不可用')
    expect(screen.getByText('项目：项目归属暂不可用').closest('[hidden]')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('项目查询暂时失败')
    fireEvent.click(detailsTrigger())
    expect(screen.queryByText('未关联项目')).toBeNull()
    expect(screen.getByText(metadata.cwd, { selector: 'code' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试信息' }))
    expect(retry).toHaveBeenCalledOnce(); expect(files).not.toHaveBeenCalled(); expect(props.onSend).not.toHaveBeenCalled()
  })

  it('keeps prior directory text visible offline without calling it newly verified or altering the native action path', () => {
    const props = p(), onFiles = vi.fn()
    render(<ChatView {...props} cwd={metadata.cwd} onOpenFiles={onFiles} contextPresentation={model({ phase: 'offline', projectPhase: 'offline' })} />)
    expect(detailsTrigger().textContent).toContain('工作目录 · design')
    expect(screen.getByText('目录：连接恢复后再核实')).toBeTruthy()
    fireEvent.click(detailsTrigger())
    expect(screen.getByText(metadata.cwd, { selector: 'code' })).toBeTruthy()
    expect(screen.getByText(/不表示当前连接、文件权限或内容已经核验/)).toBeTruthy()
    expect(props.request).not.toHaveBeenCalled(); expect(onFiles).not.toHaveBeenCalled()
  })

  it.each([
    { cwd: null, label: '此会话未记录工作目录' },
    { cwd: undefined, label: '原生未提供工作目录信息' },
  ])('shows confirmed directory information as "$label" without fabricating a file entry', ({ cwd, label }) => {
    const props = p()
    render(<ChatView {...props} cwd={undefined} onOpenFiles={vi.fn()} contextPresentation={model({ effectiveCwd: undefined, session: { ...metadata, cwd }, project: undefined, projectPhase: 'idle' })} />)
    expect(detailsTrigger().textContent).toContain(label)
    expect(screen.queryByRole('button', { name: '查看文件', exact: true })).toBeNull()
    fireEvent.click(detailsTrigger())
    expect(within(screen.getByRole('region', { name: '会话详情' })).getByText(label)).toBeTruthy()
    expect(props.onNewSession).not.toHaveBeenCalled(); expect(props.request).not.toHaveBeenCalled()
  })

  it('shows a failed first read as unavailable rather than empty and retains the current input through retry feedback', () => {
    const props = p(), retry = vi.fn()
    render(<ChatView {...props} cwd={undefined} contextError="会话信息读取失败" onRetryContext={retry}
      contextPresentation={model({ phase: 'error', error: '会话信息读取失败', effectiveCwd: undefined, session: undefined, project: undefined, projectPhase: 'idle' })} />)
    expect(detailsTrigger().textContent).toContain('工作目录暂不可用')
    expect(screen.queryByText('未设置工作目录')).toBeNull()
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '发送消息给 设计师' })
    fireEvent.change(input, { target: { value: '失败时也不丢输入' } })
    fireEvent.click(screen.getByRole('button', { name: '重试信息' }))
    expect(retry).toHaveBeenCalledOnce(); expect(input.value).toBe('失败时也不丢输入')
    expect(props.onSend).not.toHaveBeenCalled(); expect(props.request).not.toHaveBeenCalled()
  })
})

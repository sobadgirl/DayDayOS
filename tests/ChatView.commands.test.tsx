// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
import { clearConversationDrafts } from '../src/app/hooks/useConversationDraft'
import type { ComposerApi, ComposerRequest } from '../src/features/chat-composer/types'

beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)
const model = { model: 'chosen', provider: 'configured', providerName: 'Configured', current: true, unavailable: false }
const api = (): ComposerApi => ({ catalog: vi.fn(async () => ({ pairs: [['/model', 'Model'], ['/reasoning', 'Reasoning']], canon: { '/model': '/model', '/reasoning': '/reasoning' }, commands: {}, skills: {}, sub: {} })), models: vi.fn(async () => ({ options: [model] })), completeSlash: vi.fn(async () => ({ items: [] })), completeReferences: vi.fn(async () => []), prepareSkillSubmission: vi.fn() })
const props = (request: ComposerRequest): ChatViewProps => ({ bot: { id: 'designer', name: '设计师', group: '', subtitle: '', description: '', emoji: 'D', accent: '#6755df', online: true, lastSeen: '' }, session: { id: 'stored', profileId: 'designer', title: 'Existing', preview: '', status: 'idle' }, runtimeSessionId: 'runtime', messages: [], isStreaming: false, sessions: [], composerApi: api(), request, onSend: vi.fn(), onStop: vi.fn(), onNewSession: vi.fn(), onSessionChange: vi.fn() })

it('selects inline, executes only on send, and shows compact confirmation instead of a second picker', async () => {
  let writes = 0
  const request = vi.fn(async (method: string) => method === 'config.get' || method === 'session.stats' || method === 'session.context_breakdown' ? {} : method === 'model.options' ? { providers: [{ slug: 'configured', name: 'Configured', models: ['chosen'] }] } : method === 'session.resume' ? { session_id: 'runtime', revision: 7, execution_generation: 2 } : ++writes === 1 ? { session_id: 'runtime', operation: 'model', status: 'confirmation_required', confirm: 'native-token', confirm_message: '原生费用确认' } : { session_id: 'runtime', operation: 'model', status: 'noop', model: 'chosen', provider: 'configured', revision: 7 })
  const p = props(request as ComposerRequest)
  render(<ChatView {...p} />)
  const input = screen.getByRole('textbox', { name: '发送消息给 设计师' }) as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '/model' } })
  fireEvent.click(await screen.findByRole('option', { name: /chosen/ }))
  expect(writes).toBe(0); expect(input.value).toBe('/model chosen --provider configured ')
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await screen.findByText('原生费用确认')
  expect(screen.queryByRole('dialog')).toBeNull(); expect(input.value).toContain('/model chosen')
  expect(p.onSend).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '确认切换模型' }))
  await waitFor(() => expect(input.value).toBe(''))
  expect(writes).toBe(2); expect(screen.queryByText('原生费用确认')).toBeNull()
  fireEvent.change(input, { target: { value: '/reasoning ultra' } })
  expect(screen.queryByText('当前会话模型：chosen。')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('keeps model search outside the clipped chat column and inside the expanded composer when enlarged', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  try {
    const request = vi.fn(async (method: string) => method === 'model.options'
      ? { providers: [{ slug: 'configured', name: 'Configured', models: ['chosen', 'other'] }] }
      : {})
    const { container } = render(<div style={{ overflow: 'hidden', width: 240 }}><ChatView {...props(request as ComposerRequest)} workspace /></div>)
    const trigger = screen.getByRole('button', { name: '选择模型' })
    fireEvent.click(trigger)
    const search = await screen.findByRole('textbox', { name: '搜索模型' })
    expect(container.contains(search)).toBe(false)
    fireEvent.mouseDown(search)
    fireEvent.change(search, { target: { value: 'chosen' } })
    expect(screen.getByRole('button', { name: 'chosen' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'other' })).toBeNull()
    fireEvent.keyDown(search, { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(trigger))

    fireEvent.click(screen.getByRole('button', { name: '放大输入框' }))
    // jsdom hides native popovers even after the composer enters expanded mode.
    const expanded = screen.getByRole('dialog', { hidden: true })
    fireEvent.click(trigger)
    expect(expanded.contains(await screen.findByLabelText('搜索模型'))).toBe(true)
    expect(screen.getByText('other')).toBeTruthy()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('preserves an existing session command if the runtime is missing after disconnect', async () => {
  const request = vi.fn(async (_method: string) => ({})), p = props(request as ComposerRequest)
  render(<ChatView {...p} runtimeSessionId={undefined} error="连接已断开" />)
  const input = screen.getByRole('textbox', { name: '发送消息给 设计师' }) as HTMLTextAreaElement
  await waitFor(() => expect(p.composerApi!.catalog).toHaveBeenCalled())
  fireEvent.change(input, { target: { value: '/reasoning ultra' } })
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await screen.findByText(/这个会话尚未恢复/)
  expect(input.value).toBe('/reasoning ultra'); expect(request.mock.calls.filter(([method]) => !['config.get', 'model.options', 'session.stats', 'session.context_breakdown'].includes(method))).toEqual([]); expect(p.onSend).not.toHaveBeenCalled()
  expect(screen.queryByText(/新会话推理强度/)).toBeNull()
})

it('reads the native reasoning setting and toggles the existing transcript without deleting answers or commentary', async () => {
  let display = 'hide'
  const request = vi.fn(async (method: string, params: Record<string, string>) => {
    if (method === 'model.options') return { providers: [{ slug: 'configured', models: ['chosen'] }] }
    if (params.key === 'reasoning' && method === 'config.get') return { value: 'low', display }
    if (params.key === 'reasoning' && method === 'config.set') {
      display = params.value
      return { key: 'reasoning', value: display }
    }
    return {}
  })
  const p = props(request as ComposerRequest)
  const original = { id: 'a', role: 'assistant' as const, text: '已核对', reasoning: '推理片段内容', commentary: ['独立的进度记录'], createdAt: '' }
  render(<ChatView {...p} messages={[original]} />)
  const input = screen.getByRole('textbox', { name: '发送消息给 设计师' }) as HTMLTextAreaElement
  const run = async (text: string) => {
    fireEvent.change(input, { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    await waitFor(() => expect(input.value).toBe(''))
  }
  await waitFor(() => expect(request).toHaveBeenCalledWith('config.get', { key: 'reasoning', profile: 'designer', session_id: 'runtime' }))
  await run('/reasoning')
  expect((await screen.findByText(/当前会话思考强度：low/)).textContent).toContain('隐藏')
  fireEvent.click(document.querySelector('.process-header')!)
  expect(await screen.findByText('独立的进度记录')).toBeTruthy()
  expect(screen.queryByText('推理片段内容')).toBeNull()
  await run('/reasoning show')
  expect(await screen.findByText('推理片段内容')).toBeTruthy()
  await run('/reasoning hide')
  expect(screen.queryByText('推理片段内容')).toBeNull()
  expect(screen.getByText('已核对')).toBeTruthy()
  expect(screen.getByText('独立的进度记录')).toBeTruthy()
  expect(original.reasoning).toBe('推理片段内容')
  expect(p.onSend).not.toHaveBeenCalled()
})

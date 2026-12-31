// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Journey } from '../src/features/chat-composer/journey'

const skill = { id: 'edit-guide', label: '写作指南', kind: 'skill', category: 'editing', useCount: 4, timestamp: 1710000000 }
const memory = { id: 'memory:profile:0:abc123def456', label: '用短句', kind: 'memory', memorySource: 'profile', timestamp: 1720000000 }
const graph = { nodes: [memory, skill], edges: [{ source: memory.id, target: skill.id }] }
const empty = { nodes: [], edges: [] }
const reply = (value: unknown, status = 200) => ({ ok: status === 200, status, json: async () => value })
const fetchApi = vi.fn()
const props = { profile: 'assistant-2', sessionId: 'runtime-a', identityKey: 8, onClose: vi.fn() }
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const rows = () => within(screen.getByRole('region', { name: '学习条目' }))

beforeEach(() => {
  fetchApi.mockReset()
  props.onClose.mockReset()
  vi.stubGlobal('fetch', fetchApi)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('uses native profile-scoped edges and opens only the selected node as plain text', async () => {
  fetchApi.mockResolvedValueOnce(reply(graph))
    .mockResolvedValueOnce(reply({ ok: true, id: memory.id, kind: memory.kind, content: '<img src="example.invalid"> 先给结论' }))
    .mockResolvedValueOnce(reply({ ok: true, id: skill.id, kind: skill.kind, content: '# 写作规范' }))
  const { container } = render(<Journey {...props} />)
  await screen.findByText('关联 1')
  expect(fetchApi).toHaveBeenCalledExactlyOnceWith('/api/learning/graph?profile=assistant-2', expect.objectContaining({
    credentials: 'include', redirect: 'error', cache: 'no-store', mode: 'same-origin'
  }))
  fireEvent.click(button('查看记忆 用短句'))
  await screen.findByText('<img src="example.invalid"> 先给结论')
  expect(container.querySelector('img')).toBeNull()
  expect(fetchApi.mock.calls[1][0]).toBe('/api/learning/node?profile=assistant-2&id=memory%3Aprofile%3A0%3Aabc123def456')
  fireEvent.click(rows().getByRole('button', { name: '写作指南' }))
  await screen.findByText('# 写作规范')
  expect(screen.queryByText(/先给结论/)).toBeNull()
  expect(fetchApi.mock.calls.every(([, options]) => !options.method || options.method === 'GET')).toBe(true)
  fireEvent.click(button('关闭星图'))
  expect(props.onClose).toHaveBeenCalledOnce()
})

it('filters the list, scrubs in chronological order and hides edges before both endpoints exist', async () => {
  fetchApi.mockResolvedValueOnce(reply(graph))
  render(<Journey {...props} />)
  await screen.findByText('技能 1')
  fireEvent.click(button('记忆'))
  expect(rows().queryByText(skill.label)).toBeNull()
  expect(rows().getByText(memory.label)).toBeTruthy()
  fireEvent.click(button('全部'))
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Editing' } })
  expect(rows().getByText(skill.label)).toBeTruthy()
  expect(rows().queryByText(memory.label)).toBeNull()
  fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } })
  expect(screen.getByText('记忆 0')).toBeTruthy()
  expect(screen.getByText('关联 0')).toBeTruthy()
  fireEvent.click(button('回放学习历程'))
  await screen.findByText('关联 1')
  expect(fetchApi).toHaveBeenCalledTimes(1)
})

it('fences both delayed graph and detail responses when switching BOT, conversation or account', async () => {
  let lateGraph!: (data: unknown) => void, lateNode!: (data: unknown) => void
  fetchApi.mockReturnValueOnce(new Promise(resolve => { lateGraph = resolve }))
    .mockResolvedValueOnce(reply(graph))
    .mockReturnValueOnce(new Promise(resolve => { lateNode = resolve }))
    .mockResolvedValueOnce(reply(empty)).mockResolvedValueOnce(reply(empty))
  const view = render(<Journey {...props} />)
  view.rerender(<Journey {...props} profile="writer" />)
  expect(fetchApi.mock.calls[0][1].signal.aborted).toBe(true)
  await screen.findByText('关联 1')
  await act(async () => lateGraph(reply({ nodes: [{ ...skill, label: '跨 BOT 迟到' }], edges: [] })))
  expect(screen.queryByText('跨 BOT 迟到')).toBeNull()
  fireEvent.click(button('查看记忆 用短句'))
  expect(fetchApi.mock.calls[2][0]).toContain('profile=writer&')
  view.rerender(<Journey {...props} profile="writer" sessionId="runtime-b" />)
  expect(fetchApi.mock.calls[2][1].signal.aborted).toBe(true)
  expect(screen.queryByText(memory.label)).toBeNull()
  await act(async () => lateNode(reply({ id: memory.id, kind: memory.kind, ok: true, content: '旧内容' })))
  expect(screen.queryByText('旧内容')).toBeNull()
  view.rerender(<Journey {...props} profile="writer" sessionId="runtime-b" identityKey={9} />)
  await waitFor(() => expect(fetchApi).toHaveBeenCalledTimes(5))
})

it('does not fall back to the launch BOT after a scoped denial, and rejects a mismatched detail', async () => {
  fetchApi.mockResolvedValueOnce(reply({ detail: 'private gateway diagnostic' }, 403))
    .mockResolvedValueOnce(reply(graph))
    .mockResolvedValueOnce(reply({ ok: true, id: 'other', kind: 'memory', content: '无关内容' }))
  render(<Journey {...props} />)
  await screen.findByRole('alert')
  expect(screen.queryByText(/private gateway diagnostic/)).toBeNull()
  expect(fetchApi).toHaveBeenCalledTimes(1)
  fireEvent.click(button('刷新星图'))
  await screen.findByText('关联 1')
  fireEvent.click(button('查看记忆 用短句'))
  await screen.findByRole('alert')
  expect(screen.queryByText('无关内容')).toBeNull()
  expect(fetchApi.mock.calls.every(([path]) => path.includes('profile=assistant-2'))).toBe(true)
})

it('distinguishes an empty graph from a malformed response and refuses a blank profile', async () => {
  fetchApi.mockResolvedValueOnce(reply({ nodes: [skill, skill], edges: [] })).mockResolvedValueOnce(reply(empty))
  const view = render(<Journey {...props} profile=" " />)
  await screen.findByRole('alert')
  view.rerender(<Journey {...props} profile="current" />)
  await screen.findByRole('alert')
  expect(fetchApi).not.toHaveBeenCalled()
  view.rerender(<Journey {...props} />)
  await screen.findByText(/重复/)
  fireEvent.click(button('刷新星图'))
  await screen.findByText(/还没有记录/)
  expect(fetchApi).toHaveBeenCalledTimes(2)
})

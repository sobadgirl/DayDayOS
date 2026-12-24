// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FileReferenceButton } from '../src/components/FileReferenceButton'
import { clearConversationDrafts, clearConversationDraftsForSessions, useConversationDraft } from '../src/app/hooks/useConversationDraft'
import type { FileReferenceInput } from '../src/features/file-reference'

const makeInput = (): FileReferenceInput => ({ file: { ownerProfile: 'owner', path: '/work/计划.md', binary: false, truncated: false, dirty: false }, chat: { profile: 'owner', cwd: '/work', cwdIsFixed: true, draftScope: 'project:p' } })
const api = { completeReferences: vi.fn() }, inserted = vi.fn()
function Host({ input, epoch = 1 }: { input: FileReferenceInput; epoch?: number }) {
  const { draft, setDraft } = useConversationDraft({ kind: 'session', profile: input.chat.profile, sessionId: input.chat.sessionId, scope: input.chat.draftScope })
  return <><textarea aria-label="草稿" value={draft} onChange={event => setDraft(event.target.value)} /><FileReferenceButton input={input} api={api} identityEpoch={epoch} onInserted={inserted} /></>
}
const draft = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '草稿' })
const click = () => fireEvent.click(screen.getByRole('button', { name: '加入对话' }))
function pending() { let resolve!: (rows: { text: string }[]) => void; const promise = new Promise<{ text: string }[]>(done => { resolve = done }); return { resolve, promise } }
beforeEach(() => { clearConversationDrafts(); vi.resetAllMocks() })
afterEach(cleanup)

it('adds a quoted reference to the current project draft without creating or sending anything', async () => {
  vi.useFakeTimers()
  try {
    render(<Host input={makeInput()} />)
    fireEvent.change(draft(), { target: { value: '请核对这些结论' } })
    await act(async () => { click() })
    expect(draft().value).toBe('请核对这些结论\n\n@file:`计划.md` ')
    expect(api.completeReferences).not.toHaveBeenCalled(); expect(inserted).toHaveBeenCalledOnce()
    // 成功不展示按钮下方说明文字，只在按钮上展示约 2 秒反馈后自动恢复。
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByText(/已加入输入/)).toBeNull()
    const addedButton = screen.getByRole('button', { name: '已加入对话' })
    expect(addedButton.classList.contains('is-added')).toBe(true)
    act(() => { vi.advanceTimersByTime(1999) })
    expect(screen.getByRole('button', { name: '已加入对话' })).toBeTruthy()
    act(() => { vi.advanceTimersByTime(1) })
    const restoredButton = screen.getByRole('button', { name: '加入对话' })
    expect(restoredButton.classList.contains('is-added')).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
it('preserves text edited during native verification and only inserts into the actual persisted identity', async () => {
  const request = pending(), input = makeInput(); input.chat.sessionId = 'stored'; input.chat.runtimeSessionId = 'runtime'
  api.completeReferences.mockReturnValue(request.promise)
  render(<Host input={input} />); click()
  fireEvent.change(draft(), { target: { value: '等待时补充的问题' } })
  await act(async () => request.resolve([{ text: '@file:计划.md' }]))
  expect(draft().value).toBe('等待时补充的问题\n\n@file:`计划.md` ')
  expect(api.completeReferences).toHaveBeenCalledExactlyOnceWith({ profile: 'owner', sessionId: 'runtime', cwd: '/work' }, '@file:/work/计划.md')
})
it('does not turn a prepared slash command into a file prompt', async () => {
  render(<Host input={makeInput()} />)
  fireEvent.change(draft(), { target: { value: '/model selected' } }); click()
  expect((await screen.findByRole('alert')).textContent).toContain('还有命令')
  expect(draft().value).toBe('/model selected'); expect(inserted).not.toHaveBeenCalled()
})
it('explains unsaved content and keeps the file and existing draft untouched', async () => {
  const input = makeInput(); input.file.dirty = true
  render(<Host input={input} />); fireEvent.change(draft(), { target: { value: '我的问题' } }); click()
  expect((await screen.findByRole('alert')).textContent).toContain('先保存文件')
  expect(draft().value).toBe('我的问题'); expect(api.completeReferences).not.toHaveBeenCalled()
})
it('ignores a late result after changing file or conversation', async () => {
  const request = pending(), input = makeInput(); input.chat.sessionId = 'one'; input.chat.runtimeSessionId = 'runtime-one'
  api.completeReferences.mockReturnValue(request.promise)
  const view = render(<Host input={input} />); click()
  const next = { ...input, chat: { ...input.chat, sessionId: 'two', runtimeSessionId: 'runtime-two' } }
  view.rerender(<Host input={next} />)
  await act(async () => request.resolve([{ text: '@file:计划.md' }]))
  expect(draft().value).toBe(''); expect(inserted).not.toHaveBeenCalled()
})
it.each(['logout', 'delete'] as const)('never revives a draft after %s while native verification was pending', async action => {
  const request = pending(), input = makeInput(); input.chat.sessionId = 'one'; input.chat.runtimeSessionId = 'runtime-one'
  api.completeReferences.mockReturnValue(request.promise)
  render(<Host input={input} />); click()
  act(() => action === 'logout' ? clearConversationDrafts() : clearConversationDraftsForSessions('owner', ['one']))
  await act(async () => request.resolve([{ text: '@file:计划.md' }]))
  expect(draft().value).toBe(''); expect(inserted).not.toHaveBeenCalled()
})

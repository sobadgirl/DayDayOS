// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatView } from '../src/components/ChatView'
import { GroupChatView } from '../src/components/GroupChatView'
import { captureNewConversationDraft, clearConversationDrafts, moveNewConversationDraft, stageConversationDraft } from '../src/app/hooks/useConversationDraft'

type Kind = 'session' | 'group'
function conversation(kind: Kind, profile: string, id?: string, onSend: (text: string) => void | Promise<void> = vi.fn()) {
  return kind === 'session'
    ? <ChatView key={JSON.stringify([kind, profile, id])} bot={{ id: profile, name: profile, group: '', subtitle: '', description: '', emoji: 'A', accent: '#6755df', online: true, lastSeen: '' }}
      session={id === undefined ? undefined : { id, title: id, preview: '' }} sessions={[]} messages={[]} isStreaming={false} onSend={onSend} onStop={vi.fn()} onSessionChange={vi.fn()} onNewSession={vi.fn()} />
    : <GroupChatView key={JSON.stringify([kind, profile, id])} group={{ roomId: id!, ownerProfile: profile, name: id!, members: [] }} messages={[]} onSend={onSend} />
}
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement
function type(text: string) { fireEvent.change(input(), { target: { value: text } }) }
function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

beforeEach(() => { clearConversationDrafts(); Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)

describe.each<Kind>(['session', 'group'])('%s in-memory drafts', kind => {
  it('restores a draft after leaving and keeps other conversations and profiles separate', () => {
    const view = render(conversation(kind, 'designer', 'shared'))
    type('设计方案草稿')
    view.rerender(conversation(kind, 'designer', 'other'))
    expect(input().value).toBe('')
    type('另一个会话草稿')
    view.rerender(conversation(kind, 'developer', 'shared'))
    expect(input().value).toBe('')
    type('开发草稿')
    view.rerender(conversation(kind, 'designer', 'shared'))
    expect(input().value).toBe('设计方案草稿')
    view.unmount()
    render(conversation(kind, 'developer', 'shared'))
    expect(input().value).toBe('开发草稿')
  })

  it('retains a submitted draft until success, including success after the view unmounts', async () => {
    const pending = deferred()
    const onSend = vi.fn(() => pending.promise)
    const view = render(conversation(kind, 'designer', 'shared', onSend))
    type(' 等待确认的草稿 ')
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    expect(onSend).toHaveBeenCalledExactlyOnceWith('等待确认的草稿')
    expect(input().value).toBe(' 等待确认的草稿 ')
    view.rerender(conversation(kind, 'designer', 'other'))
    await act(async () => pending.resolve())
    view.rerender(conversation(kind, 'designer', 'shared'))
    expect(input().value).toBe('')
  })

  it('retains a failed submission after leaving and returning', async () => {
    const pending = deferred()
    const view = render(conversation(kind, 'designer', 'shared', () => pending.promise))
    type('发送失败也要保留')
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    view.rerender(conversation(kind, 'designer', 'other'))
    await act(async () => pending.reject(new Error('连接失败')))
    view.rerender(conversation(kind, 'designer', 'shared'))
    expect(input().value).toBe('发送失败也要保留')
  })

  it('does not erase a newer edit when an earlier submission succeeds late', async () => {
    const pending = deferred()
    const view = render(conversation(kind, 'designer', 'shared', () => pending.promise))
    type('已发送的内容')
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    view.rerender(conversation(kind, 'designer', 'other'))
    view.rerender(conversation(kind, 'designer', 'shared'))
    type('接着写的下一条')
    await act(async () => pending.resolve())
    expect(input().value).toBe('接着写的下一条')
  })

  it('clears mounted and saved drafts on sign-out and ignores success from the previous identity', async () => {
    const pending = deferred()
    const view = render(conversation(kind, 'designer', 'shared', () => pending.promise))
    type('同样的文字')
    fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
    act(clearConversationDrafts)
    expect(input().value).toBe('')
    view.unmount()
    render(conversation(kind, 'designer', 'shared'))
    type('同样的文字')
    await act(async () => pending.resolve())
    await waitFor(() => expect(input().value).toBe('同样的文字'))
  })
})

it('separates new-conversation drafts, stored IDs and native groups without delimiter collisions', () => {
  const view = render(conversation('session', 'designer'))
  type('新会话草稿')
  view.rerender(conversation('session', 'designer', 'new'))
  expect(input().value).toBe('')
  type('ID 为 new 的已有会话')
  view.rerender(conversation('group', 'designer', 'new'))
  expect(input().value).toBe('')
  view.rerender(conversation('session', 'a:b', 'c'))
  type('带分隔符的身份')
  view.rerender(conversation('session', 'a', 'b:c'))
  expect(input().value).toBe('')
  view.rerender(conversation('session', 'designer'))
  expect(input().value).toBe('新会话草稿')
})

it('moves a new conversation draft to the stored session before navigation and clears only on success', () => {
  const view = render(conversation('session', 'designer'))
  type('首次发送的内容')
  let confirmSubmitted!: () => void
  act(() => { confirmSubmitted = moveNewConversationDraft('designer', 'created-id') })
  expect(input().value).toBe('')
  view.rerender(conversation('session', 'designer', 'created-id'))
  expect(input().value).toBe('首次发送的内容')
  view.unmount()
  // The same identity restores the draft in a different workspace/immersion.
  render(<aside>{conversation('session', 'designer', 'created-id')}</aside>)
  expect(input().value).toBe('首次发送的内容')
  act(confirmSubmitted)
  expect(input().value).toBe('')
})

it('keeps a migrated draft retryable on first-send failure and preserves edits against late success', async () => {
  const view = render(conversation('session', 'designer'))
  type('创建后发送失败的内容')
  let confirmSubmitted!: () => void
  act(() => { confirmSubmitted = moveNewConversationDraft('designer', 'created-id') })
  const retry = vi.fn().mockRejectedValueOnce(new Error('发送失败')).mockResolvedValue(undefined)
  view.rerender(conversation('session', 'designer', 'created-id', retry))
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await screen.findByRole('alert')
  expect(input().value).toBe('创建后发送失败的内容')
  type('修订后的草稿')
  act(confirmSubmitted)
  expect(input().value).toBe('修订后的草稿')
  fireEvent.click(screen.getByRole('button', { name: '重试发送' }))
  await waitFor(() => expect(input().value).toBe(''))
  expect(retry).toHaveBeenLastCalledWith('修订后的草稿')
})

it('never overwrites a pre-existing target draft when moving a new conversation', () => {
  const view = render(conversation('session', 'designer', 'already-exists'))
  type('已有草稿')
  view.rerender(conversation('session', 'designer'))
  type('新会话草稿')
  act(() => moveNewConversationDraft('designer', 'already-exists')())
  expect(input().value).toBe('新会话草稿')
  view.rerender(conversation('session', 'designer', 'already-exists'))
  expect(input().value).toBe('已有草稿')
})

it('stages the Home submission in its stored session until the original send succeeds', () => {
  const confirmSubmitted = stageConversationDraft('designer', 'from-home', '首页发送内容')
  const view = render(conversation('session', 'designer', 'from-home'))
  expect(input().value).toBe('首页发送内容')
  view.rerender(conversation('session', 'developer', 'from-home'))
  expect(input().value).toBe('')
  view.rerender(conversation('session', 'designer', 'from-home'))
  expect(input().value).toBe('首页发送内容')
  act(confirmSubmitted)
  expect(input().value).toBe('')
})

it('does not clear staged text from a later login when the original Home submission completes', () => {
  const oldSuccess = stageConversationDraft('designer', 'from-home', '相同文字')
  clearConversationDrafts()
  stageConversationDraft('designer', 'from-home', '相同文字')
  render(conversation('session', 'designer', 'from-home'))
  act(oldSuccess)
  expect(input().value).toBe('相同文字')
})

it('stages the originally submitted A after creation without moving or clearing a later new-conversation draft B', () => {
  const view = render(conversation('session', 'designer'))
  type('准备发送的 A')
  const created = captureNewConversationDraft('designer', '准备发送的 A')
  // The user leaves while creation is pending, then starts another draft.
  view.rerender(conversation('session', 'developer'))
  view.rerender(conversation('session', 'designer'))
  type('后来写的 B')
  let confirmSubmitted!: () => void
  act(() => { confirmSubmitted = created('created-A') })
  expect(input().value).toBe('后来写的 B')
  view.rerender(conversation('session', 'designer', 'created-A'))
  expect(input().value).toBe('准备发送的 A')
  act(confirmSubmitted)
  expect(input().value).toBe('')
  view.rerender(conversation('session', 'designer'))
  expect(input().value).toBe('后来写的 B')
})

it('does not stage an old new-conversation submission when creation completes after sign-out', () => {
  const view = render(conversation('session', 'designer'))
  type('旧账号提交的内容')
  const created = captureNewConversationDraft('designer', '旧账号提交的内容')
  act(clearConversationDrafts)
  type('新登录的草稿')
  act(() => created('late-created')())
  expect(input().value).toBe('新登录的草稿')
  view.rerender(conversation('session', 'designer', 'late-created'))
  expect(input().value).toBe('')
})

// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { captureNewConversationDraft, clearConversationDrafts, clearConversationDraftsForSessions, stageConversationDraft, useConversationDraft } from '../src/app/hooks/useConversationDraft'

beforeEach(clearConversationDrafts)
afterEach(cleanup)

describe('deleted session draft retirement', () => {
  it('clears only the deleted profile sessions, preserving other profiles, groups and new-chat drafts', () => {
    const { result } = renderHook(() => ({
      target: useConversationDraft({ kind: 'session', profile: 'designer', sessionId: 'same' }),
      sibling: useConversationDraft({ kind: 'session', profile: 'designer', sessionId: 'keep' }),
      other: useConversationDraft({ kind: 'session', profile: 'default', sessionId: 'same' }),
      group: useConversationDraft({ kind: 'group', profile: 'designer', roomId: 'same' }),
      fresh: useConversationDraft({ kind: 'session', profile: 'designer' }),
    }))
    act(() => { for (const [key, draft] of Object.entries(result.current)) draft.setDraft(key) })
    const staleSetter = result.current.target.setDraft
    act(() => clearConversationDraftsForSessions('designer', ['same']))
    expect(result.current.target.draft).toBe('')
    expect(result.current.sibling.draft).toBe('sibling')
    expect(result.current.other.draft).toBe('other')
    expect(result.current.group.draft).toBe('group')
    expect(result.current.fresh.draft).toBe('fresh')
    act(() => staleSetter('late editor write'))
    expect(result.current.target.draft).toBe('')
    act(() => stageConversationDraft('designer', 'same', 'late staging'))
    expect(result.current.target.draft).toBe('')
  })
  it('does not transfer a pending first-message draft into a deleted session or erase its source draft', () => {
    const { result } = renderHook(() => ({
      fresh: useConversationDraft({ kind: 'session', profile: 'designer' }),
      target: useConversationDraft({ kind: 'session', profile: 'designer', sessionId: 'deleted' }),
    }))
    act(() => result.current.fresh.setDraft('first message'))
    const transfer = captureNewConversationDraft('designer', 'first message')
    act(() => { clearConversationDraftsForSessions('designer', ['deleted']); transfer('deleted')() })
    expect(result.current.target.draft).toBe('')
    expect(result.current.fresh.draft).toBe('first message')
  })
  it('does not invalidate another profile submission callback and resets deletion markers for a new login', () => {
    const { result } = renderHook(() => ({
      deleted: useConversationDraft({ kind: 'session', profile: 'designer', sessionId: 'same' }),
      keep: useConversationDraft({ kind: 'session', profile: 'default', sessionId: 'same' }),
    }))
    act(() => { result.current.deleted.setDraft('delete'); result.current.keep.setDraft('submitted') })
    const accepted = result.current.keep.beginSubmission()
    act(() => { clearConversationDraftsForSessions('designer', ['same']); accepted() })
    expect(result.current.keep.draft).toBe('')
    act(clearConversationDrafts)
    act(() => result.current.deleted.setDraft('new account draft'))
    expect(result.current.deleted.draft).toBe('new account draft')
  })
})

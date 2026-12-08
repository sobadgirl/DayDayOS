// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { clearConversationDrafts, prepareNewDraftRecipientChange, useConversationDraft } from '../src/app/hooks/useConversationDraft'

afterEach(() => { cleanup(); clearConversationDrafts() })
const draft = (profile: string, scope = 'owner:project') => renderHook(() => useConversationDraft({ kind: 'session', profile, scope }))

describe('changing a project draft recipient', () => {
  it('stages nothing before accepted navigation, then moves text only into an empty destination', () => {
    const source = draft('owner'), target = draft('assistant'), otherProject = draft('owner', 'owner:other')
    act(() => { source.result.current.setDraft('项目材料与原问题'); otherProject.result.current.setDraft('另一项目') })
    const change = prepareNewDraftRecipientChange('owner', 'assistant', 'owner:project')
    expect(change.restoresExisting).toBe(false)
    expect(source.result.current.draft).toBe('项目材料与原问题')
    expect(target.result.current.draft).toBe('')
    act(() => { expect(change.commit()).toBe(true) })
    expect(source.result.current.draft).toBe('')
    expect(target.result.current.draft).toBe('项目材料与原问题')
    expect(otherProject.result.current.draft).toBe('另一项目')
  })

  it('signals an existing destination and keeps both drafts when restoring it', () => {
    const source = draft('owner'), target = draft('assistant')
    act(() => { source.result.current.setDraft('当前构思'); target.result.current.setDraft('已有设计草稿') })
    const change = prepareNewDraftRecipientChange('owner', 'assistant', 'owner:project')
    expect(change.restoresExisting).toBe(true)
    // Canceling never calls commit; both drafts are unchanged.
    expect(source.result.current.draft).toBe('当前构思')
    expect(target.result.current.draft).toBe('已有设计草稿')
    act(() => { expect(change.commit()).toBe(true) })
    expect(source.result.current.draft).toBe('当前构思')
    expect(target.result.current.draft).toBe('已有设计草稿')
  })

  it('rejects a stale move after either source or destination has changed', () => {
    const source = draft('owner'), target = draft('assistant')
    act(() => source.result.current.setDraft('原稿'))
    const first = prepareNewDraftRecipientChange('owner', 'assistant', 'owner:project')
    act(() => source.result.current.setDraft('原稿的新编辑'))
    expect(first.isCurrent()).toBe(false)
    expect(first.commit()).toBe(false)
    const second = prepareNewDraftRecipientChange('owner', 'assistant', 'owner:project')
    act(() => target.result.current.setDraft('目标的新草稿'))
    expect(second.commit()).toBe(false)
    expect(source.result.current.draft).toBe('原稿的新编辑')
    expect(target.result.current.draft).toBe('目标的新草稿')
  })

  it('cannot migrate text from a prior authenticated identity', () => {
    const source = draft('owner'), target = draft('assistant')
    act(() => source.result.current.setDraft('旧登录草稿'))
    const change = prepareNewDraftRecipientChange('owner', 'assistant', 'owner:project')
    act(() => clearConversationDrafts())
    expect(change.commit()).toBe(false)
    expect(source.result.current.draft).toBe('')
    expect(target.result.current.draft).toBe('')
  })
})

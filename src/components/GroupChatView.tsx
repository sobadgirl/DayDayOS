import { LoaderCircle, RotateCcw, Send, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BotGroup, GroupMessage } from '../domain/types'
import { useConversationDraft } from '../app/hooks/useConversationDraft'
import { useMessageReadingScroll } from '../app/hooks/useMessageReadingScroll'
import { MessageList } from '../features/chat-messages/MessageList'
import { DiscussionHeader } from './DiscussionHeader'
import './workspace.css'
import './conversation-workspace.css'

export type GroupChatViewProps = {
  group: BotGroup
  /** Display name mapped from the group's exact native ownerProfile. */
  ownerLabel?: string
  focused?: boolean
  messages: GroupMessage[]
  onBack?: () => void
  onSend: (text: string) => void | Promise<void>
  sending?: boolean
  submissionError?: string
  loading?: boolean
  error?: string
  onRetry?: () => void
}

export function GroupChatView({ group, ownerLabel, messages, onBack, onSend, focused = false, loading = false, error, onRetry, sending = false, submissionError }: GroupChatViewProps) {
  const { draft, setDraft, beginSubmission } = useConversationDraft({ kind: 'group', profile: group.ownerProfile || 'default', roomId: group.roomId })
  const [sendError, setSendError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const composingRef = useRef(false)
  const readingScope = JSON.stringify(['group', group.ownerProfile || 'default', group.roomId])
  const reading = useMessageReadingScroll(readingScope)
  const { scrollRef, awayFromLatest, jumpToLatest } = reading
  const latestMessage = messages.at(-1)
  const visibleSendError = submissionError || sendError
  const canSend = Boolean(draft.trim()) && !loading && !submitting && !sending
  useEffect(() => {
    reading.scrollFollowingLatest()
  }, [messages.length, latestMessage?.id, latestMessage?.text, loading, readingScope])

  const submit = async () => {
    if (!canSend || submittingRef.current || composingRef.current) return
    const submittedDraft = draft
    const confirmSubmitted = beginSubmission()
    submittingRef.current = true
    setSubmitting(true)
    setSendError('')
    jumpToLatest()
    try {
      await onSend(submittedDraft.trim())
      confirmSubmitted()
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '消息发送失败，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const owner = group.ownerProfile ? ownerLabel || group.ownerProfile : '未知'
  const updated = group.updatedAt === undefined ? undefined : new Date(group.updatedAt * 1000)
  return <section className={'chat-view group-chat-view discussion-view' + (focused ? ' focused-chat' : '')} aria-busy={loading}>
    <DiscussionHeader scopeKey={JSON.stringify([group.ownerProfile ?? null, group.roomId])} onBack={onBack}
      title={<h2 className="chat-session-title" title={group.name}>{group.name}</h2>}
      identity={<><span><Users size={15} aria-hidden="true" />{group.members.length} 个 BOT</span><span>所属 BOT：{owner}</span>{(sending || submitting) && <span className="chat-running-state">发送中</span>}</>}
      detailsLabel="群聊详情" summary="成员与归属"
      details={<>
        <dl className="discussion-facts">
          <dt>所属 BOT</dt><dd>{group.ownerProfile ? `${owner}${owner !== group.ownerProfile ? ` · ${group.ownerProfile}` : ''}` : '原生未提供所属 BOT'}</dd>
          <dt>成员</dt><dd>{group.members.length ? <ul className="discussion-members">{group.members.map((member, index) => <li key={JSON.stringify([member.profile, member.memberId, index])}>{member.displayName || member.profile || member.memberId || '未提供名称的成员'}{member.displayName && member.profile && member.displayName !== member.profile ? ` · ${member.profile}` : ''}</li>)}</ul> : '原生未提供成员'}</dd>
          {updated && Number.isFinite(updated.getTime()) && <><dt>最近更新</dt><dd><time dateTime={updated.toISOString()}>{updated.toLocaleString('zh-CN')}</time></dd></>}
        </dl>
      </>} />
    <div className="message-scroll" ref={scrollRef} role="region" aria-label="群聊记录" tabIndex={0}
      onWheelCapture={reading.onUserScrollIntent} onTouchStartCapture={reading.onUserScrollIntent} onPointerDownCapture={reading.onUserScrollIntent}
      onKeyDownCapture={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) reading.onUserScrollIntent() }} onScroll={event => {
      const node = event.currentTarget
      reading.onScroll(node)
    }}>
      {loading && <div className="hl-chat-loading" role="status"><LoaderCircle size={17} /> 正在加载群聊…</div>}
      {!loading && !error && !messages.length && (focused ? <p className="workspace-chat-empty">群聊里还没有消息。</p> : <div className="group-chat-intro"><span className="bot-avatar bot-avatar-large group-avatar"><Users size={23} /></span><div className="eyebrow">BOT 群聊</div><h1>{group.name}</h1><p>和这些 BOT 一起开始对话。</p></div>)}
      {error && <div className="hl-chat-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry} disabled={loading}><RotateCcw size={13} /> 重试</button>}</div>}
      <MessageList key={readingScope} messages={messages} author={message => messages.find(item => item.id === message.id)?.author} onReadingChange={reading.onReadingChange} />
    </div>
    <div className="chat-composer-wrap">
      <span className="sr-only" role="status">{!loading && messages.length ? `群聊共有 ${messages.length} 条消息` : ''}</span>
      {awayFromLatest && <button type="button" className="chat-latest-button" onClick={jumpToLatest}>回到最新消息 ↓</button>}
      {visibleSendError && <div className="hl-chat-error" role="alert"><span>{visibleSendError}</span><button type="button" onClick={() => void submit()} disabled={!canSend}><RotateCcw size={13} /> 重试发送</button></div>}
      <div className="composer"><textarea value={draft} disabled={loading || submitting || sending} onChange={event => setDraft(event.target.value)} onCompositionStart={() => { composingRef.current = true }} onCompositionEnd={() => { composingRef.current = false }} onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composingRef.current) {
          event.preventDefault()
          void submit()
        }
      }} aria-label="发送群聊消息" placeholder={loading ? '等待群聊加载…' : '发送给这个群聊（Enter 发送，Shift+Enter 换行）…'} rows={1} /><button type="button" className="send-button" onClick={() => void submit()} disabled={!canSend} aria-label="发送">{submitting || sending ? <LoaderCircle size={16} className="hl-chat-spinner" /> : <Send size={16} />}</button></div>
    </div>
  </section>
}

import { useMemo, useRef } from 'react'
import type { ChatMessage } from '../../domain/types'
import { displayMessages, hasMessageContent } from './native-transcript'
import { MarkdownContent } from './MarkdownContent'
import { AssistantMarkdown } from './AssistantMarkdown'
import type { ChatFileAccess } from './DeliveryBlocks'
import { ActivityLine, ProcessBlock, processSteps } from './ProcessBlock'
import { UserMessageContent, type MessageReadingChange } from './UserMessageContent'
import { RefAccess } from './ref-actions'
import { noticeLabel, SystemNotice } from './system-notice'
import { BotAvatar } from '../../components/BotAvatar'
import './messages.css'

export { MarkdownContent } from './MarkdownContent'
export type { MessageReadingChange } from './UserMessageContent'
export type { ChatFileAccess } from './DeliveryBlocks'
/** Consecutive assistant messages from one author are one turn and share one bubble. */
function groupTurns(messages: ChatMessage[], author?: (message: ChatMessage) => string | undefined): ChatMessage[][] {
  const turns: ChatMessage[][] = []
  for (const message of messages) {
    const previous = turns.at(-1)?.[0]
    if (previous && !noticeLabel(previous) && !noticeLabel(message) && message.role === 'assistant' && previous.role === 'assistant' && previous.botId === message.botId && author?.(previous) === author?.(message)) turns.at(-1)!.push(message)
    else turns.push([message])
  }
  return turns
}
/**
 * A turn keeps its key while any message it already showed is still in it, so older history joining the
 * front or a reply appended at the end never remounts the bubble (and with it the reading position).
 */
function useTurnKeys(turns: ChatMessage[][]): string[] {
  const previous = useRef(new Map<string, string>())
  const next = new Map<string, string>()
  const used = new Set<string>()
  const keys = turns.map(turn => {
    const known = turn.map(message => previous.current.get(message.id)).find(key => key !== undefined && !used.has(key))
    const key = known ?? turn[0].id
    used.add(key)
    for (const message of turn) next.set(message.id, key)
    return key
  })
  previous.current = next
  return keys
}
export function MessageList({ messages, bot, running = false, author, onReadingChange, files }: {
  files?: ChatFileAccess
  messages: ChatMessage[]
  bot?: { id?: string; name?: string; emoji: string; accent: string }
  running?: boolean
  author?: (message: ChatMessage) => string | undefined
  onReadingChange?: (event: MessageReadingChange) => void
}) {
  const visible = useMemo(() => displayMessages(messages), [messages])
  const turns = groupTurns(visible, author)
  const turnKeys = useTurnKeys(turns)
  const tail = visible.at(-1)
  // The answer itself streaming in is its own feedback; anything else in a running turn is still "thinking".
  const answering = Boolean(tail?.streaming && tail.text.trim())
  const processLive = running && !answering && tail?.role === 'assistant' && processSteps(turns.at(-1)!).length > 0
  const pending = running && !processLive && (!tail || !messages.at(-1) || !hasMessageContent(messages.at(-1)!))
  return <RefAccess.Provider value={files}><div className="message-list">
    {turns.map((turn, index) => {
      const first = turn[0]
      const notice = noticeLabel(first)
      if (notice) return <div key={turnKeys[index]} data-message-id={first.id}><SystemNotice label={notice} text={first.text} /></div>
      const steps = first.role === 'assistant' ? processSteps(turn) : []
      const replies = turn.filter(message => message.text.trim() || message.contentRefused)
      const refusedNotice = turn.find(message => message.contentRefused)?.contentRefused
      return <div key={turnKeys[index]} className={`message-row ${first.role}${refusedNotice ? ' is-refused' : ''}`} data-message-id={first.id}>
        {first.role === 'assistant' && bot && <BotAvatar bot={bot} size={38} className="message-avatar" showOnline={false} state={running && index === turns.length - 1 ? 'running' : 'idle'} />}
        <div className={`message-bubble ${turn.some(message => message.streaming) ? 'is-streaming' : ''}`}>
          {author && <small className="group-author">{author(first) ?? 'Hermes'}</small>}
          {steps.length > 0 && <ProcessBlock steps={steps} live={processLive && index === turns.length - 1} />}
          {replies.map(message => <div key={message.id} className="message-text">
            {message.role === 'user' ? <UserMessageContent text={message.text} contextReferences={message.contextReferences} onReadingChange={onReadingChange} /> : <AssistantMarkdown text={message.text} streaming={message.streaming} files={files} />}
          </div>)}
          {refusedNotice && <p className="message-refusal-note" role="note">{refusedNotice.notice || '这条消息触发了安全策略，未继续生成回复。'}</p>}
        </div>
      </div>
    })}
    {pending && <div className="message-pending" role="status"><ActivityLine>正在思考…</ActivityLine></div>}
  </div></RefAccess.Provider>
}

import { useMessageTimes } from '../chat-composer/message-times'
import { useMemo, useRef, useState } from 'react'
import { Check, Copy, GitFork, LoaderCircle, Pencil } from 'lucide-react'
import type { ChatMessage } from '../../domain/types'
import { displayMessages, hasMessageContent } from './native-transcript'
import { MarkdownContent } from './MarkdownContent'
import { AssistantMarkdown } from './AssistantMarkdown'
import type { ChatFileAccess } from './DeliveryBlocks'
import { ActivityLine, ProcessBlock, processSteps } from './ProcessBlock'
import { stripHermesAttachedContext, UserMessageContent, type MessageReadingChange } from './UserMessageContent'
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
type EditAction = { onEdit?: (text: string) => void; editBlocked?: string }

// A navigation guard may keep the parent open after Hermes has committed the child.
// In that case retry only the navigation, never the mutation.
type BranchAction = (throughMessageId: number) => Promise<() => boolean>

function BranchButton({ rowId, create }: { rowId: number; create: BranchAction }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [openChild, setOpenChild] = useState<() => boolean>()
  const branch = async () => {
    if (pending) return
    if (openChild) { openChild(); return }
    setPending(true)
    setError('')
    try {
      const open = await create(rowId)
      if (!open()) setOpenChild(() => open)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '创建分支失败，请稍后重试。')
    } finally {
      setPending(false)
    }
  }
  const label = openChild ? '打开已创建的分支' : '在新对话中分支'
  return <>
    <button type="button" aria-label={label} title={openChild ? label : '在新对话中分支（保留到这条回复）'}
      disabled={pending} onClick={() => void branch()}>
      {pending ? <LoaderCircle size={14} aria-hidden /> : <GitFork size={14} aria-hidden />}
    </button>
    {pending && <span role="status">正在创建分支…</span>}
    {openChild && <span role="status">分支已创建</span>}
    {error && <span role="alert">{error}</span>}
  </>
}

function MessageActions({ text, user, onEdit, editBlocked, branch }: EditAction & { text: string; user: boolean; branch?: { rowId: number; create: BranchAction } }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }
  const label = user ? '复制消息' : '复制回复'
  return <div className="message-actions" onMouseLeave={() => setStatus('idle')} onBlur={() => setStatus('idle')}>
    {user && onEdit && <button type="button" aria-label="编辑消息" title={editBlocked || '编辑后作为新消息发送'}
      disabled={Boolean(editBlocked)} onClick={() => onEdit(text)}><Pencil size={14} aria-hidden /></button>}
    <button type="button" aria-label={label} title={label} onClick={() => void copy()}>
      {status === 'copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
    </button>
    {branch && <BranchButton key={branch.rowId} {...branch} />}
    {status === 'copied' && <span role="status">已复制</span>}
    {status === 'failed' && <span role="alert">复制失败，请手动选择正文复制。</span>}
  </div>
}

function questionText(message: ChatMessage) {
  const refs = message.contextReferences
  return refs ? message.text.slice(refs.questionStart, refs.questionEnd) : stripHermesAttachedContext(message.text)
}

export function MessageList({ messages, bot, showReasoning = true, running = false, author, onReadingChange, files, onEdit, editBlocked, onBranch }: EditAction & {
  onBranch?: BranchAction
  files?: ChatFileAccess
  messages: ChatMessage[]
  showReasoning?: boolean
  bot?: { id?: string; name?: string; emoji: string; accent: string }
  running?: boolean
  author?: (message: ChatMessage) => string | undefined
  onReadingChange?: (event: MessageReadingChange) => void
}) {
  const showTimes = useMessageTimes()
  // Filter the read projection only. Re-showing thoughts needs neither a
  // history reload nor a second copy in the persisted transcript.
  const transcript = useMemo(() => showReasoning ? messages : messages.map(message =>
    message.role === 'assistant' && message.reasoning ? { ...message, reasoning: undefined } : message), [messages, showReasoning])
  const visible = useMemo(() => displayMessages(transcript), [transcript])
  const turns = groupTurns(visible, author)
  const turnKeys = useTurnKeys(turns)
  const tail = visible.at(-1)
  // The answer itself streaming in is its own feedback; anything else in a running turn is still "thinking".
  const answering = Boolean(tail?.streaming && tail.text.trim())
  const processLive = running && !answering && tail?.role === 'assistant' && processSteps(turns.at(-1)!).length > 0
  const pending = running && !processLive && (!tail || !transcript.at(-1) || !hasMessageContent(transcript.at(-1)!))
  return <RefAccess.Provider value={files}><div className="message-list">
    {turns.map((turn, index) => {
      const first = turn[0]
      const notice = noticeLabel(first)
      if (notice) return <div key={turnKeys[index]} data-message-id={first.id}><SystemNotice label={notice} text={first.text} /></div>
      const steps = first.role === 'assistant' ? processSteps(turn) : []
      const replies = turn.filter(message => message.text.trim() || message.contentRefused)
      const refusedNotice = turn.find(message => message.contentRefused)?.contentRefused
      const user = first.role === 'user'
      const streaming = turn.some(message => message.streaming)
      // A bubble can contain several native rows. Only the last visible reply
      // identifies its end, even when history is paged or tools ran first.
      const boundary = replies.at(-1)
      const rowId = boundary?.rowId
      const branch = onBranch && first.role === 'assistant' && !author && !running && !refusedNotice
        && boundary?.text.trim() && !boundary.toolResultOnly && rowId !== undefined && Number.isSafeInteger(rowId) && rowId > 0
        ? { rowId, create: onBranch } : undefined
      const body = user ? questionText(first) : replies.map(reply => reply.text).join('\n\n')
      return <div key={turnKeys[index]} className={`message-row ${first.role}${refusedNotice ? ' is-refused' : ''}`} data-message-id={first.id}>
        {first.role === 'assistant' && bot && <BotAvatar bot={bot} size={38} className="message-avatar" showOnline={false} state={running && index === turns.length - 1 ? 'running' : 'idle'} />}
        <div className="message-turn">
          {showTimes && Number.isFinite(Date.parse(first.createdAt)) && <time className="desktop-turn-time" dateTime={first.createdAt} title={new Date(first.createdAt).toLocaleString()}>
            {new Date(first.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </time>}
          <div className={`message-bubble ${streaming ? 'is-streaming' : ''}`}>
            {author && <small className="group-author">{author(first) ?? 'Hermes'}</small>}
            {steps.length > 0 && <ProcessBlock steps={steps} live={processLive && index === turns.length - 1} />}
            {replies.map(message => <div key={message.id} className="message-text">
              {message.role === 'user' ? <UserMessageContent text={message.text} contextReferences={message.contextReferences} onReadingChange={onReadingChange} /> : <AssistantMarkdown text={message.text} streaming={message.streaming} files={files} />}
            </div>)}
            {refusedNotice && <p className="message-refusal-note" role="note">{refusedNotice.notice || '这条消息触发了安全策略，未继续生成回复。'}</p>}
          </div>
          {!streaming && body.trim() && (user || first.role === 'assistant') &&
            <MessageActions text={body} user={user} branch={branch} onEdit={onEdit} editBlocked={editBlocked} />}
        </div>
      </div>
    })}
    {pending && <div className="message-pending" role="status"><ActivityLine>正在思考…</ActivityLine></div>}
  </div></RefAccess.Provider>
}

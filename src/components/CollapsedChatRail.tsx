import { useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { conversationKey, type ConversationThread } from '../app/hooks/useConversations'
import type { ChatBackgroundWork } from '../app/hooks/useBackgroundWork'
import type { PendingRequest } from '../app/hooks/usePendingRequests'
import type { Bot, SessionSummary } from '../domain/types'
import { ChatView, type ChatSendOptions, type ChatViewProps, type ProjectChatHistory } from './ChatView'
import { PendingRequestsPanel } from './PendingRequestsPanel'
import { BotAvatar } from './BotAvatar'
import { sortProjectRows, useProjectSessionSort } from './ProjectConversationPicker'
import './collapsed-chat-rail.css'

const MAX_KEPT_POPOVERS = 16

export type CollapsedRailItem = { bot: Bot; session: SessionSummary }

export type CollapsedRailController = {
  threads: Record<string, ConversationThread>
  bots?: Bot[]
  projectRoots?: string[]
  sessionsByProfile?: Record<string, SessionSummary[]>
  pendingRequests?: PendingRequest[]
  onRespondPending?: ComponentProps<typeof PendingRequestsPanel>['onRespond']
  hasBackgroundWork?: (key: string) => boolean
  getBackgroundWork?: (profile: string, storedId: string, runtimeId?: string) => ChatBackgroundWork | undefined
  ensureLoaded: (bot: Bot, session: SessionSummary) => void
  onLoadOlder: (bot: Bot, session: SessionSummary) => Promise<void> | void
  onSend: (bot: Bot, session: SessionSummary, text: string, options?: ChatSendOptions) => Promise<void> | void
  onStop: (bot: Bot, session: SessionSummary) => void
}

type Props = {
  items: CollapsedRailItem[]
  currentBot?: Bot | null
  currentSession?: SessionSummary
  projectHistory?: ProjectChatHistory
  rail?: CollapsedRailController
  chatOptions?: Pick<ChatViewProps, 'onBranch' | 'composerApi' | 'request' | 'projectName' | 'onOpenBot' | 'onTitleChanged' | 'onEditTitle' | 'draftScope' | 'workspaceOwner' | 'contextPresentation'>
  onOpenFiles: () => void
  onOpenDelivery: (path: string, options?: { newTab?: boolean }) => void
  onOpenFolderRef: (path: string) => void
  onExpandSession: (bot: Bot, session: SessionSummary) => void
  onExpandDefault: () => void
}

type KeptEntry = {
  key: string
  bot: Bot
  session: SessionSummary
  anchorTop: number
  anchorLeft: number
}

const itemKey = (bot: Bot, session: SessionSummary) => conversationKey(bot.id, session.id)

type SessionLampKind = 'waiting' | 'error' | 'running' | 'background' | 'queued' | 'unread' | 'idle'

function sessionStatusKind(
  bot: Bot,
  session: SessionSummary,
  thread?: ConversationThread,
  pendingRequests?: PendingRequest[],
  hasBackground = false,
): SessionLampKind {
  const runtimeId = thread?.runtimeSessionId
  const waiting = pendingRequests?.some(prompt =>
    (!prompt.profile || prompt.profile === bot.id)
    && (prompt.sessionId === session.id || (runtimeId && prompt.sessionId === runtimeId)),
  )
  if (waiting) return 'waiting'
  if (thread?.error) return 'error'
  if (thread?.running || session.running) return 'running'
  if (thread?.queued || (thread?.queue?.length ?? 0) > 0) return 'queued'
  if (hasBackground) return 'background'
  if (session.unread) return 'unread'
  return 'idle'
}

export function CollapsedChatRail({
  items, currentBot, currentSession, projectHistory, rail, chatOptions,
  onOpenFiles, onOpenDelivery, onOpenFolderRef, onExpandSession, onExpandDefault,
}: Props) {
  const railRef = useRef<HTMLDivElement>(null)
  const popoverRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const avatarRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const hoveredKeyRef = useRef<string | null>(null)
  const closeTimer = useRef<number | null>(null)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [kept, setKept] = useState<KeptEntry[]>([])
  const [sortMode] = useProjectSessionSort()

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
  }, [])

  const cancelScheduledClose = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const isFloatingUiElement = (node: EventTarget | null) =>
    node instanceof Element && Boolean(node.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-radix-popper-content-wrapper]'))

  const hasFocusInPopover = (key: string) => {
    const active = document.activeElement
    return Boolean(active && popoverRefs.current[key]?.contains(active))
  }

  useEffect(() => {
    if (!activeKey) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (avatarRefs.current[activeKey]?.contains(target) || popoverRefs.current[activeKey]?.contains(target)) return
      if (isFloatingUiElement(target)) return
      hoveredKeyRef.current = null
      cancelScheduledClose()
      setActiveKey(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [activeKey])

  const allItems = useMemo(() => {
    const seen = new Set<string>()
    const result: CollapsedRailItem[] = []
    const push = (bot: Bot, session: SessionSummary) => {
      const key = itemKey(bot, session)
      if (seen.has(key)) return
      seen.add(key)
      const indexed = rail?.sessionsByProfile?.[bot.id]?.find(row => row.id === session.id)
      const merged: SessionSummary = indexed ? {
        ...session,
        running: session.running ?? indexed.running,
        unread: session.unread ?? indexed.unread,
        endedAt: session.endedAt ?? indexed.endedAt,
        archived: session.archived ?? indexed.archived,
      } : session
      result.push({ bot, session: merged })
    }
    for (const row of items) push(row.bot, row.session)
    for (const row of projectHistory?.directory?.sessions ?? []) push(row.bot, row.session)
    if (currentBot && currentSession) push(currentBot, currentSession)
    return sortProjectRows(result, sortMode)
  }, [currentBot, currentSession, items, projectHistory?.directory?.sessions, rail?.sessionsByProfile, sortMode])

  // Keep already-mounted entries synced with latest bot/session summaries without changing LRU order.
  useEffect(() => {
    const byKey = new Map(allItems.map(entry => [itemKey(entry.bot, entry.session), entry]))
    setKept(prev => prev.map(entry => {
      const fresh = byKey.get(entry.key)
      return fresh ? { ...entry, bot: fresh.bot, session: fresh.session } : entry
    }))
  }, [allItems])

  const openPopover = (button: HTMLElement, bot: Bot, session: SessionSummary) => {
    cancelScheduledClose()
    const key = itemKey(bot, session)
    const rect = button.getBoundingClientRect()
    const railRect = railRef.current?.getBoundingClientRect()
    const anchorLeft = railRect ? railRect.left : rect.left
    setActiveKey(key)
    setKept(prev => {
      const existing = prev.find(entry => entry.key === key)
      const without = prev.filter(entry => entry.key !== key)
      const nextEntry: KeptEntry = {
        key,
        bot: existing?.bot ?? bot,
        session: existing?.session ?? session,
        anchorTop: rect.top,
        anchorLeft,
      }
      const next = [...without, nextEntry]
      return next.length > MAX_KEPT_POPOVERS ? next.slice(next.length - MAX_KEPT_POPOVERS) : next
    })
    if (rail && !rail.threads[key]?.ready && !rail.threads[key]?.loading) {
      rail.ensureLoaded(bot, session)
    }
  }

  const scheduleClose = (key: string) => {
    cancelScheduledClose()
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      if (hoveredKeyRef.current === key || hasFocusInPopover(key)) return
      setActiveKey(current => (current === key ? null : current))
    }, 90)
  }

  const handleLeaveArea = (key: string, relatedTarget: EventTarget | null) => {
    const nextNode = relatedTarget instanceof Node ? relatedTarget : null
    if (nextNode && (avatarRefs.current[key]?.contains(nextNode) || popoverRefs.current[key]?.contains(nextNode))) return
    if (isFloatingUiElement(relatedTarget)) return
    if (hoveredKeyRef.current === key) hoveredKeyRef.current = null
    if (hasFocusInPopover(key)) return
    scheduleClose(key)
  }

  const handlePopoverBlur = (key: string, relatedTarget: EventTarget | null) => {
    const nextNode = relatedTarget instanceof Node ? relatedTarget : null
    if (nextNode && (popoverRefs.current[key]?.contains(nextNode) || avatarRefs.current[key]?.contains(nextNode))) return
    if (isFloatingUiElement(relatedTarget)) return
    if (hoveredKeyRef.current === key) return
    scheduleClose(key)
  }

  const popoverStyle = (entry: KeptEntry): CSSProperties => {
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth
    const width = Math.min(420, Math.max(300, entry.anchorLeft - 16))
    const maxHeight = Math.max(360, viewportHeight - 32)
    const left = Math.max(8, entry.anchorLeft - width - 8)
    const top = Math.max(16, Math.min(entry.anchorTop - 16, viewportHeight - maxHeight - 16))
    if (left + width > viewportWidth - 8) return { right: 56, top, width, height: maxHeight }
    return { left, top, width, height: maxHeight }
  }

  if (!allItems.length) {
    return <button type="button" className="wl-collapsed-label" onClick={onExpandDefault} aria-label="展开项目对话面板">项目对话</button>
  }

  return <>
    <div ref={railRef} className="rail-avatar-list" role="list" aria-label="项目对话列表">
      {allItems.map(({ bot, session }) => {
        const key = itemKey(bot, session)
        const thread = rail?.threads[key]
        const status = sessionStatusKind(bot, session, thread, rail?.pendingRequests, rail?.hasBackgroundWork?.(key))
        const isCurrent = Boolean(currentBot && currentSession && itemKey(currentBot, currentSession) === key)
        const title = session.title?.trim() || '未命名对话'
        return <div key={key} role="listitem" className="rail-avatar-item">
          <button
            ref={el => { avatarRefs.current[key] = el }}
            type="button"
            className={'rail-avatar-btn' + (isCurrent ? ' is-current' : '') + (activeKey === key ? ' is-hovered' : '')}
            aria-label={`${bot.name}：${title}`}
            title={`${title} · ${bot.name}（双击展开）`}
            onMouseEnter={event => {
              hoveredKeyRef.current = key
              openPopover(event.currentTarget, bot, session)
            }}
            onMouseLeave={event => handleLeaveArea(key, event.relatedTarget)}
            onClick={event => openPopover(event.currentTarget, bot, session)}
            onDoubleClick={() => {
              hoveredKeyRef.current = null
              cancelScheduledClose()
              setActiveKey(null)
              onExpandSession(bot, session)
            }}
          >
            <BotAvatar bot={bot} className="rail-bot-avatar" showOnline={false} state={status === 'running' ? 'running' : status === 'error' ? 'error' : 'idle'} />
            <span className={`rail-status-lamp is-${status}`} aria-hidden="true" />
          </button>
        </div>
      })}
    </div>
    {kept.map(entry => {
      const visible = activeKey === entry.key
      const thread = rail?.threads[entry.key]
      const entryPrompts = (rail?.pendingRequests ?? []).filter(prompt =>
        (!prompt.profile || prompt.profile === entry.bot.id)
        && (prompt.sessionId === entry.session.id || (thread?.runtimeSessionId && prompt.sessionId === thread.runtimeSessionId)),
      )
      return createPortal(<div
        key={entry.key}
        ref={el => { popoverRefs.current[entry.key] = el }}
        className={'rail-chat-popover' + (visible ? ' is-visible' : ' is-hidden')}
        style={popoverStyle(entry)}
        aria-hidden={!visible}
        onMouseEnter={() => {
          hoveredKeyRef.current = entry.key
          cancelScheduledClose()
        }}
        onMouseLeave={event => handleLeaveArea(entry.key, event.relatedTarget)}
        onFocusCapture={cancelScheduledClose}
        onBlurCapture={event => handlePopoverBlur(entry.key, event.relatedTarget)}
      >
        <ChatView
          bot={entry.bot}
          session={entry.session}
          sessions={[entry.session]}
          messages={thread?.messages ?? []}
          isStreaming={Boolean(thread?.running)}
          loading={Boolean(thread?.loading && !thread?.ready)}
          error={thread?.error || undefined}
          onRetry={() => rail?.ensureLoaded(entry.bot, entry.session)}
          hasOlder={thread?.hasOlder}
          loadingOlder={thread?.loadingOlder}
          olderError={thread?.olderError}
          onLoadOlder={() => rail?.onLoadOlder(entry.bot, entry.session)}
          runtimeSessionId={thread?.runtimeSessionId}
          cwd={thread?.cwd ?? entry.session.cwd ?? undefined}
          onSend={(text, options) => rail?.onSend(entry.bot, entry.session, text, options)}
          onStop={() => rail?.onStop(entry.bot, entry.session)}
          onSessionChange={() => undefined}
          onNewSession={() => onExpandSession(entry.bot, entry.session)}
          onOpenFiles={onOpenFiles}
          onOpenDelivery={onOpenDelivery}
          onOpenFolderRef={onOpenFolderRef}
          showSessionSwitcher={false}
          workspace
          focused={false}
          {...chatOptions}
          backgroundWork={rail?.getBackgroundWork?.(entry.bot.id, entry.session.id, thread?.runtimeSessionId)}
          pendingRequests={entryPrompts.length && rail?.onRespondPending ? <PendingRequestsPanel prompts={entryPrompts} onRespond={rail.onRespondPending} /> : undefined}
        />
      </div>, document.body)
    })}
  </>
}

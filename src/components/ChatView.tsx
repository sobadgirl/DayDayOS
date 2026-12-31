import { CommandDestination, profilePicker, resumePicker, type CommandPicker } from '../features/chat-composer/CommandDestination'
import { setMessageTimes } from '../features/chat-composer/message-times'
import type { ChatComposerProps as SlashHostProps } from '../features/chat-composer/types'
import { Archive, ArrowLeft, Copy, Folder, LoaderCircle, Maximize2, PanelRight, Pencil, Plus, RotateCcw, Send, Square, SquarePen, Trash2, UserRound } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { looksLikeSlashCommand } from '@hermes/shared'
import { SessionTitleAction, SessionTitleMenuContext, type SessionTitleMenuState, type SessionTitleStatus } from '../features/session-title/SessionTitleAction'
import { hasTitleSource } from '../features/session-title/service'
import { DiscussionHeader } from './DiscussionHeader'
import type { MenuAction } from './SidebarMenu'
import { ProjectConversationPicker } from './ProjectConversationPicker'
import { MessageList } from '../features/chat-messages/MessageList'
import { MessageDotRail } from '../features/chat-messages/MessageDotRail'
import type { Bot, ChatMessage, SessionSummary } from '../domain/types'
import { useConversationDraft } from '../app/hooks/useConversationDraft'
import { useMessageReadingScroll } from '../app/hooks/useMessageReadingScroll'
import { refAction } from '../features/chat-messages/ref-actions'
import { ChatComposer } from '../features/chat-composer/ChatComposer'
import type { RichInputElement } from '../features/chat-composer/RichInput'
import type { ComposerApi, ComposerIntent, ComposerRequest, PreparedSkillSubmission } from '../features/chat-composer/types'
import { useSessionCommand } from '../features/chat-composer/useSessionCommand'
import { SessionCommandStatus } from '../features/chat-composer/SessionCommandStatus'
import { ComposerSettings } from '../features/chat-composer/ComposerSettings'
import { ComposerQueue, type QueueActions } from '../features/chat-composer/ComposerQueue'
import { ComposerStatusStack } from '../features/chat-composer/ComposerStatusStack'
import type { ChatBackgroundWork } from '../app/hooks/useBackgroundWork'
import { readBusyMode, type BusyMode, type SpeedTier } from '../features/chat-composer/session-controls'
import { userHistory } from '../features/chat-composer/input-text'
import type { DraftAttachment } from '../features/chat-composer/attachments'
import type { ModelSelection } from '../features/chat-composer/model-service'
import type { SessionContextPresentation } from '../features/session-context/presentation'
import { Select } from './ui/Select'
import { DraftBotAvatarPicker } from './DraftBotAvatarPicker'
import { BotAvatar } from './BotAvatar'
import { botRoleDescription } from '../features/bot-directory/presentation'
import './workspace.css'
import './conversation-workspace.css'

export type ChatSendOptions = { title?: string; command?: boolean; skill?: boolean; prepared?: PreparedSkillSubmission; model?: ModelSelection; reasoning?: string; serviceTier?: SpeedTier; attachments?: DraftAttachment[] }
export type ChatNavigationFocusRequest = {
  token: number
  target: 'draft-bot' | 'project-history'
  /** The source control must have been unmounted before focus is transferred. */
  origin: HTMLElement | null
}
export type ChatWorkspaceOwner = {
  kind: 'project' | 'files'
  /** Exact native profile; null explicitly means the owner is unknown. */
  profile: string | null
  /** Optional display name mapped from that exact profile. */
  label?: string
}
export type ProjectChatHistory = {
  scopeKey?: string
  sessions: { bot: Bot; session: SessionSummary }[]
  onSelect: (bot: Bot, session: SessionSummary) => void | boolean
  onSessionAction?: (bot: Bot, session: SessionSummary, action: 'rename' | 'pin' | 'unpin' | 'unread' | 'read' | 'archive' | 'delete') => void
  loading?: boolean
  error?: string
  onRetry?: () => void
  hasMore?: boolean
  onLoadMore?: () => void
  onRefresh?: () => void
  issues?: { profile: string; root: string; message: string }[]
  disabled?: boolean
  directory?: {
    sessions: { bot: Bot; session: SessionSummary }[]
    started: boolean
    loading: boolean
    hasMore: boolean
    issues: { profile: string; root: string; message: string }[]
    unavailable?: string
    disabled?: boolean
    onStart: () => void
    onLoadMore: () => void
    onRetry: () => void
    onRefresh: () => void
  }
}
export type ChatBusyInput = {
  /** Add the text to the turn that is running, per the session's busy mode, or queue it behind. */
  onSend: (text: string, action: BusyMode, options?: ChatSendOptions) => Promise<string | void>
  queue: import('../domain/types').QueuedPrompt[]
  actions: QueueActions
  awaitingInput?: boolean
}
export type ChatViewProps = {
  /** Approval / clarify cards for exactly this conversation, shown inline above the composer. */
  pendingRequests?: ReactNode
  /** Live background processes / subagents owned by this conversation, shown above the composer. */
  backgroundWork?: ChatBackgroundWork
  busyInput?: ChatBusyInput
  bot: Bot
  messages: ChatMessage[]
  isStreaming: boolean
  onBack?: () => void
  onSend: (text: string, options?: ChatSendOptions) => void | Promise<void>
  onSystemNotice?: (text: string, command?: string) => void
  onStop: () => void
  session?: SessionSummary
  sessions: SessionSummary[]
  onBranch?: (profile: string, parentId: string, throughMessageId: number) => Promise<() => boolean>
  onSessionChange: (sessionId: string) => void | boolean
  onNewSession: (title?: string) => void | boolean
  loading?: boolean
  error?: string
  onRetry?: () => void
  onTitleChanged?: (title: string) => void | Promise<void>
  /** Opens the host-owned manual title editor for this conversation. */
  onEditTitle?: () => void
  hasOlder?: boolean
  loadingOlder?: boolean
  olderError?: string
  onLoadOlder?: () => void | Promise<void>
  onCommandEffect?: SlashHostProps['onCommandEffect']
  onSlashStop?: () => Promise<string>
  draftTitle?: string
  profileOptions?: { bots: Bot[]; open: (bot: Bot) => void }
  composerApi?: ComposerApi
  request?: ComposerRequest
  runtimeSessionId?: string
  cwd?: string
  projectName?: string | null
  workspaceOwner?: ChatWorkspaceOwner
  /** Display-only projection. It never selects the operational cwd or grants file access. */
  contextPresentation?: SessionContextPresentation
  projectLoading?: boolean
  contextError?: string
  onRetryContext?: () => void
  onOpenProject?: () => void
  /** Only for a saved conversation that belongs to a project: continue it in that project's immersive workspace. */
  onEnterImmersive?: () => void
  onOpenBot?: () => void
  onOpenFiles?: () => void
  sidePanel?: { open: boolean; onToggle: () => void }
  onOpenDelivery?: (path: string, options?: { newTab?: boolean }) => void
  onOpenFolderRef?: (path: string) => void
  showSessionSwitcher?: boolean
  sessionActions?: ReactNode
  /** Lets a compact header offer the session actions from its ⋯ menu; `sessionActions` still owns the dialogs. */
  sessionMenu?: { archived: boolean; disabled: boolean; run: (action: 'rename' | 'archive' | 'restore' | 'delete') => void }
  /** Hosts without their own pane heading collapse the chat column from the ⋯ menu. */
  onCollapse?: () => void
  workspace?: boolean
  focused?: boolean
  projectHistory?: ProjectChatHistory
  draftBotSelection?: { bots: Bot[]; moreBots?: Bot[]; onSelect: (bot: Bot) => void | boolean; disabled?: boolean }
  draftScope?: string
  focusRequest?: number
  navigationFocus?: ChatNavigationFocusRequest
  onNavigationFocusHandled?: (token: number) => void
}

export function ChatView({ pendingRequests, backgroundWork, busyInput, bot, messages, isStreaming, onBack, onSend, onBranch, onSystemNotice, onStop, session, sessions, onSessionChange, onNewSession, loading = false, error, onRetry, composerApi, onCommandEffect, profileOptions, draftTitle, onSlashStop, request, runtimeSessionId, cwd, hasOlder = false, loadingOlder = false, olderError, onLoadOlder, onTitleChanged, onEditTitle, projectName, workspaceOwner, contextPresentation, projectLoading, contextError, onRetryContext, onOpenProject, onEnterImmersive, onOpenBot, onOpenFiles, sidePanel, onOpenDelivery, onOpenFolderRef, showSessionSwitcher = true, sessionActions, sessionMenu, onCollapse, workspace = false, focused = false, projectHistory: suppliedHistory, draftBotSelection, draftScope, focusRequest, navigationFocus, onNavigationFocusHandled }: ChatViewProps) {
  const projectHistory = focused ? undefined : suppliedHistory
  const { draft, setDraft, beginSubmission, files, setFiles, dropFiles } = useConversationDraft({ kind: 'session', profile: bot.id, sessionId: session?.id, scope: draftScope })
  const [sendError, setSendError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [titleRegenerateRequest, setTitleRegenerateRequest] = useState(0)
  const command = useSessionCommand({ profile: bot.id, sessionId: runtimeSessionId, existingSession: Boolean(session), scopeKey: JSON.stringify([session?.id, cwd]), draft, onChange: setDraft, request, running: isStreaming })
  const lastIntent = useRef<ComposerIntent | undefined>(undefined)
  const submittingRef = useRef(false)
  const composingRef = useRef(false)
  const composerRef = useRef<HTMLDivElement>(null)
  const draftBotControl = useRef<HTMLDivElement>(null), projectHistoryControl = useRef<HTMLButtonElement>(null)
  const olderAnchor = useRef<{ height: number; top: number; firstId?: string } | null>(null)
  const [olderRequestPending, setOlderRequestPending] = useState(false)
  const olderRequest = useRef(0)
  const readingScope = JSON.stringify(['session', bot.id, session?.id ?? null, session ? null : draftScope ?? null])
  const reading = useMessageReadingScroll(readingScope, { onLayoutSettled: node => {
    const anchor = olderAnchor.current
    if (!anchor) return
    // The user's stable DOM anchor has already compensated any prepend in this
    // same commit. Otherwise the pending page must use the new reading height.
    if (anchor.firstId !== messages[0]?.id) olderAnchor.current = null
    else { anchor.height = node.scrollHeight; anchor.top = node.scrollTop }
  } })
  const { scrollRef, followLatestRef, awayFromLatest } = reading
  const [busyMode, setBusyMode] = useState<BusyMode>()
  const [busyNotice, setBusyNotice] = useState('')
  useEffect(() => {
    setBusyMode(undefined)
    if (!isStreaming || !busyInput || !request || !runtimeSessionId) return
    let current = true
    // An unreadable mode leaves queueing: it never interrupts work by accident.
    void readBusyMode(request, bot.id, runtimeSessionId).then(mode => { if (current) setBusyMode(mode) }).catch(() => undefined)
    return () => { current = false }
  }, [isStreaming, Boolean(busyInput), request, bot.id, runtimeSessionId])
  useEffect(() => { setBusyNotice('') }, [bot.id, session?.id, isStreaming])
  const history = useMemo(() => userHistory(messages), [messages])
  const canSend = Boolean(draft.trim() || files.length) && !isStreaming && !loading && !submitting && !command.busy && !command.uncertain && !command.confirmation
  const started = session?.startedAt === undefined ? undefined : new Date(session.startedAt * 1000)
  const startedDate = started && Number.isFinite(started.getTime()) ? started : undefined
  const activeEpoch = session?.lastActive ?? session?.startedAt
  const activeLabel = useMemo(() => {
    if (!activeEpoch) return ''
    const diff = Date.now() / 1000 - activeEpoch
    if (diff < 60) return '刚刚活跃'
    if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前活跃`
    if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前活跃`
    const date = new Date(activeEpoch * 1000)
    if (Number.isNaN(date.getTime())) return ''
    return `活跃于 ${date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}`
  }, [activeEpoch])
  const lastFocusRequest = useRef(focusRequest)
  useLayoutEffect(() => {
    if (!navigationFocus) return
    const request = navigationFocus
    const frame = requestAnimationFrame(() => {
      const target = request.target === 'draft-bot' ? draftBotControl.current?.querySelector<HTMLButtonElement>('button') : projectHistoryControl.current
      const active = document.activeElement
      const sourceUnmounted = request.origin && request.origin !== document.body && request.origin !== document.documentElement && !request.origin.isConnected
      let available = Boolean(target?.isConnected && !target.disabled)
      for (let node: HTMLElement | null = target ?? null; available && node; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (node.hidden || node.inert || node.getAttribute('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') available = false
      }
      // This is a one-shot handoff from an accepted explicit choice. A new
      // destination already focused by the user/host always wins over it.
      if (sourceUnmounted && available && (active === document.body || active === document.documentElement || active === request.origin)) target?.focus({ preventScroll: true })
      onNavigationFocusHandled?.(request.token)
    })
    return () => cancelAnimationFrame(frame)
  }, [navigationFocus, onNavigationFocusHandled])
  const titleScope = JSON.stringify([bot.id, runtimeSessionId ?? null, session?.id ?? null])
  const [titleStatus, setTitleStatus] = useState<{ scope: string; value: SessionTitleStatus }>()
  const onTitleStatus = useCallback((value: SessionTitleStatus) => setTitleStatus({ scope: titleScope, value }), [titleScope])
  const visibleTitleStatus = titleStatus?.scope === titleScope ? titleStatus.value : undefined

  useLayoutEffect(() => {
    ++olderRequest.current
    olderAnchor.current = null
    setOlderRequestPending(false)
  }, [readingScope])

  const focusComposer = () => {
    const input = composerRef.current?.querySelector<RichInputElement | HTMLTextAreaElement>('.composer-rich, textarea')
    if (!input || input.closest('[hidden]')) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }
  const editBlocked = draft || files.length ? '请先处理输入框里的草稿或附件'
    : isStreaming || loading || submitting || command.busy || command.uncertain || command.confirmation ? '请等待当前操作结束' : undefined
  const editMessage = (text: string) => {
    if (editBlocked || submittingRef.current || composingRef.current) return
    lastIntent.current = undefined
    setSendError('')
    setDraft(text)
    requestAnimationFrame(focusComposer)
  }

  useEffect(() => {
    if (!focusRequest || lastFocusRequest.current === focusRequest) return
    lastFocusRequest.current = focusRequest
    const frame = requestAnimationFrame(focusComposer)
    return () => cancelAnimationFrame(frame)
  }, [focusRequest])

  useEffect(() => {
    if (!olderAnchor.current) reading.scrollFollowingLatest()
  }, [messages, isStreaming, loading, readingScope])

  useLayoutEffect(() => {
    const anchor = olderAnchor.current, node = scrollRef.current
    if (anchor && node) {
      if (anchor.firstId !== messages[0]?.id) {
        node.scrollTop = anchor.top + node.scrollHeight - anchor.height
        olderAnchor.current = null
        reading.recordProgrammaticScroll()
      } else if (!olderRequestPending && !loadingOlder) olderAnchor.current = null
      else {
        // Live suffix updates can arrive while the older request is pending.
        // They are not a prepend and must not consume the reading anchor.
        anchor.height = node.scrollHeight
        anchor.top = node.scrollTop
      }
    }
  }, [messages, olderRequestPending, loadingOlder])
  useEffect(() => { if (!loadingOlder && olderError) olderAnchor.current = null }, [loadingOlder, olderError])
  const loadOlder = () => {
    const node = scrollRef.current
    if (!node || !onLoadOlder || loadingOlder || olderRequestPending || olderAnchor.current) return
    const request = ++olderRequest.current
    olderAnchor.current = { height: node.scrollHeight, top: node.scrollTop, firstId: messages[0]?.id }
    setOlderRequestPending(true)
    followLatestRef.current = false
    void Promise.resolve(onLoadOlder()).catch(() => {
      if (request === olderRequest.current) olderAnchor.current = null
    }).finally(() => { if (request === olderRequest.current) setOlderRequestPending(false) })
  }

  const jumpToLatest = () => {
    olderAnchor.current = null
    reading.jumpToLatest()
  }

  const submit = async (intent?: ComposerIntent) => {
    if (!canSend || submittingRef.current || composingRef.current) return
    if (composerApi && looksLikeSlashCommand(draft.trim()) && (!intent || intent.text.trim() !== draft.trim())) { setSendError('请通过输入框重新确认这条命令或技能。'); return }
    const submittedDraft = draft, submittedFiles = files
    const body = intent?.kind === 'message' ? intent.body ?? submittedDraft : submittedDraft
    lastIntent.current = intent
    const confirmSubmitted = beginSubmission()
    submittingRef.current = true
    setSubmitting(true)
    setSendError('')
    jumpToLatest()
    try {
      const options: ChatSendOptions = { ...(!session && draftTitle ? { title: draftTitle } : {}), ...(intent?.kind === 'command' ? { command: true } : {}), ...(intent?.kind === 'skill' ? { skill: true } : {}), ...(intent?.kind === 'prepared' ? { prepared: intent.prepared } : {}), ...(!session && command.draftModel ? { model: command.draftModel } : {}), ...(!session && command.draftReasoning ? { reasoning: command.draftReasoning } : {}), ...(!session && command.draftSpeed ? { serviceTier: command.draftSpeed } : {}), ...(submittedFiles.length ? { attachments: submittedFiles } : {}) }
      if (Object.keys(options).length) await onSend(body.trim(), options)
      else await onSend(body.trim())
      confirmSubmitted()
      dropFiles(submittedFiles)
    } catch (cause) {
      if (intent?.kind === 'prepared' && /^\/retry(?:\s|$)/i.test(intent.text)) {
        lastIntent.current = undefined
        setDraft(intent.prepared.displayText)
      }
      setSendError(cause instanceof Error ? cause.message : '消息发送失败，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const submitBusy = async (text: string, action: BusyMode) => {
    if (!busyInput || submittingRef.current || loading || command.busy) return
    const submittedFiles = files, confirmSubmitted = beginSubmission()
    submittingRef.current = true
    setSubmitting(true); setSendError(''); setBusyNotice('')
    try {
      const notice = await busyInput.onSend(text, action, submittedFiles.length ? { attachments: submittedFiles } : undefined)
      confirmSubmitted()
      dropFiles(submittedFiles)
      if (notice) setBusyNotice(notice)
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '没有送达正在进行的回复，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const projectLink = projectName && <button type="button" disabled={!onOpenProject} onClick={onOpenProject} title={projectName}><Folder size={13} /><span>{projectName}</span></button>
  const retryContext = contextError && <button type="button" className="chat-context-retry" onClick={onRetryContext} title={contextError} disabled={!onRetryContext}><RotateCcw size={12} />重试信息</button>
  const directory = contextPresentation?.directory
  const projectInformation = contextPresentation?.project
  const displayedCwd = contextPresentation ? directory?.path : cwd
  const directorySummary = directory?.label ?? (cwd ? `工作目录 · ${cwd.split('/').filter(Boolean).at(-1) || '/'}` : session ? '未设置工作目录' : '发送时使用 BOT 默认目录')
  const projectStatusOnly = projectInformation?.kind === 'unknown' || projectInformation?.kind === 'checking'
  const projectSummary = projectInformation ? projectStatusOnly || projectInformation.kind === 'unassociated' ? '' : projectInformation.label
    : projectName ? `项目 · ${projectName}` : projectLoading ? '正在读取项目…' : ''
  const contextSummary = [!contextPresentation && contextError ? '工作上下文暂不可用' : directorySummary, projectSummary].filter(Boolean).join(' · ')
  const projectNote = projectInformation?.note ?? (projectStatusOnly ? projectInformation?.label : undefined)
  const ownerProfile = workspaceOwner?.profile?.trim() ? workspaceOwner.profile : null
  const ownerKindLabel = workspaceOwner?.kind === 'project' ? '项目所属 BOT' : '文件所属 BOT'
  const ownerDescription = ownerProfile ? workspaceOwner?.label && workspaceOwner.label !== ownerProfile ? `${workspaceOwner.label}（${ownerProfile}）` : ownerProfile : '未知'
  const ownerNotice = workspaceOwner && ownerProfile !== bot.id ? `${ownerKindLabel}：${ownerDescription}` : undefined
  const canChooseDraftBot = !session && !focused && Boolean(draftBotSelection)
  const draftBotPicker = canChooseDraftBot ? <DraftBotAvatarPicker
    containerRef={draftBotControl}
    bot={bot}
    bots={draftBotSelection!.bots}
    moreBots={draftBotSelection!.moreBots}
    disabled={loading || submitting || isStreaming || draftBotSelection!.disabled}
    onSelect={draftBotSelection!.onSelect}
  /> : undefined
  const recipient = canChooseDraftBot ? null : onOpenBot ? <button type="button" className="chat-bot-link" onClick={onOpenBot} title="查看 BOT 资料"><BotAvatar bot={bot} size={22} showOnline={false} state={isStreaming ? 'running' : 'idle'} /><span className="discussion-bot-name">{bot.name}</span></button>
    : <span><BotAvatar bot={bot} size={22} showOnline={false} state={isStreaming ? 'running' : 'idle'} /><span className="discussion-bot-name">{bot.name}</span></span>
  const compact = workspace && !focused
  const compactPicker = Boolean(compact && projectHistory)
  const canRegenerateTitle = Boolean(session && request && runtimeSessionId && bot.id.trim() && hasTitleSource(messages) && !loading)
  const regenerateGenerating = Boolean(visibleTitleStatus?.generating)
  const regenerateConflict = Boolean(visibleTitleStatus?.conflict)
  const regenerateRetryRefresh = Boolean(visibleTitleStatus?.needsRefreshRetry)
  const canRunRegenerate = Boolean(canRegenerateTitle && !regenerateConflict && !regenerateGenerating && !sessionMenu?.disabled)
  const regenerateLabel = regenerateGenerating ? '生成中…' : regenerateRetryRefresh ? '重试刷新' : '重新生成标题'
  const regenerateHint = regenerateRetryRefresh ? '重试刷新会话列表'
    : !session || !runtimeSessionId ? '恢复会话后可重新生成标题'
      : !hasTitleSource(messages) ? '有对话正文后可重新生成标题'
        : regenerateConflict ? '标题已变化，请刷新会话后重新生成。'
          : '根据当前对话重新生成标题'
  const titleMenuState = useMemo<SessionTitleMenuState>(() => ({
    label: regenerateLabel,
    hint: regenerateHint,
    disabled: !canRunRegenerate,
    onSelect: () => setTitleRegenerateRequest(value => value + 1),
  }), [regenerateLabel, regenerateHint, canRunRegenerate])
  const [copyStatus, setCopyStatus] = useState<{ scope: string; error?: string; ok?: boolean }>()
  const visibleCopyStatus = copyStatus?.scope === titleScope ? copyStatus : undefined
  const [picker, setPicker] = useState<CommandPicker>()
  useEffect(() => { setPicker(undefined) }, [titleScope])
  const runViewCommand = async (name: string, arg: string) => {
    switch (name) {
      case '/stop':
        if (onSlashStop) return onSlashStop()
        if (!isStreaming) throw new Error('当前没有正在生成的回复。')
        onStop()
        break
      case '/timestamps': return setMessageTimes(arg)
      case '/profile': {
        const choices = profileOptions?.bots ?? draftBotSelection?.bots
        const choose = profileOptions?.open ?? draftBotSelection?.onSelect
        if (!choices || !choose) throw new Error('请在工作台的 BOT 目录里选择新对话的助手。')
        const target = choices.find(item => item.id === arg)
        if (target) choose(target)
        else setPicker(profilePicker(choices, arg, choose))
        break
      }
      case '/resume': {
        const choices = projectHistory?.sessions.filter(row => row.bot.id === bot.id).map(row => row.session) ?? sessions
        const choose = (item: SessionSummary) => projectHistory ? projectHistory.onSelect(bot, item) : onSessionChange(item.id)
        const match = choices.find(row => row.id === arg)
        if (match) choose(match)
        else setPicker(resumePicker(choices, arg, choose))
        break
      }
      case '/branch': {
        if (arg) throw new Error('请直接发送 /branch，从最近一条保存的回复创建分支。')
        if (isStreaming || !session || !onBranch || session.source === 'cron') throw new Error('请在已有会话中等待回复完成后再创建分支。')
        const last = [...messages].reverse().find(row => row.role === 'assistant' && row.text.trim() && !row.notice)
        if (!last?.rowId || last.streaming || last.toolResultOnly || last.contentRefused) throw new Error('当前会话还没有可分支的已保存回复。')
        const enter = await onBranch(bot.id, session.id, last.rowId)
        if (!enter()) throw new Error('分支已创建，请在会话列表中打开。')
        break
      }
      default: throw new Error('当前会话无法执行这个界面操作。')
    }
  }
  const copySessionId = (id: string) => {
    void Promise.resolve().then(() => {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      return navigator.clipboard.writeText(id)
    }).then(
      () => setCopyStatus({ scope: titleScope, ok: true }),
      () => setCopyStatus({ scope: titleScope, error: '复制会话 ID 失败，请检查剪贴板权限。' }),
    )
  }
  const title = projectHistory ? <ProjectConversationPicker history={projectHistory} bot={bot} session={session} projectName={projectName} triggerRef={projectHistoryControl}
    canRegenerateTitle={canRegenerateTitle} onRegenerateTitle={() => setTitleRegenerateRequest(value => value + 1)} />
    : <h2 className="chat-session-title" title={session?.title}>{session ? session.title.trim() || '未命名会话' : (workspace ? '新对话' : '新会话')}</h2>

  const titleAction = session && <SessionTitleAction request={request} profile={bot.id} sessionId={runtimeSessionId} storedId={session.id} title={session.title} messages={messages} disabled={loading} onTitleChanged={onTitleChanged} onEdit={sessionActions ? onEditTitle : undefined} onStatusChange={onTitleStatus} hideTrigger={compactPicker} regenerateRequest={titleRegenerateRequest} />
  const fileAccess = { profile: bot.id, cwd: cwd ?? session?.cwd ?? undefined, onOpen: onOpenDelivery, onOpenFolder: onOpenFolderRef }
  const openReference = (kind: string, id: string, options?: { newTab?: boolean }) => {
    const action = refAction(kind, id, fileAccess)
    if (!action) return
    if ('open' in action) action.open(options)
    else if (action.external) window.open(action.href, '_blank', 'noopener,noreferrer')
    else window.location.hash = action.href.slice(action.href.indexOf('#') + 1)
  }
  const startProjectConversation = () => {
    onNewSession()
    if (!session) composerRef.current?.querySelector<HTMLElement>('.composer-rich, textarea')?.focus({ preventScroll: true })
  }
  const compactMenu: MenuAction[][] | undefined = compact ? [
    [
      ...(projectHistory ? [{ label: '新建对话', icon: Plus, opensDialog: true, onSelect: startProjectConversation }] : []),
      ...(onOpenFiles && cwd ? [{ label: '查看文件', icon: Folder, opensDialog: true, onSelect: onOpenFiles }] : []),
      ...(onOpenBot ? [{ label: `查看 ${bot.name} 资料`, icon: UserRound, opensDialog: true, onSelect: onOpenBot }] : [])
    ],
    sessionActions && sessionMenu ? [
      {
        label: '重命名', icon: Pencil, disabled: sessionMenu.disabled,
        children: [[
          { label: regenerateLabel, icon: RotateCcw, disabled: !canRunRegenerate, title: regenerateHint, onSelect: () => setTitleRegenerateRequest(value => value + 1) },
          { label: '编辑标题', icon: SquarePen, opensDialog: true, disabled: sessionMenu.disabled, onSelect: () => sessionMenu.run('rename') },
        ]],
      },
      ...(session?.id ? [{ label: '复制会话 ID', icon: Copy, onSelect: () => copySessionId(session.id) }] : []),
      { label: sessionMenu.archived ? '恢复会话' : '归档会话', icon: Archive, opensDialog: true, disabled: sessionMenu.disabled, onSelect: () => sessionMenu.run(sessionMenu.archived ? 'restore' : 'archive') },
      { label: '删除会话', icon: Trash2, danger: true, opensDialog: true, disabled: sessionMenu.disabled, onSelect: () => sessionMenu.run('delete') }
    ] : []
  ] : undefined

  return <section className={'chat-view discussion-view' + (focused ? ' focused-chat' : workspace ? ' workspace-chat' : '')} aria-busy={loading}>
    {focused ? <header className="chat-header">
      {onBack && <button type="button" className="icon-button" onClick={onBack} aria-label="返回"><ArrowLeft size={18} /></button>}
      <div className="chat-header-copy">
        {title}
        <div className="chat-session-meta">
          {recipient}{projectLink || retryContext}
          {isStreaming && <span className="chat-running-state">回复中</span>}
        </div>
      </div>
    </header> : <DiscussionHeader scopeKey={readingScope} onBack={onBack} title={<>{title}{titleAction}</>}
      menu={compactMenu}
      onNewSession={compact && projectHistory ? startProjectConversation : undefined}
      onCollapse={compact ? onCollapse : undefined}
      identity={compact ? ((session?.archived || activeLabel) ? <>{activeLabel && <span className="discussion-active-time">{activeLabel}</span>}{session?.archived && <span className="discussion-archived">已归档</span>}</> : undefined)
        : <>{recipient}{activeLabel && <span className="discussion-active-time">{activeLabel}</span>}{isStreaming && <span className="chat-running-state">回复中</span>}{session?.archived && <span className="discussion-archived">已归档</span>}</>}
      actions={!compact && <>
        {!workspace && showSessionSwitcher && <div className="session-switcher"><Select aria-label="选择会话" value={session?.id ?? ''} onChange={value => value ? onSessionChange(value) : onNewSession()} options={[{ value: '', label: '新会话' }, ...sessions.map(item => ({ value: item.id, label: item.title || '未命名会话' }))]} searchable /></div>}
        {projectHistory && <button type="button" className="new-session-button discussion-new" aria-label="新建项目对话" onClick={startProjectConversation}><Plus size={14} aria-hidden="true" />新建对话</button>}
        {onEnterImmersive && !workspace && <button type="button" className="discussion-immersive" title="进入项目沉浸工作区，带上当前对话" onClick={onEnterImmersive}><Maximize2 size={14} aria-hidden="true" />沉浸工作</button>}
        {sidePanel && <button type="button" className="discussion-side" title={sidePanel.open ? '收起右侧的产物与文件' : '在右侧查看本次对话的产物与文件'} aria-pressed={sidePanel.open} onClick={sidePanel.onToggle}><PanelRight size={14} aria-hidden="true" /><span className="discussion-side-label">产物与文件</span></button>}
        <SessionTitleMenuContext.Provider value={titleMenuState}>{sessionActions}</SessionTitleMenuContext.Provider>
      </>}
      summary={contextSummary}
      contextNotice={ownerNotice}
      contextStatus={(directory?.note || projectNote) && <>
        {directory?.note && <span>目录：{directory.note}</span>}
        {projectNote && <span>项目：{projectNote}</span>}
      </>}
      fileAction={onOpenFiles && cwd && <button type="button" className="chat-file-action" onClick={onOpenFiles}>查看文件</button>}
      details={<>
        <dl className="discussion-facts" aria-label="会话工作上下文">
          <dt>对话 BOT</dt><dd>{bot.name} · {bot.id}{canChooseDraftBot && onOpenBot && <button type="button" className="project-draft-profile" onClick={onOpenBot}>查看 BOT 资料</button>}</dd>
          {workspaceOwner && <><dt>{ownerKindLabel}</dt><dd>{ownerDescription}</dd></>}
          <dt>项目</dt><dd>{projectLink || projectInformation?.label || (projectLoading ? '正在读取项目…' : contextError ? '项目信息暂不可用' : '未关联项目')}
            {projectInformation?.detail && <p className="discussion-context-explanation">{projectInformation.detail}</p>}
          </dd>
          <dt>工作目录</dt><dd>{displayedCwd ? <code>{displayedCwd}</code> : directorySummary}
            {directory?.detail && <p className="discussion-context-explanation">{directory.detail}</p>}
          </dd>
          {startedDate && <><dt>开始时间</dt><dd><time dateTime={startedDate.toISOString()}>{startedDate.toLocaleString('zh-CN')}</time></dd></>}
          {session?.messageCount !== undefined && <><dt>原生消息数</dt><dd>{session.messageCount} 条消息</dd></>}
        </dl>
      </>}
      notices={<>
        {compact && sessionActions && <div className={sessionMenu ? 'discussion-compact-owner' : 'discussion-actions'}><SessionTitleMenuContext.Provider value={titleMenuState}>{sessionActions}</SessionTitleMenuContext.Provider></div>}
        {contextError && <div className="discussion-notice error" role="alert"><span>{contextError}</span>{retryContext}</div>}
        {visibleTitleStatus?.generating && <p className="discussion-notice" role="status">正在重新生成会话标题…</p>}
        {visibleTitleStatus?.error && <div className="discussion-notice error" role="alert"><span>{visibleTitleStatus.error}</span></div>}
        {visibleTitleStatus?.updated && <span className="sr-only" role="status">会话标题已更新</span>}
        {visibleCopyStatus?.error && <div className="discussion-notice error" role="alert"><span>{visibleCopyStatus.error}</span></div>}
        {visibleCopyStatus?.ok && <span className="sr-only" role="status">已复制会话 ID</span>}
      </>} />}

    {projectHistory?.loading && <div className="hl-chat-loading" role="status">正在读取项目对话…</div>}
    {projectHistory?.error && <div className="hl-chat-error" role="alert"><span>{projectHistory.error}</span>{projectHistory.onRetry && <button type="button" onClick={projectHistory.onRetry}>重试对话列表</button>}</div>}

    <div className="chat-reading-stage">
      <div className="message-scroll" ref={scrollRef} role="region" aria-label="对话记录" tabIndex={0}
        onWheelCapture={reading.onUserScrollIntent} onTouchStartCapture={reading.onUserScrollIntent} onPointerDownCapture={reading.onUserScrollIntent}
        onKeyDownCapture={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) reading.onUserScrollIntent() }} onScroll={event => {
        const node = event.currentTarget
        const mayLoadOlder = reading.onScroll(node)
        if (mayLoadOlder && node.scrollTop < 60 && node.scrollHeight > node.clientHeight && hasOlder && !loading && !olderError) loadOlder()
      }}>
        {loading && <div className="hl-chat-loading" role="status"><LoaderCircle size={17} /> 正在加载会话…</div>}
        {!loading && !error && !messages.length && (workspace || focused ? <p className="workspace-chat-empty">
          {session ? '这段对话还没有可显示的消息。' : projectName ? '使用项目工作目录与此 BOT 开始对话。' : '发送第一条消息开始对话。'}
        </p> : (() => {
          const introDesc = botRoleDescription(bot.description)
          return <div className="chat-intro">
            <div className="chat-intro-bot">
              <BotAvatar bot={bot} size={64} className="bot-avatar-large" showOnline={false} state={isStreaming ? 'running' : 'idle'} />
              <div className="chat-intro-bot-copy">
                <span className={`chat-intro-bot-name${introDesc ? '' : ' is-solo'}`}>{bot.name}</span>
                {introDesc && <span className="chat-intro-bot-desc">{introDesc}</span>}
              </div>
            </div>
            <div className="eyebrow">开始新的对话</div>
            <h1>今天一起做些什么？</h1>
          </div>
        })())}
        {error && <div className="hl-chat-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry} disabled={loading}><RotateCcw size={13} /> 重试</button>}</div>}
        {(hasOlder || loadingOlder || olderError) && <div className="chat-history-control">
          {olderError && <p role="alert">{olderError}</p>}
          <button type="button" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? '正在加载更早消息…' : olderError ? '重试加载更早消息' : '加载更早消息'}</button>
        </div>}
        <MessageList showReasoning={command.showReasoning} key={readingScope} messages={messages} bot={bot} running={isStreaming} onEdit={editMessage} editBlocked={editBlocked}
          onBranch={session && onBranch && !loading && !submitting && session.source !== 'cron'
            ? rowId => onBranch(bot.id, session.id, rowId) : undefined} onReadingChange={reading.onReadingChange}
          files={fileAccess} />
      </div>
      <MessageDotRail messages={messages} scrollRef={scrollRef} />
    </div>

    <div className="chat-composer-wrap" ref={composerRef}>
      {awayFromLatest && <button type="button" className="chat-latest-button" onClick={jumpToLatest}>回到最新消息 ↓</button>}
      <span className="sr-only" role="status">{isStreaming ? `${bot.name} 正在回复` : messages.length ? '消息已更新' : ''}</span>
      {sendError && <div className="hl-chat-error" role="alert"><span>{sendError}</span><button type="button" onClick={() => void submit(lastIntent.current?.text.trim() === draft.trim() ? lastIntent.current : undefined)} disabled={!canSend || Boolean(lastIntent.current && lastIntent.current.text.trim() !== draft.trim())}><RotateCcw size={13} /> 重试发送</button></div>}
      {pendingRequests}
      <SessionCommandStatus command={command} />
      <ComposerStatusStack key={`status-${readingScope}`} backgroundWork={backgroundWork} />
      {busyInput && <ComposerQueue key={readingScope} items={busyInput.queue} running={isStreaming} actions={busyInput.actions} />}
      {picker && <CommandDestination picker={picker} onClose={() => setPicker(undefined)} />}
      {busyNotice && <p className="composer-command-notice" role="status">{busyNotice}</p>}
      {!session && draftTitle && <p className="composer-command-notice">新会话标题：{draftTitle}</p>}
      {!session && command.draftModel && <p className="composer-command-notice">新会话模型：{command.draftModel.model} · {command.draftModel.provider}</p>}
      {!session && command.draftReasoning && <p className="composer-command-notice">新会话推理强度：{command.draftReasoning}</p>}
      {composerApi ? <ChatComposer onViewCommand={runViewCommand} queued={busyInput?.queue}
        onCommandEffect={async (outcome, name) => {
          if (outcome.title) await onTitleChanged?.(outcome.title)
          await onCommandEffect?.(outcome, name)
        }} onOpenReference={openReference} onSystemNotice={onSystemNotice} attachments={files} onAttachmentsChange={setFiles} history={history} onBusySend={busyInput ? submitBusy : undefined} busyMode={busyMode} awaitingInput={busyInput?.awaitingInput}
        leadingTool={draftBotPicker}
        controls={request ? <ComposerSettings request={request} profile={bot.id} sessionId={runtimeSessionId} existingSession={Boolean(session)} command={command} disabled={loading} running={isStreaming} /> : undefined}
        workspace={workspace} expandable value={draft} onChange={setDraft} onSubmit={submit} onStop={onStop} onNewSession={title => {
          if (onNewSession(title) === false) return
          setDraft('')
          command.reset()
        }} onModelCommand={command.runModel} onReasoningCommand={command.runReasoning} context={{ profile: bot.id, newSession: !session, sessionId: runtimeSessionId, cwd: cwd ?? session?.cwd ?? undefined }} api={composerApi} disabled={loading || command.uncertain} submitting={submitting || command.busy} isStreaming={isStreaming} ariaLabel={`发送消息给 ${bot.name}`} placeholder={loading ? '等待会话加载…' : `给 ${bot.name} 发消息（Enter 发送，Shift+Enter 换行，/ 命令，@ 引用）…`} /> : <div className="composer">
        <textarea value={draft} disabled={loading || submitting} onChange={event => setDraft(event.target.value)} onCompositionStart={() => { composingRef.current = true }} onCompositionEnd={() => { composingRef.current = false }} onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composingRef.current) {
            event.preventDefault()
            void submit()
          }
        }} aria-label={`发送消息给 ${bot.name}`} placeholder={loading ? '等待会话加载…' : `给 ${bot.name} 发消息（Enter 发送，Shift+Enter 换行）…`} rows={1} />
        {isStreaming ? <button type="button" className="send-button stop" onClick={onStop} disabled={loading} aria-label="停止回复"><Square size={15} fill="currentColor" /></button> : <button type="button" className="send-button" onClick={() => void submit()} disabled={!canSend} aria-label="发送">{submitting ? <LoaderCircle size={16} className="hl-chat-spinner" /> : <Send size={16} />}</button>}
      </div>}
    </div>
  </section>
}

import type { CommandOutcome } from '../features/chat-composer/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppView, BoardItem, BoardSnapshot, Bot, BotGroup, ConnectionStatus, FileItem, GroupMessage, NewProjectInput, ProjectItem, ProjectMember, SessionSummary } from '../domain/types'
import { gatewayConfigFromEnv, HermesLiteGateway } from '../services/gateway/client'
import { HermesDomainApi } from '../services/gateway/domain-api'
import { invalidateDirectorySessionCache } from '../services/gateway/background-session-queue'
import { HermesBotProfileApi } from '../services/bot-profile-api'
import { BotAutomationPanel } from '../features/bot-automation/BotAutomationPanel'
import { McpPanel } from '../features/connections/McpPanel'
import { stripAnsi } from '@hermes/shared'
import { botApiText } from '../features/chat-composer/bot-mentions'
import { HermesComposerApi } from '../features/chat-composer/service'
import { stageAttachments, textWithAttachments, type StagedAttachments } from '../features/chat-composer/attachments'
import type { BusyMode } from '../features/chat-composer/session-controls'
import type { QueuedPrompt } from '../domain/types'
import { BrandMark } from '../components/BrandMark'
import { ChatView, type ChatSendOptions, type ChatWorkspaceOwner, type ChatNavigationFocusRequest } from '../components/ChatView'
import { ConversationWorkspace, type ConversationSideState } from '../components/ConversationWorkspace'
import { FileActionsMenu } from '../components/FileActionsMenu'
import { FileReferenceButton } from '../components/FileReferenceButton'
import { deriveSessionContextPresentation } from '../features/session-context/presentation'
import { ConversationDetail } from '../components/ConversationDetail'
import { GroupCreatePanel, clearGroupCreationIntents } from '../features/groups'
import { GroupChatView } from '../components/GroupChatView'
import { HomeView } from '../components/HomeView'
import { applySavedSkin } from '../features/chat-composer/skin'
import { BotModeHomeView } from '../components/BotModeHomeView'
import { DEFAULT_CHAT_MODE, PRIMARY_BOT_PROFILE, fetchAppConfig, isHiddenInChatMode, saveAppConfig, type ChatMode } from '../features/bot-mode/app-config'
import { ensurePrimaryBotChat, findPrimaryBotChatSession, resolveExistingPrimaryBotChat } from '../features/bot-mode/primary-bot-chat'
import { useBoardDigest } from './hooks/useBlockedTasks'
import { ImmersiveWorkspaceView } from '../components/ImmersiveWorkspaceView'
import { FilesView } from '../components/FilesView'
import { BotsView } from '../components/BotsView'
import { BotProfileView } from '../components/BotProfileView'
import { BoardsView } from '../components/BoardsView'
import { HubsView } from '../components/HubsView'
import { isHubEnabled } from '../features/hub/config'
import { BackendSwitchDialog } from '../components/BackendSwitchDialog'
import { HermesAuthDialog } from '../components/HermesAuthDialog'
import { SystemSettingsDialog } from '../components/SystemSettingsDialog'
import type { HermesStatusSnapshot } from '../components/HermesStatusPopover'
import { HermesConnectionNotice } from '../components/HermesConnectionNotice'
import { ProjectFileEditorState, createFileEditorState } from '../components/file-editor-state'
import { ProjectWorkspaceView } from '../components/ProjectWorkspaceView'
import { Sidebar, type SidebarProjectAction, type SidebarSessionAction } from '../components/Sidebar'
import { BaseScope, type BaseScopeValue } from '../features/bases/context'
import { EditorAssetContext } from '../features/editor-assets/service'
import { FileCreateContext, type CreateKind } from '../features/file-create/context'
import { ProjectAnchorContext, readProjectLastFile, writeProjectLastFile } from '../features/project-last-file'
import { CreateDialog } from '../features/file-create/CreateDialog'
import { httpStatusOf } from '../features/live-file/sync-engine'
import { FileMoveContext, type MoveOptions } from '../features/file-move/context'
import { statTextFile } from '../services/file-text'
import { RefreshCw, Search } from 'lucide-react'
import { DocIndexStatusBar, DocSyncDialog, useDocWatch } from '../features/doc-store/DocSync'
import { DocSearchDialog } from '../features/doc-store/DocSearch'
import { recordRecentFile } from '../features/doc-store/recentFiles'
import { ensureDbConfig, touchProjectDoc } from '../features/doc-store/service'
import { MoveDialog } from '../features/file-move/MoveDialog'
import { applyMove, createProjectFolder, movedPathAfter, previewMove, type MoveResult } from '../features/file-move/service'
import { removeStoredFileTabs, updateStoredFileTabsForMove } from '../features/file-tabs/file-tabs'
import { ProjectActionDialog, type ProjectDialogAction } from '../components/ProjectActionDialog'
import { ProjectCreateDialog } from '../components/ProjectCreateDialog'
import { belongsToOtherChildProject, quickAccessGroups, usePinnedProjectSessions, useProjectPins } from '../features/project-pins'
import { coalesceNativeProjects, nativeProjectMembers, projectVisibleTo, projectIdentityKey, migrateNativeProjectUiPreferences, normalizeNativeProjectKeys } from '../services/state/native-projects'
import { SessionsView } from '../components/SessionsView'
import { HermesAuthError, LocalHermesAuthError, canAuthenticateLocal, connectHermesApi, currentHermesUser, isLoopbackOrigin, preferredLogin, getSavedHermesApiOrigin, listAuthProviders, logoutHermes, passwordLogin, resolveActiveHermesOrigin, syncSavedHermesApiOrigin, type HermesAuthProvider, type HermesIdentity } from '../services/auth'
import { desktopBridge } from '../services/desktop'
import { DesktopSetup } from '../features/setup/DesktopSetup'
import { useDesktopSetup } from '../features/setup/useDesktopSetup'
import { probeHermesHealth, type HermesConnectionPhase } from '../services/hermes-health'
import { useHashRoute } from './routing/useHashRoute'
import { routeHref, type AppRoute } from './routing/routes'
import { conversationKey, useConversations } from './hooks/useConversations'
import { useBackgroundWork, useBackgroundWorkPolling } from './hooks/useBackgroundWork'
import { usePendingRequests } from './hooks/usePendingRequests'
import { useFileWorkspace } from './hooks/useFileWorkspace'
import { WikiScope, type WikiScopeValue } from '../features/wiki-links/wiki-links'
import { listingSearch } from '../features/file-links/listing-search'
import { collectSessionArtifacts } from '../features/session-artifacts/collect'
import { useRecentConversations, type RecentConversation } from './hooks/useRecentConversations'
import { useProjectSessions } from './hooks/useProjectSessions'
import { useProjectDirectoryConversations } from './hooks/useProjectDirectoryConversations'
import { useAggregatedSessions } from './hooks/useAggregatedSessions'
import { useSessionIndex } from './hooks/useSessionIndex'
import { useBotDirectoryMetrics } from '../features/bot-directory/useBotDirectoryMetrics'
import { checkPluginHealth, PluginMissingError, PluginTransientError } from '../services/plugin-health'
import { BotSettingsPanel } from '../features/bot-directory/BotSettingsPanel'
import { BOT_PROFILE_TABS, type BotProfileTab } from '../features/bot-directory/types'
import { SessionActions } from '../features/session-management/SessionActions'
import { createSessionManagementAttempt, readSessionManagementState, type SessionManagementResult } from '../features/session-management/service'
import { useSessionContext } from './hooks/useSessionContext'
import { clearAllLiveFileDrafts } from '../features/live-file/draft-store'
import { clearConversationDrafts, clearConversationDraftsForSessions, captureNewConversationDraft, stageConversationDraft, prepareDraftInsertion, prepareNewDraftRecipientChange } from './hooks/useConversationDraft'
import { PendingRequestsPanel } from '../components/PendingRequestsPanel'
import './tokens.css'
import './styles.css'
import '../components/workspace-layout.css'
import '../components/conversation-workspace.css'
import '../components/page-layout.css'

const config = gatewayConfigFromEnv()
const gateway = new HermesLiteGateway(config)
const api = new HermesDomainApi(gateway)
const botManagementApi = new HermesBotProfileApi()
const nativeRequest = gateway.request.bind(gateway)
/** Where `@` mentions and `[[names]]` are searched: the owning profile and the directory being browsed. */
const wikiScopes = new Map<string, WikiScopeValue>()
const wikiScope = (profile?: string, root?: string) => {
  if (!profile || !root) return undefined
  const key = JSON.stringify([profile, root])
  let scope = wikiScopes.get(key)
  if (!scope) wikiScopes.set(key, scope = { profile, root, search: listingSearch(root, path => api.listFiles(profile, path)) })
  return scope
}
const archiveApi = { listSessionPage: (profile: string, offset?: number, signal?: AbortSignal) => api.listSessionPage(profile, offset, signal, 'only') }
const baseScopes = new Map<string, BaseScopeValue>()
/** 按内容复用对象，数据库不会因为父组件重画而重新扫描。 */
const baseScope = (value: Partial<BaseScopeValue>) => {
  if (!value.owner || !value.projectId && !value.root) return undefined
  const key = JSON.stringify([value.projectId, value.owner, value.root, value.people])
  let scope = baseScopes.get(key)
  if (!scope) baseScopes.set(key, scope = value as BaseScopeValue)
  return scope
}
const projectKey = projectIdentityKey
const groupKey = (group: BotGroup) => `${group.ownerProfile ?? 'default'}:${group.roomId}`
const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)
const EXPANDED_QUICK_ACCESS_STORAGE_KEY = 'daydayos.expandedQuickAccess.v1'
const readExpandedQuickAccess = (): Set<string> => {
  try {
    const raw = window.localStorage.getItem(EXPANDED_QUICK_ACCESS_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0))
  } catch {
    return new Set()
  }
}

export function App() {
  const setup = useDesktopSetup(config.wsUrl ? undefined : desktopBridge())
  const [fileDirty, setFileDirty] = useState(false)
  const [sessionActionDirty, setSessionActionDirty] = useState(false)
  const sessionActionDirtyRef = useRef(false)
  const reportSessionActionDirty = useCallback((dirty: boolean) => { sessionActionDirtyRef.current = dirty; setSessionActionDirty(dirty) }, [])
  const fileDirtyRef = useRef(fileDirty)
  fileDirtyRef.current = fileDirty
  const editorContext = (value: AppRoute) => JSON.stringify([value.view, value.profile, value.projectId, value.view === 'sessions' ? value.sessionId : undefined, value.view === 'sessions' ? value.layout : undefined, value.groupId, value.file, value.view !== 'projects' && Boolean(value.immersive), value.botId, value.botTab])
  const sameImmersiveWorkspace = (next: AppRoute, current: AppRoute) =>
    Boolean(next.immersive && current.immersive)
    && next.view === current.view
    && next.profile === current.profile
    && next.projectId === current.projectId
    && (next.view !== 'files' || (next.cwd ?? next.path) === (current.cwd ?? current.path))
  const actionContext = (value: AppRoute) => JSON.stringify([value.view, value.layout, value.profile, value.sessionId, value.chatProfile, value.chatSession, Boolean(value.immersive)])
  const { route, navigate, resumeSection, clearSectionHistory, rememberCurrentSection, forgetProjectSessions } = useHashRoute((next, current) => {
    const leavesFile = fileDirtyRef.current && editorContext(next) !== editorContext(current) && !sameImmersiveWorkspace(next, current)
    const leavesAction = sessionActionDirtyRef.current && actionContext(next) !== actionContext(current)
    return !(leavesFile || leavesAction) || window.confirm('有未保存的修改。确定放弃修改并离开吗？')
  })
  useEffect(() => {
    if (!fileDirty && !sessionActionDirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [fileDirty, sessionActionDirty])
  const routeRef = useRef(route)
  routeRef.current = route
  const [bots, setBots] = useState<Bot[]>([])
  const [chatMode, setChatMode] = useState<ChatMode>(DEFAULT_CHAT_MODE)
  const [chatModeBusy, setChatModeBusy] = useState(false)
  const [chatModeError, setChatModeError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [primaryBotSessionId, setPrimaryBotSessionId] = useState<string | undefined>(undefined)
  const [primaryBotLoading, setPrimaryBotLoading] = useState(false)
  const [primaryBotError, setPrimaryBotError] = useState('')
  const primaryBotEnsureRef = useRef<Promise<{ sessionId: string; runtimeSessionId?: string }> | null>(null)
  const primaryBotResumedRef = useRef<string | null>(null)
  const composerApi = useMemo(() => new HermesComposerApi(nativeRequest, bots, (profile, path) => api.browseDirectory(profile, path)), [bots])
  const [historyRevision, refreshProjectHistory] = useState(0)
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [nativeSharingAvailable, setNativeSharingAvailable] = useState(false)
  const [projectErrors, setProjectErrors] = useState<Record<string, string>>({})
  const projectLocations = useRef(new Map<string, AppRoute>())
  const sidebarLocks = useRef(new Set<string>())
  const [sidebarError, setSidebarError] = useState('')
  const [sidebarDialog, setSidebarDialog] = useState<{ item: Extract<RecentConversation, { kind: 'session' }>; action: 'rename' | 'delete'; nonce: number }>()
  /** Bumped by the title menu's 编辑 entry; the header SessionActions opens its rename dialog. */
  const [titleEditRequest, setTitleEditRequest] = useState(0)
  const [sessionActionRequest, setSessionActionRequest] = useState<{ nonce: number; action: 'rename' | 'archive' | 'restore' | 'delete' }>()
  const [projectDialog, setProjectDialog] = useState<{ project: ProjectItem; action: ProjectDialogAction }>()
  const [creatingProject, setCreatingProject] = useState(false)
  const [expandedPinKeys, setExpandedPinKeys] = useState<Set<string>>(readExpandedQuickAccess)
  const togglePinGroup = useCallback((key: string) => {
    setExpandedPinKeys(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      try { window.localStorage.setItem(EXPANDED_QUICK_ACCESS_STORAGE_KEY, JSON.stringify([...next])) } catch { /* ignore storage errors */ }
      return next
    })
  }, [])
  const [boards, setBoards] = useState<BoardItem[]>([])
  const [groups, setGroups] = useState<BotGroup[]>([])
  const [groupListError, setGroupListError] = useState('')
  const [groupListLoading, setGroupListLoading] = useState(false)
  const [projectMembers, setProjectMembers] = useState<Record<string, ProjectMember[]>>({})
  const [status, setStatus] = useState<ConnectionStatus>('connecting')
  const [hermesPhase, setHermesPhase] = useState<HermesConnectionPhase>('connecting')
  const [hermesOrigin, setHermesOrigin] = useState<string>(() => getSavedHermesApiOrigin())
  const [hermesVersion, setHermesVersion] = useState<string | undefined>(undefined)
  const [pluginVersion, setPluginVersion] = useState<string | undefined>(undefined)
  const [hermesAuthRequired, setHermesAuthRequired] = useState<boolean | undefined>(undefined)
  const [hermesIdentity, setHermesIdentity] = useState<HermesIdentity | null>(null)
  const [lastCheckedAt, setLastCheckedAt] = useState<number | undefined>(undefined)
  const [reconnectAttempt, setReconnectAttempt] = useState(0)
  const [authDialogOpen, setAuthDialogOpen] = useState(false)
  const [switchDialogOpen, setSwitchDialogOpen] = useState(false)
  const hermesPhaseRef = useRef<HermesConnectionPhase>('connecting')
  hermesPhaseRef.current = hermesPhase
  const hadConnectedRef = useRef(false)
  const reconnectAttemptRef = useRef(0)
  const authenticatedRef = useRef(Boolean(config.wsUrl))
  const boardDigest = useBoardDigest(api, boards, status === 'connected')
  const blockedTasks = boardDigest.tasks
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [authenticated, setAuthenticated] = useState(Boolean(config.wsUrl))
  authenticatedRef.current = authenticated
  const [login, setLogin] = useState<HermesAuthProvider>()
  const [recovery, setRecovery] = useState<HermesStatusSnapshot['recovery']>()
  const [defaultCwd, setDefaultCwd] = useState('')
  const bootEpoch = useRef(0)
  const authIdentityEpoch = useRef(0)
  const navigationFocusSequence = useRef(0)
  const [navigationFocus, setNavigationFocus] = useState<{ identity: number; destination: string; request: ChatNavigationFocusRequest } | null>(null)
  const handleNavigationFocus = useCallback((token: number) => {
    setNavigationFocus(current => current?.request.token === token ? null : current)
  }, [])
  const requestNavigationFocus = (destination: AppRoute, target: ChatNavigationFocusRequest['target'], origin: HTMLElement | null) => {
    setNavigationFocus({ identity: authIdentityEpoch.current, destination: routeHref(destination), request: { token: ++navigationFocusSequence.current, target, origin } })
  }
  useEffect(() => {
    setNavigationFocus(current => current && (current.identity !== authIdentityEpoch.current || current.destination !== routeHref(route)) ? null : current)
    setCreatingProject(false)
    setProjectDialog(undefined)
  }, [route, authenticated])
  const bootTask = useRef<Promise<void> | null>(null)
  const authTask = useRef<Promise<void> | null>(null)
  // 一次后台连接共享同一个取消信号。切换后，旧的 IPC 回执不能再探测新后台或覆盖它的身份。
  const authController = useRef<AbortController | null>(null)
  const authSignal = useCallback(() => (authController.current ??= new AbortController()).signal, [])
  const invalidateAuthentication = useCallback(() => {
    authController.current?.abort()
    authController.current = null
    authTask.current = null
    bootTask.current = null
    ++bootEpoch.current
  }, [])
  useEffect(() => invalidateAuthentication, [invalidateAuthentication])
  const priorityProfiles = useMemo(
    () => [...new Set([route.chatProfile, route.profile, route.filter, route.botId].filter((id): id is string => Boolean(id)))],
    [route.chatProfile, route.profile, route.filter, route.botId],
  )
  const aggregatedConnected = ready && authenticated && status === 'connected'
  const browsingArchived = route.view === 'sessions' && route.mode !== 'group' && Boolean(route.archived)
  const singleProfileFilter = route.view === 'sessions' && !browsingArchived && route.mode !== 'group' && route.filter ? route.filter : undefined
  const globalSessions = useAggregatedSessions(api, {
    enabled: aggregatedConnected,
    identityKey: bootEpoch.current,
    archived: 'exclude',
  })
  const useLegacySessions = globalSessions.unavailable
  const filteredSessions = useAggregatedSessions(api, {
    enabled: aggregatedConnected && !useLegacySessions && Boolean(singleProfileFilter),
    identityKey: bootEpoch.current,
    profileFilter: singleProfileFilter,
    archived: 'exclude',
  })
  const archivedAggregated = useAggregatedSessions(api, {
    enabled: aggregatedConnected && !useLegacySessions && browsingArchived,
    identityKey: bootEpoch.current,
    profileFilter: route.filter || undefined,
    archived: 'only',
  })
  const activeAggregated = browsingArchived ? archivedAggregated : singleProfileFilter ? filteredSessions : globalSessions
  const sessionIndex = useSessionIndex(api, {
    profiles: bots.map(bot => bot.id), enabled: aggregatedConnected && useLegacySessions, identityKey: bootEpoch.current,
    pollIntervalMs: 0,
    priorityProfiles,
  })
  const archivedIndex = useSessionIndex(archiveApi, {
    profiles: bots.map(bot => bot.id), enabled: aggregatedConnected && useLegacySessions && browsingArchived,
    identityKey: bootEpoch.current,
  })
  const sessionsByBot = useLegacySessions ? sessionIndex.sessionsByProfile : globalSessions.sessionsByProfile
  const visibleIndex = browsingArchived ? archivedIndex : sessionIndex
  const useLegacySessionsRef = useRef(useLegacySessions)
  useLegacySessionsRef.current = useLegacySessions
  const singleProfileFilterRef = useRef(singleProfileFilter)
  singleProfileFilterRef.current = singleProfileFilter
  const browsingArchivedRef = useRef(browsingArchived)
  browsingArchivedRef.current = browsingArchived
  const refreshSessions = useCallback((profile?: string) => {
    if (useLegacySessionsRef.current) return sessionIndex.refresh(profile)
    const tasks = [globalSessions.refresh(profile)]
    if (singleProfileFilterRef.current && (!profile || profile === singleProfileFilterRef.current)) {
      tasks.push(filteredSessions.refresh(profile))
    }
    return Promise.all(tasks).then(() => undefined)
  }, [sessionIndex.refresh, globalSessions.refresh, filteredSessions.refresh])
  const invalidateSessionsFromEvent = useCallback((profile?: string) => {
    if (useLegacySessionsRef.current) {
      void sessionIndex.refresh(profile)
      void archivedIndex.refresh(profile)
      return
    }
    void globalSessions.invalidate(profile)
    if (singleProfileFilterRef.current && (!profile || profile === singleProfileFilterRef.current)) {
      void filteredSessions.invalidate(profile)
    }
    if (browsingArchivedRef.current && (!profile || !singleProfileFilterRef.current || profile === singleProfileFilterRef.current)) {
      void archivedAggregated.invalidate(profile)
    }
  }, [sessionIndex.refresh, archivedIndex.refresh, globalSessions.invalidate, filteredSessions.invalidate, archivedAggregated.invalidate])
  const botDirectory = useBotDirectoryMetrics({
    profiles: route.view === 'bots' && route.botId ? [route.botId] : bots.map(bot => bot.id),
    enabled: ready && authenticated && status === 'connected' && route.view === 'bots' && !route.botId,
    identityKey: bootEpoch.current, sessionStates: sessionIndex.statesByProfile,
  })
  const refreshBotDirectory = useCallback(async () => {
    const identity = authIdentityEpoch.current
    const next = await api.listBots()
    if (identity === authIdentityEpoch.current) setBots(next)
  }, [])
  const openCreatedBot = async (profileId: string) => {
    const identity = authIdentityEpoch.current
    const next = await api.listBots()
    if (identity !== authIdentityEpoch.current) return
    if (!next.some(bot => bot.id === profileId)) throw new Error('新 BOT 尚未出现在列表中，请重试刷新。')
    setBots(next)
    fileDirtyRef.current = false; setFileDirty(false)
    navigate({ view: 'bots', botId: profileId, botTab: 'soul' })
  }
  const conversations = useConversations(api, gateway, refreshSessions)
  const pendingRequests = usePendingRequests(gateway)
  const backgroundWork = useBackgroundWork(api, gateway, conversations.send)
  const conversationsRef = useRef(conversations)
  conversationsRef.current = conversations
  const pendingRequestsRef = useRef(pendingRequests)
  pendingRequestsRef.current = pendingRequests
  const backgroundWorkRef = useRef(backgroundWork)
  backgroundWorkRef.current = backgroundWork
  const clearSectionHistoryRef = useRef(clearSectionHistory)
  clearSectionHistoryRef.current = clearSectionHistory
  const rememberCurrentSectionRef = useRef(rememberCurrentSection)
  rememberCurrentSectionRef.current = rememberCurrentSection
  useEffect(() => {
    for (const thread of Object.values(conversations.threads)) {
      if (thread.profile && thread.runtimeSessionId && thread.pendingPrompts) pendingRequests.hydrate(thread.profile, thread.runtimeSessionId, thread.pendingPrompts)
    }
    backgroundWork.syncThreads(conversations.threads)
  }, [conversations.threads, pendingRequests.hydrate, backgroundWork.syncThreads])

  const clearSessionState = useCallback(() => {
    gateway.close()
    conversationsRef.current.reset()
    pendingRequestsRef.current.reset()
    backgroundWorkRef.current.reset()
    clearConversationDrafts()
    clearGroupCreationIntents()
    clearSectionHistoryRef.current()
    projectLocations.current.clear()
    setProjects([])
    setNativeSharingAvailable(false)
    setBots([])
    setGroups([])
    setBoards([])
    setProjectMembers({})
    setProjectErrors({})
    setCreatingProject(false)
    ++authIdentityEpoch.current
    createLock.current = null
    setCreating(null)
    groupSendLocks.current.clear()
    setGroupSendStates({})
    dispatchLocks.current.clear()
    setPreparingInput({})
    setReady(false)
    setGroupThreads({})
    setHermesIdentity(null)
    invalidateDirectorySessionCache(api)
    clearAllLiveFileDrafts()
  }, [])

  const reportAccessProblem = useCallback((reason: HermesStatusSnapshot['recovery']) => {
    setAuthDialogOpen(false)
    setLogin(undefined)
    setError('')
    setRecovery(reason)
    setStatus('error')
    setHermesPhase('error')
  }, [])

  const prepareLogin = useCallback(async (signal: AbortSignal, session?: { health?: { authRequired?: boolean }, origin: string }) => {
    setLogin(undefined)
    setHermesIdentity(null)
    setAuthenticated(false)
    setHermesPhase('connecting')
    setError('')
    setRecovery(undefined)
    try {
      // A private Webapp rejects browser passwords even when a password account exists.
      // A 401 during a later reconnect can follow a change in the server's sign-in mode.
      const probe = session ? undefined : await probeHermesHealth(signal)
      if (signal.aborted) return
      if (probe?.status === 'unreachable') {
        reportAccessProblem('methods')
        return
      }
      if ((session?.health ?? (probe?.status === 'ok' ? probe.info : undefined))?.authRequired === false) {
        const origin = session?.origin ?? await resolveActiveHermesOrigin(signal)
        if (signal.aborted) return
        setHermesAuthRequired(false)
        if (desktopBridge()) reportAccessProblem('local')
        else if (isLoopbackOrigin(window.location.origin) && isLoopbackOrigin(origin)) reportAccessProblem('desktop')
        else reportAccessProblem('setup')
        return
      }
      const providers = await listAuthProviders(signal)
      if (signal.aborted) return
      const method = preferredLogin(providers)
      if (!method) {
        reportAccessProblem('setup')
        return
      }
      setLogin(method)
      setHermesAuthRequired(true)
      setHermesPhase('auth_required')
      setStatus('error')
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof HermesAuthError && cause.status === 403) reportAccessProblem('denied')
      else reportAccessProblem('methods')
    }
  }, [reportAccessProblem])

  const loadGatewayData = useCallback((verifiedLocal = false): Promise<void> => {
    if (bootTask.current) return bootTask.current
    const epoch = ++bootEpoch.current
    const signal = authSignal()
    dispatchLocks.current.clear(); setPreparingInput({})
    setStatus('connecting')
    setHermesPhase(hadConnectedRef.current ? 'restarting' : 'connecting')
    setLastCheckedAt(Date.now())
    setError('')
    const task = (async () => {
      try {
        try {
          await gateway.connect()
        } catch (cause) {
          // 只重取一次过期的连接票据。不进入正在等待本次启动的 authTask，也不重放业务请求。
          if (signal.aborted || config.wsUrl || verifiedLocal || !desktopBridge()?.authenticateLocal
            || !(cause instanceof HermesAuthError) || cause.status !== 401) throw cause
          const [health, origin] = await Promise.all([probeHermesHealth(signal), resolveActiveHermesOrigin(signal)])
          if (signal.aborted) return
          const session = { health: health.status === 'ok' ? health.info : undefined, origin, signal, onIdentity: setHermesIdentity }
          if (!canAuthenticateLocal(session) || !await currentHermesUser(session)) throw cause
          if (signal.aborted) return
          verifiedLocal = true
          await gateway.connect()
        }
        if (signal.aborted) return
        const plugin = await checkPluginHealth(signal)
        if (signal.aborted) return
        setPluginVersion(plugin.version)
        const nextBots = await api.listBots()
        if (signal.aborted) return
        if (!nextBots.length) throw new Error('暂时找不到可用的助手，请重新连接工作台。')
        const defaultCwdProfile = nextBots.find(bot => bot.id === 'default')?.id ?? nextBots[0].id
        const bootstrapPromise = typeof api.getWorkspaceBootstrap === 'function'
          ? api.getWorkspaceBootstrap()
          : Promise.resolve(null)
        const [bootstrap, workspaceResult, boardResult] = await Promise.all([
          bootstrapPromise,
          api.getWorkspacePath(defaultCwdProfile).then(value => ({ status: 'fulfilled' as const, value }), reason => ({ status: 'rejected' as const, reason })),
          api.listBoards().then(value => ({ status: 'fulfilled' as const, value }), reason => ({ status: 'rejected' as const, reason })),
        ])
        if (epoch !== bootEpoch.current) return
        let nextProjects: ProjectItem[]
        let nextGroups: BotGroup[]
        let failedOwners: Record<string, string>
        let groupErrorText: string
        let failureMessages: string[]
        if (bootstrap) {
          nextProjects = bootstrap.projects
          nextGroups = bootstrap.groups
          failedOwners = bootstrap.projectErrors
          const groupErrs = Object.values(bootstrap.groupErrors)
          groupErrorText = groupErrs.join('；')
          failureMessages = [
            ...Object.values(bootstrap.projectErrors),
            ...groupErrs,
            ...(boardResult.status === 'rejected' ? [messageOf(boardResult.reason)] : []),
          ]
        } else {
          const projectResults = await Promise.allSettled(nextBots.map(bot => api.listProjects(bot.id)))
          const groupResults = await Promise.allSettled(nextBots.map(bot => api.listGroups(bot.id)))
          if (epoch !== bootEpoch.current) return
          nextProjects = projectResults.flatMap(result => result.status === 'fulfilled' ? result.value : [])
          nextGroups = groupResults.flatMap(result => result.status === 'fulfilled' ? result.value : [])
          failedOwners = Object.fromEntries(projectResults.flatMap((result, index) =>
            result.status === 'rejected' ? [[nextBots[index].id, messageOf(result.reason)]] : []))
          groupErrorText = groupResults.flatMap(result => result.status === 'rejected' ? [messageOf(result.reason)] : []).join('；')
          failureMessages = [...projectResults, ...groupResults, boardResult]
            .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
            .map(result => messageOf(result.reason))
        }
        setProjectErrors(failedOwners)
        setNativeSharingAvailable(bootstrap?.nativeProjectSharing === true || nextProjects.some(project => project.nativeAgents))
        setBots(nextBots)
        setProjects(previous => coalesceNativeProjects([...nextProjects, ...previous.filter(project => project.ownerProfile && Object.hasOwn(failedOwners, project.ownerProfile))], previous))
        setGroups([...new Map(nextGroups.map(group => [groupKey(group), group])).values()])
        setGroupListError(groupErrorText)
        if (workspaceResult.status === 'fulfilled') setDefaultCwd(workspaceResult.value.cwd)
        if (boardResult.status === 'fulfilled') setBoards(boardResult.value)
        if (failureMessages.length) setError(`部分数据未能载入：${failureMessages.join('；')}`)
        hadConnectedRef.current = true
        reconnectAttemptRef.current = 0
        setReconnectAttempt(0)
        setReady(true)
        setStatus('connected')
        setHermesPhase('connected')
        setLastCheckedAt(Date.now())
        // Authentication reset discards the old identity's positions. Seed only the
        // currently opened URL after its new Hermes context has actually loaded.
        rememberCurrentSectionRef.current()
      } catch (cause) {
        if (epoch !== bootEpoch.current) return
        setLastCheckedAt(Date.now())
        setStatus('error')
        if (cause instanceof LocalHermesAuthError || (verifiedLocal && cause instanceof HermesAuthError && cause.status === 401)) {
          reportAccessProblem('local')
          return
        }
        setError(messageOf(cause))
        if (!config.wsUrl && cause instanceof HermesAuthError && (cause.status === 401 || cause.status === 403)) {
          if (fileDirtyRef.current || sessionActionDirtyRef.current) {
            setLogin(undefined)
            setHermesPhase('auth_required')
            setError('登录已过期。请先复制未保存的内容，再退出编辑并重新登录。')
            return
          }
          clearSessionState()
          setAuthenticated(false)
          if (cause.status === 403) reportAccessProblem('denied')
          else await prepareLogin(signal)
          return
        }
        if (cause instanceof PluginMissingError) {
          setPluginVersion(undefined)
          setHermesPhase('plugin_missing')
          return
        }
        setHermesPhase(hadConnectedRef.current ? 'restarting' : 'error')
      }
    })().finally(() => { if (bootTask.current === task) bootTask.current = null })
    bootTask.current = task
    return task
  }, [authSignal, clearSessionState, prepareLogin, reportAccessProblem])

  const checkAuthentication = useCallback((action: 'check' | 'retry' | 'start' | 'confirm' = 'check'): Promise<void> => {
    if (authTask.current) return authTask.current
    const startLocal = action === 'start'
    const signal = authSignal()
    setLastCheckedAt(Date.now())
    setHermesPhase(!startLocal && hadConnectedRef.current ? 'restarting' : 'connecting')
    setError('')
    setRecovery(startLocal ? 'starting' : undefined)
    setLogin(undefined)
    setAuthDialogOpen(false)
    const task = (async () => {
      try {
        const bridge = desktopBridge()
        if (startLocal) {
          // Recheck the actual service even if the launch acknowledgement was lost.
          await bridge?.startLocalConnection?.().catch(() => undefined)
          if (signal.aborted) return
          setRecovery(undefined)
        }
        const saved = syncSavedHermesApiOrigin()
        const [initialHealth, origin] = await Promise.all([probeHermesHealth(signal), resolveActiveHermesOrigin(signal)])
        if (signal.aborted) return
        setHermesOrigin(origin || saved)
        let health = initialHealth
        if (health.status === 'unreachable' && !config.wsUrl && bridge?.localConnection && bridge.startLocalConnection && isLoopbackOrigin(origin)) {
          if (startLocal) {
            reportAccessProblem('start_failed')
            return
          }
          const local = await bridge.localConnection().catch(() => 'unavailable')
          if (signal.aborted) return
          if (local === 'stopped') {
            reportAccessProblem('start')
            return
          }
          if (local === 'unavailable' && action === 'retry') {
            reportAccessProblem('unavailable')
            return
          }
          // The service may have finished starting while the native status check was running.
          if (local === 'running') health = await probeHermesHealth(signal)
          if (signal.aborted) return
        }
        if (health.status === 'ok') {
          setHermesVersion(health.info.displayVersion || health.info.version)
          setHermesAuthRequired(health.info.authRequired)
        } else if (health.status === 'unreachable') {
          setStatus('error')
          setError('暂时无法连接工作台，请稍后重试。')
          setHermesPhase(hadConnectedRef.current ? 'restarting' : 'error')
          return
        }
        const session = { health: health.status === 'ok' ? health.info : undefined, origin, signal, onIdentity: setHermesIdentity }
        const signedIn = config.wsUrl || await currentHermesUser(session)
        if (signal.aborted) return
        if (signedIn) {
          const verifiedLocal = !config.wsUrl && canAuthenticateLocal(session)
          try {
            const plugin = await checkPluginHealth(signal)
            if (signal.aborted) return
            setPluginVersion(plugin.version)
          } catch (pluginError) {
            if (signal.aborted) return
            if (verifiedLocal && pluginError instanceof HermesAuthError && pluginError.status === 401) throw new LocalHermesAuthError()
            if (!config.wsUrl && pluginError instanceof HermesAuthError && (pluginError.status === 401 || pluginError.status === 403)) {
              setAuthenticated(false)
              if (pluginError.status === 403) reportAccessProblem('denied')
              else if (action === 'confirm') reportAccessProblem('session')
              else await prepareLogin(signal, session)
              return
            }
            if (pluginError instanceof PluginMissingError) {
              setPluginVersion(undefined)
              setHermesPhase('plugin_missing')
              setStatus('error')
              setError(messageOf(pluginError))
              return
            }
            if (pluginError instanceof PluginTransientError) {
              setHermesPhase(hadConnectedRef.current ? 'restarting' : 'error')
              setStatus('error')
              setError(messageOf(pluginError))
              return
            }
            throw pluginError
          }
          setAuthenticated(true)
          await loadGatewayData(verifiedLocal)
        } else {
          clearSectionHistoryRef.current()
          setAuthenticated(false)
          setHermesIdentity(null)
          if (action === 'confirm' && session.health?.authRequired !== false) reportAccessProblem('session')
          else await prepareLogin(signal, session)
        }
      } catch (cause) {
        if (signal.aborted) return
        if (cause instanceof HermesAuthError && cause.status === 403) {
          reportAccessProblem('denied')
          return
        }
        if (cause instanceof LocalHermesAuthError) {
          reportAccessProblem(action === 'retry' ? 'unavailable' : 'local')
          return
        }
        setError(messageOf(cause))
        setStatus('error')
        setHermesPhase(hadConnectedRef.current ? 'restarting' : 'error')
      } finally {
        if (!signal.aborted) setLastCheckedAt(Date.now())
      }
    })().finally(() => { if (authTask.current === task) authTask.current = null })
    authTask.current = task
    return task
  }, [authSignal, loadGatewayData, prepareLogin, reportAccessProblem])

  useEffect(() => {
    if (!setup.canConnect) return
    const stopState = gateway.onState(state => {
      if (state === 'open') {
        // The socket alone does not prove that the plugin and BOT directory are ready.
        if (bootTask.current) return
        setStatus('connected')
      }
      if (state === 'closed' || state === 'error') {
        setStatus('error')
        if (hermesPhaseRef.current !== 'auth_required' && hermesPhaseRef.current !== 'plugin_missing') {
          setHermesPhase(hadConnectedRef.current ? 'restarting' : 'error')
          setError(hadConnectedRef.current ? 'Hermes 连接已中断，可能正在重启，正在自动重连…' : 'Hermes 连接已断开，请重新连接。')
        }
        groupSendLocks.current.clear()
        setGroupSendStates(current => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, value.sending ? { sending: false, error: '连接中断，发送结果尚未确认。请先查看群聊记录，再决定是否重试。' } : value])))
      }
    })
    const stopEvents = gateway.onEvent(event => {
      if (event.type === 'sessions.changed' || event.type === 'session.title') {
        invalidateSessionsFromEvent(event.profile)
      }
    })
    void checkAuthentication()
    return () => { stopState(); stopEvents(); invalidateDirectorySessionCache(api) }
  }, [setup.canConnect, checkAuthentication, invalidateSessionsFromEvent])

  useEffect(() => {
    if (hermesPhase !== 'restarting') return
    const delays = [2000, 3000, 5000, 8000, 10000]
    let cancelled = false
    const signal = authSignal()
    const delay = delays[Math.min(reconnectAttemptRef.current, delays.length - 1)]
    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled || signal.aborted) return
        const attempt = reconnectAttemptRef.current + 1
        reconnectAttemptRef.current = attempt
        setLastCheckedAt(Date.now())
        const health = await probeHermesHealth(signal)
        if (cancelled || signal.aborted) return
        if (health.status === 'unreachable') {
          const bridge = desktopBridge()
          if (!config.wsUrl && attempt % 3 === 2 && bridge?.localConnection && bridge.startLocalConnection) {
            const local = await bridge.localConnection().catch(() => 'unavailable')
            if (cancelled || signal.aborted) return
            if (local === 'stopped') {
              reportAccessProblem('start')
              return
            }
          }
          setError(health.reason)
          setLastCheckedAt(Date.now())
        } else {
          if (health.status === 'ok') {
            setHermesVersion(health.info.displayVersion || health.info.version)
            setHermesAuthRequired(health.info.authRequired)
          }
          if (authTask.current) await authTask.current
          else if (authenticatedRef.current || config.wsUrl) await loadGatewayData()
          else await checkAuthentication()
        }
        // 更新计数会清理当前 effect。等本轮结束再调度下一轮，以免中断慢速健康检查。
        if (!cancelled && !signal.aborted && reconnectAttemptRef.current === attempt) setReconnectAttempt(attempt)
      })()
    }, delay)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [hermesPhase, reconnectAttempt, authSignal, loadGatewayData, checkAuthentication, reportAccessProblem])

  const handleLogin = async (username: string, password: string) => {
    if (!login?.supportsPassword) return
    const previous = authSignal()
    try {
      await passwordLogin(login.name, username, password, previous)
    } catch (cause) {
      if (previous.aborted) return
      if (cause instanceof HermesAuthError && cause.status === 403) {
        reportAccessProblem('denied')
        return
      }
      if (cause instanceof HermesAuthError && cause.status && cause.status < 500) throw cause
      // The return path may have failed after the session was established. Never resend the password.
      await checkAuthentication()
      return
    }
    if (previous.aborted) return
    invalidateAuthentication()
    clearSectionHistory()
    ++authIdentityEpoch.current
    invalidateDirectorySessionCache(api)
    clearAllLiveFileDrafts()
    clearGroupCreationIntents()
    // Recheck identity, plugin and Gateway. A missing plugin must never prompt for the password again.
    await checkAuthentication('confirm')
  }
  const handleLogout = async () => {
    if ((fileDirty || sessionActionDirty) && !window.confirm('退出登录会丢失未保存的修改。确定退出吗？')) return
    const previous = authSignal()
    try {
      await logoutHermes()
      if (previous.aborted) return
      invalidateAuthentication()
      setPrimaryBotSessionId(undefined)
      primaryBotResumedRef.current = null
      primaryBotEnsureRef.current = null
      setPrimaryBotError('')
      setPrimaryBotLoading(false)
      sessionIndex.reset(); archivedIndex.reset(); globalSessions.reset(); filteredSessions.reset(); archivedAggregated.reset()
      clearSessionState()
      hadConnectedRef.current = false
      await prepareLogin(authSignal())
    } catch (cause) { if (!previous.aborted) setError(messageOf(cause)) }
  }
  const handleReconnect = useCallback(() => {
    if (authTask.current || bootTask.current) return
    if (!config.wsUrl && (!authenticatedRef.current || hermesPhaseRef.current === 'error' ||
      (hermesPhaseRef.current === 'restarting' && desktopBridge()?.localConnection && !fileDirtyRef.current && !sessionActionDirtyRef.current))) {
      void checkAuthentication(recovery === 'start' && hermesPhaseRef.current === 'error' ? 'start' : 'retry')
      return
    }
    void loadGatewayData()
  }, [checkAuthentication, loadGatewayData, recovery])
  const handleSwitchBackend = async (nextOrigin: string) => {
    if ((fileDirtyRef.current || sessionActionDirtyRef.current) && !window.confirm('切换工作台会丢失未保存的修改。确定继续吗？')) return
    setAuthDialogOpen(false)
    const checking = Boolean(authTask.current || bootTask.current || hermesPhaseRef.current === 'restarting')
    invalidateAuthentication()
    const signal = authSignal()
    let connected: string
    try {
      connected = await connectHermesApi(nextOrigin)
    } catch (cause) {
      if (!signal.aborted && checking) void checkAuthentication()
      throw cause
    }
    if (signal.aborted) return
    invalidateAuthentication()
    sessionIndex.reset(); archivedIndex.reset(); globalSessions.reset(); filteredSessions.reset(); archivedAggregated.reset()
    clearSessionState()
    hadConnectedRef.current = false
    reconnectAttemptRef.current = 0
    setReconnectAttempt(0)
    setHermesOrigin(connected)
    setHermesVersion(undefined)
    setPluginVersion(undefined)
    setHermesAuthRequired(undefined)
    setAuthenticated(Boolean(config.wsUrl))
    setError('')
    await checkAuthentication()
  }
  const handleOpenAuthDialog = login && !config.wsUrl ? () => setAuthDialogOpen(true) : undefined

  const primaryBot = bots.find(bot => bot.id === PRIMARY_BOT_PROFILE) ?? null
  const visibleBots = useMemo(
    () => chatMode === 'bot' ? bots.filter(bot => bot.id !== PRIMARY_BOT_PROFILE) : bots,
    [bots, chatMode],
  )
  // In Bot mode the first-run connection belongs to the home assistant. Keep its internal profile hidden.
  const providerSources = useMemo(() => chatMode === 'bot' && primaryBot
    ? [{ id: primaryBot.id, name: '首页助手', isHome: true }, ...visibleBots] : visibleBots,
  [chatMode, primaryBot, visibleBots])
  const defaultBot = chatMode === 'bot' ? visibleBots[0] : (bots.find(bot => bot.id === PRIMARY_BOT_PROFILE) ?? bots[0])
  const detailBot = visibleBots.find(bot => bot.id === route.botId)
  useEffect(() => {
    if (!aggregatedConnected) return
    const controller = new AbortController()
    void fetchAppConfig(controller.signal).then(cfg => {
      if (!controller.signal.aborted) setChatMode(cfg.chatMode)
    })
    return () => controller.abort()
  }, [aggregatedConnected])
  const handleChatModeChange = useCallback((next: ChatMode) => {
    setChatModeBusy(true)
    setChatModeError('')
    void saveAppConfig({ chatMode: next })
      .then(cfg => setChatMode(cfg.chatMode))
      .catch(cause => setChatModeError(messageOf(cause)))
      .finally(() => setChatModeBusy(false))
  }, [])
  const selectedProject = projects.find(project => project.id === route.projectId && projectVisibleTo(project, route.profile))
  const projectRoot = selectedProject?.primaryPath || selectedProject?.folderPaths?.[0]
  const membersForProject = (project: ProjectItem) => project.nativeAgents ? nativeProjectMembers(project) : projectMembers[projectKey(project)] ?? []
  const selectedMembers = selectedProject ? membersForProject(selectedProject) : []
  const nativeProjectRevision = useRef(0)
  const hasNativeProjects = nativeSharingAvailable || projects.some(project => project.nativeAgents)
  const profileSignature = JSON.stringify(bots.map(bot => bot.id))
  useEffect(() => {
    if (!ready || status !== 'connected' || !hasNativeProjects) return
    const identity = authIdentityEpoch.current
    let cancelled = false, last = 0, running = false
    const reloadNative = async () => {
      if (running || Date.now() - last < 30000 || document.visibilityState !== 'visible') return
      running = true; last = Date.now()
      const revision = nativeProjectRevision.current
      const profiles = JSON.parse(profileSignature) as string[]
      const results = await Promise.allSettled(profiles.map(profile => api.listProjects(profile)))
      if (!cancelled && identity === authIdentityEpoch.current && revision === nativeProjectRevision.current) {
        const errors = Object.fromEntries(results.flatMap((result, i) => result.status === 'rejected' ? [[profiles[i], messageOf(result.reason)]] : []))
        const rows = results.flatMap(result => result.status === 'fulfilled' ? result.value : [])
        setProjectErrors(errors)
        setProjects(previous => coalesceNativeProjects([...rows, ...previous.filter(project => project.ownerProfile && Object.hasOwn(errors, project.ownerProfile))], previous))
      }
      running = false
    }
    window.addEventListener('focus', reloadNative)
    return () => { cancelled = true; window.removeEventListener('focus', reloadNative) }
  }, [hasNativeProjects, ready, status, profileSignature])

  /** 项目对话可选的 BOT：负责人在前，其后是项目成员；不在 Hermes 目录里的成员不列出。 */
  const teamBotsForProject = (project: ProjectItem) => {
    const members = membersForProject(project)
    return [project.ownerProfile, ...members.map(member => member.profileId)]
      .filter((id, index, ids) => ids.indexOf(id) === index)
      .flatMap(id => visibleBots.find(bot => bot.id === id) ?? [])
  }
  const projectTeamBots = selectedProject ? teamBotsForProject(selectedProject) : []
  const botById = useMemo(() => new Map(bots.map(bot => [bot.id, bot])), [bots])
  const mapAggregatedRows = useCallback((rows: SessionSummary[]) => rows.flatMap(session => {
    const bot = session.profile ? botById.get(session.profile) : undefined
    return bot ? [{ bot, session }] : []
  }), [botById])
  const allSessions = useMemo(() => useLegacySessions
    ? bots.flatMap(bot => (sessionIndex.sessionsByProfile[bot.id] ?? []).map(session => ({ bot, session })))
        .sort((a, b) => (b.session.lastActive ?? b.session.startedAt ?? 0) - (a.session.lastActive ?? a.session.startedAt ?? 0))
    : mapAggregatedRows(globalSessions.sessions),
  [useLegacySessions, bots, sessionIndex.sessionsByProfile, globalSessions.sessions, mapAggregatedRows])
  const visibleAllSessions = useMemo(
    () => chatMode === 'bot' ? allSessions.filter(item => !isHiddenInChatMode(chatMode, item.bot.id)) : allSessions,
    [allSessions, chatMode],
  )
  const recents = useRecentConversations(api, {
    sessions: visibleAllSessions, groups, projects, projectErrors, enabled: aggregatedConnected,
    identityKey: authIdentityEpoch.current, revision: historyRevision,
    skipWindowBackfill: !useLegacySessions,
    skipProjectLookup: !useLegacySessions,
  })
  const recentIndexErrors = useLegacySessions
    ? Object.values(sessionIndex.statesByProfile).filter(entry => entry.error)
    : (globalSessions.error ? [{ error: globalSessions.error }] : [])
  const recentSourcesFailed = recentIndexErrors.length > 0 || Boolean(groupListError) || Object.keys(projectErrors).length > 0
  const recentIndexLoading = useLegacySessions
    ? bots.some(bot => !sessionIndex.statesByProfile[bot.id]?.loaded && !sessionIndex.statesByProfile[bot.id]?.error)
    : globalSessions.loading
  const archivedSessions = useMemo(() => useLegacySessions
    ? bots.flatMap(bot => (archivedIndex.sessionsByProfile[bot.id] ?? []).map(session => ({ bot, session })))
        .sort((a, b) => (b.session.lastActive ?? b.session.startedAt ?? 0) - (a.session.lastActive ?? a.session.startedAt ?? 0))
    : mapAggregatedRows(archivedAggregated.sessions),
  [useLegacySessions, bots, archivedIndex.sessionsByProfile, archivedAggregated.sessions, mapAggregatedRows])
  const visibleSingleSessions = useMemo(() => {
    const raw = useLegacySessions
      ? (browsingArchived ? archivedSessions : allSessions)
      : mapAggregatedRows(activeAggregated.sessions)
    return chatMode === 'bot' ? raw.filter(item => !isHiddenInChatMode(chatMode, item.bot.id)) : raw
  }, [useLegacySessions, browsingArchived, archivedSessions, allSessions, activeAggregated.sessions, mapAggregatedRows, chatMode])
  const projectPins = useProjectPins(api, { enabled: aggregatedConnected, identity: authIdentityEpoch.current, projects })
  useEffect(() => {
    if (!projects.some(project => project.nativeAgents)) return
    migrateNativeProjectUiPreferences(projects)
    setExpandedPinKeys(previous => {
      const next = new Set(normalizeNativeProjectKeys(previous, projects))
      if (next.size === previous.size && [...next].every(key => previous.has(key))) return previous
      try { window.localStorage.setItem(EXPANDED_QUICK_ACCESS_STORAGE_KEY, JSON.stringify([...next])) } catch { /* keep in memory */ }
      return next
    })
  }, [projects])
  const pinnedProjectSessions = usePinnedProjectSessions(api, {
    projects, pins: projectPins.pins, bots: visibleBots, sessionsByBot,
    enabled: aggregatedConnected,
    identity: authIdentityEpoch.current,
    revision: historyRevision,
    expandedKeys: expandedPinKeys,
    priorityProjectKey: selectedProject ? projectKey(selectedProject) : undefined,
  })
  const nativeProjectSessions = useProjectSessions(api, ready && route.view === 'projects' && Boolean(selectedProject), selectedProject?.ownerProfile, selectedProject?.id, sessionsByBot[selectedProject?.ownerProfile ?? '']?.length, { identity: authIdentityEpoch.current, connected: status === 'connected', nativeAgents: selectedProject?.nativeAgents })
  const projectSessions = useMemo(() => nativeProjectSessions.sessions.flatMap(session => {
    const bot = visibleBots.find(item => item.id === session.profile)
    return bot ? [{ bot, session }] : []
  }), [nativeProjectSessions.sessions, visibleBots])
  const projectMemberIdsKey = JSON.stringify(projectTeamBots.map(bot => bot.id))
  const projectMemberIds = useMemo<string[]>(() => JSON.parse(projectMemberIdsKey), [projectMemberIdsKey])
  const directoryConversations = useProjectDirectoryConversations(api, {
    enabled: ready && authenticated && route.view === 'projects' && Boolean(selectedProject),
    connected: status === 'connected', identity: authIdentityEpoch.current,
    projectKey: selectedProject ? projectKey(selectedProject) : '',
    owner: selectedProject?.nativeAgents ? undefined : selectedProject?.ownerProfile,
    projectId: selectedProject?.nativeAgents ? undefined : selectedProject?.id,
    profiles: projectMemberIds,
    roots: [...new Set([selectedProject?.primaryPath, ...(selectedProject?.folderPaths ?? [])].filter((path): path is string => Boolean(path)))],
    priorityProfiles: [selectedProject?.ownerProfile, route.chatProfile].filter((id): id is string => Boolean(id)),
  })
  const directoryProjectSessions = useMemo(() => {
    if (!selectedProject) return []
    const allowedProfiles = new Set(projectMemberIds)
    return directoryConversations.sessions.flatMap(session => {
      if (!session.profile || !allowedProfiles.has(session.profile)) return []
      if (session.projectId && session.projectId !== selectedProject.id) return []
      if (session.projectId !== selectedProject.id && belongsToOtherChildProject(session.cwd, selectedProject, projects)) return []
      const bot = bots.find(item => item.id === session.profile)
      return bot ? [{ bot, session }] : []
    })
  }, [directoryConversations.sessions, bots, selectedProject, projectMemberIds, projects])
  useEffect(() => {
    if (ready && authenticated && status === 'connected' && route.view === 'projects' && selectedProject
      && !directoryConversations.started && !directoryConversations.unavailable && !directoryConversations.loading) {
      directoryConversations.start()
    }
  }, [ready, authenticated, status, route.view, selectedProject, directoryConversations.started, directoryConversations.unavailable, directoryConversations.loading, directoryConversations.start])
  const isWorkspaceChat = route.view === 'projects' || route.view === 'files' && Boolean(route.immersive)
  const chatProfile = route.view === 'projects' ? route.chatProfile ?? selectedProject?.ownerProfile
    : route.view === 'files' ? route.chatProfile ?? route.profile ?? defaultBot?.id : route.profile
  const chatSessionId = isWorkspaceChat ? route.chatSession : route.sessionId
  const chatBot = bots.find(bot => bot.id === chatProfile)
  const chatKey = chatProfile && chatSessionId ? conversationKey(chatProfile, chatSessionId) : ''
  const thread = conversations.threads[chatKey]
  const listedChatSession = chatProfile && chatSessionId
    ? sessionsByBot[chatProfile]?.find(session => session.id === chatSessionId)
      ?? (useLegacySessions ? archivedIndex.sessionsByProfile[chatProfile] : archivedAggregated.sessionsByProfile[chatProfile])?.find(session => session.id === chatSessionId)
      ?? (singleProfileFilter === chatProfile ? filteredSessions.sessionsByProfile[chatProfile]?.find(session => session.id === chatSessionId) : undefined)
      ?? nativeProjectSessions.sessions.find(session => session.profile === chatProfile && session.id === chatSessionId)
      ?? directoryConversations.sessions.find(session => session.profile === chatProfile && session.id === chatSessionId)
    : undefined
  const shouldShowChat = route.view === 'sessions' && route.mode !== 'group' || isWorkspaceChat
  const sessionContext = useSessionContext(api, { enabled: ready && authenticated && shouldShowChat, connected: status === 'connected', profile: chatProfile, sessionId: chatSessionId,
    cwd: thread?.cwd ?? listedChatSession?.cwd ?? (chatSessionId ? undefined : route.view === 'projects' ? projectRoot : route.cwd) ?? undefined,
    running: thread?.running, identity: authIdentityEpoch.current, refreshRevision: bootEpoch.current, sourceRevision: JSON.stringify([listedChatSession?.title, listedChatSession?.messageCount, listedChatSession?.lastActive, listedChatSession?.archived]) })
  const chatLoadError = thread?.error || (!thread?.ready ? sessionContext.error : undefined)
  const unreadChatTitle = sessionContext.phase === 'error' || sessionContext.phase === 'offline' ? '会话资料暂不可用'
    : sessionContext.phase === 'idle' ? '会话资料待核实' : '正在读取会话…'
  const chatSession: SessionSummary | undefined = chatProfile && chatSessionId
    ? sessionContext.session ? { ...listedChatSession, ...sessionContext.session } : listedChatSession ?? { id: chatSessionId, profile: chatProfile, title: unreadChatTitle, preview: '' } : undefined
  const chatSessions = chatProfile ? (useLegacySessions ? visibleIndex.sessionsByProfile[chatProfile] : activeAggregated.sessionsByProfile[chatProfile]) ?? [] : []
  const visibleChatSessions = chatSession && !chatSessions.some(session => session.id === chatSession.id) ? [chatSession, ...chatSessions] : chatSessions
  useEffect(() => {
    if (ready && status === 'connected' && authenticated && shouldShowChat && chatProfile && chatSessionId) void conversations.ensure(chatProfile, chatSessionId).catch(() => undefined)
  }, [ready, status, authenticated, shouldShowChat, chatProfile, chatSessionId, conversations.ensure])
  const primaryBotKey = primaryBotSessionId ? conversationKey(PRIMARY_BOT_PROFILE, primaryBotSessionId) : ''
  const primaryBotThread = primaryBotKey ? conversations.threads[primaryBotKey] : undefined
  useEffect(() => {
    if (!aggregatedConnected || chatMode !== 'bot' || !primaryBot) return
    const loadedExisting = findPrimaryBotChatSession(sessionsByBot[PRIMARY_BOT_PROFILE] ?? [])
    if (loadedExisting) {
      if (primaryBotSessionId !== loadedExisting.id) setPrimaryBotSessionId(loadedExisting.id)
      const token = `${authIdentityEpoch.current}:${loadedExisting.id}`
      if (primaryBotResumedRef.current !== token) {
        primaryBotResumedRef.current = token
        setPrimaryBotLoading(true)
        setPrimaryBotError('')
        void conversations.ensure(PRIMARY_BOT_PROFILE, loadedExisting.id)
          .catch((cause: unknown) => setPrimaryBotError(messageOf(cause)))
          .finally(() => setPrimaryBotLoading(false))
      }
      return
    }
    if (primaryBotSessionId) {
      const token = `${authIdentityEpoch.current}:${primaryBotSessionId}`
      if (primaryBotResumedRef.current === token && !primaryBotEnsureRef.current) {
        setPrimaryBotLoading(false)
      }
      return
    }
    const epoch = authIdentityEpoch.current
    setPrimaryBotLoading(true)
    void resolveExistingPrimaryBotChat(api, PRIMARY_BOT_PROFILE)
      .then(existing => {
        if (authIdentityEpoch.current !== epoch) return
        if (!existing) {
          setPrimaryBotLoading(false)
          return
        }
        setPrimaryBotSessionId(existing.id)
        const token = `${epoch}:${existing.id}`
        if (primaryBotResumedRef.current !== token) {
          primaryBotResumedRef.current = token
          return conversations.ensure(PRIMARY_BOT_PROFILE, existing.id)
        }
      })
      .catch((cause: unknown) => {
        if (authIdentityEpoch.current === epoch) setPrimaryBotError(messageOf(cause))
      })
      .finally(() => {
        if (authIdentityEpoch.current === epoch) setPrimaryBotLoading(false)
      })
  }, [aggregatedConnected, chatMode, primaryBot, sessionsByBot, primaryBotSessionId, conversations.ensure])
  const conversationsThreadsRef = useRef(conversations.threads)
  conversationsThreadsRef.current = conversations.threads
  const ensurePrimaryBotReady = useCallback(async (options?: ChatSendOptions): Promise<{ sessionId: string; runtimeSessionId?: string }> => {
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    if (!primaryBot) throw new Error('未找到主助手配置，请检查 Hermes 连接状态。')
    if (primaryBotSessionId && primaryBotThread?.ready && primaryBotThread.runtimeSessionId) {
      return { sessionId: primaryBotSessionId, runtimeSessionId: primaryBotThread.runtimeSessionId }
    }
    if (primaryBotEnsureRef.current) return primaryBotEnsureRef.current
    const task = (async () => {
      setPrimaryBotLoading(true)
      setPrimaryBotError('')
      try {
        const result = await ensurePrimaryBotChat(api, conversations, {
          profile: PRIMARY_BOT_PROFILE,
          knownSessionId: primaryBotSessionId,
          ...options?.model,
          ...(options?.reasoning ? { reasoning: options.reasoning } : {}),
          ...(options?.serviceTier ? { serviceTier: options.serviceTier } : {}),
        })
        setPrimaryBotSessionId(result.sessionId)
        primaryBotResumedRef.current = `${authIdentityEpoch.current}:${result.sessionId}`
        const runtimeSessionId = result.runtimeSessionId
          ?? conversationsThreadsRef.current[conversationKey(PRIMARY_BOT_PROFILE, result.sessionId)]?.runtimeSessionId
        return { sessionId: result.sessionId, runtimeSessionId }
      } catch (cause) {
        const message = messageOf(cause)
        setPrimaryBotError(message)
        throw cause
      } finally {
        setPrimaryBotLoading(false)
        primaryBotEnsureRef.current = null
      }
    })()
    primaryBotEnsureRef.current = task
    return task
  }, [status, primaryBot, primaryBotSessionId, primaryBotThread?.ready, primaryBotThread?.runtimeSessionId, conversations])
  const sendPrimaryBotMessage = useCallback(async (text: string, options?: ChatSendOptions) => {
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    const epoch = bootEpoch.current
    const { sessionId: sid, runtimeSessionId: runtimeId } = await ensurePrimaryBotReady(options)
    await submitSessionInput(PRIMARY_BOT_PROFILE, sid, runtimeId, text, options, epoch)
  }, [status, ensurePrimaryBotReady])
  const sendPrimaryBotBusyMessage = useCallback(async (text: string, action: BusyMode, options?: ChatSendOptions): Promise<string | void> => {
    const sid = primaryBotSessionId
    if (!sid) throw new Error('请等待主对话准备完成后再试。')
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    const epoch = bootEpoch.current
    if (action !== 'queue') {
      const result = await conversations.correct(PRIMARY_BOT_PROFILE, sid, action === 'steer' ? 'steer' : 'redirect', text)
      if (result.status === 'voice_stopped') return
      if (result.status !== 'rejected') return action === 'steer' ? '已引导当前回复。' : '已打断当前回复，按这条消息继续。'
      if (result.delivered !== false) throw new Error('当前回复没有接受这次引导。请核对对话后决定是否排队。')
    }
    const staged = await stageFiles(PRIMARY_BOT_PROFILE, primaryBotThread?.runtimeSessionId, options, epoch)
    const full = staged ? textWithAttachments(text, staged) : text
    const apiText = botApiText(bots, PRIMARY_BOT_PROFILE, text, full)
    await conversations.enqueue(PRIMARY_BOT_PROFILE, sid, full, { attachments: staged?.images, apiText })
    return '已排队，当前回复结束后发送。'
  }, [primaryBotSessionId, status, conversations, primaryBotThread?.runtimeSessionId, bots])
  const stopPrimaryBot = useCallback(() => {
    if (primaryBotSessionId) void conversations.stop(PRIMARY_BOT_PROFILE, primaryBotSessionId).catch(cause => setPrimaryBotError(messageOf(cause)))
  }, [primaryBotSessionId, conversations])
  const loadOlderPrimaryBot = useCallback(() => {
    if (primaryBotSessionId) void conversations.loadOlder(PRIMARY_BOT_PROFILE, primaryBotSessionId).catch(() => undefined)
  }, [primaryBotSessionId, conversations])
  const primaryBotQueueActions = useMemo(() => ({
    onRemove: (item: QueuedPrompt) => primaryBotSessionId ? conversations.cancelQueued(PRIMARY_BOT_PROFILE, primaryBotSessionId, item.admissionId) : Promise.resolve(),
    onSteer: (item: QueuedPrompt) => primaryBotSessionId ? conversations.steerQueued(PRIMARY_BOT_PROFILE, primaryBotSessionId, item.admissionId) : Promise.resolve(),
    onReplace: (item: QueuedPrompt, text: string, requestId: string) => primaryBotSessionId ? conversations.replaceQueued(PRIMARY_BOT_PROFILE, primaryBotSessionId, item.admissionId, text, requestId) : Promise.resolve(),
  }), [primaryBotSessionId, conversations])
  const primaryBotPrompts = useMemo(
    () => primaryBotThread?.runtimeSessionId
      ? pendingRequests.prompts.filter(prompt => prompt.sessionId === primaryBotThread.runtimeSessionId && (!prompt.profile || prompt.profile === PRIMARY_BOT_PROFILE))
      : [],
    [pendingRequests.prompts, primaryBotThread?.runtimeSessionId],
  )
  const primaryBotBackground = useMemo(
    () => primaryBotSessionId ? backgroundWork.getForSession(PRIMARY_BOT_PROFILE, primaryBotSessionId, primaryBotThread?.runtimeSessionId) : undefined,
    [primaryBotSessionId, backgroundWork, primaryBotThread?.runtimeSessionId],
  )
  const rosterProfiles = useMemo(() => [...new Set([
    chatProfile,
    route.filter,
    ...(chatMode === 'bot' && primaryBot ? [PRIMARY_BOT_PROFILE] : []),
    ...Object.values(conversations.threads).map(item => item.profile),
  ].filter((value): value is string => Boolean(value)))], [chatProfile, route.filter, chatMode, primaryBot, conversations.threads])
  useBackgroundWorkPolling(backgroundWork, {
    connected: ready && authenticated && status === 'connected',
    activeSession: shouldShowChat && chatProfile && chatSessionId ? { profile: chatProfile, storedId: chatSessionId, runtimeId: thread?.runtimeSessionId } : undefined,
    rosterProfiles,
  })

  const [modalBot, setModalBot] = useState<{ botId: string; tab: BotProfileTab } | null>(null)
  const [modalBotDirty, setModalBotDirty] = useState(false)
  const closeModalBot = (force = false) => {
    if (!force && modalBotDirty && !window.confirm('有未保存的修改。确定放弃修改并关闭吗？')) return false
    setModalBotDirty(false)
    setModalBot(null)
    return true
  }
  const openBot = (bot: Bot, tab: BotProfileTab = 'soul') => {
    if (route.view === 'bots') {
      return navigate({
        view: 'bots',
        botId: bot.id,
        botTab: tab,
        ...(route.query ? { query: route.query } : {}),
      })
    }
    setModalBotDirty(false)
    setModalBot({ botId: bot.id, tab })
    return true
  }
  const openBotChat = (bot: Bot) => navigate({ view: 'sessions', mode: 'single', filter: bot.id })
  useEffect(() => {
    if (!ready || !selectedProject || route.view !== 'projects') return
    const key = projectKey(selectedProject)
    if (!route.immersive) projectLocations.current.set(key, route)
    else {
      const existing = projectLocations.current.get(key)
      if (existing) projectLocations.current.set(key, { ...existing, file: route.file, path: route.path })
    }
    if (route.file) {
      const existingSaved = readProjectLastFile(key)
      writeProjectLastFile(key, {
        file: route.file,
        path: route.path,
        ...(existingSaved?.file === route.file && existingSaved.anchor !== undefined ? { anchor: existingSaved.anchor } : {}),
      })
    } else {
      writeProjectLastFile(key, undefined)
    }
  }, [ready, selectedProject, route])

  const projectAnchorScope = useMemo(() => {
    if (!selectedProject) return null
    const key = projectKey(selectedProject)
    return {
      getAnchor: (file: string) => {
        const saved = readProjectLastFile(key)
        return saved?.file === file ? saved.anchor : undefined
      },
      setAnchor: (file: string, anchor: number) => {
        const saved = readProjectLastFile(key)
        if (!saved || saved.file === file) {
          writeProjectLastFile(key, { file, path: routeRef.current.path, anchor })
        }
      },
    }
  }, [selectedProject])

  const projectLocation = (project: ProjectItem): AppRoute => {
    const key = projectKey(project)
    const cached = projectLocations.current.get(key)
    if (cached) return cached
    const saved = readProjectLastFile(key)
    return {
      view: 'projects',
      profile: project.ownerProfile,
      projectId: project.id,
      ...(saved ? { file: saved.file, ...(saved.path ? { path: saved.path } : {}) } : {}),
    }
  }
  const navigateFromSidebar = (next: AppRoute) => routeHref(next) === routeHref(route) || navigate(next)
  const openProject = (project: ProjectItem) => {
    const location = projectLocation(project)
    return navigateFromSidebar({ ...location, workspacePanel: location.file ? 'editor' : ['tree', 'members', 'conversations', 'board'].includes(location.workspacePanel ?? '') ? location.workspacePanel : 'details' })
  }
  const immersiveReturnRoute = useRef<AppRoute | null>(null)
  useEffect(() => {
    if (!route.immersive) immersiveReturnRoute.current = null
  }, [route.immersive])
  const openProjectImmersive = (project: ProjectItem) => {
    const origin = routeRef.current
    const location = projectLocation(project)
    const navigated = navigateFromSidebar({
      ...location,
      immersive: true,
      previewFullscreen: undefined,
      chatProfile: location.chatProfile ?? project.ownerProfile,
    })
    if (navigated !== false && !origin.immersive) immersiveReturnRoute.current = origin
    return navigated
  }
  const recentRoute = (item: RecentConversation): AppRoute => item.kind === 'group'
    ? { view: 'sessions', mode: 'group', layout: 'detail', profile: item.group.ownerProfile, groupId: item.group.roomId }
    : { view: 'sessions', mode: 'single', layout: 'detail', profile: item.bot.id, sessionId: item.session.id }
  const openRecent = (item: RecentConversation) => navigateFromSidebar(recentRoute(item))
  const openSession = (bot: Bot, session: SessionSummary) => navigate({ view: 'sessions', mode: 'single', profile: bot.id, sessionId: session.id, archived: session.archived || browsingArchived || undefined, filter: route.view === 'sessions' ? route.filter : bot.id, query: route.view === 'sessions' ? route.query : undefined })
  const openGroup = (group: BotGroup) => navigate({ view: 'sessions', mode: 'group', profile: group.ownerProfile, groupId: group.roomId, filter: route.filter, query: route.query })
  const selectView = (view: AppView) => route.view === view && !route.notFound && !(view === 'sessions' && route.layout === 'detail') || resumeSection(view)
  const allBots = () => navigate({ view: 'bots', ...(route.query ? { query: route.query } : {}) })
  const allProjects = () => navigate({ view: 'projects' })
  const newSession = () => {
    const bot = bots.find(bot => bot.id === route.filter) ?? defaultBot
    if (!bot) return false
    const sessionsRoute = route.view === 'sessions'
    return navigateFromSidebar({
      view: 'sessions',
      mode: 'single',
      profile: bot.id,
      newSession: true,
      ...(sessionsRoute ? { filter: route.filter, query: route.query } : {}),
    })
  }
  const groupRefreshEpoch = useRef<number | null>(null)
  const refreshGroups = useCallback(async () => {
    const epoch = bootEpoch.current
    if (groupRefreshEpoch.current === epoch) return
    groupRefreshEpoch.current = epoch
    setGroupListLoading(true)
    try {
      const results = await Promise.allSettled(bots.map(bot => api.listGroups(bot.id)))
      if (epoch !== bootEpoch.current) return
      const succeeded = new Set(bots.filter((_, index) => results[index].status === 'fulfilled').map(bot => bot.id))
      const rows = results.flatMap(result => result.status === 'fulfilled' ? result.value : [])
      setGroups(current => [...new Map([...current.filter(group => !succeeded.has(group.ownerProfile ?? 'default')), ...rows].map(group => [groupKey(group), group])).values()])
      setGroupListError(results.flatMap(result => result.status === 'rejected' ? [messageOf(result.reason)] : []).join('；'))
    } finally {
      if (groupRefreshEpoch.current === epoch) { groupRefreshEpoch.current = null; setGroupListLoading(false) }
    }
  }, [bots])
  const lastFocusRefreshAtRef = useRef(Date.now())
  useEffect(() => {
    if (!ready || !authenticated || status !== 'connected') return
    const FOCUS_RECENT_REFRESH_MIN_INTERVAL_MS = 60_000
    const refreshRecentIndexes = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastFocusRefreshAtRef.current < FOCUS_RECENT_REFRESH_MIN_INTERVAL_MS) return
      lastFocusRefreshAtRef.current = now
      void refreshGroups()
      void refreshSessions()
    }
    window.addEventListener('focus', refreshRecentIndexes)
    return () => window.removeEventListener('focus', refreshRecentIndexes)
  }, [ready, authenticated, status, refreshGroups, refreshSessions])
  const [creating, setCreating] = useState<string | null>(null)
  const [preparingInput, setPreparingInput] = useState<Record<string, boolean>>({})
  const dispatchLocks = useRef(new Map<string, number>())
  const createLock = useRef<number | null>(null)
  const creationSequence = useRef(0)
  const stageFiles = async (profile: string, runtimeSessionId: string | undefined, options: ChatSendOptions | undefined, epoch: number): Promise<StagedAttachments | undefined> => {
    if (!options?.attachments?.length) return
    if (!runtimeSessionId) throw new Error('请等待会话恢复完成后再发送附件。')
    const staged = await stageAttachments(nativeRequest, profile, runtimeSessionId, options.attachments)
    if (epoch !== bootEpoch.current) throw new Error('登录或连接已变化，本次发送已取消。')
    return staged
  }
  const submitSessionInput = async (profile: string, storedId: string, runtimeSessionId: string | undefined, text: string, options: ChatSendOptions | undefined, epoch: number) => {
    const staged = await stageFiles(profile, runtimeSessionId, options, epoch)
    /** Without files the call is unchanged; with them the refs lead the text and images ride beside it. */
    // The sent bubble shows the pictures at once, from the local files; a reload reads the stored ones.
    const echo = (shown: string) => {
      const pictures = (options?.attachments ?? []).filter(item => item.kind === 'image').map(item => `@image:\`${URL.createObjectURL(item.file)}\``)
      return pictures.length ? [...pictures, shown].filter(Boolean).join('\n') : shown
    }
    const deliver = (value: string, displayText?: string, goalResume?: string) => {
      const full = staged ? textWithAttachments(value, staged) : value
      const apiText = botApiText(bots, profile, text, full)
      if (!staged && displayText === undefined && !apiText && !goalResume) return conversations.send(profile, storedId, full)
      const hasPictures = (options?.attachments ?? []).some(item => item.kind === 'image')
      return conversations.send(profile, storedId, full, { ...(displayText === undefined && !hasPictures ? {} : { displayText: echo(displayText ?? full) }), ...(staged && { attachments: staged.images }), ...(apiText && { apiText }), ...(goalResume && { goalResume }) })
    }
    if (options?.prepared) {
      await deliver(options.prepared.text, options.prepared.displayText, options.prepared.goalResume)
    } else if (options?.skill || options?.command) {
      if (!runtimeSessionId) throw new Error('请等待会话恢复完成后再执行命令或技能。')
      const key = conversationKey(profile, storedId)
      if (dispatchLocks.current.has(key)) throw new Error('这个会话正在准备命令或技能，请稍候。')
      dispatchLocks.current.set(key, epoch)
      setPreparingInput(current => ({ ...current, [key]: true }))
      try {
        const context = { profile, sessionId: runtimeSessionId }
        // The draft route has already changed. Bind both output and kickoff to
        // the exact session we just created, even if another chat is now open.
        const result = options.command
          ? await composerApi.runCommand(staged ? { ...context, staged } : context, text)
          : { kind: 'send' as const, prepared: await composerApi.prepareSkillSubmission(context, text) }
        if (epoch !== bootEpoch.current) throw new Error('登录或连接已变化，本次发送已取消。')
        if (options.command && /^\/goal(?:\s|$)/i.test(text)) void backgroundWork.refreshGoal(profile, runtimeSessionId)
        if (result.refreshHistory) await conversations.ensure(profile, storedId, true)
        if (result.title) void refreshSessions(profile)
        const notice = result.kind === 'output' ? result.text : result.notice
        if (notice) conversations.appendNotice(profile, storedId, stripAnsi(notice))
        if (result.kind === 'send') await deliver(result.prepared.text, result.prepared.displayText, result.prepared.goalResume)
        if (result.kind === 'prefill') {
          prepareDraftInsertion({ kind: 'session', profile, sessionId: storedId })(current => current.trim() === text ? result.message : current)
        }
      } finally {
        if (dispatchLocks.current.get(key) === epoch) {
          dispatchLocks.current.delete(key)
          setPreparingInput(current => { const next = { ...current }; delete next[key]; return next })
        }
      }
    } else await deliver(text)
  }
  const sendMessage = async (text: string, options?: ChatSendOptions) => {
    if (!chatProfile) throw new Error('请先选择一个 BOT。')
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    const epoch = bootEpoch.current
    const assertCurrent = () => { if (epoch !== bootEpoch.current) throw new Error('登录或连接已变化，本次发送已取消。') }
    if (chatSessionId) { await submitSessionInput(chatProfile, chatSessionId, thread?.runtimeSessionId, text, options, epoch); return }
    if (createLock.current) throw new Error('正在创建会话，请稍候。')
    const origin = routeRef.current
    const creation = ++creationSequence.current
    const finishDraftMove = captureNewConversationDraft(chatProfile, text, draftScope)
    createLock.current = creation; setCreating(routeHref(origin))
    try {
      if (origin.view === 'projects' && !projectRoot) throw new Error('请先在 Hermes 中为项目添加工作目录，再开始对话。')
      const cwd = route.view === 'files'
        ? route.cwd ?? route.path ?? (fileWorkspace.path || (await api.getWorkspacePath(fileProfile)).cwd)
        : route.cwd ?? projectRoot ?? (await api.getWorkspacePath(chatProfile)).cwd
      assertCurrent()
      const launchOptions = { ...options?.model, ...(options?.title && { title: options.title }), ...(options?.reasoning ? { reasoning: options.reasoning } : {}), ...(options?.serviceTier ? { serviceTier: options.serviceTier } : {}) }
      const created = Object.keys(launchOptions).length ? await conversations.create(chatProfile, cwd, launchOptions) : await conversations.create(chatProfile, cwd)
      assertCurrent()
      const confirmFirstSend = finishDraftMove(created.id)
      if (routeHref(routeRef.current) === routeHref(origin)) navigate(origin.view === 'projects' || origin.view === 'files'
        ? { ...origin, chatProfile, chatSession: created.id }
        : { ...origin, newSession: undefined, sessionId: created.id, cwd: undefined }, true)
      await submitSessionInput(chatProfile, created.id, created.runtimeSessionId, text, options, epoch)
      confirmFirstSend()
      if (epoch === bootEpoch.current) refreshProjectHistory(value => value + 1)
      if (origin.view === 'projects' && epoch === bootEpoch.current && routeRef.current.projectId === origin.projectId && routeRef.current.profile === origin.profile) {
        nativeProjectSessions.retry()
        directoryConversations.refresh()
      }
    } catch (cause) {
      // Creating the native session replaces the draft route. Its old composer
      // may already be unmounted when dispatch fails, so keep the error visible.
      if (epoch === bootEpoch.current && (options?.skill || options?.command)) setError(messageOf(cause))
      throw cause
    } finally { if (createLock.current === creation) { createLock.current = null; setCreating(null) } }
  }
  const startHomeChat = async (bot: Bot, text: string, cwd?: string, project?: ProjectItem, options?: ChatSendOptions) => {
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    const epoch = bootEpoch.current
    const assertCurrent = () => { if (epoch !== bootEpoch.current) throw new Error('登录或连接已变化，本次发送已取消。') }
    const origin = routeHref(routeRef.current)
    const workspace = cwd ?? project?.primaryPath ?? (await api.getWorkspacePath(bot.id)).cwd
    assertCurrent()
    const launchOptions = { ...options?.model, ...(options?.title && { title: options.title }), ...(options?.reasoning ? { reasoning: options.reasoning } : {}), ...(options?.serviceTier ? { serviceTier: options.serviceTier } : {}) }
    const created = Object.keys(launchOptions).length ? await conversations.create(bot.id, workspace, launchOptions) : await conversations.create(bot.id, workspace)
    assertCurrent()
    const confirmFirstSend = stageConversationDraft(bot.id, created.id, text, options?.attachments)
    if (routeHref(routeRef.current) === origin) navigate({ view: 'sessions', mode: 'single', filter: bot.id, profile: bot.id, sessionId: created.id })
    try {
      await submitSessionInput(bot.id, created.id, created.runtimeSessionId, text, options, epoch)
      confirmFirstSend()
      if (epoch === bootEpoch.current) refreshProjectHistory(value => value + 1)
      void refreshSessions(bot.id)
    } catch (cause) {
      if (epoch === bootEpoch.current && (options?.skill || options?.command)) setError(messageOf(cause))
      throw cause
    }
  }
  /** A message typed while a reply runs: steer, redirect or queue it, as Desktop does. */
  const sendBusyMessage = async (text: string, action: BusyMode, options?: ChatSendOptions): Promise<string | void> => {
    if (!chatProfile || !chatSessionId) throw new Error('请先打开会话。')
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    const epoch = bootEpoch.current
    if (action !== 'queue') {
      const result = await conversations.correct(chatProfile, chatSessionId, action === 'steer' ? 'steer' : 'redirect', text)
      if (result.status === 'voice_stopped') return
      if (result.status !== 'rejected') return action === 'steer' ? '已引导当前回复。' : '已打断当前回复，按这条消息继续。'
      // Only a confirmed non-delivery may be admitted again; otherwise it could run twice.
      if (result.delivered !== false) throw new Error('当前回复没有接受这次引导。请核对对话后决定是否排队。')
    }
    const staged = await stageFiles(chatProfile, thread?.runtimeSessionId, options, epoch)
    const full = staged ? textWithAttachments(text, staged) : text
    const apiText = botApiText(bots, chatProfile, text, full)
    await conversations.enqueue(chatProfile, chatSessionId, full, { attachments: staged?.images, apiText })
    return '已排队，当前回复结束后发送。'
  }
  const stopStreaming = () => {
    if (chatProfile && chatSessionId) void conversations.stop(chatProfile, chatSessionId).catch(cause => setError(messageOf(cause)))
  }

  const activeGroup = groups.find(group => group.roomId === route.groupId && group.ownerProfile === route.profile)
  const [groupThreads, setGroupThreads] = useState<Record<string, { messages: GroupMessage[]; loading: boolean; error: string }>>({})
  const [groupReload, setGroupReload] = useState(0)
  const [groupSendStates, setGroupSendStates] = useState<Record<string, { sending: boolean; error: string }>>({})
  const groupSendLocks = useRef(new Map<string, number>())
  useEffect(() => {
    if (!ready || route.view !== 'sessions' || route.mode !== 'group' || !activeGroup) return
    const group = activeGroup, key = groupKey(group)
    let canceled = false, pending = false
    setGroupThreads(current => ({ ...current, [key]: { messages: current[key]?.messages ?? [], loading: true, error: '' } }))
    const refresh = async () => {
      if (pending) return
      pending = true
      try {
        const messages = await api.groupLog(group.ownerProfile, group.roomId)
        if (!canceled) setGroupThreads(current => ({ ...current, [key]: { messages, loading: false, error: '' } }))
      } catch (cause) {
        if (!canceled) setGroupThreads(current => ({ ...current, [key]: { messages: current[key]?.messages ?? [], loading: false, error: messageOf(cause) } }))
      } finally { pending = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 3000)
    return () => { canceled = true; window.clearInterval(timer) }
  }, [ready, route.view, route.mode, activeGroup, groupReload])
  const sendGroup = async (text: string) => {
    if (!activeGroup) throw new Error('群聊不存在。')
    if (status !== 'connected') throw new Error('请先重新连接 Hermes，再发送消息。')
    const key = groupKey(activeGroup), epoch = bootEpoch.current
    if (groupSendLocks.current.has(key)) throw new Error('正在发送到这个群聊，请稍候。')
    groupSendLocks.current.set(key, epoch)
    setGroupSendStates(current => ({ ...current, [key]: { sending: true, error: '' } }))
    try {
      await api.sendGroupMessage(activeGroup.ownerProfile, activeGroup.roomId, text)
      if (epoch === bootEpoch.current) {
        setGroupSendStates(current => ({ ...current, [key]: { sending: false, error: '' } }))
        setGroupReload(value => value + 1)
        void refreshGroups()
      }
    } catch (cause) {
      if (epoch === bootEpoch.current) setGroupSendStates(current => ({ ...current, [key]: { sending: false, error: messageOf(cause) } }))
      throw cause
    } finally { if (groupSendLocks.current.get(key) === epoch) groupSendLocks.current.delete(key) }
  }

  const projectRoots = (selectedProject?.folderPaths?.length ? selectedProject.folderPaths : selectedProject?.primaryPath ? [selectedProject.primaryPath] : []).map(path => ({ path }))
  const projectWorkspace = useFileWorkspace(api, { identity: authIdentityEpoch.current, enabled: ready && route.view === 'projects' && Boolean(selectedProject), scope: `project:${selectedProject?.id ?? ''}`, profile: selectedProject?.ownerProfile, path: route.path, file: route.file, root: selectedProject?.primaryPath ?? projectRoots[0]?.path, requireRoot: true, skipFile: Boolean(route.immersive) })
  // Keep the exact editor (including an in-flight save) when only the layout changes.
  const projectFile = projectWorkspace.fileContent
  const projectEditor = useMemo(() => projectFile ? createFileEditorState() : null,
    [authIdentityEpoch.current, route.profile, route.projectId, route.file, projectFile?.path])
  // 移动只在项目文件树里提供，范围由插件按原生项目记录再次校验。
  const [moveTarget, setMoveTarget] = useState<{ key: string; path: string; rename?: boolean; into?: string }>()
  const [moveVersion, setMoveVersion] = useState(0)
  const [movedFileEvent, setMovedFileEvent] = useState<{ version: number; mapPath: (path: string) => string }>()
  const [createTarget, setCreateTarget] = useState<{ key: string; folder: string; kind: CreateKind }>()
  const [createVersion, setCreateVersion] = useState(0)
  const [docSyncOpen, setDocSyncOpen] = useState(false)
  const [docSearchOpen, setDocSearchOpen] = useState(false)
  const [externalOpenFile, setExternalOpenFile] = useState<{ nonce: number; path: string; newTab?: boolean }>()
  const externalOpenSeqRef = useRef(0)
  useEffect(() => desktopBridge()?.onOpenBackendSwitch?.(() => {
    setAuthDialogOpen(false)
    setSwitchDialogOpen(true)
  }), [])
  useEffect(() => {
    if (!ready || route.view !== 'projects' || !selectedProject?.ownerProfile) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setDocSearchOpen(open => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [ready, route.view, selectedProject?.ownerProfile])
  const activeDocTarget = useMemo(
    () => (route.view === 'projects' && selectedProject?.ownerProfile
      ? { projectId: selectedProject.id, owner: selectedProject.ownerProfile }
      : undefined),
    [route.view, selectedProject?.id, selectedProject?.ownerProfile],
  )
  const docWatch = useDocWatch(activeDocTarget, projectWorkspace.refreshDirectory)
  const indexStatusBar = activeDocTarget ? (
    <DocIndexStatusBar
      target={activeDocTarget}
      pending={docWatch.pending}
      indexState={docWatch.indexState}
      stats={docWatch.stats}
      vectorState={docWatch.vectorState}
      vectorStats={docWatch.vectorStats}
      onIndexState={docWatch.applyIndexState}
      onVectorState={docWatch.applyVectorState}
      onOpenDetails={() => setDocSyncOpen(true)}
    />
  ) : undefined
  const selectedProjectKey = selectedProject ? projectKey(selectedProject) : ''
  const primaryProjectRoot = projectRoots[0]?.path ?? ''
  const selectedProjectId = selectedProject?.id ?? ''
  const selectedProjectOwner = selectedProject?.ownerProfile ?? ''
  const recordProjectRecent = useCallback(
    (filePath: string) => {
      if (selectedProjectKey) recordRecentFile(selectedProjectKey, filePath, primaryProjectRoot)
      if (selectedProjectId && selectedProjectOwner) {
        void touchProjectDoc({ projectId: selectedProjectId, owner: selectedProjectOwner }, filePath).catch(() => undefined)
      }
    },
    [selectedProjectKey, selectedProjectId, selectedProjectOwner, primaryProjectRoot],
  )
  const readDocPreview = useCallback(
    (filePath: string) => api.readFileContent(filePath, selectedProject?.ownerProfile),
    [api, selectedProject?.ownerProfile],
  )
  const finishMove = (result: MoveResult) => {
    const { updated } = result
    const mapPath = (target: string) => movedPathAfter(target, result)
    setMoveVersion(value => value + 1)
    if (selectedProjectKey) updateStoredFileTabsForMove(`project:${selectedProjectKey}`, mapPath)
    setMovedFileEvent(current => ({ version: (current?.version ?? 0) + 1, mapPath }))
    projectWorkspace.refreshDirectory()
    // 文档和同名文件夹一起移动：打开的文件在哪一边都要跟着换位置。
    const file = route.file ? movedPathAfter(route.file, result) : undefined
    const path = route.path ? movedPathAfter(route.path, result) : undefined
    if (file !== route.file || path !== route.path) navigate({ ...route, file, path }, true)
    // 实时编辑会自己载入改写后的内容；只读预览需要重读。
    else if (!route.immersive && route.file && updated.includes(route.file)) projectWorkspace.retryFile()
  }
  const renameProjectFile = useCallback(async (sourcePath: string, nextFileName: string) => {
    if (!selectedProject?.ownerProfile) throw new Error('当前位置不支持重命名文件。')
    const clean = nextFileName.trim()
    if (!clean || clean === '.' || clean === '..' || clean.includes('/') || clean.includes('\\')) {
      throw new Error('文件名无效。')
    }
    const slash = sourcePath.lastIndexOf('/')
    const target = `${slash >= 0 ? sourcePath.slice(0, slash + 1) : ''}${clean}`
    if (target === sourcePath) return
    const request = { projectId: selectedProject.id, owner: selectedProject.ownerProfile, source: sourcePath, target }
    const plan = await previewMove(request)
    const result = await applyMove(request, plan.token)
    finishMove(result)
  }, [selectedProject, route, projectWorkspace])
  const fileMove = useMemo(() => selectedProjectKey ? {
    version: moveVersion,
    request: (file: FileItem, options?: MoveOptions) => { if (file.path) setMoveTarget({ ...options, key: selectedProjectKey, path: file.path }) },
    rename: renameProjectFile,
    changed: () => { setMoveVersion(value => value + 1); projectWorkspace.refreshDirectory() },
  } : null, [selectedProjectKey, moveVersion, renameProjectFile, projectWorkspace])
  const navigateProjectDirectory = (path: string) => navigate({ ...route, path, file: undefined, previewFullscreen: undefined, query: undefined, workspacePanel: 'tree' })
  const openProjectFolder = (file: FileItem) => { if (file.path) navigateProjectDirectory(file.path) }
  const openProjectFile = (file: FileItem) => {
    if (!file.path) return false
    const accepted = navigate({ ...route, file: file.path, previewFullscreen: undefined, workspacePanel: 'editor', collapsedPanels: route.collapsedPanels?.filter(panel => panel !== 'editor') })
    if (accepted !== false) recordProjectRecent(file.path)
    return accepted
  }
  const linkedBoard = boards.find(board => (board.slug ?? board.id) === selectedProject?.boardSlug)
  const saveMembers = (key: string, write: () => Promise<ProjectMember[]>) => {
    const identity = authIdentityEpoch.current
    void write().then(
      next => { if (identity === authIdentityEpoch.current) setProjectMembers(current => ({ ...current, [key]: next })) },
      cause => { if (identity === authIdentityEpoch.current) setError(messageOf(cause)) })
  }
  const changeSharedMember = (project: ProjectItem, profileId: string, add: boolean) => {
    if (!project.ownerProfile || !project.nativeAgents) return
    const identity = authIdentityEpoch.current
    ++nativeProjectRevision.current
    void api.changeNativeProjectMember(project.ownerProfile, project.id, profileId, add).then(
      agents => { ++nativeProjectRevision.current; if (identity === authIdentityEpoch.current) setProjects(current => current.map(row => row.id === project.id && row.nativeAgents ? { ...row, nativeAgents: agents } : row)) },
      cause => { if (identity === authIdentityEpoch.current) setError(messageOf(cause)) })
  }
  const addMember = (profileId: string) => {
    if (!selectedProject || profileId === selectedProject.ownerProfile) return
    if (selectedProject.nativeAgents) { changeSharedMember(selectedProject, profileId, true); return }
    const key = projectKey(selectedProject)
    saveMembers(key, () => api.upsertProjectMember(key, { id: `${key}:${profileId}`, profileId, addedAt: new Date().toISOString() }))
  }
  const removeMember = (memberId: string) => {
    if (!selectedProject) return
    if (selectedProject.nativeAgents) {
      const member = nativeProjectMembers(selectedProject).find(row => row.id === memberId)
      if (member) changeSharedMember(selectedProject, member.profileId, false)
      return
    }
    const key = projectKey(selectedProject)
    saveMembers(key, () => api.removeProjectMember(key, memberId))
  }
  // Members live on each owner profile in Hermes. Reload when the project set changes, and on opening
  // a project so changes made on another device show up.
  const memberProjects = JSON.stringify(projects.flatMap(project => project.ownerProfile && !project.nativeAgents ? [[project.ownerProfile, project.id]] : []))
  const openedProject = route.view === 'projects' ? route.projectId : undefined
  useEffect(() => {
    if (!ready) return
    const identity = authIdentityEpoch.current
    const owners = new Map<string, string[]>()
    for (const [owner, id] of JSON.parse(memberProjects) as [string, string][]) owners.set(owner, [...owners.get(owner) ?? [], id])
    for (const [owner, ids] of owners) void api.loadProjectMembers(owner, ids).then(
      loaded => { if (identity === authIdentityEpoch.current) setProjectMembers(current => ({ ...current, ...loaded })) },
      cause => { if (identity === authIdentityEpoch.current) setError(`项目成员未能载入：${messageOf(cause)}`) })
  }, [ready, memberProjects, openedProject])
  const fileProfile = route.profile ?? defaultBot?.id
  const fileWorkspace = useFileWorkspace(api, { identity: authIdentityEpoch.current, enabled: ready && route.view === 'files', scope: 'files', profile: fileProfile, path: route.path, file: route.file, root: route.immersive ? route.cwd ?? route.path : undefined, skipFile: Boolean(route.immersive) })
  const immersiveOwner = route.immersive
    ? (route.view === 'projects' ? selectedProject?.ownerProfile : route.view === 'files' ? fileProfile : undefined)
    : undefined
  const authEpoch = authIdentityEpoch.current
  const immersiveFileTabsIo = useMemo(() => ready && immersiveOwner ? {
    identity: authEpoch,
    readFile: (path: string) => api.readFileContent(path, immersiveOwner),
    statFile: (path: string) => statTextFile(path, immersiveOwner),
    writeFile: (path: string, text: string) => api.writeFile(path, text, immersiveOwner),
  } : undefined, [api, immersiveOwner, ready, authEpoch])
  const directoryChatRoot = route.cwd ?? route.path ?? fileWorkspace.root
  // A directory's first conversation owns its own draft. Browsing another folder
  // or opening an ordinary new chat must not reuse that directory's references.
  const draftScope = selectedProject ? JSON.stringify([selectedProject.ownerProfile, selectedProject.id])
    : route.view === 'files' && route.immersive ? JSON.stringify(['directory', fileProfile, directoryChatRoot || null]) : undefined
  useEffect(() => {
    // Legacy deep links may omit cwd. Pin the initial directory before subsequent
    // file browsing so the draft identity and eventual native create stay aligned.
    if (route.view === 'files' && route.immersive && !route.cwd && directoryChatRoot) {
      navigate({ ...route, cwd: directoryChatRoot }, true)
    }
  }, [route, directoryChatRoot, navigate])
  const sideKey = `${chatProfile}:${chatSessionId ?? 'new'}`
  const [conversationSide, setConversationSide] = useState<ConversationSideState & { key: string }>({ open: true, view: 'overview', key: '' })
  // Every conversation starts on its artifacts; the open/closed choice carries over.
  const sideState: ConversationSideState = conversationSide.key === sideKey ? conversationSide : { open: conversationSide.open, width: conversationSide.width, view: 'overview' }
  // The directory is read once the file view is asked for, then kept so editor drafts survive.
  const [filesRequestedKey, setFilesRequestedKey] = useState('')
  const filesRequested = filesRequestedKey === sideKey || Boolean(route.path || route.file)
  const sessionFilesEnabled = ready && filesRequested && route.view === 'sessions' && route.mode !== 'group' && Boolean(chatProfile && sessionContext.cwd)
  // Browsing is a project feature: a conversation outside any project has no tree, only its artifacts.
  const sessionProjectRoot = sessionContext.project?.primaryPath || sessionContext.project?.folderPaths?.[0]
  const sessionFilesUnavailable = sessionProjectRoot ? undefined
    : sessionContext.project !== undefined || !sessionContext.cwd && (!chatSessionId || sessionContext.phase === 'ready') ? '没有文件。'
    : sessionContext.projectError ? '项目信息暂不可用，请稍后重试。' : '正在读取项目信息…'
  const sessionWorkspace = useFileWorkspace(api, { identity: authIdentityEpoch.current, enabled: sessionFilesEnabled, scope: `session:${chatProfile}:${chatSessionId ?? 'new'}`, profile: chatProfile,
    root: sessionProjectRoot, path: route.view === 'sessions' ? route.path : undefined, file: route.view === 'sessions' ? route.file : undefined, requireRoot: true })
  const workspaceSessions = route.view === 'projects' ? directoryProjectSessions.filter(item => item.bot.id === chatProfile).map(item => item.session)
    : chatSessions.filter(session => {
      const root = directoryChatRoot.replace(/\/+$/, '') || '/'
      return session.cwd === root || Boolean(session.cwd?.startsWith(root === '/' ? '/' : `${root}/`))
    })
  const workspaceSessionOptions = chatSession && !workspaceSessions.some(session => session.id === chatSession.id) ? [chatSession, ...workspaceSessions] : workspaceSessions
  const selectWorkspaceSession = (bot: Bot, session: SessionSummary) => {
    const destination = { ...route, chatProfile: bot.id, chatSession: session.id }
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const accepted = navigate(destination)
    if (accepted) requestNavigationFocus(destination, 'project-history', origin)
    return accepted
  }
  // 新建项目对话只能由负责人或成员发起；正在看的若是非成员 BOT 的对话，新对话回到负责人。
  const [namedDraft, setNamedDraft] = useState<{ href: string; identity: number; title: string }>()
  const skinProfile = chatProfile ?? primaryBot?.id ?? defaultBot?.id ?? ''
  useEffect(() => { applySavedSkin(skinProfile) }, [skinProfile])
  const draftHref = routeHref(route)
  useEffect(() => {
    if (namedDraft && (namedDraft.href !== draftHref || namedDraft.identity !== authIdentityEpoch.current)) setNamedDraft(undefined)
  }, [draftHref, namedDraft])
  const startSessionDraft = (destination: AppRoute, title?: string) => {
    if (!navigate(destination)) return false
    setNamedDraft(title ? { href: routeHref(destination), identity: authIdentityEpoch.current, title } : undefined)
    return true
  }
  const newWorkspaceSession = (title?: string) =>
    startSessionDraft({ ...route, chatProfile: route.view === 'projects' && !projectTeamBots.some(bot => bot.id === chatProfile) ? selectedProject?.ownerProfile : chatProfile ?? selectedProject?.ownerProfile, chatSession: undefined }, title)
  const changeProjectDraftBot = (bot: Bot) => {
    if (route.view !== 'projects' || !selectedProject || !draftScope || !chatProfile || chatSessionId
      || createLock.current || status !== 'connected' || !bots.some(candidate => candidate.id === bot.id)) return false
    if (bot.id === chatProfile) return true
    const identity = authIdentityEpoch.current
    const change = prepareNewDraftRecipientChange(chatProfile, bot.id, draftScope)
    if (change.restoresExisting && !window.confirm(`${bot.name} 在这个项目中已有未发送的草稿。切换后将恢复它，当前草稿会保留在 ${chatBot?.name ?? chatProfile}。确定切换吗？`)) return false
    if (identity !== authIdentityEpoch.current || !change.isCurrent()) return false
    const destination: AppRoute = { ...route, chatProfile: bot.id, chatSession: undefined, workspacePanel: 'chat' }
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!navigate(destination)) return false
    const accepted = change.commit()
    if (accepted) requestNavigationFocus(destination, 'draft-bot', origin)
    return accepted
  }
  const changeSessionDraftBot = (bot: Bot) => {
    if (route.view !== 'sessions' || !route.newSession || !chatProfile || chatSessionId
      || createLock.current || status !== 'connected' || !bots.some(candidate => candidate.id === bot.id)) return false
    if (bot.id === chatProfile) return true
    const identity = authIdentityEpoch.current
    const change = prepareNewDraftRecipientChange(chatProfile, bot.id, draftScope)
    if (change.restoresExisting && !window.confirm(`${bot.name} 已有未发送的草稿。切换后将恢复它，当前草稿会保留在 ${chatBot?.name ?? chatProfile}。确定切换吗？`)) return false
    if (identity !== authIdentityEpoch.current || !change.isCurrent()) return false
    const destination: AppRoute = { ...route, profile: bot.id, newSession: true, sessionId: undefined }
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!navigate(destination)) return false
    const accepted = change.commit()
    if (accepted) requestNavigationFocus(destination, 'draft-bot', origin)
    return accepted
  }
  const projectHistory = {
    sessions: directoryProjectSessions,
    onSelect: selectWorkspaceSession,
    onSessionAction: (bot: Bot, session: SessionSummary, action: SidebarSessionAction) => sidebarSessionAction({ kind: 'session', bot, session }, action),
    scopeKey: JSON.stringify([authIdentityEpoch.current, selectedProject?.ownerProfile, selectedProject?.id]),
    loading: directoryConversations.loading,
    error: directoryConversations.unavailable,
    onRetry: directoryConversations.retry,
    hasMore: directoryConversations.hasMore,
    onLoadMore: directoryConversations.loadMore,
    onRefresh: directoryConversations.refresh,
    issues: directoryConversations.issues,
    disabled: status !== 'connected',
  }
  const projectedChatProject = chatSessionId ? recents.groups.find(group => group.project && group.items.some(item =>
    item.kind === 'session' && item.bot.id === chatProfile && item.session.id === chatSessionId))?.project : undefined
  const chatProject = selectedProject ?? projectedChatProject ?? sessionContext.project
  const workspaceOwner: ChatWorkspaceOwner | undefined = route.view === 'files' && route.immersive
    ? { kind: 'files', profile: fileProfile ?? null, label: bots.find(bot => bot.id === fileProfile)?.name }
    : chatProject ? { kind: 'project', profile: chatProject.ownerProfile ?? null, label: bots.find(bot => bot.id === chatProject.ownerProfile)?.name } : undefined
  const effectiveChatCwd = sessionContext.cwd ?? (route.view === 'files' ? directoryChatRoot : undefined)
  const contextPresentation = deriveSessionContextPresentation({
    existingSession: Boolean(chatSessionId), effectiveCwd: effectiveChatCwd,
    session: sessionContext.session, phase: sessionContext.phase, error: sessionContext.error,
    project: sessionContext.project, projectPhase: sessionContext.projectPhase, projectError: sessionContext.projectError,
    runtime: thread ? { cwd: thread.cwd, ready: thread.ready, loading: thread.loading } : undefined,
    listedSession: listedChatSession,
    draft: chatSessionId ? undefined : effectiveChatCwd ? { kind: 'fixed', cwd: effectiveChatCwd }
      : route.view === 'projects' ? { kind: 'workspace-unavailable', workspace: 'project' }
        : route.view === 'files' && route.immersive ? { kind: fileWorkspace.loading ? 'workspace-pending' : 'workspace-unavailable', workspace: 'directory' }
          : { kind: 'default' },
    displayedProject: selectedProject ? { value: selectedProject, source: 'workspace' }
      : projectedChatProject ? { value: projectedChatProject, source: 'index' } : undefined,
  })
  const [referenceFocus, setReferenceFocus] = useState({ key: '', request: 0 })
  const referenceChatKey = JSON.stringify([authIdentityEpoch.current, chatProfile, chatSessionId, draftScope])
  const fileActionsFor = (file: import('../domain/types').FileContent | null, owner: string | undefined, unavailable = false, dirty = fileDirty, displayRoots?: readonly import('../components/FileEditor').FileRoot[]) =>
    file && owner && chatProfile && chatBot ? (showChat: () => void) => <>
      <FileReferenceButton
        key={JSON.stringify([authIdentityEpoch.current, owner, file.path, referenceChatKey])}
        identityEpoch={authIdentityEpoch.current} api={composerApi}
        disabled={status !== 'connected' || unavailable}
        input={{ file: { ownerProfile: owner, path: file.path, binary: file.binary, truncated: file.truncated, dirty },
          chat: { profile: chatProfile, sessionId: chatSessionId, runtimeSessionId: thread?.runtimeSessionId,
            cwd: sessionContext.cwd ?? (route.view === 'files' ? directoryChatRoot : undefined),
            cwdIsFixed: !chatSessionId && Boolean(route.view === 'projects' ? projectRoot : route.view === 'files' && route.immersive && directoryChatRoot), draftScope } }}
        onInserted={() => { showChat(); setReferenceFocus(current => ({ key: referenceChatKey, request: current.request + 1 })) }} />
      <FileActionsMenu path={file.path} profile={owner} displayRoots={displayRoots} />
    </> : undefined
  const applySessionChange = async (result: SessionManagementResult, target: SessionSummary) => {
    const identity = authIdentityEpoch.current, origin = routeRef.current
    invalidateDirectorySessionCache(api, { identity, profile: result.profile })
    refreshProjectHistory(value => value + 1)
    // The row menu may target a conversation other than the one on screen.
    const current = shouldShowChat && result.profile === chatProfile && Boolean(chatSessionId)
      && (result.sessionId === chatSessionId || Boolean(result.deletedIds?.includes(chatSessionId!)))
    if (result.pinned !== undefined || result.unread !== undefined) {
      const flags = { ...(result.pinned === undefined ? {} : { pinned: result.pinned }), ...(result.unread === undefined ? {} : { unread: result.unread }) }
      sessionIndex.updateFlags(result.profile, result.sessionId, flags)
      archivedIndex.updateFlags(result.profile, result.sessionId, flags)
      globalSessions.updateFlags(result.profile, result.sessionId, flags)
      filteredSessions.updateFlags(result.profile, result.sessionId, flags)
      archivedAggregated.updateFlags(result.profile, result.sessionId, flags)
      void refreshSessions(result.profile)
      return
    }
    if (result.title !== undefined) {
      if (current) sessionContext.updateTitle(result.title)
      sessionIndex.updateTitle(result.profile, result.sessionId, result.title, target.archived ? undefined : target)
      archivedIndex.updateTitle(result.profile, result.sessionId, result.title, target.archived ? target : undefined)
      globalSessions.updateTitle(result.profile, result.sessionId, result.title, target.archived ? undefined : target)
      filteredSessions.updateTitle(result.profile, result.sessionId, result.title, target.archived ? undefined : target)
      archivedAggregated.updateTitle(result.profile, result.sessionId, result.title, target.archived ? target : undefined)
      nativeProjectSessions.updateTitle(result.profile, result.sessionId, result.title)
      directoryConversations.updateTitle(result.profile, result.sessionId, result.title)
      return
    }
    if (result.deletedIds) {
      forgetProjectSessions(result.profile, result.deletedIds)
      for (const [key, location] of projectLocations.current) {
        if ((location.chatProfile || location.profile) === result.profile && location.chatSession && result.deletedIds.includes(location.chatSession)) {
          projectLocations.current.set(key, { ...location, chatSession: undefined })
        }
      }
      conversations.forget(result.profile, result.deletedIds)
      clearConversationDraftsForSessions(result.profile, result.deletedIds)
      directoryConversations.removeSessions(result.profile, result.deletedIds)
      globalSessions.removeSessions(result.profile, result.deletedIds)
      filteredSessions.removeSessions(result.profile, result.deletedIds)
      archivedAggregated.removeSessions(result.profile, result.deletedIds)
    }
    if (current && result.archived !== undefined) sessionContext.updateMetadata({ archived: result.archived })
    // Drop all loaded pages: native deletion can also remove descendants, and
    // merging only the first refreshed page would leave obsolete rows behind.
    if (useLegacySessionsRef.current) {
      await Promise.all([sessionIndex.invalidate(result.profile), archivedIndex.invalidate(result.profile)])
    } else {
      await Promise.all([
        globalSessions.refresh(result.profile, { bypassEtag: true }),
        ...(singleProfileFilterRef.current ? [filteredSessions.refresh(result.profile, { bypassEtag: true })] : []),
        ...(browsingArchivedRef.current ? [archivedAggregated.refresh(result.profile, { bypassEtag: true })] : []),
      ])
    }
    if (identity !== authIdentityEpoch.current || routeHref(routeRef.current) !== routeHref(origin)) return
    if (origin.view === 'projects') { nativeProjectSessions.retry(); directoryConversations.refresh() }
    if (!current) return
    if (result.action === 'delete') {
      navigate(origin.view === 'sessions'
        ? { view: 'sessions', mode: 'single', ...(origin.layout === 'detail' ? { layout: 'detail' as const } : {}), filter: origin.filter, query: origin.query, archived: origin.archived }
        : { ...origin, chatSession: undefined }, true)
    } else if (origin.view === 'sessions') {
      navigate({ ...origin, archived: result.archived || undefined }, true)
    }
  }
  type RecentSession = Extract<RecentConversation, { kind: 'session' }>
  const runSessionFlag = async (item: RecentSession, action: 'pin' | 'unpin' | 'unread' | 'read' | 'archive', quiet = false) => {
    const profile = item.bot.id, sessionId = item.session.id, key = conversationKey(profile, sessionId)
    if (sidebarLocks.current.has(key)) return
    const identity = authIdentityEpoch.current
    sidebarLocks.current.add(key)
    if (!quiet) setSidebarError('')
    try {
      const state = await readSessionManagementState(profile, sessionId)
      const result = await createSessionManagementAttempt(nativeRequest, state, action).run()
      if (identity !== authIdentityEpoch.current) return
      await applySessionChange(result, item.session)
    } catch (cause) {
      if (identity !== authIdentityEpoch.current) return
      // Never resubmit: reread native state so the list shows what actually happened.
      refreshProjectHistory(value => value + 1)
      if (useLegacySessionsRef.current) void sessionIndex.invalidate(profile)
      else {
        void globalSessions.refresh(profile, { bypassEtag: true })
        if (singleProfileFilterRef.current === profile) void filteredSessions.refresh(profile, { bypassEtag: true })
      }
      if (!quiet) setSidebarError(`“${item.session.title || '未命名会话'}”：${messageOf(cause)}`)
    } finally { sidebarLocks.current.delete(key) }
  }
  const sidebarSessionAction = (item: RecentSession, action: SidebarSessionAction) => {
    if (action !== 'rename' && action !== 'delete') { void runSessionFlag(item, action); return }
    setSidebarError('')
    setSidebarDialog(current => ({ item, action, nonce: (current?.nonce ?? 0) + 1 }))
  }
  const openInNewTab = (item: RecentConversation) => {
    window.open(`${window.location.pathname}${window.location.search}${routeHref(recentRoute(item))}`, '_blank', 'noopener')
  }
  const openRecentFromSidebar = (item: RecentConversation) => {
    const accepted = openRecent(item)
    // Opening a conversation marks it read, as in Desktop.
    if (accepted !== false && item.kind === 'session' && item.session.unread && status === 'connected') void runSessionFlag(item, 'read', true)
    return accepted
  }
  const openProjectAction = (project: ProjectItem, action: ProjectDialogAction) => {
    if (!project.ownerProfile) return
    setProjectDialog({ project, action })
  }
  const sidebarProjectAction = (project: ProjectItem, action: SidebarProjectAction) => {
    const owner = project.ownerProfile
    if (!owner) return false
    if (action === 'rename' || action === 'delete') { setProjectDialog({ project, action }); return }
    if (action === 'immersive') return openProjectImmersive(project)
    if (action === 'new') {
      return navigateFromSidebar({
        view: 'sessions',
        mode: 'single',
        layout: 'detail',
        profile: owner,
        newSession: true,
        ...(project.primaryPath ? { cwd: project.primaryPath } : {}),
      })
    }
    const base: AppRoute = { view: 'projects', profile: owner, projectId: project.id }
    return navigateFromSidebar({ ...base, workspacePanel: action === 'files' ? 'tree' : 'details' })
  }
  const submitProjectAction = async (project: ProjectItem, action: ProjectDialogAction, name: string) => {
    const owner = project.ownerProfile!, key = projectKey(project), identity = authIdentityEpoch.current
    const open = routeRef.current.view === 'projects' && projectVisibleTo(project, routeRef.current.profile) && routeRef.current.projectId === project.id
    if (status !== 'connected') throw new Error('请先重新连接 Hermes。')
    if (action === 'delete' && open && fileDirtyRef.current) throw new Error('请先保存或放弃这个项目里的文件修改，再删除项目。')
    if (project.nativeAgents) ++nativeProjectRevision.current
    try {
      if (action === 'rename') await api.renameProject(owner, project.id, name)
      else await api.deleteProject(owner, project.id)
    } catch (cause) {
      // The receipt may be lost after the write: read the native record before reporting.
      const found = (await api.listProjects(owner).catch(() => undefined))
      const current = found?.find(item => item.id === project.id)
      if (!found || (action === 'rename' ? current?.name !== name : Boolean(current))) throw cause
    }
    if (identity !== authIdentityEpoch.current) return
    if (project.nativeAgents) ++nativeProjectRevision.current
    if (action === 'rename') setProjects(current => current.map(item => projectKey(item) === key ? { ...item, name } : item))
    else {
      setProjects(current => current.filter(item => projectKey(item) !== key))
      projectLocations.current.delete(key)
      setExpandedPinKeys(previous => {
        if (!previous.has(key)) return previous
        const next = new Set(previous)
        next.delete(key)
        try { window.localStorage.setItem(EXPANDED_QUICK_ACCESS_STORAGE_KEY, JSON.stringify([...next])) } catch { /* ignore storage errors */ }
        return next
      })
      writeProjectLastFile(key, undefined)
      removeStoredFileTabs(`project:${key}`)
      const pinned = Boolean(projectPins.pins?.has(key))
      const inOrder = projectPins.order.includes(key)
      if (pinned && inOrder) {
        void (async () => {
          await (project.nativeAgents ? api.setProjectPinned(owner, project.id, false, project.nativeAgents) : api.setProjectPinned(owner, project.id, false)).catch(() => undefined)
          await api.setPinnedProjectOrder(projectPins.order.filter(item => item !== key)).catch(() => undefined)
          projectPins.retry()
        })()
      } else if (pinned) {
        void projectPins.setPinned(project, false)
      } else if (inOrder) {
        void projectPins.reorder(projectPins.order.filter(item => item !== key))
      }
      if (!project.nativeAgents) void api.replaceProjectMembers(key, []).catch(cause => setError(messageOf(cause)))
      setProjectMembers(current => { const next = { ...current }; delete next[key]; return next })
      if (open) navigate({ view: 'projects' }, true)
    }
    refreshProjectHistory(current => current + 1)
  }
  const submitNewProject = async (input: NewProjectInput) => {
    if (status !== 'connected') throw new Error('请先重新连接 Hermes。')
    const identity = authIdentityEpoch.current
    await api.assertDirectory(input.owner, input.path)
    if (hasNativeProjects) ++nativeProjectRevision.current
    // Baseline for telling a lost receipt apart from a refused write.
    const known = new Set((await api.listProjects(input.owner)).map(project => project.id))
    let created: ProjectItem | undefined
    try { created = await api.createProject(input) }
    catch (cause) {
      const found = await api.listProjects(input.owner).catch(() => undefined)
      if (!found) throw new Error(`${messageOf(cause)}。无法确认项目是否已经创建，请重新载入页面核对后再决定是否重试。`)
      created = found.find(project => !known.has(project.id) && project.name === input.name)
      if (!created) {
        if (/already belongs to project/i.test(messageOf(cause))) throw new Error(`这个目录已经是另一个项目的主目录，请换一个目录或直接打开该项目。（${messageOf(cause)}）`)
        throw cause
      }
    }
    if (identity !== authIdentityEpoch.current) return
    if (created.nativeAgents) ++nativeProjectRevision.current
    const added = created, key = projectKey(added)
    setProjects(current => coalesceNativeProjects([...current.filter(item => projectKey(item) !== key), added], current))
    refreshProjectHistory(value => value + 1)
    // Like Desktop, enter the new project, unless the user has already moved elsewhere.
    if (routeRef.current.view === 'projects' && !routeRef.current.projectId) navigate({ view: 'projects', profile: added.ownerProfile, projectId: added.id })
  }
  // Only requests of the conversation on screen: identity is runtime session + owning profile.
  const chatPrompts = thread?.runtimeSessionId ? pendingRequests.prompts.filter(prompt =>
    prompt.sessionId === thread.runtimeSessionId && (!prompt.profile || prompt.profile === chatProfile)) : []
  const draftProject = route.view === 'sessions' && route.newSession && route.cwd
    ? projects.find(project => project.primaryPath === route.cwd && project.ownerProfile === route.profile) ?? projects.find(project => project.primaryPath === route.cwd)
    : undefined
  const draftProjectTeamBots = draftProject ? teamBotsForProject(draftProject) : []
  const branchFromReply = async (profile: string, parentId: string, throughMessageId: number) => {
    const origin = routeRef.current
    const signal = authSignal()
    const childId = await api.branchSession(profile, parentId, throughMessageId, signal)
    signal.throwIfAborted()
    invalidateDirectorySessionCache(api, { identity: authIdentityEpoch.current, profile })
    refreshProjectHistory(value => value + 1)
    if (useLegacySessionsRef.current) void sessionIndex.invalidate(profile)
    else {
      void globalSessions.refresh(profile, { bypassEtag: true })
      if (singleProfileFilterRef.current === profile) void filteredSessions.refresh(profile, { bypassEtag: true })
    }
    if (origin.view === 'projects' && routeRef.current === origin) {
      nativeProjectSessions.retry()
      directoryConversations.refresh()
    }
    const destination: AppRoute = origin.view === 'projects' || origin.view === 'files'
      ? { ...origin, chatProfile: profile, chatSession: childId, collapsedPanels: origin.collapsedPanels?.filter(panel => panel !== 'chat') }
      : { view: 'sessions', mode: 'single', layout: origin.layout, profile, sessionId: childId, filter: profile }
    return () => !signal.aborted && routeRef.current === origin && navigate(destination)
  }
  const chatIntegration = {
    onSlashStop: async () => {
      if (!chatProfile || !chatSessionId || !thread?.runtimeSessionId) throw new Error('请先恢复会话。')
      const stopEpoch = bootEpoch.current
      const report = await conversations.stop(chatProfile, chatSessionId, 'slash')
      if (routeHref(routeRef.current) === draftHref && stopEpoch === bootEpoch.current) void backgroundWork.refreshProcesses(chatProfile, chatSessionId, thread.runtimeSessionId)
      return report
    },
    draftTitle: namedDraft?.href === draftHref && namedDraft.identity === authIdentityEpoch.current ? namedDraft.title : undefined,
    profileOptions: { bots: visibleBots, open: (target: Bot) => navigateFromSidebar({ view: 'sessions', mode: 'single', filter: target.id, profile: target.id, newSession: true }) },
    onCommandEffect: async (outcome: CommandOutcome, command: string) => {
      if (!chatProfile || !chatSessionId) return
      if (command === '/goal' && thread?.runtimeSessionId) void backgroundWork.refreshGoal(chatProfile, thread.runtimeSessionId)
      if (outcome.refreshHistory) await conversations.ensure(chatProfile, chatSessionId, true)
    },
    onBranch: status === 'connected' ? branchFromReply : undefined,
    pendingRequests: chatPrompts.length ? <PendingRequestsPanel prompts={chatPrompts} onRespond={pendingRequests.respond} /> : undefined,
    backgroundWork: backgroundWork.getForSession(chatProfile, chatSessionId, thread?.runtimeSessionId),
    workspaceOwner,
    contextPresentation,
    draftBotSelection: route.view === 'projects' && selectedProject && !chatSessionId
      ? { bots: projectTeamBots, moreBots: bots.length > projectTeamBots.length ? bots : undefined, onSelect: changeProjectDraftBot, disabled: status !== 'connected' || Boolean(creating) }
      : route.view === 'sessions' && route.newSession && !chatSessionId && bots.length > 0
        ? { bots: draftProjectTeamBots.length ? draftProjectTeamBots : bots, moreBots: draftProjectTeamBots.length && bots.length > draftProjectTeamBots.length ? bots : undefined, onSelect: changeSessionDraftBot, disabled: status !== 'connected' || Boolean(creating) }
        : undefined,
    focusRequest: referenceFocus.key === referenceChatKey ? referenceFocus.request : undefined,
    navigationFocus: navigationFocus?.identity === authIdentityEpoch.current && navigationFocus.destination === routeHref(route) ? navigationFocus.request : undefined,
    onNavigationFocusHandled: handleNavigationFocus,
    composerApi, draftScope, request: nativeRequest, runtimeSessionId: thread?.runtimeSessionId,
    busyInput: chatProfile && chatSessionId && thread?.ready ? {
      onSend: sendBusyMessage, queue: thread.queue ?? [], awaitingInput: Boolean(thread.pendingPrompts?.length),
      actions: {
        onRemove: (item: QueuedPrompt) => conversations.cancelQueued(chatProfile, chatSessionId, item.admissionId),
        onSteer: (item: QueuedPrompt) => conversations.steerQueued(chatProfile, chatSessionId, item.admissionId),
        onReplace: (item: QueuedPrompt, text: string, requestId: string) => conversations.replaceQueued(chatProfile, chatSessionId, item.admissionId, text, requestId)
      }
    } : undefined,
    sessionActions: chatProfile && chatSessionId && chatSession ? <SessionActions
      profile={chatProfile} sessionId={chatSessionId} title={chatSession.title} archived={chatSession.archived ?? browsingArchived}
      request={nativeRequest} identityKey={authIdentityEpoch.current} disabled={status !== 'connected'} renameRequest={titleEditRequest} actionRequest={sessionActionRequest}
      deleteDisabledReason={route.view === 'sessions' && fileDirty ? '请先保存或放弃文件修改，再删除此会话。' : undefined}
      onDirtyChange={reportSessionActionDirty} onChanged={result => applySessionChange(result, chatSession)} /> : undefined,
    onEditTitle: () => setTitleEditRequest(value => value + 1),
    sessionMenu: chatSession ? {
      archived: chatSession.archived ?? browsingArchived, disabled: status !== 'connected',
      run: (action: 'rename' | 'archive' | 'restore' | 'delete') => setSessionActionRequest(value => ({ nonce: (value?.nonce ?? 0) + 1, action }))
    } : undefined,
    onTitleChanged: (title: string) => {
      if (!chatProfile || !chatSessionId || !chatSession) return
      invalidateDirectorySessionCache(api, { identity: authIdentityEpoch.current, profile: chatProfile })
      refreshProjectHistory(value => value + 1)
      sessionContext.updateTitle(title)
      sessionIndex.updateTitle(chatProfile, chatSessionId, title, chatSession.archived ? undefined : chatSession)
      archivedIndex.updateTitle(chatProfile, chatSessionId, title, chatSession.archived ? chatSession : undefined)
      globalSessions.updateTitle(chatProfile, chatSessionId, title, chatSession.archived ? undefined : chatSession)
      filteredSessions.updateTitle(chatProfile, chatSessionId, title, chatSession.archived ? undefined : chatSession)
      archivedAggregated.updateTitle(chatProfile, chatSessionId, title, chatSession.archived ? chatSession : undefined)
      if (route.view === 'projects') {
        nativeProjectSessions.updateTitle(chatProfile, chatSessionId, title)
        directoryConversations.updateTitle(chatProfile, chatSessionId, title)
      }
      void refreshSessions(chatProfile)
    },
    cwd: effectiveChatCwd,
    projectName: chatProject?.name ?? (sessionContext.project === null ? null : undefined),
    projectLoading: sessionContext.projectLoading,
    contextError: sessionContext.error ?? sessionContext.projectError,
    onRetryContext: sessionContext.retry,
    onOpenBot: chatBot ? () => openBot(chatBot) : undefined,
    onOpenProject: chatProject ? () => {
      setProjects(current => current.some(item => projectKey(item) === projectKey(chatProject) || item.nativeAgents && chatProject.nativeAgents && item.id === chatProject.id) ? current : coalesceNativeProjects([...current, chatProject], current))
      const origin = routeRef.current
      const location = selectedProject ? route : projectLocation(chatProject)
      const enteringImmersive = Boolean(chatSessionId && chatProfile && route.view !== 'projects')
      // 项目详情只做展示：从别处带着对话进入项目时，进入项目工作区继续这条对话；已在项目里时回到项目详情。
      const navigated = navigateFromSidebar({ ...location, immersive: enteringImmersive ? true : undefined, workspacePanel: location.file ? 'editor' : 'tree',
        ...(chatSessionId && chatProfile ? { chatProfile, chatSession: chatSessionId,
          collapsedPanels: location.collapsedPanels?.filter(panel => panel !== 'chat') } : {}) })
      if (enteringImmersive && navigated !== false && !origin.immersive) immersiveReturnRoute.current = origin
    } : undefined,
    hasOlder: thread?.hasOlder, loadingOlder: thread?.loadingOlder, olderError: thread?.olderError,
    onLoadOlder: () => { if (chatProfile && chatSessionId) return conversations.loadOlder(chatProfile, chatSessionId) },
    onSystemNotice: (text: string) => { if (chatProfile && chatSessionId) conversations.appendNotice(chatProfile, chatSessionId, text) }
  }
  const [boardSnapshot, setBoardSnapshot] = useState<BoardSnapshot | null>(null)
  const [boardLoading, setBoardLoading] = useState(false)
  const [boardError, setBoardError] = useState('')
  const [boardReload, setBoardReload] = useState(0)
  // 看板页读选中的看板；项目详情读它绑定的原生看板，供“看板”页签展示。
  const snapshotBoardId = route.view === 'boards' ? route.boardId : route.view === 'projects' && !route.immersive ? linkedBoard?.id : undefined
  useEffect(() => {
    setBoardSnapshot(null); setBoardError(''); setBoardLoading(false)
    if (!ready || !snapshotBoardId) return
    let canceled = false
    const board = boards.find(item => item.id === snapshotBoardId)
    if (!board) { setBoardError('这个看板不存在或已删除。'); return }
    setBoardLoading(true)
    void api.getBoard(board.slug ?? board.id).then(next => { if (!canceled) setBoardSnapshot(next) }).catch(cause => { if (!canceled) setBoardError(messageOf(cause)) }).finally(() => { if (!canceled) setBoardLoading(false) })
    return () => { canceled = true }
  }, [ready, snapshotBoardId, boards, boardReload])
  const refreshBoards = async () => {
    try { setBoards(await api.listBoards()); setBoardReload(value => value + 1) }
    catch (cause) { setBoardError(messageOf(cause)) }
  }

  const empty = (text: string) => <div className="hl-route-empty"><p>{text}</p></div>
  const missingSectionItem = (text: string, label: string, onReturn: () => void) => <div className="hl-route-empty"><p>{text}</p><button type="button" className="ghost-action" onClick={onReturn}>{label}</button></div>
  const runtimeStates = Object.fromEntries([
    ...Object.entries(conversations.threads).map(([key, value]) => [key,
      pendingRequests.prompts.some(prompt => prompt.sessionId === value.runtimeSessionId && (!prompt.profile || prompt.profile === value.profile)) ? 'waiting' as const
        : value.queued ? 'queued' as const : value.running ? 'running' as const : value.error ? 'error' as const : backgroundWork.hasRunning(key) ? 'background' as const : 'idle' as const]),
    ...backgroundWork.runningKeys.filter(key => !Object.hasOwn(conversations.threads, key)).map(key => [key, 'background' as const]),
    ...Object.entries(groupSendStates).map(([key, value]) => [`group:${key}`, value.sending ? 'sending' as const : value.error ? 'error' as const : 'idle' as const]),
  ])
  const renderChat = () => {
    if (!route.sessionId && !route.newSession) return empty('从左侧选择一个会话，或新建会话开始聊天。')
    if (!chatBot) return empty('这个 BOT 不存在或已不可用。')
    return <WikiScope.Provider value={wikiScope(chatProfile, sessionProjectRoot ?? sessionContext.cwd)}><ConversationWorkspace key={`${chatProfile}:${chatSessionId ?? 'new'}`} cwd={sessionContext.cwd} contextKey={`${chatProfile}:${chatSessionId ?? 'new'}`} previewProfile={chatProfile} filesRoot={sessionProjectRoot} filesUnavailable={sessionFilesUnavailable} routePath={route.path ?? null} path={sessionWorkspace.path} files={sessionWorkspace.files} file={sessionWorkspace.fileContent} filePath={route.file}
      artifacts={collectSessionArtifacts(thread?.messages ?? [], { id: chatSessionId ?? 'new', profile: chatProfile, title: chatSession?.title }, sessionContext.cwd)} artifactsPartial={Boolean(thread?.hasOlder)}
      side={sideState} onSideChange={next => { setConversationSide({ ...next, key: sideKey }); if (next.view !== 'overview') setFilesRequestedKey(sideKey) }}
      loading={sessionWorkspace.loading} error={sessionWorkspace.error} fileLoading={sessionWorkspace.fileLoading} fileError={sessionWorkspace.fileError}
      fileActions={fileActionsFor(sessionWorkspace.fileContent, chatProfile, sessionWorkspace.fileLoading || Boolean(sessionWorkspace.fileError))}
      onRetry={sessionWorkspace.retryDirectory} onRetryFile={sessionWorkspace.retryFile} onNavigate={path => navigate({ ...route, path, file: undefined })}
      onOpenFile={file => file.path ? navigate({ ...route, file: file.path }) : false} onCloseFile={() => navigate({ ...route, file: undefined })} loadFolder={path => api.listFiles(chatProfile, path)} treeRefreshSignal={sessionWorkspace.treeRefreshSignal}>
      {({ onOpenFiles, sideOpen, onToggleSide, onOpenDelivery }) => <ChatView bot={chatBot} {...chatIntegration} onEnterImmersive={chatSessionId && chatProject?.ownerProfile ? chatIntegration.onOpenProject : undefined} onOpenFiles={onOpenFiles} onOpenDelivery={onOpenDelivery} sidePanel={{ open: sideOpen, onToggle: onToggleSide }} showSessionSwitcher={false} messages={thread?.messages ?? []} isStreaming={thread?.running ?? false} loading={Boolean(chatSessionId && !thread?.ready) && !chatLoadError || creating === routeHref(route) || preparingInput[chatKey]} error={chatLoadError} onRetry={() => chatSessionId && void conversations.ensure(chatBot.id, chatSessionId, true).catch(() => undefined)} session={chatSession} sessions={visibleChatSessions} onSessionChange={id => navigate({ ...route, profile: chatBot.id, sessionId: id, newSession: undefined, path: undefined, file: undefined })} onNewSession={title => startSessionDraft({ ...route, profile: chatBot.id, sessionId: undefined, newSession: true, archived: undefined, path: undefined, file: undefined }, title)} onSend={sendMessage} onStop={stopStreaming} />}
    </ConversationWorkspace></WikiScope.Provider>
  }
  const renderView = () => {
    if (route.notFound) return <section className="page-width route-not-found" aria-label="页面不存在" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: '12px', minHeight: '60vh' }}>
      <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 650 }}>页面不存在（404）</h1>
      <p style={{ margin: 0, color: 'var(--mute)', fontSize: '14px' }}>链接可能已失效或地址有误，你可以返回首页继续操作。</p>
      <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
        <button type="button" className="primary-action" onClick={() => navigate({ view: 'home' })}>返回首页</button>
        <button type="button" className="ghost-action" onClick={() => window.history.back()}>返回上一页</button>
      </div>
    </section>
    if (route.view === 'home') return chatMode === 'bot'
      ? <BotModeHomeView
          bot={primaryBot}
          bots={visibleBots}
          projects={projects}
          recentSessions={visibleAllSessions}
          onOpenSession={(bot, session) => openRecent({ kind: 'session', bot, session })}
          onOpenProject={openProject}
          sessionId={primaryBotSessionId}
          runtimeSessionId={primaryBotThread?.runtimeSessionId}
          messages={primaryBotThread?.messages ?? []}
          isStreaming={Boolean(primaryBotThread?.running)}
          loading={(primaryBotLoading || Boolean(primaryBotThread?.loading)) && !primaryBotThread?.ready}
          error={primaryBotError || primaryBotThread?.error}
          hasOlder={primaryBotThread?.hasOlder}
          loadingOlder={primaryBotThread?.loadingOlder}
          olderError={primaryBotThread?.olderError}
          onLoadOlder={loadOlderPrimaryBot}
          onRetry={() => { void ensurePrimaryBotReady().catch(() => undefined) }}
          onEnsureReady={() => { void ensurePrimaryBotReady().catch(() => undefined) }}
          onSend={sendPrimaryBotMessage}
          onStop={stopPrimaryBot}
          onSystemNotice={(text) => { if (primaryBotSessionId) conversations.appendNotice(PRIMARY_BOT_PROFILE, primaryBotSessionId, text) }}
          onOpenNewSession={title => startSessionDraft({ view: 'sessions', mode: 'single', profile: PRIMARY_BOT_PROFILE, newSession: true }, title)}
          onSlashStop={primaryBotSessionId ? () => conversations.stop(PRIMARY_BOT_PROFILE, primaryBotSessionId, 'slash') : undefined}
          profileOptions={chatIntegration.profileOptions}
          onBranch={chatIntegration.onBranch}
          pendingRequests={primaryBotPrompts.length ? <PendingRequestsPanel prompts={primaryBotPrompts} onRespond={pendingRequests.respond} /> : undefined}
          backgroundWork={primaryBotBackground}
          busyInput={primaryBotSessionId ? {
            onSend: sendPrimaryBotBusyMessage,
            queue: primaryBotThread?.queue ?? [],
            actions: primaryBotQueueActions,
            awaitingInput: primaryBotPrompts.length > 0,
          } : undefined}
          composerApi={composerApi}
          request={nativeRequest}
        />
      : <HomeView composerApi={composerApi} request={nativeRequest} bots={visibleBots} projects={projects} recentSessions={visibleAllSessions} defaultBot={defaultBot ?? null} defaultCwd={defaultCwd} resolveDefaultCwd={profile => api.getWorkspacePath(profile).then(result => result.cwd)} browseDirectory={(owner, path) => api.browseDirectory(owner, path)} onStart={startHomeChat} onOpenSession={(bot, session) => openRecent({ kind: 'session', bot, session })} onOpenProject={openProject} />
    if (route.view === 'bots') return route.botId ? detailBot ? <BotProfileView key={authIdentityEpoch.current} onAllBots={allBots} bot={detailBot} managementApi={botManagementApi} activeTab={route.botTab ?? 'soul'} onTabChange={tab => {
      if (BOT_PROFILE_TABS.includes(tab as BotProfileTab)) navigate({ ...route, botTab: tab as BotProfileTab })
    }} onDirtyChange={setFileDirty} onOpenWorkspace={path => navigate({ view: 'files', profile: detailBot.id, path })} extraTabs={[
      { id: 'settings', label: '基本设置', content: reportDirty => <BotSettingsPanel bots={providerSources} origin={hermesOrigin} profile={detailBot.id} request={nativeRequest} identityKey={authIdentityEpoch.current} onDirtyChange={reportDirty} onSaved={async profile => { await refreshBotDirectory(); botDirectory.refresh(profile) }} /> },
      { id: 'automation', label: '定时任务', content: reportDirty => <BotAutomationPanel onDirtyChange={reportDirty} profile={detailBot.id} profileName={detailBot.name} /> },
      { id: 'mcp', label: '连接管理', content: reportDirty => <McpPanel activeTab={route.connectionTab ?? 'connected'} onTabChange={tab => navigate({ ...route, connectionTab: tab }, true)} onDirtyChange={reportDirty} profile={detailBot.id} profileName={detailBot.name} request={nativeRequest} /> }
    ]} ownedProjects={projects.filter(project => project.ownerProfile === detailBot.id)} memberProjects={projects.filter(project => project.ownerProfile !== detailBot.id && membersForProject(project).some(member => member.profileId === detailBot.id))} onOpenProject={openProject} onChat={() => openBotChat(detailBot)} /> : missingSectionItem('这个 BOT 不存在或已删除。', '全部 BOT', allBots) : <BotsView onBotCreated={openCreatedBot} request={nativeRequest} identityKey={authIdentityEpoch.current} onDirtyChange={setFileDirty} onGroupsChanged={refreshBotDirectory} metrics={botDirectory.metrics} refreshingMetrics={botDirectory.refreshing} onRefreshMetrics={() => { botDirectory.refresh(); void refreshSessions() }} onRetryMetrics={profile => { botDirectory.refresh(profile); void refreshSessions(profile) }} query={route.query ?? ''} onQueryChange={query => navigate({ ...route, query }, true)} selectedTags={route.tags ?? []} onSelectedTagsChange={tags => navigate({ ...route, tags }, true)} bots={visibleBots} selectedBot={null} onOpenBot={openBot} onChatBot={openBotChat} />
    if (route.view === 'sessions') {
      const groupThread = activeGroup ? groupThreads[groupKey(activeGroup)] : undefined
      const pagination = useLegacySessions ? (() => {
        const indexProfiles = route.filter ? [route.filter] : bots.map(bot => bot.id)
        const indexStates = indexProfiles.map(profile => visibleIndex.statesByProfile[profile])
        return {
          loading: indexStates.some(state => !state || state.loading),
          refreshing: indexStates.some(state => state?.refreshing),
          loadingMore: indexStates.some(state => state?.loadingMore),
          total: indexStates.every(state => typeof state?.total === 'number') ? indexStates.reduce((sum, state) => sum + state.total!, 0) : undefined,
          hasMore: indexStates.some(state => state?.nextOffset !== undefined),
          notice: [...new Set(indexStates.map(state => state?.notice).filter(Boolean))].join('；'),
          error: [...new Set(indexStates.map(state => state?.error).filter(Boolean))].join('；'),
          onLoadMore: () => void visibleIndex.loadMore(route.filter || undefined),
          onRetry: () => void visibleIndex.refresh(route.filter || undefined)
        }
      })() : {
        loading: activeAggregated.loading,
        refreshing: activeAggregated.refreshing,
        loadingMore: activeAggregated.loadingMore,
        total: activeAggregated.total,
        hasMore: activeAggregated.hasMore,
        notice: activeAggregated.notice ?? '',
        error: activeAggregated.error ?? '',
        onLoadMore: () => void activeAggregated.loadMore(),
        onRetry: () => void activeAggregated.refresh(undefined, { bypassEtag: true })
      }
      const content = route.mode === 'group' ? route.newGroup ? <GroupCreatePanel bots={visibleBots} request={nativeRequest} initialOwner={route.filter || defaultBot?.id} contextKey={authIdentityEpoch.current} connected={status === 'connected'} onCancel={() => navigate({ view: 'sessions', mode: 'group', filter: route.filter, query: route.query })} onCreated={group => { setGroups(current => [...current.filter(item => groupKey(item) !== groupKey(group)), group]); openGroup(group) }} /> : !route.groupId ? empty('从左侧选择一个群聊。') : activeGroup ? <GroupChatView key={groupKey(activeGroup)} group={activeGroup.name.trim() ? activeGroup : { ...activeGroup, name: '未命名群聊' }} ownerLabel={activeGroup.ownerProfile ? bots.find(bot => bot.id === activeGroup.ownerProfile)?.name : undefined} messages={groupThread?.messages ?? []} loading={groupThread?.loading ?? true} error={groupThread?.error} sending={groupSendStates[groupKey(activeGroup)]?.sending} submissionError={groupSendStates[groupKey(activeGroup)]?.error} onRetry={() => setGroupReload(value => value + 1)} onSend={sendGroup} /> : empty('这个群聊不存在或已不可用。') : renderChat()
      if (route.layout === 'detail') return <ConversationDetail onBrowse={() => resumeSection('sessions')}>{content}</ConversationDetail>
      return <SessionsView archived={browsingArchived} onArchiveFilterChange={archived => navigate({ view: 'sessions', mode: 'single', filter: route.filter, query: route.query, archived: archived || undefined })} pagination={pagination} bots={visibleBots} sessions={visibleSingleSessions} groups={groups} mode={route.mode ?? 'single'} profileFilter={route.filter ?? ''} query={route.query ?? ''} selectedSession={route.profile && route.sessionId ? { profile: route.profile, id: route.sessionId } : undefined} selectedGroupId={route.groupId} selectedGroupProfile={route.profile} runtimeStates={runtimeStates} onModeChange={mode => navigate({ view: 'sessions', mode, filter: route.filter, query: route.query })} onProfileFilterChange={filter => navigate({ view: 'sessions', mode: route.mode, filter, query: route.query, archived: route.archived })} onQueryChange={query => navigate({ ...route, query }, true)} onOpenSession={openSession} onOpenGroup={openGroup} onNewSession={newSession} onNewGroup={() => navigate({ view: 'sessions', mode: 'group', filter: route.filter, query: route.query, newGroup: true })} creatingSession={route.newSession} creatingGroup={route.newGroup} groupLoading={groupListLoading} groupError={groupListError} onRetryGroups={() => void refreshGroups()}>{content}</SessionsView>
    }
    if (route.view === 'files') return <BaseScope.Provider value={baseScope({ owner: fileProfile, root: fileWorkspace.root, people: bots.map(bot => bot.name) })}><EditorAssetContext.Provider value={{ owner: fileProfile }}><FileCreateContext.Provider value={activeFileCreate}><WikiScope.Provider value={wikiScope(fileProfile, fileWorkspace.root)}><FilesView previewProfile={fileProfile} previewFullscreen={Boolean(route.previewFullscreen && route.file)} onPreviewFullscreenChange={next => navigate({ ...route, previewFullscreen: next ? true : undefined })} selectedFilePath={route.file ?? null} fileOwnerName={bots.find(bot => bot.id === fileProfile)?.name ?? fileProfile} loadFolder={path => api.listFiles(fileProfile, path)} treeRefreshSignal={fileWorkspace.treeRefreshSignal} onEnterImmersive={() => navigate({ ...route, profile: fileProfile, immersive: true, cwd: fileWorkspace.path, path: fileWorkspace.path, chatProfile: route.chatProfile ?? fileProfile, previewFullscreen: undefined })} files={fileWorkspace.files} path={fileWorkspace.path} roots={fileWorkspace.root ? [{ path: fileWorkspace.root }] : []} contextKey={fileProfile} fileContent={fileWorkspace.fileContent} loading={fileWorkspace.loading} error={fileWorkspace.error} onRetry={fileWorkspace.retryDirectory} fileLoading={fileWorkspace.fileLoading} fileError={fileWorkspace.fileError} onRetryFile={fileWorkspace.retryFile} liveFile={fileWorkspace.live} onDirtyChange={setFileDirty} onNavigatePath={path => navigate({ ...route, profile: fileProfile, path, file: undefined, previewFullscreen: undefined })} onOpenFolder={file => file.path && navigate({ ...route, profile: fileProfile, path: file.path, file: undefined, previewFullscreen: undefined })} onOpenFile={file => file.path ? navigate({ ...route, profile: fileProfile, file: file.path, previewFullscreen: undefined }) : false} onClose={() => navigate({ ...route, file: undefined, previewFullscreen: undefined })} /></WikiScope.Provider></FileCreateContext.Provider></EditorAssetContext.Provider></BaseScope.Provider>
    if (route.view === 'projects') {
      if (!route.projectId && !projects.length && Object.keys(projectErrors).length) {
        return <div className="hl-chat-error" role="alert">项目清单暂不可用。<button onClick={() => void loadGatewayData()}>重试</button></div>
      }
      if (route.projectId && !selectedProject) {
        const failure = projectErrors[route.profile ?? '']
        return failure ? <div className="hl-chat-error" role="alert">读取项目失败：{failure}<button onClick={() => void loadGatewayData()}>重试</button></div>
          : missingSectionItem('这个项目不存在或已删除。', '全部项目', allProjects)
      }
      return <BaseScope.Provider value={baseScope({ projectId: selectedProject?.id, owner: selectedProject?.ownerProfile, people: bots.map(bot => bot.name) })}><EditorAssetContext.Provider value={selectedProject?.ownerProfile ? { owner: selectedProject.ownerProfile, projectId: selectedProject.id } : null}><FileCreateContext.Provider value={activeFileCreate}><FileMoveContext.Provider value={fileMove}><ProjectAnchorContext.Provider value={projectAnchorScope}><ProjectFileEditorState.Provider value={projectEditor}><WikiScope.Provider value={wikiScope(selectedProject?.ownerProfile, projectRoot)}><ProjectWorkspaceView key={JSON.stringify([route.profile, route.projectId])}
        projects={projects} selectedProject={selectedProject} onSelectProject={openProject} onAllProjects={allProjects}
        onCreateProject={() => setCreatingProject(true)} createDisabled={status !== 'connected' || !bots.length}
        pinnedProjects={projectPins.pins} pinBusy={projectPins.busy} pinError={projectPins.error} pinDisabled={status !== 'connected'}
        onTogglePin={(project, pinned) => void projectPins.setPinned(project, pinned)} onRetryPins={projectPins.retry}
        onProjectAction={openProjectAction} projectActionDisabled={status !== 'connected'}
        query={route.query ?? ''} onQueryChange={query => navigate({ ...route, query }, true)}
        panelState={{ active: route.workspacePanel ?? (route.file ? 'editor' : route.projectId ? 'details' : 'projects'), collapsed: Object.fromEntries((route.collapsedPanels ?? []).map(panel => [panel, true])) }}
        onPanelStateChange={state => navigate({ ...route, workspacePanel: state.active, collapsedPanels: Object.keys(state.collapsed).filter(panel => state.collapsed[panel]) }, true)}
        path={projectWorkspace.path} roots={projectRoots} selectedFilePath={route.file} files={projectWorkspace.files}
        loading={projectWorkspace.loading} error={projectWorkspace.error} onRetryFiles={projectWorkspace.retryDirectory}
        fileContent={projectWorkspace.fileContent} fileLoading={projectWorkspace.fileLoading} fileError={projectWorkspace.fileError} onRetryFile={projectWorkspace.retryFile}
        onNavigatePath={navigateProjectDirectory} onOpenFolder={openProjectFolder} onOpenFile={openProjectFile}
        onCloseFile={() => navigate({ ...route, file: undefined, previewFullscreen: undefined, workspacePanel: 'tree' })}
        previewFullscreen={Boolean(route.previewFullscreen && route.file)}
        onPreviewFullscreenChange={next => navigate({ ...route, previewFullscreen: next ? true : undefined })}
        loadFolder={path => api.listFiles(selectedProject?.ownerProfile, path)}
        treeRefreshSignal={projectWorkspace.treeRefreshSignal}
        onEnterImmersive={() => navigate({ ...route, immersive: true, previewFullscreen: undefined, chatProfile: chatProfile ?? selectedProject?.ownerProfile })}
        onEnterImmersiveProject={openProjectImmersive}
        members={selectedMembers} bots={visibleBots} onAddMember={addMember} onRemoveMember={removeMember} onOpenBot={openBot}
        linkedBoard={linkedBoard} blockedTasks={linkedBoard ? blockedTasks.filter(task => task.boardId === linkedBoard.id) : []} boardProgress={linkedBoard ? boardDigest.progress[linkedBoard.id] : undefined}
        summary={nativeProjectSessions.summary} latestSession={projectSessions[0] ? { botName: projectSessions[0].bot.name, title: projectSessions[0].session.title, lastActive: projectSessions[0].session.lastActive ?? projectSessions[0].session.startedAt } : undefined}
        boardSnapshot={boardSnapshot} boardLoading={boardLoading} boardError={boardError} onRefreshBoard={() => setBoardReload(value => value + 1)}
        conversations={projectSessions} conversationsLoading={nativeProjectSessions.loading} conversationsError={nativeProjectSessions.error} onRetryConversations={nativeProjectSessions.retry}
        onOpenConversation={(bot, session) => navigate({ ...route, immersive: true, previewFullscreen: undefined, chatProfile: bot.id, chatSession: session.id })}
        onNewConversation={() => navigate({ ...route, immersive: true, previewFullscreen: undefined, chatProfile: selectedProject?.ownerProfile, chatSession: undefined })}
        onContinueLatest={projectSessions[0] ? () => navigate({ ...route, immersive: true, previewFullscreen: undefined, chatProfile: projectSessions[0].bot.id, chatSession: projectSessions[0].session.id }) : undefined} onOpenBoard={board => navigate({ view: 'boards', boardId: board.id })} onOpenHubs={isHubEnabled() ? () => navigate({ view: 'hubs' }) : undefined}
        treeFooterExtra={selectedProject?.ownerProfile ? <>
          <button type="button" className="fw-tree-settings-btn" onClick={() => setDocSearchOpen(true)}>
            <Search size={15} aria-hidden="true" />
            <span>搜索</span>
          </button>
          <button type="button" className="fw-tree-settings-btn" onClick={() => setDocSyncOpen(true)}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>索引</span>
          </button>
        </> : undefined} /></WikiScope.Provider></ProjectFileEditorState.Provider></ProjectAnchorContext.Provider></FileMoveContext.Provider></FileCreateContext.Provider></EditorAssetContext.Provider></BaseScope.Provider>
    }
    if (route.view === 'boards') return <BoardsView boards={boards} projects={projects} snapshot={boardSnapshot} selectedBoard={route.boardId} onSelectBoard={board => navigate({ view: 'boards', boardId: board.id })} onRefresh={() => void refreshBoards()} error={boardError} loading={boardLoading} />
    if (route.view === 'hubs') return isHubEnabled()
      ? <HubsView localProjects={projects} onOpenLocalProject={project => openProject(project)} />
      : missingSectionItem('当前工作台尚未开启 Hub。', '返回首页', () => navigate({ view: 'home' }))
  }

  const hermesStatus: HermesStatusSnapshot = {
    phase: hermesPhase,
    origin: hermesOrigin,
    hermesVersion,
    pluginVersion,
    authRequired: hermesAuthRequired,
    identity: hermesIdentity,
    error,
    lastCheckedAt,
    reconnectAttempt,
    login,
    recovery: hermesPhase === 'error' || hermesPhase === 'connecting' ? recovery : undefined,
  }
  const showAuthDialog = authDialogOpen && login?.supportsPassword && hermesPhase === 'auth_required'
  if (setup.stage.kind !== 'workspace') return (
    <DesktopSetup controller={setup} status={hermesStatus} request={nativeRequest} onLogin={handleLogin}
      defaultAvailable={ready && status === 'connected' && bots.some(bot => bot.id === 'default')}
      onReconnect={handleReconnect} onOpenAuth={handleOpenAuthDialog}
      onComplete={({ model, provider }) => {
        setBots(previous => previous.map(bot => bot.id === 'default' ? { ...bot, model, provider } : bot))
        setup.enter()
      }} />
  )
  const connectionNotice = hermesPhase !== 'connected'
    ? <HermesConnectionNotice initial={!ready} status={hermesStatus} onOpenAuth={handleOpenAuthDialog} onReconnect={handleReconnect} />
    : undefined
  let immersiveWorkspace = null
  let createDialog = null
  const createWorkspace = route.view === 'projects' ? projectWorkspace : fileWorkspace
  const createOwner = route.view === 'projects' ? selectedProject?.ownerProfile : fileProfile
  const createKey = JSON.stringify([authIdentityEpoch.current, route.view, createOwner, route.view === 'projects' ? selectedProjectKey : directoryChatRoot])
  const activeFileCreate = ready && createOwner && (route.view === 'projects' && selectedProject || route.view === 'files')
    ? {
        version: createVersion,
        canCreateFolder: route.view === 'projects' && Boolean(selectedProject?.ownerProfile),
        io: api,
        notifyCreated: () => { setCreateVersion(value => value + 1); createWorkspace.refreshDirectory() },
        request: (folder: FileItem, kind: CreateKind) => { if (folder.path) setCreateTarget({ key: createKey, folder: folder.path, kind }) },
      }
    : null
  if (activeFileCreate && createOwner && createTarget?.key === createKey) createDialog = <CreateDialog key={JSON.stringify(createTarget)} kind={createTarget.kind} folder={createTarget.folder} onClose={() => setCreateTarget(undefined)}
    onCreate={async (path, content) => {
      if (createTarget.kind === 'folder') {
        if (!selectedProject) throw new Error('当前位置不支持新建文件夹。')
        await createProjectFolder(selectedProject.id, createOwner, path)
        setCreateVersion(value => value + 1)
        createWorkspace.refreshDirectory()
        return
      }
      // 原生写入会覆盖同名文件，所以先读一次确认不存在。
      const exists = await api.readFileContent(path, createOwner).then(() => true, cause => { if (httpStatusOf(cause) === 404) return false; throw cause })
      if (exists) throw new Error('同名文件已经存在，请换一个名称。')
      await api.writeFile(path, content, createOwner).catch(cause => {
        if (httpStatusOf(cause)) throw cause
        throw new Error('没有收到创建结果。请先刷新目录核对，再决定是否重试。')
      })
      if (selectedProject && /\.dbase$/i.test(path)) {
        await ensureDbConfig({ projectId: selectedProject.id, owner: createOwner }, path).catch(() => undefined)
      }
      setCreateVersion(value => value + 1)
      createWorkspace.refreshDirectory()
      navigate({ ...route, file: path })
    }} />
  if (ready && route.immersive && (route.view === 'projects' && selectedProject || route.view === 'files')) {
    const workspace = route.view === 'projects' ? projectWorkspace : fileWorkspace
    const owner = route.view === 'projects' ? selectedProject?.ownerProfile : fileProfile
    const roots = route.view === 'projects' ? projectRoots : directoryChatRoot ? [{ path: directoryChatRoot }] : []
    immersiveWorkspace = <BaseScope.Provider value={baseScope(route.view === 'projects' ? { projectId: selectedProject?.id, owner, people: bots.map(bot => bot.name) } : { owner, root: directoryChatRoot, people: bots.map(bot => bot.name) })}><EditorAssetContext.Provider value={owner ? { owner, projectId: route.view === 'projects' ? selectedProject?.id : undefined } : null}><FileCreateContext.Provider value={activeFileCreate}><FileMoveContext.Provider value={route.view === 'projects' ? fileMove : null}><ProjectAnchorContext.Provider value={route.view === 'projects' ? projectAnchorScope : null}><ProjectFileEditorState.Provider value={route.view === 'projects' ? projectEditor : null}><WikiScope.Provider value={wikiScope(owner, roots[0]?.path)}><ImmersiveWorkspaceView
      projectHistory={route.view === 'projects' ? projectHistory : undefined}
      collapsedRail={route.view === 'projects' ? {
        threads: conversations.threads,
        bots,
        projectRoots: projectRoots.map(root => root.path),
        sessionsByProfile: sessionsByBot,
        pendingRequests: pendingRequests.prompts,
        onRespondPending: pendingRequests.respond,
        hasBackgroundWork: backgroundWork.hasRunning,
        getBackgroundWork: backgroundWork.getForSession,
        ensureLoaded: (targetBot, targetSession) => void conversations.ensure(targetBot.id, targetSession.id, true).catch(() => undefined),
        onLoadOlder: (targetBot, targetSession) => conversations.loadOlder(targetBot.id, targetSession.id),
        onSend: (targetBot, targetSession, text, options) => submitSessionInput(targetBot.id, targetSession.id, conversations.threads[conversationKey(targetBot.id, targetSession.id)]?.runtimeSessionId, text, options, bootEpoch.current),
        onStop: (targetBot, targetSession) => void conversations.stop(targetBot.id, targetSession.id).catch(cause => setError(messageOf(cause))),
      } : undefined}
      chatOptions={chatIntegration}
      key={route.view === 'projects' ? projectKey(selectedProject!) : `files:${fileProfile}`}
      title={route.view === 'projects' ? selectedProject!.name : directoryChatRoot || '工作目录'}
      previewProfile={owner}
      previewFullscreen={Boolean(route.previewFullscreen && route.file)}
      onPreviewFullscreenChange={next => navigate({ ...route, previewFullscreen: next ? true : undefined })}
      path={workspace.path} routePath={route.path ?? null} roots={roots} projectRoots={route.view === 'projects' ? projectRoots : undefined} files={workspace.files} fileContent={workspace.fileContent} selectedFilePath={route.file ?? null} fileContextKey={owner} fileOwnerName={bots.find(bot => bot.id === owner)?.name ?? owner}
      projectStats={route.view === 'projects' ? docWatch.stats : undefined}
      onOpenDocSearch={route.view === 'projects' && selectedProject?.ownerProfile ? () => setDocSearchOpen(true) : undefined}
      onRecordRecentFile={route.view === 'projects' ? recordProjectRecent : undefined}
      externalOpenFile={route.view === 'projects' ? externalOpenFile : undefined}
      fileActions={fileActionsFor(workspace.fileContent, owner, workspace.fileLoading || Boolean(workspace.fileError), fileDirty, route.view === 'projects' ? projectRoots : undefined)}
      treeFooterBottom={indexStatusBar ? <div className="fw-tree-index-slot">{indexStatusBar}</div> : undefined}
      filesLoading={workspace.loading} filesError={workspace.error} onRetryFiles={workspace.retryDirectory}
      fileLoading={workspace.fileLoading} fileError={workspace.fileError} onRetryFile={workspace.retryFile}
      onDirtyChange={setFileDirty} onNavigatePath={path => navigate({ ...route, path, file: undefined, previewFullscreen: undefined })}
      loadFolder={path => api.listFiles(owner, path)}
      connectionNotice={connectionNotice ?? (error ? <div className="workspace-connection-notice" role="alert">{error}</div> : undefined)}
      bot={chatBot} messages={thread?.messages ?? []} isStreaming={Boolean(thread?.running)}
      loading={Boolean(chatSessionId && !thread?.ready && !chatLoadError || creating === routeHref(route) || preparingInput[chatKey] || route.view === 'files' && !directoryChatRoot)} error={chatLoadError}
      onRetry={() => chatProfile && chatSessionId && void conversations.ensure(chatProfile, chatSessionId, true).catch(() => undefined)}
      session={chatSession} sessions={workspaceSessionOptions}
      onOpenFile={file => file.path ? navigate({ ...route, file: file.path, previewFullscreen: undefined }) : false}
      onClearFile={() => navigate({ ...route, file: undefined, previewFullscreen: undefined })}
      fileDirty={fileDirty}
      fileTabsIo={immersiveFileTabsIo}
      renderFileActions={(file, options, showChat) => fileActionsFor(file, owner, options.unavailable, options.dirty, route.view === 'projects' ? projectRoots : undefined)?.(showChat)}
      tabsStorageKey={route.view === 'projects'
        ? (selectedProjectKey ? `project:${selectedProjectKey}` : undefined)
        : (fileProfile ? `files:${fileProfile}:${directoryChatRoot ?? ''}` : undefined)}
      movedFileEvent={route.view === 'projects' ? movedFileEvent : undefined}
      onOpenFolder={file => file.path ? navigate({ ...route, path: file.path, file: undefined, previewFullscreen: undefined }) : false}
      liveFile={workspace.live} onRefreshFiles={workspace.refreshDirectory} treeRefreshSignal={workspace.treeRefreshSignal} onSend={sendMessage} onStop={stopStreaming}
      onSessionChange={id => navigate({ ...route, chatProfile, chatSession: id })}
      onNewSession={newWorkspaceSession}
      onExit={() => {
        const returnTo = immersiveReturnRoute.current
        if (returnTo) {
          if (navigate(returnTo) !== false) immersiveReturnRoute.current = null
          return
        }
        navigate({ ...route, immersive: undefined, previewFullscreen: undefined })
      }}
    /></WikiScope.Provider></ProjectFileEditorState.Provider></ProjectAnchorContext.Provider></FileMoveContext.Provider></FileCreateContext.Provider></EditorAssetContext.Provider></BaseScope.Provider>
  }
  const modalBotRecord = modalBot ? visibleBots.find(bot => bot.id === modalBot.botId) : undefined
  const botProfileModal = modalBot && modalBotRecord ? (
    <div className="hl-profile-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeModalBot() }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeModalBot() } }}>
      <div className="hl-profile-modal-dialog" role="dialog" aria-modal="true" aria-label={`${modalBotRecord.name} 详情`}>
        <BotProfileView
          key={`${authIdentityEpoch.current}:${modalBotRecord.id}`}
          bot={modalBotRecord}
          managementApi={botManagementApi}
          activeTab={modalBot.tab}
          onClose={() => closeModalBot()}
          onTabChange={tab => {
            if (!BOT_PROFILE_TABS.includes(tab as BotProfileTab)) return
            if (modalBotDirty && !window.confirm('有未保存的修改。确定放弃修改并切换吗？')) return
            setModalBotDirty(false)
            setModalBot(current => current ? { ...current, tab: tab as BotProfileTab } : current)
          }}
          onDirtyChange={setModalBotDirty}
          onOpenWorkspace={path => { if (closeModalBot()) navigate({ view: 'files', profile: modalBotRecord.id, path }) }}
          extraTabs={[
            { id: 'settings', label: '基本设置', content: reportDirty => <BotSettingsPanel bots={providerSources} origin={hermesOrigin} profile={modalBotRecord.id} request={nativeRequest} identityKey={authIdentityEpoch.current} onDirtyChange={reportDirty} onSaved={async profile => { await refreshBotDirectory(); botDirectory.refresh(profile) }} /> },
            { id: 'automation', label: '定时任务', content: reportDirty => <BotAutomationPanel onDirtyChange={reportDirty} profile={modalBotRecord.id} profileName={modalBotRecord.name} /> },
            { id: 'mcp', label: '连接管理', content: reportDirty => <McpPanel activeTab="connected" onTabChange={() => undefined} onDirtyChange={reportDirty} profile={modalBotRecord.id} profileName={modalBotRecord.name} request={nativeRequest} /> },
          ]}
          ownedProjects={projects.filter(project => project.ownerProfile === modalBotRecord.id)}
          memberProjects={projects.filter(project => project.ownerProfile !== modalBotRecord.id && membersForProject(project).some(member => member.profileId === modalBotRecord.id))}
          onOpenProject={project => { if (closeModalBot()) openProject(project) }}
          onChat={() => { if (closeModalBot()) openBotChat(modalBotRecord) }}
        />
      </div>
    </div>
  ) : null
  return <>{immersiveWorkspace}{createDialog}{botProfileModal}
    {docSyncOpen && activeDocTarget && <DocSyncDialog key={`sync:${selectedProjectKey}`} target={activeDocTarget} root={projectRoots[0]?.path ?? ''} indexState={docWatch.indexState} vectorState={docWatch.vectorState} vectorStats={docWatch.vectorStats} onIndexState={docWatch.applyIndexState} onVectorState={docWatch.applyVectorState} onOpenFile={filePath => navigate({ ...route, file: filePath, previewFullscreen: undefined, workspacePanel: 'editor', collapsedPanels: route.collapsedPanels?.filter(panel => panel !== 'editor') })} onClose={() => { setDocSyncOpen(false); docWatch.recheck() }} onChanged={() => { docWatch.recheck(); projectWorkspace.refreshDirectory() }} />}
    {docSearchOpen && route.view === 'projects' && selectedProject?.ownerProfile && <DocSearchDialog key={`search:${selectedProjectKey}`} target={{ projectId: selectedProject.id, owner: selectedProject.ownerProfile }} root={primaryProjectRoot} projectKey={selectedProjectKey} stats={docWatch.stats} readPreview={readDocPreview} onOpenFile={(filePath, options) => {
      recordProjectRecent(filePath)
      if (route.immersive) {
        setExternalOpenFile({ nonce: ++externalOpenSeqRef.current, path: filePath, newTab: options?.newTab ?? true })
      } else {
        navigate({ ...route, file: filePath, previewFullscreen: undefined, workspacePanel: 'editor', collapsedPanels: route.collapsedPanels?.filter(panel => panel !== 'editor') })
      }
    }} onClose={() => setDocSearchOpen(false)} />}
    {moveTarget && route.view === 'projects' && selectedProject?.ownerProfile && moveTarget.key === selectedProjectKey && <MoveDialog key={JSON.stringify(moveTarget)} rename={moveTarget.rename} into={moveTarget.into} projectId={selectedProject.id} owner={selectedProject.ownerProfile} roots={projectRoots.map(item => item.path)} source={moveTarget.path}
      blocked={fileDirty ? '打开的文件还有未处理的修改，请先保存或处理冲突。' : undefined} onMoved={finishMove} onClose={() => setMoveTarget(undefined)} />}
    <div className="app-shell" hidden={Boolean(immersiveWorkspace)} style={immersiveWorkspace ? { display: 'none' } : undefined}><Sidebar key={authIdentityEpoch.current} activeView={route.notFound || (route.view === 'sessions' && route.layout === 'detail') ? undefined : route.view}
    recentGroups={quickAccessGroups(recents.groups, projects, projectPins.pins ?? new Set(), projectPins.order, pinnedProjectSessions.byKey)} recentsLoading={status !== 'error' && (!ready || recents.loading || recentIndexLoading || groupListLoading)}
    recentsError={recents.error || (recentSourcesFailed ? '部分快速访问暂未载入。' : '') || projectPins.error}
    onReorderQuickAccess={status === 'connected' ? (order) => void projectPins.reorder(order) : undefined}
    onLoadMoreGroup={status === 'connected' ? pinnedProjectSessions.loadMore : undefined}
    expandedGroups={expandedPinKeys}
    onToggleGroup={togglePinGroup}
    onRetryRecents={() => {
      recents.retry()
      projectPins.retry()
      pinnedProjectSessions.retry()
      if (Object.keys(projectErrors).length) void loadGatewayData()
      else {
        if (recentIndexErrors.length) {
          if (useLegacySessions) void refreshSessions()
          else void globalSessions.refresh(undefined, { bypassEtag: true })
        }
        if (groupListError) void refreshGroups()
      }
    }}
    activeConversation={route.view === 'sessions' && route.mode === 'group' && route.profile && route.groupId
      ? { kind: 'group', profile: route.profile, id: route.groupId }
      : shouldShowChat && chatProfile && chatSessionId ? { kind: 'session', profile: chatProfile, id: chatSessionId } : undefined}
    onOpenRecent={openRecentFromSidebar} onViewChange={selectView} onNewSession={newSession}
    onProjectAction={sidebarProjectAction} onSessionAction={sidebarSessionAction} onOpenInNewTab={openInNewTab}
    actionError={sidebarError} onDismissActionError={() => setSidebarError('')}
    actionHost={sidebarDialog && <SessionActions key={sidebarDialog.nonce} profile={sidebarDialog.item.bot.id} sessionId={sidebarDialog.item.session.id}
      title={sidebarDialog.item.session.title} request={nativeRequest} identityKey={authIdentityEpoch.current} disabled={status !== 'connected'}
      initialAction={sidebarDialog.action} onClose={() => setSidebarDialog(undefined)}
      deleteDisabledReason={fileDirty && chatProfile === sidebarDialog.item.bot.id && chatSessionId === sidebarDialog.item.session.id ? '请先保存或放弃文件修改，再删除此会话。' : undefined}
      onDirtyChange={reportSessionActionDirty} onChanged={result => applySessionChange(result, sidebarDialog.item.session)} />}
    onLogout={authenticated && !config.wsUrl ? () => void handleLogout() : undefined}
    onReconnect={handleReconnect}
    onOpenAuth={handleOpenAuthDialog}
    onSwitchBackend={() => setSwitchDialogOpen(true)}
    hermesStatus={hermesStatus}
    connected={status === 'connected' && ready}
    onOpenSettings={() => setSettingsOpen(true)} />
    {settingsOpen && <SystemSettingsDialog chatMode={chatMode} chatModeBusy={chatModeBusy} chatModeError={chatModeError} onChatModeChange={handleChatModeChange} onClose={() => setSettingsOpen(false)} />}
    {showAuthDialog && <HermesAuthDialog currentOrigin={hermesOrigin} onLogin={handleLogin} onClose={() => setAuthDialogOpen(false)} />}
    {switchDialogOpen && <BackendSwitchDialog currentOrigin={hermesOrigin} onSwitch={handleSwitchBackend} onClose={() => setSwitchDialogOpen(false)} />}{projectDialog && <ProjectActionDialog key={projectKey(projectDialog.project) + projectDialog.action} action={projectDialog.action} name={projectDialog.project.name} shared={Boolean(projectDialog.project.nativeAgents)}
      onSubmit={name => submitProjectAction(projectDialog.project, projectDialog.action, name)} onClose={() => setProjectDialog(undefined)} />}{creatingProject && <ProjectCreateDialog key={authIdentityEpoch.current} owners={visibleBots} defaultOwner={defaultBot?.id} browseDirectory={(owner, path) => api.browseDirectory(owner, path)} onSubmit={submitNewProject} onClose={() => setCreatingProject(false)} />}{!immersiveWorkspace && <main className="main-shell"><div className="mobile-brand"><BrandMark small /><strong>DayDayOS</strong></div>
      {connectionNotice}
      {ready && renderView()}{error && ready && hermesPhase === 'connected' && <div className="inline-error" role="alert">{error}<button className="icon-button" onClick={() => setError('')} aria-label="关闭错误">×</button></div>}</main>}</div></>
}

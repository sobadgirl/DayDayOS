export type ConnectionStatus = 'connecting' | 'connected' | 'error'

export type Bot = {
  id: string
  name: string
  group: string
  /** Hermes Bot Mode section membership, from ui_meta['hermes-bots']. */
  sectionId?: string
  sectionName?: string
  /** Filter/annotation labels, from ui_meta['daydayos'].tags in profile.yaml. */
  tags?: string[]
  subtitle: string
  description: string
  provider?: string
  model?: string
  emoji: string
  accent: string
  online: boolean
  lastSeen: string
  sessionCount?: number
}

export type ChatToolCall = {
  id: string
  name: string
  args?: unknown
  result?: unknown
  summary?: string
  status: 'running' | 'complete' | 'interrupted'
  duration?: number
  progress?: string
}

export type ContextReferenceItem = {
  raw: string
  kind: string
  target: string
  lineStart?: number | null
  lineEnd?: number | null
  status: 'attached' | 'warning' | 'not_expanded' | 'blocked'
  warning?: string
  contentStart?: number | null
  contentEnd?: number | null
  tokenEstimate?: number | null
}

/** Versioned native provenance for one public user row. Offsets are UTF-16 code units. */
export type MessageContextReferences = {
  producer: 'hermes.context_references'
  version: 1
  messageLength: number
  questionStart: number
  questionEnd: number
  warnings: string[]
  items: ContextReferenceItem[]
  injectedTokens: number
  expanded: boolean
  blocked: boolean
}

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant' | 'system'
  text: string
  botId?: string
  createdAt: string
  streaming?: boolean
  reasoning?: string
  commentary?: string[]
  toolCalls?: ChatToolCall[]
  /** Durable native DB identity; live placeholders have no row ID. */
  rowId?: number
  /** Validated, display-safe provenance from the native user row; absent means legacy text. */
  contextReferences?: MessageContextReferences
  /** A backend-authored row or local command output that nobody sent. */
  notice?: 'process' | 'delegation' | 'command' | 'model_switch' | 'auto_continue' | 'personality_switch' | 'failed_turn' | 'plugin_card'
  /** Safety-refused prompt retained by Hermes v1.0 for timeline display. */
  contentRefused?: { notice?: string }
  /** Tool result rows are folded into their matching call by the view projection. */
  toolResultOnly?: boolean
}

export type ChatHistoryPage = {
  messages: ChatMessage[]
  nextOffset?: number
  /** Native row IDs/count before hidden rows or tool results are folded. */
  rowIds: number[]
  rawCount: number
}

export type SessionSummary = {
  id: string
  profile?: string
  title: string
  preview: string
  startedAt?: number
  lastActive?: number
  messageCount?: number
  source?: string
  cwd?: string | null
  branch?: string
  projectId?: string
  projectName?: string
  /** Actual execution state; absence means the backend did not report it. */
  running?: boolean
  /** Recent activity heuristic (REST is_active), never a running indicator. */
  recentlyActive?: boolean
  unread?: boolean
  pinned?: boolean
  archived?: boolean
  endedAt?: number | null
}

/** Retained/live turn returned by the legacy Gateway resume snapshot. */
export type SessionInflight = {
  assistant?: string
  user?: string
  streaming?: boolean
  error?: string | null
  status?: string | null
  recoverable?: boolean | null
}

/** Canonical Gateway admissions; queued and started are distinct states. */
export type SessionPendingAdmission = {
  admissionId: string
  status: 'queued' | 'started' | 'unknown' | 'terminal'
  text: string
  executionGeneration?: number | null
}

/** The canonical snapshot's `prompts`; preserve IDs and generation for fenced replies. */
export type SessionPendingPrompt = {
  kind: 'approval' | 'clarify'
  prompt_id: string
  execution_generation: number
  choices: string[]
  command?: string | null
  description?: string | null
  edit?: Record<string, unknown> | null
  question?: string | null
  multi_select?: boolean | null
  timeout_s?: number | null
}

export type SessionRuntimeStatus = {
  sessionId: string
  storedSessionId: string
  running?: boolean
  cwd?: string
  status?: string
  executionGeneration?: number
  turnStartedAt?: number
  inflight?: SessionInflight | null
  queued?: { user: string } | null
  pending?: SessionPendingAdmission[]
  pendingPrompts?: SessionPendingPrompt[]
  /** Absent when this owner reports no pending list. */
  queue?: QueuedPrompt[]
}

export type SessionResumeState = SessionRuntimeStatus & {
  messages: ChatMessage[]
  historyPage?: ChatHistoryPage
}

export type SessionInterruptResult = {
  /** Acknowledged cancellation can still be settling on the backend. */
  status?: string
  interrupted?: boolean
  executionState?: string
  executionGeneration?: number
}

/** One row of the owner's FIFO, with only the verbs the owner offers for it. */
export type QueuedPrompt = { admissionId: string; text: string; controls: string[]; steering?: boolean }

/** Native submission receipt; acknowledgement does not imply the turn completed. */
export type SessionSubmitResult = {
  status?: 'queued' | 'started' | 'unknown' | 'terminal' | 'streaming' | 'steered' | 'redirected'
  admissionId?: string
  outcome?: string | null
  executionGeneration?: number | null
  voiceStopped?: boolean
  userRowId?: number | null
}

export type FileItem = {
  name: string
  path?: string
  kind: 'folder' | 'file'
  meta: string
  color: string
}

/** Fields accepted by the native `projects.create`; `path` becomes the primary folder. */
export type NewProjectInput = { owner: string; name: string; path: string; description?: string }

export type ProjectItem = {
  id: string
  ownerProfile?: string
  /** Native shared-project agents (Hermes 1.0.8+). Missing means the old per-profile project protocol. */
  nativeAgents?: string[]
  name: string
  description: string
  color: string
  folders: number
  sessions: number
  slug?: string
  icon?: string | null
  boardSlug?: string | null
  primaryPath?: string | null
  archived?: boolean
  active?: boolean
  folderPaths?: string[]
  /** Native created_at (seconds). */
  createdAt?: number
}

export type BotGroupMember = { profile?: string; displayName?: string; memberId?: string }

export type BotGroup = {
  roomId: string
  name: string
  ownerProfile?: string
  members: BotGroupMember[]
  updatedAt?: number
}

export type GroupMessage = {
  id: string
  role: 'user' | 'assistant' | 'system'
  text: string
  author?: string
  createdAt: string
}

export type ProjectFolder = {
  path: string
  label?: string | null
  isPrimary?: boolean
}

export type ProjectSession = SessionSummary & {
  lastActive?: number
  cwd?: string | null
  profile?: string | null
}

export type ProjectBoardLane = {
  id: string
  label: string
  path?: string | null
  isMain?: boolean
  isGit?: boolean
  sessions: ProjectSession[]
}

export type ProjectBoard = {
  id: string
  label: string
  path?: string | null
  sessionCount: number
  lanes: ProjectBoardLane[]
  previewSessions: ProjectSession[]
  /** Native projects.tree node totals (seconds / tokens / USD); absent on older backends. */
  lastActive?: number
  totalTokens?: number
  totalCostUsd?: number
}

export type BoardItem = {
  id: string
  slug?: string
  name: string
  description: string
  color: string
  projectCount: number
  projectId?: string | null
  projectName?: string | null
  current?: boolean
  total?: number
}

export type BoardTask = { id: string; title?: string; status?: string; assignee?: string | null; summary?: string | null; [key: string]: unknown }

export type BoardSnapshot = { columns: Array<{ name: string; tasks: BoardTask[] }>; latestEventId?: number; now?: number }

export type ProjectDetail = ProjectItem & {
  foldersDetail: ProjectFolder[]
  createdAt?: number
}

export type ProjectMember = {
  id: string
  profileId: string
  role?: string
  note?: string
  addedAt: string
}

export type WorkspacePath = {
  cwd: string
  branch?: string
}

export type FileContent = {
  /** 仅存在于当前 Desktop 窗口，不持久化。 */
  localScope?: string
  path: string
  text: string
  truncated: boolean
  binary: boolean
  /** Native APIs that distinguish a missing editable document from an empty one can set this. */
  exists?: boolean
  byteSize?: number
  language?: string
  mimeType?: string
}

export type BackgroundProcess = {
  id: string
  command: string
  status: 'running' | 'done' | 'failed'
  exitCode?: number
  outputTail?: string
  uptimeSeconds?: number
  pid?: number
}

export type LiveWorkRosterTask = {
  subagentId: string
  goal: string
  status: string
  startedAt: number
}

export type LiveWorkRosterEntry = {
  sessionId: string
  subagents: number
  background: number
  tasks: LiveWorkRosterTask[]
}

export type AppView = 'home' | 'bots' | 'sessions' | 'projects' | 'boards' | 'hubs' | 'files'


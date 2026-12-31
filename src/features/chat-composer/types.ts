import type { QueuedPrompt } from '../../domain/types'
import type { ReactNode } from 'react'
import type { ModelCatalog } from './model-service'
import type { DraftAttachment, StagedAttachments } from './attachments'
import type { BusyMode } from './session-controls'
import type { Transcribe } from './useDictation'
export type ComposerRequest = <T>(method: string, params?: Record<string, unknown>) => Promise<T>

/** The actual owner/runtime, never the ambient profile selected elsewhere in the app. */
export type ComposerContext = { staged?: StagedAttachments; profile: string; sessionId?: string; newSession?: boolean; cwd?: string; isCurrent?: () => boolean }
export type ComposerIntent =
  | { kind: 'message'; text: string; body?: string }
  | { kind: 'command'; text: string }
  | { kind: 'skill'; text: string; command: string; arg: string }
  /** A command the backend already turned into a message; `text` stays the typed command. */
  | { kind: 'prepared'; text: string; prepared: PreparedSkillSubmission }

export type NativeCommandMeta = {
  argument_mode?: 'options' | 'text' | 'mixed' | null
  desktop?: string | null
  desktop_subcommands?: string[] | null
}
export type ComposerCatalog = {
  pairs: [string, string][]
  canon: Record<string, string>
  commands: Record<string, NativeCommandMeta>
  sub: Record<string, string[]>
  skills: Record<string, { usage?: number; origin?: string }>
  retired?: Record<string, string>
  warning?: string
}
export type NativeCompletion = { text: string; display?: string; meta?: string; kind?: string | null; current?: boolean; unavailable?: boolean }
export type SlashCompletion = { items: NativeCompletion[]; replace_from?: number }
export type PreparedSkillSubmission = { text: string; displayText: string; goalResume?: string }
export type CommandOutcome = { refreshHistory?: boolean; title?: string } & (
  | { kind: 'output'; text: string }
  | { kind: 'prefill'; message: string; notice?: string }
  | { kind: 'send'; prepared: PreparedSkillSubmission; notice?: string }
)

export interface ComposerApi {
  readonly request?: ComposerRequest
  browseDirectory?: (profile: string, path?: string) => Promise<import('../../components/DirectoryPicker').DirectoryListing>
  models(context: ComposerContext): Promise<ModelCatalog>
  catalog(context: ComposerContext): Promise<ComposerCatalog>
  completeSlash(context: ComposerContext, text: string): Promise<SlashCompletion>
  completeReferences(context: ComposerContext, word: string): Promise<NativeCompletion[]>
  prepareSkillSubmission(context: ComposerContext, text: string): Promise<PreparedSkillSubmission>
  /** Runs a backend-owned slash command the way Desktop does. */
  runCommand(context: ComposerContext, text: string): Promise<CommandOutcome>
}

export type ChatComposerProps = {
  value: string
  onChange: (value: string) => void
  onSubmit: (intent: ComposerIntent) => void | Promise<void>
  onStop: () => void
  onViewCommand?: (command: string, argument: string) => void | string | Promise<void | string>
  onCommandEffect?: (outcome: CommandOutcome, command: string) => void | Promise<void>
  queued?: readonly Pick<QueuedPrompt, 'text' | 'steering'>[]
  onNewSession: (title?: string) => void | Promise<void>
  onModelCommand: (query: string) => void | Promise<void>
  onReasoningCommand?: (effort: string) => void | Promise<void>
  context: ComposerContext
  api: ComposerApi
  disabled?: boolean
  submitting?: boolean
  isStreaming?: boolean
  ariaLabel?: string
  placeholder?: string
  workspace?: boolean
  /** Offer a floating, larger writing box over a blurred page. */
  expandable?: boolean
  /** Picked files. Without the setter the box offers no file, image, paste or drop attaching. */
  attachments?: DraftAttachment[]
  onAttachmentsChange?: (next: DraftAttachment[]) => void
  /** Sent user messages, newest first, for ↑ / ↓ recall. */
  history?: readonly string[]
  /** Plain messages while a reply runs. Without it they are refused until the reply ends. */
  onBusySend?: (text: string, action: BusyMode) => void | Promise<void>
  busyMode?: BusyMode
  /** The turn is parked on an approval or question: only queueing can reach it, and Esc must not stop it. */
  awaitingInput?: boolean
  /** A click on a reference chip in the input. */
  onOpenReference?: (kind: string, id: string, options?: { newTab?: boolean }) => void
  /** Model, thinking and context controls under the box. */
  controls?: ReactNode
  /** Optional control rendered on the left side of the footer row. */
  footerLeading?: ReactNode
  /** Append a slash-command output or notice into the conversation stream instead of pinning it below the composer. */
  onSystemNotice?: (text: string, command?: string) => void
  leadingTool?: ReactNode
  transcribe?: Transcribe
}

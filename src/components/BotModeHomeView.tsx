import { ArrowDown, ArrowRight, ChevronUp, FolderKanban, LoaderCircle, MessageSquare, RotateCcw, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent, type WheelEvent } from 'react'
import { looksLikeSlashCommand } from '@hermes/shared'
import { CommandDestination, profilePicker, resumePicker, type CommandPicker } from '../features/chat-composer/CommandDestination'
import { setMessageTimes } from '../features/chat-composer/message-times'
import { BotAvatar } from './BotAvatar'
import type { Bot, ChatMessage, ProjectItem, SessionSummary } from '../domain/types'
import type { ChatBusyInput, ChatSendOptions, ChatViewProps } from './ChatView'
import { MessageList } from '../features/chat-messages/MessageList'
import { hasMessageContent } from '../features/chat-messages/native-transcript'
import { ChatComposer } from '../features/chat-composer/ChatComposer'
import { userHistory } from '../features/chat-composer/input-text'
import { useSessionCommand } from '../features/chat-composer/useSessionCommand'
import { SessionCommandStatus } from '../features/chat-composer/SessionCommandStatus'
import { ComposerSettings } from '../features/chat-composer/ComposerSettings'
import { ComposerQueue } from '../features/chat-composer/ComposerQueue'
import { ComposerStatusStack } from '../features/chat-composer/ComposerStatusStack'
import type { ChatBackgroundWork } from '../app/hooks/useBackgroundWork'
import { readBusyMode, type BusyMode } from '../features/chat-composer/session-controls'
import type { DraftAttachment } from '../features/chat-composer/attachments'
import type { ComposerApi, ComposerIntent, ComposerRequest } from '../features/chat-composer/types'
import {
  APPLE_SPRING_PRESETS,
  appleProject,
  appleRubberBand,
  prefersReducedMotion,
  runAppleSpring,
} from '../features/bot-mode/apple-spring'
import './workspace.css'
import './home-launcher.css'
import './bot-mode-home.css'

export type BotModeHomeViewProps = {
  bot: Bot | null
  /** Visible bots (excluding hidden `default`) for lower-grid labels. */
  bots?: Bot[]
  projects?: ProjectItem[]
  recentSessions?: Array<{ bot: Bot; session: SessionSummary }>
  onOpenSession?: (bot: Bot, session: SessionSummary) => void
  onOpenProject?: (project: ProjectItem) => void
  sessionId?: string
  runtimeSessionId?: string
  messages: ChatMessage[]
  isStreaming: boolean
  loading?: boolean
  error?: string
  hasOlder?: boolean
  loadingOlder?: boolean
  olderError?: string
  onLoadOlder?: () => void | Promise<void>
  onRetry?: () => void
  onEnsureReady?: () => void | Promise<void>
  onSend: (text: string, options?: ChatSendOptions) => void | Promise<void>
  onStop: () => void
  onSystemNotice?: (text: string, command?: string) => void
  onOpenNewSession?: (title?: string) => void
  onSlashStop?: () => Promise<string>
  profileOptions?: ChatViewProps['profileOptions']
  onBranch?: ChatViewProps['onBranch']
  pendingRequests?: ReactNode
  backgroundWork?: ChatBackgroundWork
  busyInput?: ChatBusyInput
  composerApi?: ComposerApi
  request?: ComposerRequest
}

const EXPAND_PULL_THRESHOLD = 95
const COLLAPSE_PULL_THRESHOLD = 105
const SNAP_IDLE_MS = 140
const COLLAPSE_OVERLAY_MS = 420
const MAX_STACK_CARDS = 3

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function previewSnippet(message: ChatMessage): string {
  const raw = (message.text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*+\s]+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!raw) return message.role === 'assistant' ? '继续对话…' : '最近的消息'
  return raw.length > 56 ? `${raw.slice(0, 56)}…` : raw
}

function formatRelativeTime(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return ''
  const ms = timestamp > 1e12 ? timestamp : timestamp * 1000
  const diffSec = Math.floor((Date.now() - ms) / 1000)
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`
  const date = new Date(ms)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function projectSubtitle(project: ProjectItem, bots: Bot[]): string {
  const desc = (project.description ?? '').trim()
  if (desc && desc !== 'Hermes project') return desc
  const matched = bots.find(bot => bot.id === project.ownerProfile)
  const owner = matched?.name ?? (project.ownerProfile && project.ownerProfile !== 'default' ? project.ownerProfile : '')
  const meta: string[] = []
  if (owner) meta.push(`${owner} 负责`)
  if (project.sessions > 0) meta.push(`${project.sessions} 条对话`)
  else if (project.folders > 0) meta.push(`${project.folders} 个文件夹`)
  return meta.join(' · ') || '进入项目空间'
}

/**
 * Bot-mode Home launcher backed directly by Hermes' canonical `"Bot Chat"` session (`default`).
 * Uses Apple Fluid Interfaces physics:
 * - Exact UIScrollView rubber-band curve (c = 0.55) while pulling.
 * - True FLIP layout transition driven by an analytical damped harmonic oscillator
 *   (SwiftUI `.spring(response:dampingFraction:)`):
 *   - Expand: the composer card glides physically from Home center down to the bottom dock
 *     and settles with a subtle cushioned bounce.
 *   - Collapse: immediately flies the composer card physically UP from the bottom dock back
 *     to Home center with visible overshoot & rebound while the chat pane glides away.
 *   - Release under threshold: snaps back on an underdamped spring seeded with release velocity.
 *   - Fully interruptible: mid-flight reversals inherit live screen position & velocity.
 */
export function BotModeHomeView({
  bot,
  bots = [],
  projects = [],
  recentSessions = [],
  onOpenSession,
  onOpenProject,
  sessionId,
  runtimeSessionId,
  messages,
  isStreaming,
  loading,
  error,
  hasOlder,
  loadingOlder,
  olderError,
  onLoadOlder,
  onRetry,
  onEnsureReady,
  onSend,
  onStop,
  onSystemNotice,
  onOpenNewSession,
  onSlashStop,
  profileOptions,
  onBranch,
  pendingRequests,
  backgroundWork,
  busyInput,
  composerApi,
  request,
}: BotModeHomeViewProps) {
  const [expanded, setExpanded] = useState(false)
  const [collapsingOverlay, setCollapsingOverlay] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [expandPull, setExpandPull] = useState(0)
  const [collapsePull, setCollapsePull] = useState(0)
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<DraftAttachment[]>([])
  const [sendError, setSendError] = useState('')
  const [busyNotice, setBusyNotice] = useState('')
  const [newCommandNotice, setNewCommandNotice] = useState<{ title?: string }>()
  const [picker, setPicker] = useState<CommandPicker>()
  useEffect(() => { setPicker(undefined); setNewCommandNotice(undefined) }, [bot?.id])
  const [submitting, setSubmitting] = useState(false)
  const [busyMode, setBusyMode] = useState<BusyMode>('queue')

  const lastIntent = useRef<ComposerIntent | undefined>(undefined)
  const submittingRef = useRef(false)
  const composingRef = useRef(false)
  const rootRef = useRef<HTMLElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const chatPaneRef = useRef<HTMLDivElement>(null)
  const chatScrollRef = useRef<HTMLDivElement>(null)
  const composerWrapRef = useRef<HTMLDivElement>(null)
  const composerCardRef = useRef<HTMLDivElement>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const shortcutsRef = useRef<HTMLDivElement>(null)
  const lowerGridRef = useRef<HTMLDivElement>(null)

  const expandSnapTimer = useRef<number | undefined>(undefined)
  const collapseSnapTimer = useRef<number | undefined>(undefined)
  const overlayTimer = useRef<number | undefined>(undefined)
  const touchStartY = useRef<number | null>(null)
  const lastTouchSample = useRef<{ y: number; time: number } | null>(null)
  const lastWheelSample = useRef<{ time: number; velocity: number }>({ time: 0, velocity: 0 })
  const expandPullRef = useRef(0)
  const collapsePullRef = useRef(0)
  const wasExpandedRef = useRef(false)
  const stickBottomRef = useRef(true)

  // Live FLIP & spring state (never causes React re-renders per frame)
  const activeSpringCancelRef = useRef<(() => void) | null>(null)
  const pendingFlipRef = useRef<{
    direction: 'expand' | 'collapse'
    fromTop: number
    initialVelocity: number
  } | null>(null)
  const liveComposerVelRef = useRef(0)
  const liveComposerOffsetRef = useRef(0)

  const profile = bot?.id ?? ''
  const activeProjects = useMemo(() => projects.filter(project => !project.archived), [projects])
  useEffect(() => {
    if (!request || !profile || !runtimeSessionId) return
    let active = true
    void readBusyMode(request, profile, runtimeSessionId)
      .then(mode => { if (active) setBusyMode(mode) })
      .catch(() => undefined)
    return () => { active = false }
  }, [request, profile, runtimeSessionId])

  const visibleMessages = useMemo(
    () => messages.filter(message => message.role === 'user' || message.role === 'assistant' || message.notice === 'command').filter(hasMessageContent),
    [messages],
  )
  const history = useMemo(() => userHistory(visibleMessages), [visibleMessages])
  const stackMessages = useMemo(() => {
    const conversational = visibleMessages.filter(message => message.role === 'user' || message.role === 'assistant')
    return conversational.slice(-MAX_STACK_CARDS)
  }, [visibleMessages])
  const hasHistory = stackMessages.length > 0

  const command = useSessionCommand({
    profile,
    sessionId: runtimeSessionId,
    existingSession: Boolean(sessionId),
    scopeKey: sessionId ? `bot-home:${sessionId}` : 'bot-home',
    draft,
    onChange: setDraft,
    request,
    running: isStreaming,
  })
  useEffect(() => { setBusyNotice('') }, [sessionId, isStreaming])
  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    return hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'
  }, [])

  const stopSpring = useCallback(() => {
    if (activeSpringCancelRef.current) {
      activeSpringCancelRef.current()
      activeSpringCancelRef.current = null
    }
  }, [])

  const clearInlineMotion = useCallback(() => {
    const clear = (el: HTMLElement | null, props: Array<'transform' | 'opacity'> = ['transform', 'opacity']) => {
      if (!el) return
      for (const prop of props) el.style[prop] = ''
    }
    clear(composerWrapRef.current, ['transform'])
    clear(composerCardRef.current, ['transform'])
    clear(chatPaneRef.current, ['transform', 'opacity'])
    clear(headerRef.current, ['transform', 'opacity'])
    clear(heroRef.current, ['transform', 'opacity'])
    clear(shortcutsRef.current, ['transform', 'opacity'])
    clear(lowerGridRef.current, ['transform', 'opacity'])
    liveComposerOffsetRef.current = 0
    liveComposerVelRef.current = 0
  }, [])

  const clearTimers = useCallback(() => {
    if (expandSnapTimer.current !== undefined) { window.clearTimeout(expandSnapTimer.current); expandSnapTimer.current = undefined }
    if (collapseSnapTimer.current !== undefined) { window.clearTimeout(collapseSnapTimer.current); collapseSnapTimer.current = undefined }
    if (overlayTimer.current !== undefined) { window.clearTimeout(overlayTimer.current); overlayTimer.current = undefined }
  }, [])

  useEffect(() => () => {
    clearTimers()
    stopSpring()
  }, [clearTimers, stopSpring])

  /**
   * Apply rubber-band displacement directly to DOM elements during an active pull gesture
   * (zero React state churn during wheel/touch ticks).
   */
  const applyExpandPullVisuals = useCallback((pull: number) => {
    const offset = appleRubberBand(pull, 110, 0.55)
    const ratio = clamp(pull / EXPAND_PULL_THRESHOLD, 0, 1.35)
    liveComposerOffsetRef.current = offset * 0.42
    if (composerWrapRef.current) {
      const scale = 1 + Math.min(0.014, offset * 0.00024)
      composerWrapRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(offset * 0.42).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        : ''
    }
    if (heroRef.current) {
      heroRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(-offset * 0.42).toFixed(2)}px, 0) scale(${(1 - Math.min(0.04, ratio * 0.032)).toFixed(4)})`
        : ''
      heroRef.current.style.opacity = offset > 0 ? String(Math.max(0.22, 1 - ratio * 0.62)) : ''
    }
    if (shortcutsRef.current) {
      shortcutsRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(offset * 0.55).toFixed(2)}px, 0)`
        : ''
      shortcutsRef.current.style.opacity = offset > 0 ? String(Math.max(0.18, 1 - ratio * 0.78)) : ''
    }
    if (lowerGridRef.current) {
      lowerGridRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(offset * 0.3).toFixed(2)}px, 0)`
        : ''
      lowerGridRef.current.style.opacity = offset > 0 ? String(Math.max(0.25, 1 - ratio * 0.65)) : ''
    }
    const cards = stackRef.current?.querySelectorAll<HTMLElement>('.bmh-stack-card')
    if (cards && cards.length) {
      cards.forEach((card, idx) => {
        const depth = cards.length - 1 - idx
        const baseLift = 12 + depth * 11
        const pullLift = offset * (0.48 + depth * 0.36)
        const baseScale = 1 - depth * 0.02
        const pullScale = Math.min(0.025, ratio * 0.014)
        card.style.transform = `translate3d(0, ${-(baseLift + pullLift).toFixed(2)}px, 0) scale(${(baseScale + pullScale).toFixed(4)})`
      })
    }
  }, [])

  const applyCollapsePullVisuals = useCallback((pull: number) => {
    const offset = appleRubberBand(pull, 88, 0.55)
    const ratio = clamp(pull / COLLAPSE_PULL_THRESHOLD, 0, 1.35)
    liveComposerOffsetRef.current = -offset * 0.52
    if (composerWrapRef.current) {
      const scale = 1 - Math.min(0.016, ratio * 0.012)
      composerWrapRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(-offset * 0.52).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        : ''
    }
    if (chatPaneRef.current) {
      const scale = 1 - Math.min(0.028, ratio * 0.022)
      chatPaneRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(-offset * 0.62).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        : ''
      chatPaneRef.current.style.opacity = offset > 0 ? String(Math.max(0.76, 1 - ratio * 0.18)) : ''
    }
    if (headerRef.current) {
      headerRef.current.style.transform = offset > 0
        ? `translate3d(0, ${(-offset * 0.25).toFixed(2)}px, 0)`
        : ''
    }
  }, [])

  const snapBackExpandPull = useCallback((releaseVelocity = 0) => {
    const fromPull = expandPullRef.current
    expandPullRef.current = 0
    setExpandPull(0)
    if (fromPull <= 0.5) {
      clearInlineMotion()
      return
    }
    if (prefersReducedMotion()) {
      clearInlineMotion()
      return
    }
    stopSpring()
    setTransitioning(true)
    activeSpringCancelRef.current = runAppleSpring({
      from: fromPull,
      to: 0,
      velocity: clamp(releaseVelocity, -900, 900),
      config: APPLE_SPRING_PRESETS.snapBack,
      onFrame: (value, velocity) => {
        // Allow genuine negative overshoot during snap-back bounce!
        const offset = appleRubberBand(value, 110, 0.55)
        liveComposerOffsetRef.current = offset * 0.42
        liveComposerVelRef.current = velocity * 0.42
        if (composerWrapRef.current) {
          const scale = 1 + clamp(offset * 0.00024, -0.014, 0.014)
          composerWrapRef.current.style.transform = `translate3d(0, ${(offset * 0.42).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        }
        if (heroRef.current) {
          heroRef.current.style.transform = `translate3d(0, ${(-offset * 0.42).toFixed(2)}px, 0)`
          heroRef.current.style.opacity = String(clamp(1 - (value / EXPAND_PULL_THRESHOLD) * 0.62, 0.22, 1))
        }
        if (shortcutsRef.current) {
          shortcutsRef.current.style.transform = `translate3d(0, ${(offset * 0.55).toFixed(2)}px, 0)`
          shortcutsRef.current.style.opacity = String(clamp(1 - (value / EXPAND_PULL_THRESHOLD) * 0.78, 0.18, 1))
        }
        if (lowerGridRef.current) {
          lowerGridRef.current.style.transform = `translate3d(0, ${(offset * 0.3).toFixed(2)}px, 0)`
          lowerGridRef.current.style.opacity = String(clamp(1 - (value / EXPAND_PULL_THRESHOLD) * 0.65, 0.25, 1))
        }
        const cards = stackRef.current?.querySelectorAll<HTMLElement>('.bmh-stack-card')
        if (cards && cards.length) {
          cards.forEach((card, idx) => {
            const depth = cards.length - 1 - idx
            const baseLift = 12 + depth * 11
            const pullLift = offset * (0.48 + depth * 0.36)
            const baseScale = 1 - depth * 0.02
            card.style.transform = `translate3d(0, ${-(baseLift + pullLift).toFixed(2)}px, 0) scale(${baseScale.toFixed(4)})`
          })
        }
      },
      onComplete: () => {
        activeSpringCancelRef.current = null
        clearInlineMotion()
        const cards = stackRef.current?.querySelectorAll<HTMLElement>('.bmh-stack-card')
        cards?.forEach(card => { card.style.transform = '' })
        setTransitioning(false)
      },
    })
  }, [clearInlineMotion, stopSpring])

  const snapBackCollapsePull = useCallback((releaseVelocity = 0) => {
    const fromPull = collapsePullRef.current
    collapsePullRef.current = 0
    setCollapsePull(0)
    if (fromPull <= 0.5) {
      clearInlineMotion()
      return
    }
    if (prefersReducedMotion()) {
      clearInlineMotion()
      return
    }
    stopSpring()
    setTransitioning(true)
    activeSpringCancelRef.current = runAppleSpring({
      from: fromPull,
      to: 0,
      velocity: clamp(releaseVelocity, -900, 900),
      config: APPLE_SPRING_PRESETS.snapBack,
      onFrame: (value, velocity) => {
        const offset = appleRubberBand(value, 88, 0.55)
        liveComposerOffsetRef.current = -offset * 0.52
        liveComposerVelRef.current = -velocity * 0.52
        if (composerWrapRef.current) {
          const scale = 1 - clamp(offset * 0.00022, -0.014, 0.016)
          composerWrapRef.current.style.transform = `translate3d(0, ${(-offset * 0.52).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        }
        if (chatPaneRef.current) {
          const scale = 1 - clamp(offset * 0.00032, -0.012, 0.028)
          chatPaneRef.current.style.transform = `translate3d(0, ${(-offset * 0.62).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
          chatPaneRef.current.style.opacity = String(clamp(1 - (value / COLLAPSE_PULL_THRESHOLD) * 0.18, 0.76, 1))
        }
        if (headerRef.current) {
          headerRef.current.style.transform = `translate3d(0, ${(-offset * 0.25).toFixed(2)}px, 0)`
        }
      },
      onComplete: () => {
        activeSpringCancelRef.current = null
        clearInlineMotion()
        setTransitioning(false)
      },
    })
  }, [clearInlineMotion, stopSpring])

  const openChat = useCallback((gestureVelocity = 0) => {
    clearTimers()
    // Capture the composer's live screen coordinate (including any rubber-band / mid-flight spring!)
    const fromTop = composerWrapRef.current?.getBoundingClientRect().top ?? 0
    const initialVelocity = liveComposerVelRef.current + clamp(gestureVelocity, 0, 900)
    stopSpring()
    expandPullRef.current = 0
    collapsePullRef.current = 0
    setExpandPull(0)
    setCollapsePull(0)
    setCollapsingOverlay(false)
    stickBottomRef.current = true
    pendingFlipRef.current = prefersReducedMotion()
      ? null
      : { direction: 'expand', fromTop, initialVelocity }
    setTransitioning(!prefersReducedMotion())
    setExpanded(true)
    if (rootRef.current) rootRef.current.scrollTop = 0
    void onEnsureReady?.()
  }, [clearTimers, onEnsureReady, stopSpring])

  const collapseHome = useCallback((gestureVelocity = 0) => {
    clearTimers()
    // Capture the composer's exact live screen coordinate at the bottom dock!
    const fromTop = composerWrapRef.current?.getBoundingClientRect().top ?? 0
    const initialVelocity = liveComposerVelRef.current + clamp(-gestureVelocity, -900, 0)
    stopSpring()
    expandPullRef.current = 0
    collapsePullRef.current = 0
    setExpandPull(0)
    setCollapsePull(0)
    const reduced = prefersReducedMotion()
    pendingFlipRef.current = reduced
      ? null
      : { direction: 'collapse', fromTop, initialVelocity }
    setExpanded(false)
    if (reduced) {
      setCollapsingOverlay(false)
      setTransitioning(false)
      clearInlineMotion()
      return
    }
    setTransitioning(true)
    setCollapsingOverlay(true)
    overlayTimer.current = window.setTimeout(() => {
      overlayTimer.current = undefined
      setCollapsingOverlay(false)
    }, COLLAPSE_OVERLAY_MS)
  }, [clearInlineMotion, clearTimers, stopSpring])

  /**
   * True Apple FLIP layout animation: executes synchronously BEFORE browser paint
   * right after `expanded` switches, so the composer card NEVER jumps — it physically
   * glides from its exact previous coordinate to its new coordinate on an underdamped
   * spring oscillator with visible bounce & settle!
   */
  useLayoutEffect(() => {
    const flip = pendingFlipRef.current
    if (!flip) return
    pendingFlipRef.current = null

    const wrap = composerWrapRef.current
    if (!wrap) {
      setTransitioning(false)
      setCollapsingOverlay(false)
      return
    }

    // Measure where the composer card NOW sits in its destination layout
    const prevTransform = wrap.style.transform
    wrap.style.transform = ''
    const toTop = wrap.getBoundingClientRect().top
    const deltaY = flip.fromTop - toTop

    // Skip in headless/jsdom environments where layout rects are 0
    if (Math.abs(deltaY) < 4) {
      wrap.style.transform = prevTransform
      setTransitioning(false)
      return
    }

    // Immediately place the composer at its exact old visual coordinate (zero jump!)
    wrap.style.transform = `translate3d(0, ${deltaY.toFixed(2)}px, 0)`
    liveComposerOffsetRef.current = deltaY

    const isExpand = flip.direction === 'expand'
    const config = isExpand ? APPLE_SPRING_PRESETS.expand : APPLE_SPRING_PRESETS.collapse
    // Give a gentle directional velocity nudge so the bounce reads clearly like an iOS sheet!
    const nudge = isExpand ? 180 : -220
    const v0 = clamp(flip.initialVelocity + nudge, -1400, 1400)

    if (isExpand) {
      // Seed chat pane & header from slightly tucked-in positions before paint
      if (chatPaneRef.current) {
        chatPaneRef.current.style.opacity = '0'
        chatPaneRef.current.style.transform = `translate3d(0, ${(deltaY * -0.18).toFixed(2)}px, 0) scale(0.96)`
      }
      if (headerRef.current) {
        headerRef.current.style.opacity = '0'
        headerRef.current.style.transform = 'translate3d(0, -16px, 0)'
      }
    } else {
      // Seed resting Home elements softly behind the flying composer card
      if (heroRef.current) {
        heroRef.current.style.opacity = '0'
        heroRef.current.style.transform = 'translate3d(0, -22px, 0) scale(0.97)'
      }
      if (shortcutsRef.current) {
        shortcutsRef.current.style.opacity = '0'
        shortcutsRef.current.style.transform = 'translate3d(0, 26px, 0)'
      }
      if (lowerGridRef.current) {
        lowerGridRef.current.style.opacity = '0'
        lowerGridRef.current.style.transform = 'translate3d(0, 32px, 0)'
      }
      const cards = stackRef.current?.querySelectorAll<HTMLElement>('.bmh-stack-card')
      cards?.forEach(card => {
        card.style.opacity = '0'
        card.style.transform = 'translate3d(0, 18px, 0) scale(0.92)'
      })
    }

    stopSpring()
    activeSpringCancelRef.current = runAppleSpring({
      from: deltaY,
      to: 0,
      velocity: v0,
      config,
      onFrame: (y, velocity, rawProgress) => {
        liveComposerOffsetRef.current = y
        liveComposerVelRef.current = velocity

        // Subtle elastic stretch/squash along the motion axis (classic Apple feel!)
        const p = rawProgress // Can overshoot > 1.0!
        const overshoot = Math.max(0, p - 1)
        const scale = isExpand
          ? 1 + clamp((1 - p) * 0.025, -0.012, 0.025) - overshoot * 0.018
          : 1 - clamp((1 - p) * 0.02, -0.015, 0.02) + overshoot * 0.02
        wrap.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`

        const clampedP = clamp(p, 0, 1)
        if (isExpand) {
          if (chatPaneRef.current) {
            const paneAlpha = clamp((p - 0.12) / 0.65, 0, 1)
            const paneY = (1 - p) * 32
            const paneScale = 0.96 + p * 0.04
            chatPaneRef.current.style.opacity = paneAlpha.toFixed(3)
            chatPaneRef.current.style.transform = `translate3d(0, ${paneY.toFixed(2)}px, 0) scale(${paneScale.toFixed(4)})`
          }
          if (headerRef.current) {
            const headerAlpha = clamp((p - 0.08) / 0.55, 0, 1)
            headerRef.current.style.opacity = headerAlpha.toFixed(3)
            headerRef.current.style.transform = `translate3d(0, ${((1 - p) * -18).toFixed(2)}px, 0)`
          }
        } else {
          // Exiting chat pane & header fade smoothly away while composer flies UP to center
          if (chatPaneRef.current) {
            const exitFade = clamp(1 - clampedP * 1.45, 0, 1)
            const exitY = clampedP * 42
            const exitScale = 1 - clampedP * 0.05
            chatPaneRef.current.style.opacity = exitFade.toFixed(3)
            chatPaneRef.current.style.transform = `translate3d(0, ${exitY.toFixed(2)}px, 0) scale(${exitScale.toFixed(4)})`
          }
          if (headerRef.current) {
            const exitFade = clamp(1 - clampedP * 1.7, 0, 1)
            headerRef.current.style.opacity = exitFade.toFixed(3)
            headerRef.current.style.transform = `translate3d(0, ${(-clampedP * 18).toFixed(2)}px, 0)`
          }
          // Resting Home elements rise softly into place right behind the flying composer!
          if (heroRef.current) {
            const heroP = clamp((p - 0.18) / 0.72, 0, 1.12)
            heroRef.current.style.opacity = clamp((p - 0.18) / 0.62, 0, 1).toFixed(3)
            heroRef.current.style.transform = `translate3d(0, ${((1 - heroP) * -22).toFixed(2)}px, 0) scale(${(0.97 + heroP * 0.03).toFixed(4)})`
          }
          if (shortcutsRef.current) {
            const shortP = clamp((p - 0.24) / 0.7, 0, 1.12)
            shortcutsRef.current.style.opacity = clamp((p - 0.24) / 0.58, 0, 1).toFixed(3)
            shortcutsRef.current.style.transform = `translate3d(0, ${((1 - shortP) * 26).toFixed(2)}px, 0)`
          }
          if (lowerGridRef.current) {
            const gridP = clamp((p - 0.30) / 0.68, 0, 1.08)
            lowerGridRef.current.style.opacity = clamp((p - 0.30) / 0.58, 0, 1).toFixed(3)
            lowerGridRef.current.style.transform = `translate3d(0, ${((1 - gridP) * 30).toFixed(2)}px, 0)`
          }
          // Stacked cards fan out from behind the bouncing composer with depth stagger!
          const cards = stackRef.current?.querySelectorAll<HTMLElement>('.bmh-stack-card')
          if (cards && cards.length) {
            cards.forEach((card, idx) => {
              const depth = cards.length - 1 - idx
              const baseLift = 12 + depth * 11
              const baseScale = 1 - depth * 0.02
              const baseOpacity = Math.max(0.5, 0.98 - depth * 0.16)
              const delay = 0.26 + depth * 0.06
              const cardP = Math.max(0, (p - delay) / (1 - delay))
              // Let the cards overshoot upward slightly with the composer's bounce!
              const cardLift = -14 + (baseLift + 14) * Math.min(1.22, cardP)
              const cardScale = (baseScale - 0.08) + 0.08 * Math.min(1.06, cardP)
              card.style.opacity = (baseOpacity * clamp(cardP * 1.4, 0, 1)).toFixed(3)
              card.style.transform = `translate3d(0, ${(-cardLift).toFixed(2)}px, 0) scale(${cardScale.toFixed(4)})`
            })
          }
        }
      },
      onComplete: () => {
        activeSpringCancelRef.current = null
        clearInlineMotion()
        const cards = stackRef.current?.querySelectorAll<HTMLElement>('.bmh-stack-card')
        cards?.forEach(card => {
          card.style.transform = ''
          card.style.opacity = ''
        })
        setCollapsingOverlay(false)
        setTransitioning(false)
      },
    })
  }, [clearInlineMotion, expanded, stopSpring])

  useLayoutEffect(() => {
    const el = chatScrollRef.current
    if (!expanded || !el) {
      wasExpandedRef.current = false
      return
    }
    const justOpened = !wasExpandedRef.current
    wasExpandedRef.current = true
    if (justOpened || stickBottomRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [expanded, visibleMessages.length, isStreaming])

  const scheduleExpandSnap = useCallback(() => {
    if (expandSnapTimer.current !== undefined) window.clearTimeout(expandSnapTimer.current)
    expandSnapTimer.current = window.setTimeout(() => {
      expandSnapTimer.current = undefined
      const projected = expandPullRef.current + Math.max(0, appleProject(lastWheelSample.current.velocity, 0.992) * 0.14)
      if (expandPullRef.current >= EXPAND_PULL_THRESHOLD || projected >= EXPAND_PULL_THRESHOLD * 1.2) {
        openChat(lastWheelSample.current.velocity)
      } else {
        snapBackExpandPull(-lastWheelSample.current.velocity * 0.5)
      }
    }, SNAP_IDLE_MS)
  }, [openChat, snapBackExpandPull])

  const scheduleCollapseSnap = useCallback(() => {
    if (collapseSnapTimer.current !== undefined) window.clearTimeout(collapseSnapTimer.current)
    collapseSnapTimer.current = window.setTimeout(() => {
      collapseSnapTimer.current = undefined
      const projected = collapsePullRef.current + Math.max(0, appleProject(lastWheelSample.current.velocity, 0.992) * 0.14)
      if (collapsePullRef.current >= COLLAPSE_PULL_THRESHOLD || projected >= COLLAPSE_PULL_THRESHOLD * 1.2) {
        collapseHome(lastWheelSample.current.velocity)
      } else {
        snapBackCollapsePull(-lastWheelSample.current.velocity * 0.5)
      }
    }, SNAP_IDLE_MS)
  }, [collapseHome, snapBackCollapsePull])

  const handleRootWheel = (event: WheelEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('[role="listbox"], [role="menu"], .hl-select-popover')) return

    const now = performance.now()
    const dt = Math.max(8, now - (lastWheelSample.current.time || now - 16))
    const rawVel = (Math.abs(event.deltaY) / dt) * 1000
    lastWheelSample.current = { time: now, velocity: lastWheelSample.current.velocity * 0.4 + rawVel * 0.6 }

    if (!expanded) {
      const atTop = (rootRef.current?.scrollTop ?? 0) <= 2
      if (atTop && event.deltaY < 0) {
        event.preventDefault()
        stopSpring()
        const next = Math.max(0, expandPullRef.current + (-event.deltaY) * 0.78)
        expandPullRef.current = next
        setExpandPull(next)
        applyExpandPullVisuals(next)
        if (next >= EXPAND_PULL_THRESHOLD * 1.38) openChat(lastWheelSample.current.velocity)
        else scheduleExpandSnap()
      } else if (expandPullRef.current > 0 && event.deltaY > 0) {
        const next = Math.max(0, expandPullRef.current - event.deltaY * 0.9)
        expandPullRef.current = next
        setExpandPull(next)
        applyExpandPullVisuals(next)
        scheduleExpandSnap()
      }
      return
    }

    const scrollEl = chatScrollRef.current
    if (!scrollEl) return
    const distanceFromBottom = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight
    const atBottom = distanceFromBottom <= 6
    if (atBottom && event.deltaY > 0) {
      stopSpring()
      const next = Math.max(0, collapsePullRef.current + event.deltaY * 0.78)
      collapsePullRef.current = next
      setCollapsePull(next)
      applyCollapsePullVisuals(next)
      if (next >= COLLAPSE_PULL_THRESHOLD * 1.38) collapseHome(lastWheelSample.current.velocity)
      else scheduleCollapseSnap()
    } else if (collapsePullRef.current > 0 && event.deltaY < 0) {
      const next = Math.max(0, collapsePullRef.current + event.deltaY * 0.9)
      collapsePullRef.current = next
      setCollapsePull(next)
      applyCollapsePullVisuals(next)
      scheduleCollapseSnap()
    }
  }

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    const y = event.touches[0]?.clientY ?? null
    touchStartY.current = y
    lastTouchSample.current = y !== null ? { y, time: performance.now() } : null
    lastWheelSample.current = { time: performance.now(), velocity: 0 }
  }

  const handleTouchMove = (event: TouchEvent<HTMLElement>) => {
    if (touchStartY.current === null) return
    const y = event.touches[0]?.clientY
    if (y === undefined) return
    const now = performance.now()
    if (lastTouchSample.current) {
      const dt = Math.max(8, now - lastTouchSample.current.time)
      const instVel = (Math.abs(y - lastTouchSample.current.y) / dt) * 1000
      lastWheelSample.current = { time: now, velocity: lastWheelSample.current.velocity * 0.35 + instVel * 0.65 }
    }
    lastTouchSample.current = { y, time: now }

    const dy = y - touchStartY.current
    if (!expanded && dy > 0 && (rootRef.current?.scrollTop ?? 0) <= 2) {
      stopSpring()
      const next = Math.max(0, dy * 0.85)
      expandPullRef.current = next
      setExpandPull(next)
      applyExpandPullVisuals(next)
    } else if (expanded && dy < 0) {
      const scrollEl = chatScrollRef.current
      if (!scrollEl) return
      const atBottom = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight <= 6
      if (atBottom) {
        stopSpring()
        const next = Math.max(0, (-dy) * 0.85)
        collapsePullRef.current = next
        setCollapsePull(next)
        applyCollapsePullVisuals(next)
      }
    }
  }

  const handleTouchEnd = () => {
    touchStartY.current = null
    lastTouchSample.current = null
    const vel = lastWheelSample.current.velocity
    if (!expanded) {
      if (expandPullRef.current >= EXPAND_PULL_THRESHOLD) openChat(vel)
      else snapBackExpandPull(-vel * 0.6)
    } else {
      if (collapsePullRef.current >= COLLAPSE_PULL_THRESHOLD) collapseHome(vel)
      else snapBackCollapsePull(-vel * 0.6)
    }
  }

  const handleChatScroll = () => {
    const el = chatScrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    stickBottomRef.current = distance <= 36
    if (distance > 12 && collapsePullRef.current > 0) {
      collapsePullRef.current = 0
      setCollapsePull(0)
      clearInlineMotion()
    }
  }

  const useSuggestion = (text: string) => {
    setDraft(current => current.trim() ? `${current}\n\n${text}` : text)
    composerCardRef.current?.querySelector<HTMLElement>('.composer-rich, textarea')?.focus()
  }

  const submit = async (intent?: ComposerIntent) => {
    const trimmed = draft.trim()
    if ((!trimmed && !files.length) || !bot || submittingRef.current || composingRef.current || command.busy || command.uncertain || command.confirmation) return
    if (composerApi && looksLikeSlashCommand(trimmed) && (!intent || intent.text.trim() !== trimmed)) {
      setSendError('请通过输入框重新确认这条命令或技能。')
      return
    }
    const body = intent?.kind === 'message' ? intent.body ?? trimmed : trimmed
    const submittedDraft = draft, submittedFiles = files
    lastIntent.current = intent
    submittingRef.current = true
    setSubmitting(true)
    setSendError('')
    setBusyNotice('')
    setNewCommandNotice(undefined)
    const sendOptions: ChatSendOptions = {
      ...(intent?.kind === 'command' ? { command: true } : {}),
      ...(intent?.kind === 'skill' ? { skill: true } : {}),
      ...(intent?.kind === 'prepared' ? { prepared: intent.prepared } : {}),
      ...(command.draftModel ? { model: command.draftModel } : {}),
      ...(command.draftReasoning ? { reasoning: command.draftReasoning } : {}),
      ...(command.draftSpeed ? { serviceTier: command.draftSpeed } : {}),
      ...(submittedFiles.length ? { attachments: submittedFiles } : {}),
    }
    if (!expanded) openChat()
    try {
      if (isStreaming && busyInput && !sendOptions.command && !sendOptions.skill && !sendOptions.prepared) {
        const notice = await busyInput.onSend(body, busyMode, sendOptions)
        if (notice) setBusyNotice(notice)
      } else if (Object.keys(sendOptions).length) {
        await onSend(body, sendOptions)
      } else {
        await onSend(body)
      }
      setDraft(current => current === submittedDraft ? '' : current)
      setFiles(current => current.filter(item => !submittedFiles.includes(item)))
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '发送失败，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const submitBusy = async (text: string, action: BusyMode) => {
    if (!busyInput || submittingRef.current || loading || command.busy) return
    const submittedDraft = draft, submittedFiles = files
    submittingRef.current = true
    setSubmitting(true)
    setSendError('')
    setBusyNotice('')
    try {
      const notice = await busyInput.onSend(text, action, submittedFiles.length ? { attachments: submittedFiles } : undefined)
      setDraft(current => current === submittedDraft ? '' : current)
      setFiles(current => current.filter(item => !submittedFiles.includes(item)))
      if (notice) setBusyNotice(notice)
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '没有送达正在进行的回复，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const runViewCommand = async (name: string, arg: string) => {
    if (!bot) throw new Error('请先等待主助手连接。')
    switch (name) {
      case '/stop':
        if (onSlashStop) return onSlashStop()
        if (!isStreaming) throw new Error('当前没有正在生成的回复。')
        onStop()
        break
      case '/timestamps': {
        const result = setMessageTimes(arg)
        if (!expanded) openChat()
        return result
      }
      case '/profile': {
        if (!profileOptions) throw new Error('请在 BOT 目录中选择新对话的助手。')
        const match = profileOptions.bots.find(row => row.id === arg)
        if (match) profileOptions.open(match)
        else setPicker(profilePicker(profileOptions.bots, arg, profileOptions.open))
        break
      }
      case '/resume': {
        if (!onOpenSession) throw new Error('请从对话列表选择要继续的会话。')
        const choices = recentSessions.filter(row => row.bot.id === bot.id && (!row.session.profile || row.session.profile === bot.id)).map(row => row.session)
        const choose = (session: SessionSummary) => onOpenSession(bot, session)
        const match = choices.find(item => item.id === arg)
        if (match) choose(match)
        else setPicker(resumePicker(choices, arg, choose))
        break
      }
      case '/branch': {
        if (arg) throw new Error('请直接发送 /branch，从最近一条已保存的回复创建分支。')
        if (isStreaming || !sessionId || !onBranch) throw new Error('请在已有会话中等待回复完成后再创建分支。')
        const last = [...messages].reverse().find(row => row.role === 'assistant' && row.text.trim() && !row.notice)
        if (!last?.rowId || last.streaming || last.toolResultOnly || last.contentRefused) throw new Error('当前会话还没有可分支的已保存回复。')
        const enter = await onBranch(bot.id, sessionId, last.rowId)
        if (!enter()) throw new Error('分支已创建，请在会话列表中打开。')
        break
      }
      default: throw new Error('日常对话暂不支持这个操作。')
    }
  }

  const handleNewCommand = (title?: string) => {
    setDraft('')
    setSendError('')
    lastIntent.current = undefined
    if (!expanded) openChat()
    setNewCommandNotice({ title })
  }

  const expandArmed = !expanded && expandPull >= EXPAND_PULL_THRESHOLD
  const collapseArmed = expanded && collapsePull >= COLLAPSE_PULL_THRESHOLD
  const showChatShell = expanded || collapsingOverlay
  const isPulling = expandPull > 0 || collapsePull > 0

  return (
    <section
      ref={rootRef}
      className={
        'bmh-root home-launcher'
        + (expanded ? ' is-expanded' : '')
        + (collapsingOverlay ? ' is-collapsing-overlay' : '')
        + (transitioning ? ' is-transitioning' : '')
        + (isPulling ? ' is-pulling' : '')
      }
      aria-label={expanded ? '日常对话' : '首页'}
      onWheel={handleRootWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {picker && <CommandDestination picker={picker} onClose={() => setPicker(undefined)} />}
      {/* Expanded Top Header (also stays as non-interactive fade-out overlay during collapse) */}
      <header
        ref={headerRef}
        className={
          'bmh-header'
          + (expanded ? ' is-visible' : collapsingOverlay ? ' is-exit-overlay' : '')
        }
        aria-hidden={!expanded}
      >
        <div className="bmh-header-title">
          <span className={'bmh-status-dot' + (isStreaming ? ' is-busy' : '')} aria-hidden="true" />
          <strong>日常对话</strong>
          <span className="bmh-header-sub">{isStreaming ? '回复中…' : '常驻主线'}</span>
        </div>
        <button type="button" className="bmh-collapse-btn" onClick={() => collapseHome()} disabled={!expanded}>
          <ArrowDown size={13} aria-hidden="true" />
          <span>收回首页</span>
        </button>
      </header>

      {/* Expanded Scrollable Chat Messages (middle flex region; absolute fade-out overlay during collapse!) */}
      <div
        ref={chatPaneRef}
        className={
          'bmh-chat-pane'
          + (expanded ? ' is-visible' : collapsingOverlay ? ' is-exit-overlay' : '')
        }
        aria-hidden={!expanded}
      >
        <div className="bmh-chat-scroll" ref={chatScrollRef} onScroll={handleChatScroll}>
          <div className="bmh-chat-scroll-inner">
            {hasOlder && (
              <button type="button" className="bmh-load-older" disabled={loadingOlder} onClick={() => void onLoadOlder?.()}>
                {loadingOlder ? '正在加载更早消息…' : '加载更早消息'}
              </button>
            )}
            {olderError && <p className="hl-chat-error" role="alert">{olderError}</p>}
            {loading && !visibleMessages.length && (
              <div className="bmh-chat-empty">正在载入对话记录…</div>
            )}
            {error && (
              <div className="hl-chat-error" role="alert">
                <span>{error}</span>
                {onRetry && <button type="button" onClick={onRetry}><RotateCcw size={13} /> 重试</button>}
              </div>
            )}
            {!loading && !error && !visibleMessages.length && (
              <div className="bmh-chat-empty">这里是你和助手的常驻主线，想到什么直接说。</div>
            )}
            {visibleMessages.length > 0 && (
              <MessageList showReasoning={command.showReasoning} messages={visibleMessages} bot={bot ?? undefined} running={isStreaming} />
            )}
          </div>
        </div>
        {expanded && collapsePull > 16 && (
          <div className={'bmh-collapse-pull-hint' + (collapseArmed ? ' is-armed' : '')} aria-live="polite">
            {collapseArmed ? '松开收回首页' : '继续下滑收回首页'}
          </div>
        )}
      </div>

      {/* Composer + Resting Home Content: FLIP-animated continuously between center and bottom dock! */}
      <div className="bmh-home-layer">
        <div className="bmh-launcher-inner">
          {!expanded && (
            <div ref={heroRef} className="bmh-hero">
              <h1>{greeting}，今天做点什么？</h1>
            </div>
          )}

          <div className="bmh-deck-region">
            {!expanded && hasHistory && (
              <>
                <button
                  type="button"
                  className={'bmh-scroll-hint' + (expandArmed ? ' is-armed' : '')}
                  onClick={() => openChat()}
                >
                  <ChevronUp size={14} aria-hidden="true" />
                  <span>{expandArmed ? '松开进入长对话' : '向上滚动展开历史对话'}</span>
                </button>

                <div ref={stackRef} className="bmh-stack" aria-label="最近对话卡片">
                  {stackMessages.map((msg, idx) => {
                    const depth = stackMessages.length - 1 - idx
                    const baseLift = 12 + depth * 11
                    const widthPct = 96 - depth * 4.5
                    const opacity = Math.max(0.5, 0.98 - depth * 0.16)
                    return (
                      <button
                        type="button"
                        key={msg.id}
                        className={'bmh-stack-card' + (depth > 0 ? ' is-back' : '')}
                        onClick={() => openChat()}
                        aria-label={`展开历史对话：${previewSnippet(msg)}`}
                        style={{
                          zIndex: stackMessages.length - depth,
                          width: `${widthPct}%`,
                          '--card-lift': `${-baseLift}px`,
                          '--card-scale': (1 - depth * 0.02).toFixed(3),
                          '--card-opacity': opacity.toFixed(3),
                        } as CSSProperties}
                      >
                        {depth === 0 && (
                          <>
                            <span className="bmh-stack-card-meta">
                              <span className={'bmh-stack-card-dot' + (msg.role === 'user' ? ' is-user' : '')} aria-hidden="true" />
                              <span>{msg.role === 'user' ? '我' : '助手'}</span>
                            </span>
                            <span className="bmh-stack-card-text">{previewSnippet(msg)}</span>
                          </>
                        )}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <div ref={composerWrapRef} className="bmh-composer-wrap">
            {expanded && pendingRequests}
            <SessionCommandStatus command={command} />
            {newCommandNotice && (
              <div className="bmh-notice-card" role="status">
                <p>
                  <strong>/new 未重置常驻主线：</strong>
                  首页「日常对话」是桌面与宠物共用的唯一主线（Bot Chat），为保留连续记忆不会被 <code>/new</code> 清空。如需重新开始，可以新建普通对话，或输入 <code>/compress</code> 压缩上下文。
                </p>
                <div className="bmh-notice-actions">
                  {onOpenNewSession && (
                    <button type="button" className="bmh-notice-primary" onClick={() => { setNewCommandNotice(undefined); onOpenNewSession(newCommandNotice.title) }}>
                      {newCommandNotice.title ? `新建普通对话「${newCommandNotice.title}」` : '新建普通对话'}
                    </button>
                  )}
                  <button type="button" onClick={() => setNewCommandNotice(undefined)}>知道了</button>
                </div>
              </div>
            )}
            {expanded && <ComposerStatusStack backgroundWork={backgroundWork} />}
            {expanded && busyInput && (
              <ComposerQueue
                items={busyInput.queue}
                running={isStreaming}
                actions={busyInput.actions}
              />
            )}
            {expanded && busyNotice && <p className="composer-command-notice" role="status">{busyNotice}</p>}

            <div className="bmh-composer-card" ref={composerCardRef}>
              {composerApi ? (
                <ChatComposer
                  attachments={files}
                  onAttachmentsChange={setFiles}
                  history={history}
                  onBusySend={busyInput ? submitBusy : undefined}
                  queued={busyInput?.queue}
                  onViewCommand={runViewCommand}
                  busyMode={busyMode}
                  awaitingInput={busyInput?.awaitingInput}
                  onSystemNotice={onSystemNotice}
                  controls={request && bot ? <ComposerSettings request={request} profile={bot.id} sessionId={runtimeSessionId} existingSession={Boolean(sessionId)} command={command} disabled={Boolean(loading) || submitting} running={isStreaming} /> : undefined}
                  value={draft}
                  onChange={setDraft}
                  onSubmit={submit}
                  onStop={onStop}
                  onNewSession={handleNewCommand}
                  onModelCommand={command.runModel}
                  onReasoningCommand={command.runReasoning}
                  context={{ profile, sessionId: runtimeSessionId, newSession: !sessionId }}
                  api={composerApi}
                  isStreaming={isStreaming}
                  disabled={!bot || Boolean(loading) || command.uncertain}
                  submitting={submitting || command.busy}
                  ariaLabel="常驻对话输入"
                  placeholder="说说你想完成什么，或者直接丢一段想法进来…"
                />
              ) : (
                <>
                  <textarea
                    aria-label="常驻对话输入"
                    value={draft}
                    disabled={submitting || !bot}
                    onChange={event => setDraft(event.target.value)}
                    onCompositionStart={() => { composingRef.current = true }}
                    onCompositionEnd={() => { composingRef.current = false }}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composingRef.current) {
                        event.preventDefault()
                        void submit()
                      }
                    }}
                    placeholder="说说你想完成什么…"
                    rows={expanded ? 2 : 3}
                  />
                  <div className="home-composer-fallback-footer">
                    <button
                      className="send-button home-send"
                      onClick={() => void submit()}
                      disabled={!draft.trim() || !bot || submitting}
                      aria-label="发送"
                    >
                      {submitting ? <LoaderCircle size={17} className="hl-chat-spinner" /> : <ArrowRight size={17} />}
                    </button>
                  </div>
                </>
              )}
            </div>

            {sendError && (
              <div className="hl-chat-error bmh-send-error" role="alert">
                <span>{sendError}</span>
                <button
                  type="button"
                  onClick={() => void submit(lastIntent.current?.text.trim() === draft.trim() ? lastIntent.current : undefined)}
                  disabled={submitting || (!draft.trim() && !files.length) || !bot}
                >
                  <RotateCcw size={13} /> 重试
                </button>
              </div>
            )}

            {!expanded && (
              <div ref={shortcutsRef} className="home-shortcuts">
                {draft.trim() && <span className="home-shortcuts-label">追加：</span>}
                <button type="button" disabled={submitting} onClick={() => useSuggestion('帮我梳理一个新项目的执行计划')}>
                  <Sparkles size={13} aria-hidden="true" /><span>梳理一个新项目</span>
                </button>
                <button type="button" disabled={submitting} onClick={() => useSuggestion('帮我检查当前项目的进展和下一步')}>
                  <FolderKanban size={13} aria-hidden="true" /><span>检查项目进展</span>
                </button>
                <button type="button" disabled={submitting} onClick={() => useSuggestion('帮我总结最近的工作内容')}>
                  <MessageSquare size={13} aria-hidden="true" /><span>总结最近工作</span>
                </button>
              </div>
            )}
          </div>

          {/* Exact original Home lower grid (常用项目 / 最近对话), untouched! */}
          {!expanded && (
            <div ref={lowerGridRef} className="home-lower-grid bmh-home-lower">
              <section>
                <div className="home-section-head">
                  <h2>常用项目</h2>
                  {activeProjects.length > 0 && <span>{activeProjects.length}</span>}
                </div>
                {activeProjects.length > 0 ? (
                  <div className="home-project-list">
                    {activeProjects.slice(0, 4).map(project => (
                      <button
                        type="button"
                        key={`${project.ownerProfile ?? ''}:${project.id}`}
                        onClick={() => onOpenProject?.(project)}
                        title={project.primaryPath || undefined}
                      >
                        <span
                          className="home-project-icon"
                          style={{ '--prj-color': project.color || 'var(--accent)' } as CSSProperties}
                          aria-hidden="true"
                        >
                          <FolderKanban size={16} />
                        </span>
                        <span className="home-row-copy">
                          <strong>{project.name}</strong>
                          <small>{projectSubtitle(project, bots)}</small>
                        </span>
                        <ArrowRight size={14} className="home-row-arrow" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="home-empty-hint">还没有项目，可以直接在上方开始对话</p>
                )}
              </section>

              <section>
                <div className="home-section-head">
                  <h2>最近对话</h2>
                  {recentSessions.length > 0 && <span>{recentSessions.length}</span>}
                </div>
                {recentSessions.length > 0 ? (
                  <div className="home-session-list">
                    {recentSessions.slice(0, 4).map(({ bot: itemBot, session }) => {
                      const when = formatRelativeTime(session.lastActive || session.startedAt)
                      return (
                        <button
                          type="button"
                          key={`${itemBot.id}:${session.id}`}
                          onClick={() => onOpenSession?.(itemBot, session)}
                        >
                          <BotAvatar bot={itemBot} size={34} showOnline={false} />
                          <span className="home-row-copy">
                            <span className="home-row-title-line">
                              <strong>{session.title}</strong>
                              {when && <time>{when}</time>}
                            </span>
                            <small>{itemBot.name} · {session.preview || '继续对话'}</small>
                          </span>
                          <ArrowRight size={14} className="home-row-arrow" aria-hidden="true" />
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="home-empty-hint">还没有最近对话，在上方输入想法即可开始</p>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Accessibility note: showChatShell keeps chat chrome semantics explicit */}
      {showChatShell ? null : null}
    </section>
  )
}

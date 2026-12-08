import { useCallback, useSyncExternalStore } from 'react'
import type { DraftAttachment } from '../../features/chat-composer/attachments'

export type DraftIdentity =
  | { kind: 'session'; profile: string; sessionId?: string; scope?: string }
  | { kind: 'group'; profile: string; roomId: string }
type DraftEntry = { text: string; revision: number }

// Ephemeral composer text only. Never cache Hermes messages or write browser storage.
const entries = new Map<string, DraftEntry>()
// Picked files live beside their draft: same identity, same lifetime, never persisted.
const NO_ATTACHMENTS: DraftAttachment[] = []
const attachments = new Map<string, DraftAttachment[]>()
function putAttachments(key: string, next: DraftAttachment[]) {
  if (deletedSessionKeys.has(key)) return
  if (next.length) attachments.set(key, next)
  else attachments.delete(key)
}
const deletedSessionKeys = new Set<string>()
const listeners = new Set<() => void>()
let generation = 0
let revision = 0
const emitChange = () => { for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const sessionKey = (profile: string, sessionId?: string, scope?: string) => JSON.stringify(
  !sessionId && scope ? ['session', profile, null, scope] : ['session', profile, sessionId ?? null]
)
const identityKey = (identity: DraftIdentity) => identity.kind === 'session'
  ? sessionKey(identity.profile, identity.sessionId, identity.scope)
  : JSON.stringify(['group', identity.profile, identity.roomId])

/** Prepare an insertion before asynchronous native checks; never revive another login's draft. */
export function prepareDraftInsertion(identity: DraftIdentity): (text: string | ((current: string) => string)) => boolean {
  const key = identityKey(identity), capturedGeneration = generation
  return text => {
    if (capturedGeneration !== generation || deletedSessionKeys.has(key)) return false
    const current = entries.get(key)?.text ?? ''
    const next = typeof text === 'function' ? text(current) : current ? `${current}${/\s$/.test(current) ? '' : '\n'}${text}` : text
    if (!next.trim() || next === current) return false
    entries.set(key, { text: next, revision: ++revision })
    emitChange()
    return true
  }
}

/**
 * Change a new draft's recipient only after its route change has been accepted.
 * An existing destination draft is restored, never replaced or silently merged.
 * Both snapshots are fenced so a later edit or login cannot move stale text.
 */
export function prepareNewDraftRecipientChange(fromProfile: string, toProfile: string, scope?: string) {
  const sourceKey = sessionKey(fromProfile, undefined, scope)
  const targetKey = sessionKey(toProfile, undefined, scope)
  const source = entries.get(sourceKey), target = entries.get(targetKey)
  const capturedGeneration = generation
  const isCurrent = () => capturedGeneration === generation
    && entries.get(sourceKey)?.revision === source?.revision
    && entries.get(targetKey)?.revision === target?.revision
  return {
    restoresExisting: Boolean(target?.text),
    isCurrent,
    commit: () => {
      if (!isCurrent()) return false
      // Picked files follow the recipient unless the destination already holds its own.
      const files = attachments.get(sourceKey)
      if (sourceKey !== targetKey && files && !attachments.has(targetKey) && !target) {
        attachments.set(targetKey, files)
        attachments.delete(sourceKey)
        if (!source) emitChange()
      }
      if (sourceKey === targetKey || target || !source) return true
      entries.set(targetKey, { text: source.text, revision: ++revision })
      entries.delete(sourceKey)
      emitChange()
      return true
    },
  }
}
function clearIfUnchanged(key: string, submitted: DraftEntry | undefined) {
  const submittedGeneration = generation
  return () => {
    if (!submitted || submittedGeneration !== generation || entries.get(key)?.revision !== submitted.revision) return
    entries.delete(key)
    emitChange()
  }
}

/** Call when signing out or invalidating the authenticated identity. */
export function clearConversationDrafts(): void {
  generation++
  entries.clear()
  attachments.clear()
  deletedSessionKeys.clear()
  emitChange()
}

/** Clear only acknowledged deleted sessions, preserving other BOTs, groups and new-chat drafts. */
export function clearConversationDraftsForSessions(profile: string, ids: string[]): void {
  for (const id of ids) {
    if (!id) continue
    const key = sessionKey(profile, id)
    deletedSessionKeys.add(key)
    entries.delete(key)
    attachments.delete(key)
  }
  emitChange()
}

/** Preserve the Home composer's submitted text in its newly created session. */
export function stageConversationDraft(profile: string, storedId: string, text: string, files: DraftAttachment[] = NO_ATTACHMENTS): () => void {
  const key = sessionKey(profile, storedId)
  if (!text && !files.length || entries.has(key) || deletedSessionKeys.has(key)) return () => undefined
  const staged = text ? { text, revision: ++revision } : undefined
  if (staged) entries.set(key, staged)
  putAttachments(key, files)
  const clearText = clearIfUnchanged(key, staged)
  const stagedGeneration = generation
  emitChange()
  return () => {
    if (stagedGeneration === generation) removeAttachments(key, files)
    clearText()
  }
}
function removeAttachments(key: string, sent: DraftAttachment[]) {
  const current = attachments.get(key)
  if (!current || !sent.length) return
  const ids = new Set(sent.map(item => item.id))
  putAttachments(key, current.filter(item => !ids.has(item.id)))
  emitChange()
}

/**
 * Capture before awaiting profile cwd or session creation. Later edits to the
 * new-conversation draft belong to the user and must not move with this send.
 */
export function captureNewConversationDraft(profile: string, submittedText: string, scope?: string): (storedId: string) => () => void {
  const sourceKey = sessionKey(profile, undefined, scope)
  const capturedSource = entries.get(sourceKey)
  const capturedFiles = attachments.get(sourceKey)
  const capturedGeneration = generation
  return storedId => {
    // Never stage an old account's text after sign-out, nor replace a draft that
    // already belongs to the destination. New session IDs should be unique.
    if (capturedGeneration !== generation || !submittedText && !capturedFiles || entries.has(sessionKey(profile, storedId)) || deletedSessionKeys.has(sessionKey(profile, storedId))) return () => undefined
    if (capturedSource && entries.get(sourceKey)?.revision === capturedSource.revision) entries.delete(sourceKey)
    const files = capturedFiles && attachments.get(sourceKey) === capturedFiles ? capturedFiles : NO_ATTACHMENTS
    if (files.length) attachments.delete(sourceKey)
    return stageConversationDraft(profile, storedId, submittedText, files)
  }
}

/** Immediate migration helper; asynchronous creation must use capture first. */
export function moveNewConversationDraft(profile: string, storedId: string): () => void {
  const source = entries.get(sessionKey(profile))
  return source ? captureNewConversationDraft(profile, source.text)(storedId) : () => undefined
}

/** Session IDs are the stored/native IDs, not the active Gateway runtime IDs. */
export function useConversationDraft(identity: DraftIdentity) {
  const key = identityKey(identity)
  const snapshot = useCallback(() => entries.get(key)?.text ?? '', [key])
  const draft = useSyncExternalStore(subscribe, snapshot, () => '')
  const setDraft = useCallback((text: string) => {
    if (deletedSessionKeys.has(key)) return
    if (text === (entries.get(key)?.text ?? '')) return
    if (text) entries.set(key, { text, revision: ++revision })
    else entries.delete(key)
    emitChange()
  }, [key])

  // Capture before awaiting a send. A late success can only clear its original
  // unchanged draft, even after navigation, another edit, or a sign-out/sign-in.
  const beginSubmission = useCallback(() => {
    return clearIfUnchanged(key, entries.get(key))
  }, [key])

  const files = useSyncExternalStore(subscribe, useCallback(() => attachments.get(key) ?? NO_ATTACHMENTS, [key]), () => NO_ATTACHMENTS)
  const setFiles = useCallback((next: DraftAttachment[]) => { putAttachments(key, next); emitChange() }, [key])
  /** After an accepted send: drop only what was sent, keeping files added meanwhile. */
  const dropFiles = useCallback((sent: DraftAttachment[]) => removeAttachments(key, sent), [key])

  return { draft, setDraft, beginSubmission, files, setFiles, dropFiles }
}

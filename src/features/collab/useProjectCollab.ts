/**
 * React hook connecting a bound project Markdown file to the DayDayOS Hub Y.js collab gateway.
 *
 * Design:
 * - Opt-in & strictly non-invasive: unbound projects, disabled collab, offline servers, or auth
 *   errors silently stay in pure local editing mode with zero WS traffic and zero data loss.
 * - Uses existing `fetchProjectHubBinding` and `mintProjectHubSyncTicket` endpoints only.
 * - Reconstructs disk Markdown from `Y.Map('properties')` + `Y.Text('body')` and debounces flushes
 *   through `LiveFileSync.replace` while respecting `TextFormat` (CRLF/BOM) and preventing echoes.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchProjectHubBinding, mintProjectHubSyncTicket, type ProjectSyncTicket } from '../hub/service'
import { contentHash } from '../live-file/shadow-store'
import { splitLosslessFrontMatter } from '../live-file/structured-merge'
import type { LiveFileSync } from '../live-file/sync-engine'
import { detectTextFormat, toDiskText, toEditorText } from '../live-file/text-format'
import { YjsCollabDoc, type CollabPeer, type CollabSyncStatus } from './yjs-collab-doc'

export type UseProjectCollabOptions = {
  owner?: string
  projectId?: string
  filePath: string
  docId?: string
  active: boolean
  enabled: boolean
  engine: LiveFileSync | null
  readCurrentText: () => string
  userName?: string
  WebSocketPolyfill?: unknown
  /** Debounce interval before flushing remote Y.js edits back to local disk (default 600ms). */
  flushDebounceMs?: number
}

export type ProjectCollabState = {
  active: boolean
  status: CollabSyncStatus | 'disabled'
  readOnly: boolean
  peers: CollabPeer[]
  doc: YjsCollabDoc | null
  roomId: string | null
  role: string | null
  userName: string | null
  reconnect: () => void
}

const DISABLED_STATE: Omit<ProjectCollabState, 'reconnect'> = {
  active: false,
  status: 'disabled',
  readOnly: false,
  peers: [],
  doc: null,
  roomId: null,
  role: null,
  userName: null,
}

const DEFAULT_FLUSH_DEBOUNCE_MS = 600

export function wsUrlToHttpBase(wsUrl: string): string {
  const url = new URL(wsUrl)
  if (url.protocol === 'ws:') url.protocol = 'http:'
  else if (url.protocol === 'wss:') url.protocol = 'https:'
  url.pathname = url.pathname.replace(/\/ws\/?$/, '')
  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/+$/, '')
}

/** Extract canonical LF `body` and string `properties` from a local disk Markdown file. */
export function parseMarkdownForCollabSeed(diskText: string): {
  body: string
  properties: Record<string, string>
  markdown: string
} {
  const format = detectTextFormat(diskText)
  const editorText = toEditorText(diskText, format)
  const parsed = splitLosslessFrontMatter(editorText)
  if (!parsed) {
    return { body: editorText, properties: {}, markdown: editorText }
  }
  const properties: Record<string, string> = {}
  for (const entry of parsed.entries) {
    const clean = entry.raw.replace(/\r?\n$/, '')
    const colonIdx = clean.indexOf(':')
    if (colonIdx === -1) continue
    const tail = clean.slice(colonIdx + 1)
    properties[entry.key] = tail.startsWith('\n') ? tail : tail.replace(/^[ \t]+/, '')
  }
  return {
    body: parsed.body,
    properties,
    markdown: editorText,
  }
}

/** Reconstruct disk-formatted Markdown from `doc.yprops` + `doc.ybody`, preserving existing BOM/CRLF. */
export function buildDiskMarkdownFromCollab(
  doc: YjsCollabDoc,
  referenceDiskText: string,
  options?: { preserveEmptyProps?: boolean },
): string {
  const format = detectTextFormat(referenceDiskText)
  const refEditorText = toEditorText(referenceDiskText, format)
  const refParsed = splitLosslessFrontMatter(refEditorText)
  const props = doc.getProperties()
  const body = doc.getBody()
  const propKeys = Object.keys(props)

  let editorMarkdown: string
  if (propKeys.length === 0) {
    if (options?.preserveEmptyProps && refParsed) {
      const refHead = refEditorText.slice(0, refEditorText.length - refParsed.body.length)
      editorMarkdown = `${refHead}${body}`
    } else {
      editorMarkdown = body
    }
  } else {
    const orderedKeys = [
      ...(refParsed ? refParsed.entries.map(e => e.key).filter(k => Object.prototype.hasOwnProperty.call(props, k)) : []),
      ...propKeys.filter(k => !refParsed?.entries.some(e => e.key === k)).sort((a, b) => (a === '_id' ? -1 : b === '_id' ? 1 : a.localeCompare(b))),
    ]
    const lines = ['---']
    for (const key of orderedKeys) {
      const value = props[key]
      if (typeof value === 'string' && value.startsWith(`${key}:`) && value.endsWith('\n')) {
        lines.push(value.replace(/\r?\n$/, ''))
      } else if (typeof value === 'string' && value.startsWith('\n')) {
        lines.push(`${key}:${value}`)
      } else {
        const str = String(value ?? '')
        lines.push(str === '' ? `${key}:` : `${key}: ${str}`)
      }
    }
    lines.push(refParsed?.closing || '---')
    editorMarkdown = body ? `${lines.join('\n')}\n${body}` : `${lines.join('\n')}\n`
  }

  return toDiskText(editorMarkdown, format)
}

function diffPropertiesForYjs(
  doc: YjsCollabDoc,
  nextProps: Record<string, string>,
): { sets: Array<[string, string]>; deletes: string[] } {
  const current = doc.getProperties()
  const sets: Array<[string, string]> = []
  const deletes: string[] = []
  for (const key of Object.keys(current)) {
    if (!Object.prototype.hasOwnProperty.call(nextProps, key)) deletes.push(key)
  }
  for (const [key, value] of Object.entries(nextProps)) {
    if (current[key] !== value) sets.push([key, value])
  }
  return { sets, deletes }
}

export function useProjectCollab(options: UseProjectCollabOptions): ProjectCollabState {
  const {
    owner,
    projectId,
    filePath,
    docId,
    active,
    enabled,
    engine,
    readCurrentText,
    userName,
    WebSocketPolyfill,
    flushDebounceMs = DEFAULT_FLUSH_DEBOUNCE_MS,
  } = options

  const readCurrentTextRef = useRef(readCurrentText)
  readCurrentTextRef.current = readCurrentText
  const userNameRef = useRef(userName)
  userNameRef.current = userName

  const [reconnectTick, setReconnectTick] = useState(0)
  const [bindingTick, setBindingTick] = useState(0)
  const [state, setState] = useState<Omit<ProjectCollabState, 'reconnect'>>(DISABLED_STATE)

  const reconnect = useCallback(() => {
    setReconnectTick(value => value + 1)
  }, [])

  // Optional live re-evaluation when Track 4A updates a project's Hub binding.
  useEffect(() => {
    if (!projectId) return
    const onBindingChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ owner?: string; projectId?: string } | undefined>).detail
      if (detail?.projectId && detail.projectId !== projectId) return
      if (detail?.owner && owner && detail.owner !== owner) return
      setBindingTick(value => value + 1)
    }
    window.addEventListener('daydayos:hub-binding-changed', onBindingChanged)
    return () => window.removeEventListener('daydayos:hub-binding-changed', onBindingChanged)
  }, [owner, projectId])

  useEffect(() => {
    if (!enabled || !owner || !projectId || !active || !/\.(md|markdown)$/i.test(filePath)) {
      setState(DISABLED_STATE)
      return
    }

    let cancelled = false
    let doc: YjsCollabDoc | null = null
    let offPeers: (() => void) | null = null
    let offYjs: (() => void) | null = null
    let offEngine: (() => void) | null = null
    let flushTimer: ReturnType<typeof setTimeout> | undefined
    let lastFlushedHash: string | null = null
    let hadRoomContent = false
    let hadYProps = false

    const start = async () => {
      let bindingStatus
      try {
        bindingStatus = await fetchProjectHubBinding(owner, projectId)
      } catch {
        if (!cancelled) setState(DISABLED_STATE)
        return
      }
      if (cancelled) return
      if (!bindingStatus.bound || !bindingStatus.binding?.collab_enabled || bindingStatus.status !== 'ready') {
        setState(DISABLED_STATE)
        return
      }

      let initialTicket: ProjectSyncTicket
      try {
        initialTicket = await mintProjectHubSyncTicket(owner, projectId, docId)
      } catch {
        if (!cancelled) setState(DISABLED_STATE)
        return
      }
      if (cancelled) return

      const resolvedUserName = userNameRef.current?.trim() || bindingStatus.session?.user?.username || '成员'
      let latestTicket = initialTicket
      let usedInitialTicket = false

      const created = new YjsCollabDoc(initialTicket.room_id, {
        onStatusChange: nextStatus => {
          if (cancelled) return
          setState(prev => ({
            ...prev,
            status: nextStatus,
            // Degrade to local editing on disconnect/auth failure; lock editing only for active readonly scope.
            readOnly:
              nextStatus === 'readonly'
                ? true
                : nextStatus === 'offline' || nextStatus === 'auth-failed' || nextStatus === 'error'
                  ? false
                  : nextStatus === 'connected' || nextStatus === 'synced'
                    ? created.authorizedMode === 'read'
                    : prev.readOnly,
          }))
        },
      })
      doc = created

      if (created.ybody.length > 0 || created.yprops.size > 0) {
        hadRoomContent = true
      }
      if (created.yprops.size > 0) {
        hadYProps = true
      }

      setState({
        active: true,
        status: 'connecting',
        readOnly: initialTicket.mode === 'read',
        peers: [],
        doc: created,
        roomId: initialTicket.room_id,
        role: initialTicket.role,
        userName: resolvedUserName,
      })

      const flushToEngine = () => {
        if (cancelled || !engine) return
        if (created.hasRemoteProvider && !created.isSynced) return
        const isEmpty = created.ybody.length === 0 && created.yprops.size === 0
        if (isEmpty && !hadRoomContent) return
        if (!isEmpty) hadRoomContent = true
        if (created.yprops.size > 0) hadYProps = true
        if (!engine.canReplace()) return
        const currentText = readCurrentTextRef.current()
        const nextText = buildDiskMarkdownFromCollab(created, currentText, {
          preserveEmptyProps: !hadYProps,
        })
        if (nextText === currentText) return
        lastFlushedHash = contentHash(nextText)
        engine.replace(nextText)
      }

      offYjs = created.observeYjsChanges(origin => {
        if (created.ybody.length > 0 || created.yprops.size > 0) hadRoomContent = true
        if (created.yprops.size > 0) hadYProps = true
        if (origin === 'local' || origin === 'disk-flush') return
        clearTimeout(flushTimer)
        flushTimer = setTimeout(flushToEngine, flushDebounceMs)
      })

      // Mirror local frontmatter property edits into Y.Map('properties') without touching body.
      if (engine) {
        let lastSeenText = engine.getState().text
        offEngine = engine.subscribe(() => {
          if (cancelled || created.authorizedMode !== 'write' || !created.isSynced) return
          const nextText = engine.getState().text
          if (nextText === lastSeenText) return
          lastSeenText = nextText
          const nextHash = contentHash(nextText)
          if (lastFlushedHash && nextHash === lastFlushedHash) return
          const parsed = parseMarkdownForCollabSeed(nextText)
          const diff = diffPropertiesForYjs(created, parsed.properties)
          if (diff.sets.length === 0 && diff.deletes.length === 0) return
          created.ydoc.transact(() => {
            for (const key of diff.deletes) created.yprops.delete(key)
            for (const [key, value] of diff.sets) created.yprops.set(key, value)
          }, 'local')
        })
      }

      try {
        await created.connectRemote({
          wsUrl: initialTicket.ws_url,
          roomId: initialTicket.room_id,
          WebSocketPolyfill,
          getTicket: async () => {
            if (!usedInitialTicket) {
              usedInitialTicket = true
              return initialTicket
            }
            const refreshed = await mintProjectHubSyncTicket(owner, projectId, docId)
            latestTicket = refreshed
            if (!cancelled) {
              setState(prev => ({
                ...prev,
                role: refreshed.role,
                readOnly: refreshed.mode === 'read',
              }))
            }
            return refreshed
          },
        })
      } catch {
        if (!cancelled) {
          setState(prev => ({ ...prev, status: 'offline', readOnly: false }))
        }
        return
      }
      if (cancelled) return

      created.setLocalAwareness({ name: resolvedUserName })
      offPeers = created.observePeers(nextPeers => {
        if (cancelled) return
        setState(prev => ({ ...prev, peers: nextPeers }))
      })

      let httpBaseUrl: string | undefined
      try {
        httpBaseUrl = wsUrlToHttpBase(latestTicket.ws_url)
      } catch {
        httpBaseUrl = undefined
      }
      const seedInput = parseMarkdownForCollabSeed(readCurrentTextRef.current())
      void created.seedIfEmpty(seedInput, { httpBaseUrl, ticket: latestTicket.ticket })
    }

    void start()

    return () => {
      cancelled = true
      clearTimeout(flushTimer)
      offPeers?.()
      offYjs?.()
      offEngine?.()
      if (doc) {
        doc.destroy()
        doc = null
      }
    }
  }, [owner, projectId, filePath, docId, active, enabled, engine, WebSocketPolyfill, flushDebounceMs, reconnectTick, bindingTick])

  return { ...state, reconnect }
}

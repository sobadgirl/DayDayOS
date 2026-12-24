/**
 * Lightweight CodeMirror 6 ↔ Y.js (`Y.Text` + Awareness) bridge with zero extra packages.
 *
 * Guarantees:
 * - Local edits (without `fromYjs` / `externalAnnotation`) compute exact CM6 change deltas and
 *   apply them to `doc.ybody` inside `ydoc.transact(..., 'local')`.
 * - Remote `doc.ybody` changes (origin !== `'local'`) dispatch minimal CM6 changes annotated with
 *   `fromYjs`, optional `externalAnnotation` (e.g. `LiveCodeEditor`'s `fromEngine`), and
 *   `Transaction.addToHistory.of(false)` so remote updates never pollute local undo or echo back.
 * - Peer cursors and selections render as `.cm-collab-cursor`, `.cm-collab-label`, and
 *   `.cm-collab-selection` decorations mapped via CRDT relative positions.
 */

import {
  Annotation,
  StateEffect,
  StateField,
  Transaction,
  type AnnotationType,
  type ChangeSpec,
  type Extension,
  type Range,
} from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type * as Y from 'yjs'
import { pickPeerColor, type CollabPeer, type YjsCollabDoc } from './yjs-collab-doc'

/** Marks CodeMirror transactions applied from remote Y.js updates. */
export const fromYjs = Annotation.define<boolean>()

const setRemoteCursors = StateEffect.define<DecorationSet>()

const remoteCursorsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setRemoteCursors)) return effect.value
    }
    if (tr.docChanged) return decorations.map(tr.changes)
    return decorations
  },
  provide: field => EditorView.decorations.from(field),
})

class RemoteCursorWidget extends WidgetType {
  constructor(readonly name: string, readonly color: string) {
    super()
  }

  eq(other: RemoteCursorWidget): boolean {
    return other.name === this.name && other.color === this.color
  }

  toDOM(): HTMLElement {
    const caret = document.createElement('span')
    caret.className = 'cm-collab-cursor'
    caret.style.borderLeftColor = this.color
    caret.setAttribute('aria-hidden', 'true')

    const label = document.createElement('span')
    label.className = 'cm-collab-label'
    label.style.backgroundColor = this.color
    label.textContent = this.name
    caret.appendChild(label)
    return caret
  }

  ignoreEvent(): boolean {
    return true
  }
}

function buildCursorDecorations(peers: CollabPeer[], docLength: number): DecorationSet {
  const ranges: Range<Decoration>[] = []
  for (const peer of peers) {
    if (!peer.cursor) continue
    const anchor = Math.max(0, Math.min(peer.cursor.anchor, docLength))
    const head = Math.max(0, Math.min(peer.cursor.head, docLength))
    if (anchor !== head) {
      const from = Math.min(anchor, head)
      const to = Math.max(anchor, head)
      ranges.push(
        Decoration.mark({
          class: 'cm-collab-selection',
          attributes: { style: `background-color: color-mix(in srgb, ${peer.color} 22%, transparent)` },
        }).range(from, to),
      )
    }
    ranges.push(
      Decoration.widget({
        widget: new RemoteCursorWidget(peer.name, peer.color),
        side: 1,
      }).range(head),
    )
  }
  return Decoration.set(ranges, true)
}

function minimalDiffChange(current: string, next: string): ChangeSpec | null {
  if (current === next) return null
  let start = 0
  const limit = Math.min(current.length, next.length)
  while (start < limit && current.charCodeAt(start) === next.charCodeAt(start)) start++
  let endCurrent = current.length
  let endNext = next.length
  while (
    endCurrent > start
    && endNext > start
    && current.charCodeAt(endCurrent - 1) === next.charCodeAt(endNext - 1)
  ) {
    endCurrent--
    endNext--
  }
  return { from: start, to: endCurrent, insert: next.slice(start, endNext) }
}

function deltaToChanges(delta: Y.YTextEvent['delta'], docLength: number): ChangeSpec[] | null {
  const changes: ChangeSpec[] = []
  let index = 0
  for (const op of delta) {
    if (typeof op.retain === 'number') {
      index += op.retain
    } else if (typeof op.delete === 'number') {
      if (index + op.delete > docLength) return null
      changes.push({ from: index, to: index + op.delete })
      index += op.delete
    } else if (typeof op.insert === 'string') {
      if (index > docLength) return null
      changes.push({ from: index, to: index, insert: op.insert })
    }
  }
  return changes
}

export type CmYjsSyncOptions = {
  doc: YjsCollabDoc
  /** Host editor annotation (e.g. `fromEngine`) applied to incoming remote Y.js transactions. */
  externalAnnotation?: AnnotationType<boolean>
  /** Display name broadcast to peers via awareness. */
  userName?: string
  /** Optional cursor color; derived deterministically from `userName` when omitted. */
  userColor?: string
  /** When true, skips writing local edits into `doc.ybody` while still rendering remote updates and cursors. */
  readOnly?: boolean
}

export function cmYjsSyncExtension(options: CmYjsSyncOptions): Extension {
  const { doc, externalAnnotation, readOnly = false } = options
  const userName = options.userName?.trim() || '成员'
  const userColor = options.userColor?.trim() || pickPeerColor(userName)

  const remoteAnnotations = () => {
    const list: Annotation<unknown>[] = [fromYjs.of(true), Transaction.addToHistory.of(false)]
    if (externalAnnotation) list.push(externalAnnotation.of(true))
    return list
  }

  const isExternalTr = (tr: Transaction): boolean =>
    Boolean(tr.annotation(fromYjs) || (externalAnnotation && tr.annotation(externalAnnotation)))

  const plugin = ViewPlugin.fromClass(
    class {
      private destroyed = false
      private lastYBody = doc.ybody.toString()
      private offPeers: (() => void) | null = null
      private cursorQueued = false

      constructor(readonly view: EditorView) {
        const current = view.state.doc.toString()
        // Never clear pre-loaded local disk text before an empty remote room finishes initial sync.
        if (doc.ybody.length > 0 && current !== this.lastYBody) {
          const diff = minimalDiffChange(current, this.lastYBody)
          if (diff) {
            queueMicrotask(() => {
              if (this.destroyed) return
              const latestDoc = view.state.doc.toString()
              const latestYBody = doc.ybody.toString()
              const nextDiff = minimalDiffChange(latestDoc, latestYBody)
              if (nextDiff) {
                view.dispatch({ changes: nextDiff, annotations: remoteAnnotations() })
              }
              this.lastYBody = latestYBody
            })
          }
        }

        doc.ybody.observe(this.onYTextEvent)
        this.offPeers = doc.observePeers(() => this.scheduleCursors())
        this.broadcastCursor(view)
        this.scheduleCursors()
      }

      private onYTextEvent = (event: Y.YTextEvent, transaction: Y.Transaction) => {
        if (this.destroyed) return
        const nextText = doc.ybody.toString()
        if (transaction.origin === 'local') {
          this.lastYBody = nextText
          return
        }

        const currentText = this.view.state.doc.toString()
        if (currentText === nextText) {
          this.lastYBody = nextText
          this.scheduleCursors()
          return
        }

        let changes: ChangeSpec | ChangeSpec[] | null = null
        // Use exact Y.Text delta only when EditorView matches our last known Y.Text snapshot.
        if (currentText === this.lastYBody) {
          changes = deltaToChanges(event.delta, this.view.state.doc.length)
        }
        if (!changes || changes.length === 0) {
          changes = minimalDiffChange(currentText, nextText)
        }
        this.lastYBody = nextText
        if (changes) {
          this.view.dispatch({
            changes,
            annotations: remoteAnnotations(),
          })
        }
        this.scheduleCursors()
      }

      private broadcastCursor(view: EditorView): void {
        if (this.destroyed) return
        const sel = view.state.selection.main
        // Only broadcast cursors when Y.Text matches editor doc so offsets align cleanly.
        if (doc.hasRemoteProvider && !doc.isSynced && doc.ybody.length === 0) return
        doc.setLocalAwareness({ name: userName, color: userColor }, { anchor: sel.anchor, head: sel.head })
      }

      private scheduleCursors(): void {
        if (this.destroyed || this.cursorQueued) return
        this.cursorQueued = true
        queueMicrotask(() => {
          this.cursorQueued = false
          if (this.destroyed) return
          const peers = doc.getPeers()
          this.view.dispatch({
            effects: setRemoteCursors.of(buildCursorDecorations(peers, this.view.state.doc.length)),
          })
        })
      }

      update(update: ViewUpdate): void {
        if (this.destroyed) return
        if (update.docChanged) {
          const allExternal = update.transactions.every(isExternalTr)
          if (!allExternal && !readOnly && (!doc.hasRemoteProvider || doc.isSynced)) {
            const startText = update.startState.doc.toString()
            const shouldSeedLocal =
              !doc.hasRemoteProvider && doc.ybody.length === 0 && startText.length > 0 && this.lastYBody.length === 0

            doc.ydoc.transact(() => {
              if (shouldSeedLocal) {
                doc.ybody.insert(0, startText)
              }
              update.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
                const delLen = toA - fromA
                if (delLen > 0 && fromB < doc.ybody.length) {
                  doc.ybody.delete(fromB, Math.min(delLen, doc.ybody.length - fromB))
                }
                const text = inserted.toString()
                if (text.length > 0) {
                  doc.ybody.insert(Math.min(fromB, doc.ybody.length), text)
                }
              })
            }, 'local')
            this.lastYBody = doc.ybody.toString()
          }
          this.scheduleCursors()
        }
        if (update.selectionSet || update.docChanged) {
          this.broadcastCursor(update.view)
        }
      }

      destroy(): void {
        this.destroyed = true
        doc.ybody.unobserve(this.onYTextEvent)
        this.offPeers?.()
        this.offPeers = null
        doc.setLocalAwareness({ name: userName, color: userColor }, null)
      }
    },
  )

  return [remoteCursorsField, plugin]
}

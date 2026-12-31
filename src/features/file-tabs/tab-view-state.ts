import { useContext, useLayoutEffect, useRef, useState, type UIEvent } from 'react'
import { createFileEditorState, ProjectFileEditorState } from '../../components/file-editor-state'

const scrollTargets = {
  slot: '.live-file-editor-slot:not(.is-embedded)',
  editor: '.live-file-editor-slot:not(.is-embedded) > .live-code-editor > .cm-editor > .cm-scroller',
  reading: '.file-reading-surface',
  preview: '.file-reading-surface > .viewer-fullscreen-body',
  viewer: '.viewer-scroll, .viewer-grid, .pdf-pages, .mermaid-viewer',
}
type ScrollTarget = keyof typeof scrollTargets
const scrollKeys = Object.keys(scrollTargets) as ScrollTarget[]

/** Only numbers and view flags outlive the pane. The owning tab discards this on close. */
export type TabViewSnapshot = {
  markdownView?: 'reading' | 'live' | 'source'
  otherView?: 'reading' | 'live' | 'source'
  selection?: { anchor: number; head: number; preview: boolean }
  scroll?: Partial<Record<ScrollTarget, { top: number; left: number }>>
}

export function tabSelection(snapshot: TabViewSnapshot | undefined, preview: boolean, length: number) {
  const saved = snapshot?.selection
  // Markdown preview positions exclude frontmatter. Source positions include it.
  if (!saved || saved.preview !== preview) return undefined
  const clamp = (position: number) => Math.max(0, Math.min(length, position))
  return { anchor: clamp(saved.anchor), head: clamp(saved.head) }
}

function ownsScroll(root: HTMLElement, node: HTMLElement) {
  return node.closest('.file-editor-panel')?.parentElement === root && !node.closest('[hidden], .is-embedded')
}

function restoreScroll(root: HTMLElement, saved: NonNullable<TabViewSnapshot['scroll']>) {
  // The file read, lazy editor import and preview render can all finish after this pane appears.
  const frames: number[] = []
  const pending = new Set(scrollKeys.filter(key => saved[key]))
  const observer = new MutationObserver(() => restore())
  let timeout: ReturnType<typeof setTimeout> | undefined
  const stopWaiting = () => {
    observer.disconnect()
    clearTimeout(timeout)
  }
  const restore = () => {
    for (const key of pending) {
      const node = root.querySelector<HTMLElement>(scrollTargets[key])
      if (!node || (key === 'slot' && !node.querySelector(':scope > .live-code-editor > .cm-editor'))) continue
      pending.delete(key)
      const apply = () => {
        const position = saved[key]
        if (!position || !ownsScroll(root, node)) return
        node.scrollTop = position.top
        node.scrollLeft = position.left
      }
      apply()
      // CodeMirror measures on its next frame. Re-read the latest saved position
      // so a user scroll between these two passes always wins.
      frames.push(requestAnimationFrame(apply))
    }
    if (!pending.size || root.querySelector('.file-editor-empty[role="alert"], .hl-chat-error')) stopWaiting()
  }
  // A file can change type while dormant. Never keep watching a missing viewer.
  observer.observe(root, { childList: true, subtree: true })
  timeout = setTimeout(stopWaiting, 10_000)
  restore()
  return () => {
    stopWaiting()
    for (const frame of frames) cancelAnimationFrame(frame)
  }
}

export function useTabViewState({ path, hidden, loaded = true, inheritOuterView, snapshot }: {
  path: string
  hidden: boolean
  loaded?: boolean
  inheritOuterView: boolean
  snapshot: TabViewSnapshot
}) {
  const paneRef = useRef<HTMLDivElement>(null)
  const outer = useContext(ProjectFileEditorState)
  const [editorState] = useState(() => {
    const next = createFileEditorState({ path, snapshot, hasScroll: Boolean(snapshot.scroll?.slot) })
    const inherited = inheritOuterView ? outer?.getSnapshot().markdownView : undefined
    next.update({ markdownView: snapshot.markdownView ?? inherited ?? 'live' })
    return next
  })

  useLayoutEffect(() => {
    snapshot.markdownView = editorState.getSnapshot().markdownView
    return editorState.subscribe(() => {
      const display = editorState.getSnapshot()
      snapshot.markdownView = display.markdownView
      if (!hidden && inheritOuterView) outer?.update(display)
    })
  }, [editorState, hidden, inheritOuterView, outer, snapshot])

  useLayoutEffect(() => {
    if (loaded && !hidden && paneRef.current && snapshot.scroll) return restoreScroll(paneRef.current, snapshot.scroll)
  }, [hidden, loaded, snapshot])

  const handleScrollCapture = (event: UIEvent<HTMLDivElement>) => {
    const node = event.target
    if (hidden || !(node instanceof HTMLElement) || !ownsScroll(event.currentTarget, node)) return
    const key = scrollKeys.find(key => node.matches(scrollTargets[key]))
    if (!key) return
    snapshot.scroll ??= {}
    snapshot.scroll[key] = { top: node.scrollTop, left: node.scrollLeft }
  }

  return { paneRef, editorState, handleScrollCapture }
}

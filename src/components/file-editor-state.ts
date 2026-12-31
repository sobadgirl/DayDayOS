import { createContext } from 'react'
import type { TabViewSnapshot } from '../features/file-tabs/tab-view-state'

type EditorState = {
  /** Markdown 与 txt 的显示方式；没选过时由所在页面决定默认值。 */
  markdownView?: 'reading' | 'live' | 'source'
}

/** A project owns this in-memory view state while the same file is open in either layout. */
export function createFileEditorState(tab?: { path: string; snapshot: TabViewSnapshot; hasScroll: boolean }) {
  let state: EditorState = {}
  const listeners = new Set<() => void>()
  return {
    tab,
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    update: (changes: Partial<EditorState>) => {
      state = { ...state, ...changes }
      for (const notify of listeners) notify()
    },
  }
}

export const ProjectFileEditorState = createContext<ReturnType<typeof createFileEditorState> | null>(null)

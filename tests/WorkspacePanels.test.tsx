// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspacePanels, type WorkspacePanelState } from '../src/components/WorkspacePanels'

const compactQuery = '(max-width: 1100px)'
const treeQuery = '(max-width: 1440px)'
type Media = { matches: boolean; listeners: Set<() => void>; addEventListener: ReturnType<typeof vi.fn>; removeEventListener: ReturnType<typeof vi.fn> }
let media: Map<string, Media>
let observers: Array<{ callback: ResizeObserverCallback; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }>

beforeEach(() => {
  media = new Map()
  observers = []
  vi.stubGlobal('matchMedia', vi.fn((query: string) => {
    if (!media.has(query)) {
      const listeners = new Set<() => void>()
      media.set(query, { matches: false, listeners, addEventListener: vi.fn((_event, listener) => listeners.add(listener)), removeEventListener: vi.fn((_event, listener) => listeners.delete(listener)) })
    }
    return media.get(query)
  }))
  vi.stubGlobal('ResizeObserver', class {
    observe = vi.fn()
    disconnect = vi.fn()
    constructor(callback: ResizeObserverCallback) { observers.push({ callback, observe: this.observe, disconnect: this.disconnect }) }
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function setMedia(query: string, matches: boolean) {
  window.matchMedia(query)
  act(() => {
    const row = media.get(query)!
    row.matches = matches
    row.listeners.forEach(listener => listener())
  })
}
function container(width: number) {
  const node = document.createElement('section')
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue({ width } as DOMRect)
  return { current: node }
}
function resize(node: Element, width: number) {
  act(() => {
    for (const observer of observers) observer.callback([{ target: node, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)
  })
}

describe('workspace space and explicit preferences', () => {
  it('uses measured usable space instead of viewport width and keeps the current pane when resizing', () => {
    const containerRef = container(1036)
    const { result } = renderHook(() => useWorkspacePanels('editor', { containerRef, compactWidth: 900, compactQuery }))
    setMedia(compactQuery, true)
    expect(result.current.compact).toBe(false)
    act(() => result.current.show('chat'))
    resize(containerRef.current, 804)
    expect(result.current.compact).toBe(true)
    expect(result.current.active).toBe('chat')
    resize(containerRef.current, 900)
    expect(result.current.compact).toBe(false)
    expect(result.current.active).toBe('chat')
    resize(containerRef.current, 0)
    expect(result.current.compact).toBe(false)
  })

  it('uses the caller media fallback until the container has a real measurement', () => {
    setMedia(compactQuery, true)
    const containerRef = container(0)
    const { result } = renderHook(() => useWorkspacePanels('editor', { containerRef, compactQuery }))
    expect(result.current.compact).toBe(true)
    resize(containerRef.current, 1200)
    expect(result.current.compact).toBe(false)
  })

  it('collapses the tree automatically on a laptop, but honors an explicit expansion across width changes', () => {
    setMedia(treeQuery, true)
    const { result } = renderHook(() => useWorkspacePanels('editor', { autoCollapsed: { tree: treeQuery } }))
    expect(result.current.collapsed.tree).toBe(true)
    act(() => result.current.toggle('tree'))
    expect(result.current.collapsed.tree).toBe(false)
    setMedia(treeQuery, false)
    setMedia(treeQuery, true)
    expect(result.current.collapsed.tree).toBe(false)
    act(() => result.current.toggle('tree'))
    expect(result.current.collapsed.tree).toBe(true)
    setMedia(treeQuery, false)
    expect(result.current.collapsed.tree).toBe(true)
  })

  it('treats opening an automatically collapsed pane as an explicit choice, even when already active', () => {
    setMedia(treeQuery, true)
    const onChange = vi.fn()
    const { result } = renderHook(() => useWorkspacePanels('tree', { autoCollapsed: { tree: treeQuery }, onChange }))
    act(() => result.current.show('tree'))
    expect(result.current.collapsed.tree).toBe(false)
    expect(onChange).toHaveBeenLastCalledWith({ active: 'tree', collapsed: { tree: false } })
    setMedia(treeQuery, false)
    setMedia(treeQuery, true)
    expect(result.current.collapsed.tree).toBe(false)
  })

  it('keeps untouched defaults adaptive without writing automatic choices into controlled state', () => {
    const onChange = vi.fn()
    const state: WorkspacePanelState = { active: 'editor', collapsed: {} }
    const { result, rerender } = renderHook(({ state }) => useWorkspacePanels('editor', { state, onChange, autoCollapsed: { tree: treeQuery } }), { initialProps: { state } })
    setMedia(treeQuery, true)
    expect(result.current.collapsed.tree).toBe(true)
    expect(onChange).not.toHaveBeenCalled()
    act(() => result.current.toggle('tree'))
    expect(onChange).toHaveBeenLastCalledWith({ active: 'editor', collapsed: { tree: false } })
    rerender({ state: { active: 'editor', collapsed: { tree: false } } })
    expect(result.current.collapsed.tree).toBe(false)
    setMedia(treeQuery, false)
    setMedia(treeQuery, true)
    expect(result.current.collapsed.tree).toBe(false)
  })

  it('releases measurement and media listeners when leaving the workspace', () => {
    const containerRef = container(1280)
    const { unmount } = renderHook(() => useWorkspacePanels('editor', { containerRef, autoCollapsed: { tree: treeQuery } }))
    const observer = observers[0]
    expect(observer.observe).toHaveBeenCalledWith(containerRef.current)
    unmount()
    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect([...media.values()].every(row => row.listeners.size === 0)).toBe(true)
  })
})

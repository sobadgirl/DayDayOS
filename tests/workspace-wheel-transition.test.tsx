// @vitest-environment jsdom
import { useRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspacePanels, WorkspacePane } from '../src/components/WorkspacePanels'

let width: number
let observers: Array<{ callback: ResizeObserverCallback; nodes: Set<Element> }>
beforeEach(() => {
  width = 1200; observers = []
  vi.stubGlobal('PointerEvent', MouseEvent)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width, height: 600, top: 0, left: 0, right: width, bottom: 600, x: 0, y: 0 } as DOMRect
  })
  vi.stubGlobal('ResizeObserver', class {
    row: (typeof observers)[number]
    constructor(callback: ResizeObserverCallback) { this.row = { callback, nodes: new Set() }; observers.push(this.row) }
    observe(node: Element) { this.row.nodes.add(node) }
    disconnect() { this.row.nodes.clear() }
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function Workbench({ scope = 'owner:A', available = ['editor', 'chat'] }: { scope?: string; available?: string[] }) {
  const ref = useRef<HTMLElement>(null)
  const panels = useWorkspacePanels('chat', { containerRef: ref, compactWidth: 900, continuityKey: scope, availablePanels: available })
  return <section ref={ref} aria-label="工作区" data-compact={panels.compact}>
    <button onClick={() => panels.show('chat')}>明确打开聊天</button>
    <button onClick={() => panels.toggle('editor')}>切换文件收放</button>
    <WorkspacePane panels={panels} id="editor" label="文件" collapsible><article aria-label="材料">材料正文</article></WorkspacePane>
    <WorkspacePane panels={panels} id="chat" label="聊天"><textarea aria-label="聊天草稿" defaultValue="未发送的草稿" /></WorkspacePane>
  </section>
}
function notifyResize() {
  const node = screen.getByRole('region', { name: '工作区' })
  for (const observer of observers) if (observer.nodes.has(node)) {
    observer.callback([{ target: node, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)
  }
}
function wheel(node: Element) { fireEvent.wheel(node, { deltaY: 70.83, clientX: 627, clientY: 491 }) }
function narrow() { act(() => { width = 800; notifyResize() }) }
function expectFile() {
  expect(screen.getByRole('article', { name: '材料' })).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: '聊天草稿' })).toBeNull()
}

describe('wheel input while the measured workspace becomes compact', () => {
  it('keeps the file task when a tail wheel hits the old chat column before resize delivery', () => {
    render(<Workbench />)
    const chat = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '聊天草稿' })
    act(() => chat.focus())
    wheel(screen.getByRole('article', { name: '材料' }))
    width = 800
    wheel(chat)
    act(notifyResize)
    expectFile()
    expect(chat.value).toBe('未发送的草稿')
  })

  it.each(['wheel-before-observer', 'observer-before-wheel'] as const)('keeps the last file wheel in one React batch: %s', ordering => {
    render(<Workbench />)
    const file = screen.getByRole('article', { name: '材料' })
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    act(() => {
      wheel(file)
      width = 800
      if (ordering === 'observer-before-wheel') notifyResize()
      wheel(chat)
      if (ordering === 'wheel-before-observer') notifyResize()
    })
    expectFile()
  })

  it('ignores events in a hidden column after the compact layout has committed', () => {
    render(<Workbench />)
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    wheel(screen.getByRole('article', { name: '材料' }))
    narrow(); wheel(chat)
    expectFile()
  })

  it('accepts a new wheel in the other visible column after widening, without a timer or click', () => {
    render(<Workbench />)
    wheel(screen.getByRole('article', { name: '材料' }))
    narrow()
    act(() => { width = 1200; notifyResize() })
    wheel(screen.getByRole('textbox', { name: '聊天草稿' }))
    narrow()
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
    expect(screen.queryByRole('article', { name: '材料' })).toBeNull()
  })

  it.each(['pointer', 'keyboard', 'touch'] as const)('gives a real %s action priority even before the compact commit', kind => {
    render(<Workbench />)
    const file = screen.getByRole('article', { name: '材料' })
    const chat = screen.getByRole('textbox', { name: '聊天草稿' })
    wheel(file)
    act(() => {
      width = 800
      if (kind === 'pointer') fireEvent.pointerDown(chat, { button: 0 })
      else if (kind === 'keyboard') fireEvent.keyDown(chat, { key: 'x' })
      else fireEvent.touchStart(chat)
      wheel(file)
      notifyResize()
    })
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBe(chat)
  })

  it('lets explicit show clear passive task memory before a later wheel in the old column', () => {
    render(<Workbench />)
    const file = screen.getByRole('article', { name: '材料' })
    wheel(file)
    act(() => {
      width = 800
      fireEvent.click(screen.getByRole('button', { name: '明确打开聊天' }))
      wheel(file)
      notifyResize()
    })
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
  })

  it('does not revive old task memory after A to B to A, or a collapsed file from a tail event', () => {
    const view = render(<Workbench />)
    wheel(screen.getByRole('article', { name: '材料' }))
    view.rerender(<Workbench scope="owner:B" />)
    view.rerender(<Workbench scope="owner:A" />)
    narrow()
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
    act(() => { width = 1200; notifyResize() })
    const file = screen.getByRole('article', { name: '材料' })
    wheel(file)
    fireEvent.click(screen.getByRole('button', { name: '切换文件收放' }))
    wheel(file); narrow()
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
  })

  it('does not record an unavailable pane and revive it when availability returns', () => {
    const view = render(<Workbench available={['chat']} />)
    wheel(screen.getByRole('article', { name: '材料' }))
    view.rerender(<Workbench />)
    narrow()
    expect(screen.getByRole('textbox', { name: '聊天草稿' })).toBeTruthy()
  })
})

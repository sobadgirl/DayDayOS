// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ChatView, type ChatViewProps } from '../src/components/ChatView'
const props = (): ChatViewProps => ({ bot: { id: 'dev', name: '开发', group: '', subtitle: '', description: '', emoji: 'D', accent: '#fff', online: true, lastSeen: '' }, messages: [{ id: 'new', role: 'assistant', text: '最新一页', createdAt: '' }], isStreaming: false, sessions: [], onSend: vi.fn(), onStop: vi.fn(), onSessionChange: vi.fn(), onNewSession: vi.fn() })
beforeEach(() => { Element.prototype.scrollTo = vi.fn() })
afterEach(cleanup)
describe('latest-first history reading position', () => {
  it('loads older on reaching the top and retains the visible message anchor after prepend', () => {
    const p = props(), onLoadOlder = vi.fn(() => new Promise<void>(() => {}))
    const { rerender } = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' })
    Object.defineProperties(region, { scrollHeight: { configurable: true, value: 1400 }, clientWidth: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: 500 }, scrollTop: { configurable: true, writable: true, value: 25 } })
    fireEvent.scroll(region)
    fireEvent.scroll(region)
    expect(onLoadOlder).toHaveBeenCalledTimes(1)
    vi.mocked(Element.prototype.scrollTo).mockClear()
    Object.defineProperty(region, 'scrollHeight', { configurable: true, value: 2100 })
    rerender(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} messages={[{ id: 'old', role: 'assistant', text: '更早一页', createdAt: '' }, ...p.messages]} />)
    expect(region.scrollTop).toBe(725)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
  })
  it('does not consume the prepend anchor when a live suffix arrives before the older page', () => {
    const p = props(), onLoadOlder = vi.fn(() => new Promise<void>(() => {}))
    const { rerender } = render(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} />)
    const region = screen.getByRole('region', { name: '对话记录' })
    Object.defineProperties(region, { scrollHeight: { configurable: true, value: 1400 }, clientWidth: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: 500 }, scrollTop: { configurable: true, writable: true, value: 25 } })
    fireEvent.scroll(region)
    Object.defineProperty(region, 'scrollHeight', { configurable: true, value: 1500 })
    const updated = [{ ...p.messages[0], text: 'live text grew' }]
    rerender(<ChatView {...p} hasOlder loadingOlder onLoadOlder={onLoadOlder} messages={updated} />)
    expect(region.scrollTop).toBe(25)
    Object.defineProperty(region, 'scrollHeight', { configurable: true, value: 2200 })
    rerender(<ChatView {...p} hasOlder onLoadOlder={onLoadOlder} messages={[{ id: 'old', role: 'assistant', text: 'older', createdAt: '' }, ...updated]} />)
    expect(region.scrollTop).toBe(725)
  })

})

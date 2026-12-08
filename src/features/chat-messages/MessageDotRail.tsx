import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ChatMessage } from '../../domain/types'
import { displayMessages } from './native-transcript'
import { noticeLabel } from './system-notice'
import './message-dot-rail.css'

type ExchangeDot = {
  id: string
  userText: string
  assistantText: string
  timeLabel: string
}

function summarize(text: string): string {
  return text.replace(/```[\s\S]*?```/g, '[代码]').replace(/[#>*_`]/g, '').replace(/\s+/g, ' ').trim()
}

function formatClock(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function buildExchanges(messages: ChatMessage[]): ExchangeDot[] {
  const visible = displayMessages(messages).filter(m => !noticeLabel(m))
  const exchanges: ExchangeDot[] = []
  for (const msg of visible) {
    if (msg.role === 'user') {
      exchanges.push({
        id: msg.id,
        userText: summarize(msg.text),
        assistantText: '',
        timeLabel: formatClock(msg.createdAt),
      })
    } else if (msg.role === 'assistant') {
      const text = summarize(msg.text)
      const current = exchanges.at(-1)
      if (current && !current.assistantText) {
        current.assistantText = text
        if (!current.timeLabel) current.timeLabel = formatClock(msg.createdAt)
      } else if (current && exchanges.length > 0 && visible[visible.indexOf(msg) - 1]?.role === 'assistant') {
        current.assistantText = [current.assistantText, text].filter(Boolean).join(' ')
      } else {
        exchanges.push({
          id: msg.id,
          userText: '',
          assistantText: text,
          timeLabel: formatClock(msg.createdAt),
        })
      }
    }
  }
  return exchanges
}

export function MessageDotRail({ messages, scrollRef }: { messages: ChatMessage[]; scrollRef: RefObject<HTMLDivElement | null> }) {
  const exchanges = useMemo(() => buildExchanges(messages), [messages])
  const [activeIndex, setActiveIndex] = useState(0)
  const [hovered, setHovered] = useState<{ index: number; style: CSSProperties } | null>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const jumpLockUntil = useRef(0)

  useEffect(() => {
    const container = scrollRef.current
    if (!container || exchanges.length < 2) return
    let rafId = 0
    const syncActive = () => {
      if (Date.now() < jumpLockUntil.current) return
      const containerRect = container.getBoundingClientRect()
      if (container.scrollTop <= 8) {
        setActiveIndex(0)
        return
      }
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 16) {
        setActiveIndex(exchanges.length - 1)
        return
      }
      const anchorY = containerRect.top + Math.min(96, containerRect.height * 0.22)
      let best = 0
      for (let i = 0; i < exchanges.length; i++) {
        const node = container.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(exchanges[i].id)}"]`)
        if (!node) continue
        if (node.getBoundingClientRect().top <= anchorY) best = i
        else break
      }
      setActiveIndex(prev => (prev === best ? prev : best))
    }
    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        syncActive()
      })
    }
    const clearLock = () => { jumpLockUntil.current = 0 }
    syncActive()
    container.addEventListener('scroll', onScroll, { passive: true })
    container.addEventListener('wheel', clearLock, { passive: true })
    container.addEventListener('touchstart', clearLock, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      container.removeEventListener('scroll', onScroll)
      container.removeEventListener('wheel', clearLock)
      container.removeEventListener('touchstart', clearLock)
    }
  }, [exchanges, scrollRef])

  if (exchanges.length < 2) return null

  const showPreview = (button: HTMLElement, index: number) => {
    const rect = button.getBoundingClientRect()
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight
    const width = 264
    const left = Math.max(8, rect.left - width - 10)
    const top = Math.max(12, Math.min(rect.top - 24, viewportHeight - 170))
    setHovered({ index, style: { left, top, width } })
  }

  const jumpTo = (index: number) => {
    const container = scrollRef.current
    const targetId = exchanges[index]?.id
    if (!container || !targetId) return
    const node = container.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(targetId)}"]`)
    if (!node) return
    jumpLockUntil.current = Date.now() + 480
    setActiveIndex(index)
    node.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const hoveredItem = hovered ? exchanges[hovered.index] : undefined

  return <>
    <nav ref={railRef} className="message-dot-rail" aria-label="对话轮次导航">
      {exchanges.map((item, index) => {
        const active = index === activeIndex
        return <button
          key={item.id}
          type="button"
          className={'message-dot-btn' + (active ? ' is-active' : '')}
          aria-label={`第 ${index + 1} 轮，共 ${exchanges.length} 轮`}
          aria-current={active ? 'location' : undefined}
          onMouseEnter={event => showPreview(event.currentTarget, index)}
          onMouseLeave={() => setHovered(null)}
          onClick={() => jumpTo(index)}
        />
      })}
    </nav>
    {hovered && hoveredItem && createPortal(<div className="message-dot-preview" role="tooltip" style={hovered.style}>
      {hoveredItem.userText && <p className="message-dot-preview-user">{hoveredItem.userText}</p>}
      <p className="message-dot-preview-assistant">{hoveredItem.assistantText || '等待回复…'}</p>
      <div className="message-dot-preview-meta">
        <span>{hovered.index + 1} of {exchanges.length}</span>
        {hoveredItem.timeLabel && <time>{hoveredItem.timeLabel}</time>}
      </div>
    </div>, document.body)}
  </>
}

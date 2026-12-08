import { Check, ChevronRight } from 'lucide-react'
import { BotAvatar } from './BotAvatar'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Bot } from '../domain/types'
import './draft-bot-avatar-picker.css'

type Props = {
  bot: Bot
  bots: Bot[]
  moreBots?: Bot[]
  disabled?: boolean
  containerRef?: RefObject<HTMLDivElement | null>
  onSelect: (bot: Bot) => void
}

export function DraftBotAvatarPicker({ bot, bots, moreBots, disabled = false, containerRef, onSelect }: Props) {
  const uid = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const [moreStyle, setMoreStyle] = useState<CSSProperties>({ visibility: 'hidden' })

  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const anchor = triggerRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const viewportWidth = window.visualViewport?.width ?? window.innerWidth
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight
      const width = Math.min(240, Math.max(180, viewportWidth - 16))
      const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8))
      const placeAbove = rect.top > 180 || rect.top >= viewportHeight - rect.bottom
      setStyle(placeAbove
        ? { left, bottom: window.innerHeight - rect.top + 6, width }
        : { left, top: rect.bottom + 6, width })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) setMoreOpen(false)
  }, [open])

  useLayoutEffect(() => {
    if (!open || !moreOpen) return
    const measureMore = () => {
      const main = menuRef.current
      if (!main) return
      const rect = main.getBoundingClientRect()
      const viewportWidth = window.visualViewport?.width ?? window.innerWidth
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight
      const width = Math.min(240, Math.max(180, viewportWidth - 16))
      const fitsRight = rect.right + 6 + width <= viewportWidth - 8
      const left = fitsRight ? rect.right + 6 : Math.max(8, rect.left - width - 6)
      const maxHeight = Math.min(320, Math.max(160, viewportHeight - 16))
      const top = Math.max(8, Math.min(rect.top, viewportHeight - maxHeight - 8))
      setMoreStyle({ left, top, width, maxHeight })
    }
    measureMore()
    window.addEventListener('resize', measureMore)
    window.addEventListener('scroll', measureMore, true)
    return () => {
      window.removeEventListener('resize', measureMore)
      window.removeEventListener('scroll', measureMore, true)
    }
  }, [open, moreOpen])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: Event) => {
      if (!(event.target instanceof Node)) return
      if (menuRef.current?.contains(event.target) || moreMenuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return <div ref={containerRef} className="draft-bot-avatar-picker">
    <button
      ref={triggerRef}
      type="button"
      role="combobox"
      className="draft-bot-avatar-trigger"
      aria-label="选择新对话 BOT"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? `${uid}-listbox` : undefined}
      disabled={disabled}
      title={`${bot.name} (${bot.id}) · 切换 BOT`}
      onClick={() => setOpen(value => !value)}
    >
      <BotAvatar bot={bot} className="draft-bot-avatar" showOnline={false} />
    </button>
    {open && createPortal(<div ref={menuRef} id={`${uid}-listbox`} role="listbox" aria-label="选择 BOT" className="draft-bot-avatar-menu" style={style}>
      {bots.map(item => {
        const selected = item.id === bot.id
        return <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={selected}
          className={'draft-bot-avatar-option' + (selected ? ' is-selected' : '')}
          onMouseEnter={() => setMoreOpen(false)}
          onClick={() => {
            setOpen(false)
            if (item.id !== bot.id) onSelect(item)
            triggerRef.current?.focus({ preventScroll: true })
          }}
        >
          <BotAvatar bot={item} className="draft-bot-option-avatar" showOnline={false} />
          <span className="draft-bot-option-copy">
            <strong>{item.name}</strong>
            <small>{item.id}</small>
          </span>
          {selected && <Check size={14} aria-hidden="true" className="draft-bot-option-check" />}
        </button>
      })}
      {moreBots && moreBots.length > 0 && <>
        <div className="draft-bot-more-divider" role="separator" />
        <button
          type="button"
          className={'draft-bot-avatar-option draft-bot-more-trigger' + (moreOpen ? ' is-open' : '')}
          aria-haspopup="listbox"
          aria-expanded={moreOpen}
          onMouseEnter={() => setMoreOpen(true)}
          onClick={() => setMoreOpen(value => !value)}
        >
          <span className="draft-bot-option-copy"><strong>更多 BOT</strong></span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </>}
    </div>, document.body)}
    {open && moreOpen && moreBots && moreBots.length > 0 && createPortal(<div ref={moreMenuRef} role="listbox" aria-label="全部 BOT" className="draft-bot-avatar-menu draft-bot-more-menu" style={moreStyle}>
      {moreBots.map(item => {
        const selected = item.id === bot.id
        return <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={selected}
          className={'draft-bot-avatar-option' + (selected ? ' is-selected' : '')}
          onClick={() => {
            setOpen(false)
            setMoreOpen(false)
            if (item.id !== bot.id) onSelect(item)
            triggerRef.current?.focus({ preventScroll: true })
          }}
        >
          <BotAvatar bot={item} className="draft-bot-option-avatar" showOnline={false} />
          <span className="draft-bot-option-copy">
            <strong>{item.name}</strong>
            <small>{item.id}</small>
          </span>
          {selected && <Check size={14} aria-hidden="true" className="draft-bot-option-check" />}
        </button>
      })}
    </div>, document.body)}
  </div>
}

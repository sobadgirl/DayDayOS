import { Check, ChevronDown, Search } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './select.css'

export type SelectOption = { value: string; label: string; description?: string; icon?: ReactNode; disabled?: boolean }
export type SelectProps = {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  'aria-label': string
  'aria-describedby'?: string
  placeholder?: string
  disabled?: boolean
  searchable?: boolean
  className?: string
  id?: string
}

/** Controlled, single-value selection. Opening, searching and highlighting never commit a value. */
export function Select({ value, onChange, options, 'aria-label': label, 'aria-describedby': describedBy, placeholder = '请选择', disabled = false, searchable, className = '', id }: SelectProps) {
  const uid = useId()
  const listId = `${uid}-list`
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const typeahead = useRef({ text: '', time: 0 })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<string>()
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' })
  const canSearch = searchable ?? options.length > 8
  const selected = options.find(option => option.value === value)
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return term ? options.filter(option => `${option.label} ${option.description ?? ''}`.toLocaleLowerCase().includes(term)) : options
  }, [options, query])
  const enabled = filtered.filter(option => !option.disabled)
  const activeIndex = filtered.findIndex(option => option.value === active && !option.disabled)
  const activeId = activeIndex < 0 ? undefined : `${uid}-option-${activeIndex}`

  const close = (restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }
  const show = (edge?: 'first' | 'last') => {
    if (disabled) return
    setQuery('')
    const available = options.filter(option => !option.disabled)
    setActive(available.find(option => option.value === value)?.value ?? (edge === 'last' ? available.at(-1)?.value : available[0]?.value))
    setOpen(true)
  }
  const choose = (option?: SelectOption) => {
    if (!option || disabled || option.disabled) return
    close(true)
    if (option.value !== value) onChange(option.value)
  }

  useLayoutEffect(() => {
    if (!open || disabled) return
    const measure = () => {
      const anchor = trigger.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const viewport = window.visualViewport
      const leftEdge = viewport?.offsetLeft ?? 0
      const topEdge = viewport?.offsetTop ?? 0
      const viewportWidth = viewport?.width ?? window.innerWidth
      const viewportHeight = viewport?.height ?? window.innerHeight
      const margin = 8, gap = 6
      if (rect.bottom < topEdge || rect.top > topEdge + viewportHeight) { setOpen(false); return }
      const width = Math.min(Math.max(rect.width, 220), 380, Math.max(0, viewportWidth - margin * 2))
      const below = Math.max(0, topEdge + viewportHeight - rect.bottom - gap - margin)
      const above = Math.max(0, rect.top - topEdge - gap - margin)
      const placeBelow = below >= 200 || below >= above
      const height = Math.min(360, placeBelow ? below : above)
      setPosition({ left: Math.max(leftEdge + margin, Math.min(rect.left, leftEdge + viewportWidth - width - margin)), width, maxHeight: height,
        ...(placeBelow ? { top: Math.max(topEdge + margin, rect.bottom + gap) } : { bottom: window.innerHeight - rect.top + gap }) })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    window.visualViewport?.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('scroll', measure)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    if (trigger.current) observer?.observe(trigger.current)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      window.visualViewport?.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [open, disabled])

  useLayoutEffect(() => {
    if (open) (canSearch ? search.current : list.current)?.focus()
  }, [open, canSearch])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  useEffect(() => {
    if (!open) return
    if (!enabled.some(option => option.value === active)) setActive(enabled.find(option => option.value === value)?.value ?? enabled[0]?.value)
  }, [open, filtered, active, value])
  useEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeId])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const target = event.target
      if (target instanceof Node && !popup.current?.contains(target) && !trigger.current?.contains(target)) close()
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault()
        event.stopPropagation()
        close(true)
      }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const keyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
    // Return the tab sequence to the trigger's location, rather than the end of body (portal).
    if (event.key === 'Tab') { close(true); return }
    if (event.key === 'Enter' || event.key === ' ' && event.target !== search.current) {
      event.preventDefault(); choose(filtered[activeIndex]); return
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      // Home/End within editable search text keep their normal caret behavior.
      if (event.target === search.current && ['Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const index = enabled.findIndex(option => option.value === active)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1
        : event.key === 'ArrowDown' ? (index + 1) % enabled.length : (index - 1 + enabled.length) % enabled.length
      setActive(enabled[next]?.value)
    } else if (!canSearch && event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const now = Date.now()
      typeahead.current = { text: `${now - typeahead.current.time < 700 ? typeahead.current.text : ''}${event.key}`.toLocaleLowerCase(), time: now }
      const match = enabled.find(option => option.label.toLocaleLowerCase().startsWith(typeahead.current.text))
      if (match) setActive(match.value)
    }
  }

  return <>
    <button ref={trigger} id={id} type="button" role="combobox" className={`hl-select-trigger ${className}`} disabled={disabled}
      aria-label={label} aria-describedby={describedBy} aria-expanded={open && !disabled} aria-haspopup="listbox" aria-controls={open ? listId : undefined}
      title={selected?.label ?? placeholder} onClick={() => open ? close() : show()}
      onKeyDown={event => {
        if (open) { keyboard(event); return }
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); show(event.key === 'ArrowUp' ? 'last' : 'first') }
      }}>
      <span className={`hl-select-value ${selected ? '' : 'is-placeholder'}`}>{selected?.icon && <span className="hl-select-icon">{selected.icon}</span>}<span className="hl-select-value-text">{selected?.label ?? placeholder}</span></span><ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && !disabled && createPortal(<div ref={popup} className="hl-select-popover" style={position} onKeyDown={keyboard}>
      {canSearch && <div className="hl-select-search"><Search size={14} aria-hidden="true" /><input ref={search} type="search" role="searchbox" aria-label={`搜索${label}`} aria-controls={listId} aria-activedescendant={activeId} autoComplete="off" value={query} placeholder="输入关键词搜索…" onChange={event => setQuery(event.target.value)} onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }} /></div>}
      <div ref={list} id={listId} role="listbox" aria-label={label} aria-activedescendant={!canSearch ? activeId : undefined} tabIndex={-1} className="hl-select-options">
        {filtered.map((option, index) => <div key={option.value} id={`${uid}-option-${index}`} role="option" aria-selected={option.value === value} aria-disabled={option.disabled || undefined}
          className={`hl-select-option ${option.value === active && !option.disabled ? 'is-active' : ''}`} title={[option.label, option.description].filter(Boolean).join('\n')}
          onPointerMove={() => { if (!option.disabled) setActive(option.value) }} onPointerDown={event => event.preventDefault()} onClick={() => choose(option)}>
          <span className="hl-select-option-main">{option.icon && <span className="hl-select-icon">{option.icon}</span>}<span className="hl-select-option-copy"><span className="hl-select-option-label">{option.label}</span>{option.description && <span className="hl-select-option-description">{option.description}</span>}</span></span>
          {option.value === value && <Check size={15} aria-hidden="true" />}
        </div>)}
        {!filtered.length && <div className="hl-select-empty" role="status">{query ? '没有匹配的选项' : '暂无可选项'}</div>}
      </div>
    </div>, document.body)}
  </>
}

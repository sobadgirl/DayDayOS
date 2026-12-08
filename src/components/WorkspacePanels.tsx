import { ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject, type SyntheticEvent } from 'react'

export type WorkspacePanelState = { active: string; collapsed: Record<string, boolean> }
type WorkspacePanelOptions = {
  state?: WorkspacePanelState
  onChange?: (state: WorkspacePanelState) => void
  compactQuery?: string
  containerRef?: RefObject<HTMLElement | null>
  compactWidth?: number
  /** Media defaults only apply until this pane receives an explicit true/false choice. */
  autoCollapsed?: Record<string, string>
  /** Semantic route/context identity. A committed navigation outranks old interaction. */
  continuityKey?: string
  /** Currently available panes, also used to avoid reopening an explicitly closed pane. */
  availablePanels?: string[]
  /** Optional localStorage key to persist manual collapsed states (defaults to expanded). */
  storageKey?: string
}

function readPersistedCollapsed(storageKey?: string): Record<string, boolean> {
  if (!storageKey || typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const result: Record<string, boolean> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'boolean') result[k] = v
    }
    return result
  } catch {
    return {}
  }
}

/** UI-only pane selection; hiding a pane never unmounts its editor or conversation. */
export function useWorkspacePanels(initial: string, options?: WorkspacePanelOptions) {
  const [localState, setLocalState] = useState<WorkspacePanelState>(() => ({ active: initial, collapsed: readPersistedCollapsed(options?.storageKey) }))
  const state = options?.state ?? localState
  useEffect(() => {
    if (!options?.storageKey || options?.state || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(options.storageKey, JSON.stringify(localState.collapsed))
    } catch { /* ignore storage quota/privacy errors */ }
  }, [options?.storageKey, options?.state, localState.collapsed])
  const stateRef = useRef(state), optionsRef = useRef(options)
  stateRef.current = state
  optionsRef.current = options
  const [interaction, setInteraction] = useState<{ key: string; id: string; opened: string[] } | null>(null)
  const interactionKey = JSON.stringify([options?.continuityKey, state.active])
  const interactionKeyRef = useRef(interactionKey)
  interactionKeyRef.current = interactionKey
  useLayoutEffect(() => { setInteraction(null) }, [interactionKey])
  const compactQuery = options?.compactQuery ?? '(max-width: 1100px)'
  const [mediaCompact, setMediaCompact] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(compactQuery).matches))
  const [containerWidth, setContainerWidth] = useState<number | null>(null)
  const containerRef = options?.containerRef
  const compact = containerRef && containerWidth !== null ? containerWidth < (options?.compactWidth ?? 900) : mediaCompact
  const autoQueries = JSON.stringify(options?.autoCollapsed ?? {})
  const [automatic, setAutomatic] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.entries(options?.autoCollapsed ?? {}).map(([id, query]) => [id, typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches)])))
  const automaticRef = useRef(automatic)
  automaticRef.current = automatic
  const collapsed = { ...automatic, ...state.collapsed }
  if (interaction?.key === interactionKey) {
    for (const id of interaction.opened) if (state.collapsed[id] !== true) collapsed[id] = false
  }
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed
  const preferred = interaction?.key === interactionKey ? interaction.id : state.active
  const available = options?.availablePanels
  const usable = (id: string) => (!available || available.includes(id)) && state.collapsed[id] !== true
  const compactActive = usable(preferred) ? preferred : [state.active, initial, ...(available ?? [])].find(usable) ?? available?.[0] ?? initial
  // Wide layouts may use active to render a details surface. Passive task memory
  // must never replace that surface or write a controlled route on every wheel.
  const active = compact ? compactActive : state.active
  const prefix = useId()
  useEffect(() => {
    const media = window.matchMedia?.(compactQuery)
    if (!media) return
    const update = () => setMediaCompact(media.matches)
    update(); media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [compactQuery])
  useEffect(() => {
    const node = containerRef?.current
    if (!node) { setContainerWidth(null); return }
    const measure = () => {
      const width = node.getBoundingClientRect().width
      // A hidden workspace has no usable measurement; retain its last real width.
      if (width > 0) setContainerWidth(width)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(entries => {
      const width = entries.find(entry => entry.target === node)?.contentRect.width
      if (width && width > 0) setContainerWidth(width)
    })
    observer?.observe(node)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [containerRef])
  useEffect(() => {
    const entries = Object.entries(JSON.parse(autoQueries) as Record<string, string>).map(([id, query]) => [id, window.matchMedia?.(query)] as const)
    const update = () => setAutomatic(Object.fromEntries(entries.map(([id, media]) => [id, Boolean(media?.matches)])))
    update()
    for (const [, media] of entries) media?.addEventListener('change', update)
    return () => { for (const [, media] of entries) media?.removeEventListener('change', update) }
  }, [autoQueries])
  const update = useCallback((next: WorkspacePanelState) => {
    if (!optionsRef.current?.state) {
      stateRef.current = next
      setLocalState(next)
    }
    optionsRef.current?.onChange?.(next)
  }, [])
  const show = useCallback((id: string) => {
    setInteraction(null)
    const previous = stateRef.current
    const hasAutoDefault = Object.hasOwn(automaticRef.current, id)
    if (previous.active === id && previous.collapsed[id] === false) return
    if (previous.active === id && !hasAutoDefault && !previous.collapsed[id]) return
    update({ active: id, collapsed: previous.collapsed[id] || hasAutoDefault ? { ...previous.collapsed, [id]: false } : previous.collapsed })
  }, [update])
  const toggle = useCallback((id: string) => {
    const previous = stateRef.current
    const current = collapsedRef.current[id] ?? false
    update({ ...previous, collapsed: { ...previous.collapsed, [id]: !current } })
  }, [update])
  const panelId = useCallback((id: string) => `${prefix}-${id}`, [prefix])
  const interactionProps = useCallback((id: string): HTMLAttributes<HTMLElement> => {
    const remember = (event: SyntheticEvent<HTMLElement>, wheel = false) => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('[hidden]') || !event.currentTarget.contains(target)) return
      if (target.closest('[data-workspace-control]')?.getAttribute('data-workspace-control') === prefix) return
      const eventState = stateRef.current
      const eventOptions = optionsRef.current
      const eventAvailable = eventOptions?.availablePanels
      if (eventState.collapsed[id] === true || eventAvailable && !eventAvailable.includes(id)) return
      const container = eventOptions?.containerRef?.current
      const actualWidth = wheel && container ? container.getBoundingClientRect().width : undefined
      if (actualWidth !== undefined && actualWidth <= 0) return
      // A native wheel tail can hit a different old column after the physical
      // width changed but before React commits the one-pane layout. Geometry
      // changing under a stationary pointer is not a new task selection.
      const narrowingWheel = wheel && !compact && actualWidth !== undefined && actualWidth < (eventOptions?.compactWidth ?? 900)
      const key = interactionKeyRef.current
      const automaticPane = Object.hasOwn(automaticRef.current, id)
      setInteraction(previous => {
        if (narrowingWheel) {
          const preferred = previous?.key === key ? previous.id : eventState.active
          const usable = (candidate: string) => (!eventAvailable || eventAvailable.includes(candidate)) && eventState.collapsed[candidate] !== true
          const active = usable(preferred) ? preferred : [eventState.active, initial, ...(eventAvailable ?? [])].find(usable) ?? eventAvailable?.[0] ?? initial
          if (id !== active) return previous
        }
        // Use the updater queue rather than a second interaction ref, so an
        // earlier wheel or explicit show in this same batch is already applied.
        const opened = previous?.key === key ? previous.opened : []
        const nextOpened = automaticPane && !opened.includes(id) ? [...opened, id] : opened
        return previous?.key === key && previous.id === id && nextOpened === opened ? previous : { key, id, opened: nextOpened }
      })
    }
    return {
      onPointerDownCapture: event => { if (event.button === 0) remember(event) },
      onTouchStartCapture: remember,
      onWheelCapture: event => { if (!event.ctrlKey && (event.deltaX || event.deltaY)) remember(event, true) },
      onKeyDownCapture: event => { if (!['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) remember(event) },
      // Tab keyup targets the newly focused control; programmatic focus alone
      // never counts as interaction and cannot reopen a collapsed pane.
      onKeyUpCapture: event => { if (event.key === 'Tab') remember(event) },
    }
  }, [prefix, compact, initial])
  return { active, compact, collapsed, show, toggle, panelId, interactionProps, controlProps: { 'data-workspace-control': prefix } }
}
export type WorkspacePanels = ReturnType<typeof useWorkspacePanels>

export function WorkspacePanelTabs({ panels, items }: { panels: WorkspacePanels; items: Array<{ id: string; label: string; disabled?: boolean }> }) {
  return <nav className="wl-panel-tabs" aria-label="工作区面板" hidden={!panels.compact}>
    {items.map(item => <button type="button" key={item.id} aria-pressed={panels.active === item.id} aria-controls={panels.panelId(item.id)} disabled={item.disabled} onClick={() => panels.show(item.id)}>{item.label}</button>)}
  </nav>
}

export function WorkspacePane({ panels, id, label, className = '', collapsible = false, hidden = false, heading = true, lead, actions, collapsedContent, children }: {
  panels: WorkspacePanels; id: string; label: string; className?: string; collapsible?: boolean; hidden?: boolean; heading?: boolean; lead?: ReactNode; actions?: ReactNode; collapsedContent?: ReactNode; children: ReactNode
}) {
  const toggleButton = useRef<HTMLButtonElement>(null)
  const region = useRef<HTMLElement>(null)
  const isHidden = hidden || (panels.compact && panels.active !== id)
  const collapsed = !panels.compact && Boolean(panels.collapsed[id])
  useEffect(() => {
    // A file click or viewport change can hide the previously focused pane.
    if (!isHidden && collapsed && region.current?.contains(document.activeElement) && document.activeElement?.closest('[hidden]')) {
      (toggleButton.current ?? region.current)?.focus({ preventScroll: true })
      return
    }
    if (!isHidden && panels.active === id && document.activeElement?.closest('[hidden]')) region.current?.focus({ preventScroll: true })
  }, [isHidden, collapsed, panels.compact, panels.active, panels.collapsed, id])
  return <section ref={region} tabIndex={-1} id={panels.panelId(id)} className={`wl-pane ${className}`} data-pane={id} data-collapsed={collapsed} aria-label={label} hidden={isHidden}>
    {heading && <header className="wl-pane-header">
      {lead}
      {!collapsed && <><strong title={label}>{label}</strong>{actions}</>}
      {collapsible && !panels.compact && <button type="button" className="wl-pane-toggle" ref={toggleButton} aria-label={`${collapsed ? '展开' : '收起'}${label}`} aria-expanded={!collapsed} aria-controls={`${panels.panelId(id)}-body`} onClick={() => panels.toggle(id)}>{id === 'chat' ? (collapsed ? <ChevronsLeft size={16} /> : <ChevronsRight size={16} />) : (collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />)}</button>}
    </header>}
    {collapsed && (collapsedContent ?? <button type="button" className="wl-collapsed-label" onClick={() => { panels.show(id); toggleButton.current?.focus() }} aria-label={`展开${label}面板`}>{label}</button>)}
    <div className="wl-pane-body" id={`${panels.panelId(id)}-body`} hidden={collapsed} {...panels.interactionProps(id)}>{children}</div>
  </section>
}

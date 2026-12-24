import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import type { AppView } from '../../domain/types'
import { parseRoute, routeHref, type AppRoute } from './routes'
import { navigationEpoch, readSectionHistory, SECTION_HISTORY_KEY, sectionRoot, type SectionHistoryState } from './sectionHistory'

type RouteGuard = (next: AppRoute, current: AppRoute) => boolean
const snapshot = () => window.location.hash || '#/home'
const INDEX = 'hermesLiteIndex'
const ROUTE_CHANGED = 'daydayos:route'
const SECTIONS_RESET = 'daydayos:section-history-reset'

/** One URL authority, including back/forward and an unsaved-file exit guard. */
export function useHashRoute(guard?: RouteGuard) {
  const guardRef = useRef(guard)
  guardRef.current = guard
  const store = useMemo(() => {
    let accepted = snapshot()
    let index: number = Number.isInteger(window.history.state?.[INDEX]) ? window.history.state[INDEX] : 0
    let restoring = false
    let epoch = navigationEpoch()
    const saved = readSectionHistory(window.history.state?.[SECTION_HISTORY_KEY], epoch)
    let sections = saved.routes
    let seedCurrent = saved.seedCurrent
    const remember = (href: string) => {
      const route = parseRoute(href)
      if (route.notFound) return
      // Opening a recent conversation must not replace the user's list filters
      // or selected row. Detail and browse share identities, not navigation memory.
      if (route.view === 'sessions' && route.layout === 'detail') return
      // Immersive mode is a full-screen overlay, not a section browse position.
      if (route.immersive) return
      sections = { ...sections, [route.view]: routeHref(route) }
      seedCurrent = true
    }
    if (seedCurrent) remember(accepted)
    const synchronizeEpoch = () => {
      if (!epoch.persistent) return
      const current = navigationEpoch()
      if (current.value !== epoch.value) { epoch = current; sections = {}; seedCurrent = false }
    }
    const resetFromPeer = (event: Event) => {
      const next = (event as CustomEvent<typeof epoch>).detail
      if (!next || typeof next.value !== 'string' || next.value === epoch.value) return
      epoch = { ...next }; sections = {}; seedCurrent = false
    }
    const listeners = new Set<() => void>()
    const notify = () => { for (const listener of listeners) listener() }
    const allowed = (href: string) => !guardRef.current || guardRef.current(parseRoute(href), parseRoute(accepted))
    const stateAt = (value: number) => ({
      ...(window.history.state ?? {}), [INDEX]: value,
      [SECTION_HISTORY_KEY]: { version: 1, epoch: epoch.value, routes: { ...sections }, seedCurrent } satisfies SectionHistoryState
    })
    const observe = () => {
      synchronizeEpoch()
      const href = snapshot()
      if (restoring) {
        if (href === accepted) { restoring = false; window.history.replaceState(stateAt(index), '', accepted) }
        return
      }
      if (href === accepted) return
      const nextIndex: number | undefined = window.history.state?.[INDEX]
      if (!allowed(href)) {
        if (Number.isInteger(nextIndex) && nextIndex !== index) {
          restoring = true
          window.history.go(index - nextIndex!)
        } else window.history.replaceState(stateAt(index), '', accepted)
        return
      }
      index = Number.isInteger(nextIndex) ? nextIndex! : index + 1
      accepted = href
      // A history entry's older map must never roll back the latest visited positions.
      // Only the URL accepted by the guard updates this mount's memory.
      remember(href)
      window.history.replaceState(stateAt(index), '', href)
      notify()
    }
    const navigate = (next: AppRoute, replace = false) => {
      synchronizeEpoch()
      const href = routeHref(next)
      if (restoring || href === accepted || !allowed(href)) return false
      if (!replace) index++
      remember(href)
      window.history[replace ? 'replaceState' : 'pushState'](stateAt(index), '', href)
      accepted = href
      notify()
      window.dispatchEvent(new Event(ROUTE_CHANGED))
      return true
    }
    return {
      getSnapshot: () => accepted,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        if (listeners.size === 1) {
          synchronizeEpoch()
          window.history.replaceState(stateAt(index), '', window.location.href)
          window.addEventListener('hashchange', observe)
          window.addEventListener('popstate', observe)
          window.addEventListener(ROUTE_CHANGED, observe)
          window.addEventListener(SECTIONS_RESET, resetFromPeer)
          observe()
        }
        return () => {
          listeners.delete(listener)
          if (!listeners.size) {
            window.removeEventListener('hashchange', observe)
            window.removeEventListener('popstate', observe)
            window.removeEventListener(ROUTE_CHANGED, observe)
            window.removeEventListener(SECTIONS_RESET, resetFromPeer)
          }
        }
      },
      navigate,
      resumeSection: (view: AppView) => {
        synchronizeEpoch()
        const current = parseRoute(accepted)
        const returningToBrowse = view === 'sessions' && current.view === 'sessions' && current.layout === 'detail'
        if (!current.notFound && current.view === view && !returningToBrowse) return false
        const fallback: AppRoute = returningToBrowse
          ? { view: 'sessions', mode: current.mode, filter: current.filter, query: current.query, archived: current.archived }
          : sectionRoot(view)
        const remembered = sections[view] ? parseRoute(sections[view]!) : undefined
        return navigate(remembered && !remembered.immersive ? remembered : fallback)
      },
      forgetProjectSessions: (profile: string, ids: string[]) => {
        synchronizeEpoch()
        const href = sections.projects
        if (!href) return
        const remembered = parseRoute(href)
        if ((remembered.chatProfile ?? remembered.profile) === profile && remembered.chatSession && ids.includes(remembered.chatSession)) {
          sections = { ...sections, projects: routeHref({ ...remembered, chatSession: undefined }) }
          window.history.replaceState(stateAt(index), '', accepted)
        }
      },
      clearSectionHistory: () => {
        epoch = navigationEpoch(true)
        sections = {}
        seedCurrent = false
        window.history.replaceState(stateAt(index), '', accepted)
        window.dispatchEvent(new CustomEvent(SECTIONS_RESET, { detail: { ...epoch } }))
      },
      rememberCurrentSection: () => {
        synchronizeEpoch()
        remember(accepted)
        window.history.replaceState(stateAt(index), '', accepted)
      }
    }
  }, [])
  const hash = useSyncExternalStore(store.subscribe, store.getSnapshot, () => '#/home')
  const route = useMemo(() => parseRoute(hash), [hash])
  const navigate = useCallback((next: AppRoute, replace = false) => store.navigate(next, replace), [store])
  const resumeSection = useCallback((view: AppView) => store.resumeSection(view), [store])
  const clearSectionHistory = useCallback(() => store.clearSectionHistory(), [store])
  const rememberCurrentSection = useCallback(() => store.rememberCurrentSection(), [store])
  return { route, navigate, resumeSection, clearSectionHistory, rememberCurrentSection, forgetProjectSessions: store.forgetProjectSessions }
}

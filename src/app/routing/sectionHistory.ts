import type { AppView } from '../../domain/types'
import { parseRoute, routeHref, type AppRoute } from './routes'

export const SECTION_HISTORY_KEY = 'hermesLiteSectionHistory'
const EPOCH_KEY = 'hermesLiteNavigationEpoch'
const views: readonly AppView[] = ['home', 'bots', 'sessions', 'projects', 'boards', 'files']
export type SectionRoutes = Partial<Record<AppView, string>>
export type NavigationEpoch = { value: string; persistent: boolean }
export type SectionHistoryState = { version: 1; epoch: string; routes: SectionRoutes; seedCurrent: boolean }
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const newEpoch = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Only an opaque UI identity epoch is stored here; routes remain in history.state. */
export function navigationEpoch(reset = false): NavigationEpoch {
  try {
    const stored = sessionStorage.getItem(EPOCH_KEY)
    const value = !reset && stored ? stored : newEpoch()
    sessionStorage.setItem(EPOCH_KEY, value)
    return { value, persistent: true }
  } catch {
    // Storage-denied contexts keep navigation for this mount, never resurrect an old
    // account's persisted positions without a reliable identity boundary.
    return { value: newEpoch(), persistent: false }
  }
}

export function readSectionHistory(value: unknown, epoch: NavigationEpoch): { routes: SectionRoutes; seedCurrent: boolean } {
  if (!object(value) || value.version !== 1) return { routes: {}, seedCurrent: true }
  if (!epoch.persistent || value.epoch !== epoch.value) return { routes: {}, seedCurrent: false }
  const routes: SectionRoutes = {}
  if (object(value.routes)) {
    for (const view of views) {
      const href = value.routes[view]
      if (typeof href !== 'string') continue
      const route = parseRoute(href)
      if (!route.notFound && route.view === view && !(view === 'sessions' && route.layout === 'detail')) routes[view] = routeHref(route)
    }
  }
  return { routes, seedCurrent: value.seedCurrent !== false }
}

export function sectionRoot(view: AppView): AppRoute {
  return { view, ...(view === 'sessions' ? { mode: 'single' as const } : {}) }
}

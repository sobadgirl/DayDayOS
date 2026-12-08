import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionIndexStatus } from '../../app/hooks/useSessionIndex'
import type { BotDirectoryMetrics } from './metrics-types'
import { loadBotDirectoryMetricsBatch, sessionCountMetric, type BotDirectorySummary } from './metrics-service'

type Options = { profiles: string[]; enabled: boolean; identityKey: string | number; sessionStates: Record<string, SessionIndexStatus> }
const loading = (): BotDirectorySummary => ({
  skills: { status: 'loading' },
  projects: { status: 'loading' },
  cron: { status: 'loading' },
  mcp: { status: 'loading' },
  model: { status: 'loading' },
})

/** In-memory cache with manual refresh only (no automatic TTL refetch). */
export function useBotDirectoryMetrics(options: Options) {
  const { enabled, identityKey, sessionStates } = options
  const profilesKey = JSON.stringify([...new Set(options.profiles)].sort())
  const [entries, setEntries] = useState<Record<string, BotDirectorySummary>>({})
  const [refreshing, setRefreshing] = useState(false)
  const entriesRef = useRef(entries)
  const scope = useRef<{ identityKey: string | number } | null>(null)
  const [revision, setRevision] = useState(0)
  const refreshTargets = useRef<Set<string> | 'all'>(new Set())
  const refresh = useCallback((profile?: string) => {
    if (!profile) refreshTargets.current = 'all'
    else if (refreshTargets.current !== 'all') refreshTargets.current.add(profile)
    setRevision(value => value + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const sameScope = scope.current?.identityKey === identityKey
    scope.current = { identityKey }
    const profiles = JSON.parse(profilesKey) as string[]
    const nextCache: Record<string, BotDirectorySummary> = sameScope ? { ...entriesRef.current } : {}
    const targets = refreshTargets.current
    const publish = (next: Record<string, BotDirectorySummary>) => { if (!controller.signal.aborted) { entriesRef.current = next; setEntries(next) } }
    publish(nextCache)
    if (!enabled) {
      setRefreshing(false)
      return () => controller.abort()
    }
    refreshTargets.current = new Set()
    const queue = profiles.filter(profile => {
      const cached = nextCache[profile]
      if (!cached) return true
      if (targets === 'all' || targets.has(profile)) return true
      return Object.values(cached).some(metric => metric.status === 'loading' || metric.status === 'error')
    })
    if (!queue.length) {
      setRefreshing(false)
      return () => controller.abort()
    }
    for (const profile of queue) {
      nextCache[profile] = {
        skills: { status: 'loading', value: nextCache[profile]?.skills.value },
        projects: { status: 'loading', value: nextCache[profile]?.projects.value },
        cron: { status: 'loading', value: nextCache[profile]?.cron.value },
        mcp: { status: 'loading', value: nextCache[profile]?.mcp.value },
        model: { status: 'loading', value: nextCache[profile]?.model.value },
      }
    }
    publish({ ...nextCache })
    setRefreshing(true)

    void loadBotDirectoryMetricsBatch(queue, controller.signal, entriesRef.current).then(
      batch => {
        if (controller.signal.aborted) return
        const next = { ...entriesRef.current }
        for (const profile of queue) {
          const summary = batch[profile]
          if (summary) next[profile] = summary
        }
        publish(next)
        setRefreshing(false)
      },
      () => {
        if (controller.signal.aborted) return
        const next = { ...entriesRef.current }
        for (const profile of queue) {
          const prev = next[profile]
          next[profile] = {
            skills: { status: 'error', value: prev?.skills.value },
            projects: { status: 'error', value: prev?.projects.value },
            cron: { status: 'error', value: prev?.cron.value },
            mcp: { status: 'error', value: prev?.mcp.value },
            model: { status: 'error', value: prev?.model.value },
          }
        }
        publish(next)
        setRefreshing(false)
      },
    )
    return () => controller.abort()
  }, [enabled, identityKey, profilesKey, revision])

  const visible = scope.current?.identityKey === identityKey ? entries : {}
  const metrics = useMemo<Record<string, BotDirectoryMetrics>>(() => Object.fromEntries((JSON.parse(profilesKey) as string[]).map(profile => [profile, {
    ...(visible[profile] ?? loading()), sessions: sessionCountMetric(sessionStates[profile]),
  }])), [profilesKey, visible, sessionStates])
  return { metrics, refreshing, refresh }
}

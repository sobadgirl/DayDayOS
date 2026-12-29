/*
 * Read-only background MCP health sweep aligned with official Desktop
 * (`apps/desktop/src/store/mcp-health.ts`):
 * - Runs on connect and every 30 minutes thereafter.
 * - Reads cached backend runtime state via `mcp.servers.status` (never probes `/test`).
 * - Ignores local servers (stdio or loopback URL).
 * - Deduplicates alerts with a persisted 24h per-(profile, server) snooze.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { mcpService } from './mcp-service'
import {
  healthOf,
  MCP_HEALTH_CHECK_INTERVAL_MS,
  readMcpHealthSnooze,
  shouldNotify,
  writeMcpHealthSnooze,
  type McpHealthStatus,
} from './mcp-status'
import type { McpServersStatusResult, NativeRpcRequest } from './types'

export type McpHealthAlert = {
  key: string
  profile: string
  name: string
  status: 'needs-auth' | 'error'
}

export function useMcpHealth(
  profile: string | undefined,
  connected: boolean,
  request?: NativeRpcRequest,
) {
  const [alerts, setAlerts] = useState<McpHealthAlert[]>([])
  const lastStatusRef = useRef(new Map<string, McpHealthStatus>())
  const epochRef = useRef(0)

  const sweep = useCallback(async () => {
    if (!connected || !profile || !request) return
    const epoch = ++epochRef.current
    try {
      const [servers, status] = await Promise.all([
        mcpService.list(profile),
        request<McpServersStatusResult>('mcp.servers.status', { profile }),
      ])
      if (epoch !== epochRef.current) return
      const byName = new Map(servers.filter(item => item.enabled).map(item => [item.name, item]))
      const now = Date.now()
      const nextAlerts: McpHealthAlert[] = []
      for (const row of status.servers ?? []) {
        const server = byName.get(row.name)
        if (!server) continue
        const key = `${profile}::${row.name}`
        const next = healthOf(row, server)
        const previous = lastStatusRef.current.get(key) ?? null
        lastStatusRef.current.set(key, next)
        if ((next === 'needs-auth' || next === 'error') && shouldNotify(previous, next, readMcpHealthSnooze(key), now)) {
          nextAlerts.push({ key, profile, name: row.name, status: next })
        }
      }
      setAlerts(nextAlerts)
    } catch {
      // Backend unreachable or predates `mcp.servers.status`: retry next interval.
    }
  }, [connected, profile, request])

  useEffect(() => {
    if (!connected || !profile || !request) {
      setAlerts([])
      return
    }
    void sweep()
    const timer = window.setInterval(() => { void sweep() }, MCP_HEALTH_CHECK_INTERVAL_MS)
    return () => {
      epochRef.current++
      window.clearInterval(timer)
    }
  }, [connected, profile, request, sweep])

  const dismiss = useCallback((key: string) => {
    writeMcpHealthSnooze(key)
    setAlerts(current => current.filter(item => item.key !== key))
  }, [])

  const disable = useCallback(async (alert: McpHealthAlert) => {
    await mcpService.enabled(alert.profile, alert.name, false)
    lastStatusRef.current.delete(alert.key)
    setAlerts(current => current.filter(item => item.key !== alert.key))
  }, [])

  return { alerts, dismiss, disable, refresh: sweep }
}

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { loadBotDirectoryMetricsBatch, sessionCountMetric } from '../src/features/bot-directory/metrics-service'
import { useBotDirectoryMetrics } from '../src/features/bot-directory/useBotDirectoryMetrics'
import { checkPluginHealth, PluginMissingError } from '../src/services/plugin-health'
import type { SessionIndexStatus } from '../src/app/hooks/useSessionIndex'

const state = (change: Partial<SessionIndexStatus> = {}): SessionIndexStatus => ({ loaded: true, loading: false, refreshing: false, loadingMore: false, ...change })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function makeMetricsPayload(profiles: string[], overrides: Record<string, Record<string, unknown>> = {}) {
  return {
    profiles: Object.fromEntries(profiles.map(profile => [profile, {
      model: { model: `${profile}-model`, provider: 'native-provider' },
      skills: 1,
      projects: 2,
      cron: { total: 0, running: 0 },
      mcp: { installed: 0, enabled: 0 },
      ...overrides[profile],
    }])),
  }
}

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
  const url = new URL(String(input), window.location.origin)
  if (url.pathname === '/api/plugins/daydayos/health') {
    return Response.json({ ok: true, plugin: 'daydayos', version: '0.1.0' })
  }
  if (url.pathname === '/api/plugins/daydayos/bot-metrics') {
    const requested = (url.searchParams.get('profiles') ?? '').split(',').filter(Boolean)
    return Response.json(makeMetricsPayload(requested))
  }
  return new Response(null, { status: 404 })
})))

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('plugin health gate', () => {
  it('succeeds when the daydayos plugin health endpoint responds ok', async () => {
    await expect(checkPluginHealth()).resolves.toEqual({ ok: true, plugin: 'daydayos', version: '0.1.0' })
  })

  it.each([
    new Response(null, { status: 404 }),
    new Response(null, { status: 500 }),
    Response.json({ ok: false }),
    Response.json({ ok: true, plugin: 'other-plugin' }),
  ])('refuses to work with PluginMissingError when plugin is absent or invalid', async response => {
    vi.mocked(fetch).mockResolvedValueOnce(response)
    await expect(checkPluginHealth()).rejects.toBeInstanceOf(PluginMissingError)
  })
})

describe('BOT directory plugin batch metrics', () => {
  it('loads all requested profiles in one plugin HTTP request with credentials and abort signal', async () => {
    const controller = new AbortController()
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({
      profiles: {
        designer: { model: { model: 'm1', provider: 'p1' }, skills: 12, projects: 3, cron: { total: 5, running: 2 }, mcp: { installed: 3, enabled: 1 } },
        assistant: { model: null, skills: 0, projects: 0, cron: { total: 0, running: 0 }, mcp: { installed: 0, enabled: 0 } },
      },
    }))
    const batch = await loadBotDirectoryMetricsBatch(['designer', 'assistant'], controller.signal)
    const [url, options] = vi.mocked(fetch).mock.calls[0]
    expect(new URL(String(url), window.location.origin).pathname).toBe('/api/plugins/daydayos/bot-metrics')
    expect(new URL(String(url), window.location.origin).searchParams.get('profiles')).toBe('designer,assistant')
    expect(options).toMatchObject({ method: 'GET', credentials: 'include', signal: controller.signal })
    expect(batch.designer).toEqual({
      model: { status: 'ready', value: { model: 'm1', provider: 'p1' } },
      skills: { status: 'ready', value: 12 },
      projects: { status: 'ready', value: 3 },
      cron: { status: 'ready', value: { total: 5, running: 2 } },
      mcp: { status: 'ready', value: { installed: 3, enabled: 1 } },
    })
    expect(batch.assistant).toEqual({
      model: { status: 'ready', value: undefined },
      skills: { status: 'ready', value: 0 },
      projects: { status: 'ready', value: 0 },
      cron: { status: 'ready', value: { total: 0, running: 0 } },
      mcp: { status: 'ready', value: { installed: 0, enabled: 0 } },
    })
  })

  it('uses only a valid native total for sessions', () => {
    expect(sessionCountMetric()).toEqual({ status: 'loading', value: undefined })
    expect(sessionCountMetric(state())).toEqual({ status: 'ready', value: undefined })
    for (const total of [NaN, -1, 1.5, Infinity]) expect(sessionCountMetric(state({ total }))).toEqual({ status: 'ready', value: undefined })
    expect(sessionCountMetric(state({ total: 0 }))).toEqual({ status: 'ready', value: 0 })
    expect(sessionCountMetric(state({ total: 11884, loadingMore: true, nextOffset: 100 }))).toEqual({ status: 'ready', value: 11884 })
    expect(sessionCountMetric(state({ total: 11884, refreshing: true }))).toEqual({ status: 'loading', value: 11884 })
    expect(sessionCountMetric(state({ total: 11884, error: 'native read failed' }))).toEqual({ status: 'error', value: 11884 })
  })
})

describe('useBotDirectoryMetrics', () => {
  it('issues a single batch request for all profiles and isolates per-metric failures', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(makeMetricsPayload(['designer', 'assistant'], {
      designer: { cron: null, cronError: 'cron down' },
    })))
    const { result } = renderHook(() => useBotDirectoryMetrics({
      profiles: ['designer', 'designer', 'assistant'],
      enabled: true,
      identityKey: 1,
      sessionStates: { designer: state({ total: 11884 }), assistant: state({ total: 0 }) },
    }))
    await waitFor(() => expect(result.current.metrics.designer.model.status).toBe('ready'))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result.current.metrics.designer.cron).toEqual({ status: 'error', value: undefined })
    expect(result.current.metrics.designer.skills).toEqual({ status: 'ready', value: 1 })
    expect(result.current.metrics.designer.sessions.value).toBe(11884)
    expect(result.current.metrics.assistant.cron).toEqual({ status: 'ready', value: { total: 0, running: 0 } })
  })

  it('refreshes only the requested profile and retains previous values on error', async () => {
    const { result } = renderHook(() => useBotDirectoryMetrics({ profiles: ['a', 'b'], enabled: true, identityKey: 1, sessionStates: {} }))
    await waitFor(() => expect(result.current.metrics.b.model.status).toBe('ready'))
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    act(() => result.current.refresh('a'))
    await waitFor(() => expect(result.current.metrics.a.skills).toEqual({ status: 'error', value: 1 }))
    expect(result.current.metrics.b.model.value?.model).toBe('b-model')
    expect(new URL(String(vi.mocked(fetch).mock.calls[1][0]), window.location.origin).searchParams.get('profiles')).toBe('a')
  })

  it('ignores late results from an old login identity and drops removed profiles', async () => {
    const old = deferred<Response>(), current = deferred<Response>()
    vi.mocked(fetch).mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const { result, rerender } = renderHook(
      ({ identity, profiles }) => useBotDirectoryMetrics({ profiles, enabled: true, identityKey: identity, sessionStates: {} }),
      { initialProps: { identity: 1, profiles: ['removed', 'designer'] } },
    )
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    rerender({ identity: 2, profiles: ['designer'] })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    await act(async () => current.resolve(Response.json(makeMetricsPayload(['designer'], { designer: { model: { model: 'new-model' } } }))))
    await act(async () => old.resolve(Response.json(makeMetricsPayload(['removed', 'designer'], { designer: { model: { model: 'old-model' } } }))))
    await waitFor(() => expect(result.current.metrics.designer.model.value?.model).toBe('new-model'))
    expect(Object.keys(result.current.metrics)).toEqual(['designer'])
  })

  it('does not issue requests while disabled and only refreshes manually when requested', async () => {
    const { result, rerender } = renderHook(
      ({ profiles, enabled }) => useBotDirectoryMetrics({ profiles, enabled, identityKey: 1, sessionStates: {} }),
      { initialProps: { profiles: ['a', 'b'], enabled: false } },
    )
    expect(fetch).not.toHaveBeenCalled()
    rerender({ profiles: ['a', 'b'], enabled: true })
    await waitFor(() => expect(result.current.metrics.b.cron).toEqual({ status: 'ready', value: { total: 0, running: 0 } }))
    expect(fetch).toHaveBeenCalledTimes(1)
    rerender({ profiles: ['a'], enabled: false })
    rerender({ profiles: ['a', 'b'], enabled: true })
    expect(result.current.metrics.a.projects?.value).toBe(2)
    expect(result.current.metrics.b.projects?.value).toBe(2)
    expect(fetch).toHaveBeenCalledTimes(1)
    act(() => result.current.refresh())
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })
})

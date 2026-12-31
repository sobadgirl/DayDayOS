import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'
import type { HermesLiteGateway } from '../src/services/gateway/client'

const receipt = { session_id: 'parent', operation: 'branch', revision: 9, branched_session_id: 'child', copied_messages: 14 }
function setup() {
  const auth = new AbortController()
  const detail = { id: 'parent', profile: 'designer', runtime_revision: 8, runtime_generation: 2, archived: false }
  const snapshot = { session_id: 'parent', exists: true, runtime_revision: 8, runtime_generation: 2 }
  const fetcher = vi.fn(async (url: string) => Response.json(url.includes('mutation-snapshot') ? snapshot : detail))
  vi.stubGlobal('fetch', fetcher)
  const request = vi.fn(async (_method: string, _params: Record<string, unknown>): Promise<unknown> => receipt)
  const api = new HermesDomainApi({ request } as unknown as HermesLiteGateway)
  const fork = (row = 73, signal = auth.signal) => api.branchSession('designer', 'parent', row, signal)
  return { auth, detail, snapshot, fetcher, request, fork }
}

afterEach(() => vi.unstubAllGlobals())

describe('message-boundary session branches', () => {
  it('asks the owning profile to copy through the durable row exactly once for concurrent clicks', async () => {
    const { fork, request, fetcher } = setup()
    expect(await Promise.all([fork(), fork()])).toEqual(['child', 'child'])
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/api/sessions/parent?profile=designer', '/api/sessions/parent/mutation-snapshot?profile=designer'
    ])
    expect(request).toHaveBeenCalledExactlyOnceWith('session.mutate', {
      profile: 'designer', session_id: 'parent', request_id: expect.any(String),
      operation: 'branch', expected_revision: 8, expected_generation: 2, payload: { through_message_id: 73 }
    })
  })

  it('refuses invalid boundaries, mismatched profiles or stale snapshots before any mutation', async () => {
    const { fork, request, detail, snapshot, fetcher } = setup()
    for (const id of [0, -1, 4.5, Number.MAX_SAFE_INTEGER + 1, NaN]) await expect(fork(id)).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
    detail.profile = 'other'
    await expect(fork()).rejects.toThrow()
    detail.profile = 'designer'
    snapshot.runtime_revision++
    await expect(fork()).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  })

  it('retains the exact write after timeout, then permits a deliberate second branch after success', async () => {
    const { fork, request, snapshot, detail } = setup()
    request.mockRejectedValueOnce(new Error('disconnected'))
    await expect(fork()).rejects.toMatchObject({ uncertain: true })
    detail.runtime_revision = snapshot.runtime_revision = 10
    expect(await fork()).toBe('child')
    expect(request.mock.calls[1]).toEqual(request.mock.calls[0])
    await fork()
    expect(request.mock.calls[2][1].request_id).not.toBe(request.mock.calls[0][1].request_id)
    expect(request.mock.calls[2][1].expected_revision).toBe(10)
  })

  it.each([{ session_id: 'other' }, { branched_session_id: 'parent' }, { branched_session_id: '' }, { operation: 'rename' }, { copied_messages: 0 }, { revision: -1 }])(
    'reconciles a mismatched receipt without launching a fresh request: %o', async mismatch => {
      const { fork, request } = setup()
      request.mockResolvedValueOnce({ ...receipt, ...mismatch })
      await expect(fork()).rejects.toMatchObject({ uncertain: true })
      expect(await fork()).toBe('child')
      expect(request.mock.calls[1]).toEqual(request.mock.calls[0])
    }
  )

  it('rereads the fences only after a definite rejection and never widens the branch', async () => {
    const { request, fork, detail, snapshot } = setup()
    request.mockRejectedValueOnce({ data: { reason: 'revision_conflict' } })
    await expect(fork()).rejects.toMatchObject({ uncertain: false })
    detail.runtime_revision = snapshot.runtime_revision = 11
    await fork()
    expect(request.mock.calls[1][1]).toMatchObject({ expected_revision: 11, payload: { through_message_id: 73 } })
    expect(request.mock.calls[1][1].request_id).not.toBe(request.mock.calls[0][1].request_id)
  })

  it('never replays a prior login’s uncertain write to another login or another row', async () => {
    const { request, fork, auth } = setup()
    request.mockRejectedValueOnce(new Error('timeout'))
    await expect(fork()).rejects.toMatchObject({ uncertain: true })
    await fork(74)
    auth.abort()
    await expect(fork()).rejects.toMatchObject({ name: 'AbortError' })
    await fork(73, new AbortController().signal)
    expect(new Set(request.mock.calls.map(([, frame]) => frame.request_id)).size).toBe(3)
  })

  it('stops before writing if identity changes while reading the revision', async () => {
    const { request, fork, auth } = setup()
    const pending = fork()
    auth.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).not.toHaveBeenCalled()
  })
})

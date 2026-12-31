// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { isDesktopExtra, runDesktopExtra } from '../src/features/chat-composer/desktop-extras'

const owner = { profile: 'writer', session_id: 'runtime-77' }
function fixture() {
  const request = vi.fn()
  const confirm = vi.fn().mockReturnValue(true)
  vi.stubGlobal('confirm', confirm)
  const run = (name: string, arg = '') => runDesktopExtra(request, { profile: owner.profile, sessionId: owner.session_id }, name, arg)
  return { request, run, confirm }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('refuses missing runtime and does not claim an unknown action', async () => {
  const { request } = fixture()
  expect(isDesktopExtra('/memory', '')).toBe(true)
  expect(isDesktopExtra('/wake', 'status')).toBe(true)
  expect(isDesktopExtra('/wake', 'on')).toBe(false)
  expect(isDesktopExtra('/unknown', '')).toBe(false)
  await expect(runDesktopExtra(request, { profile: 'writer' }, '/yolo', '')).rejects.toThrow('会话')
  expect(request).not.toHaveBeenCalled()
})

it('allows remote CDP status without exposing the gateway endpoint or allowing remote changes', async () => {
  const { request, run } = fixture()
  request.mockResolvedValue({ connected: true, url: 'https://example.test?token=private', messages: ['private'] })
  expect(await run('/browser')).toEqual({ kind: 'output', text: '浏览器已连接。' })
  await expect(run('/browser', 'disconnect')).rejects.toThrow('本机')
  await expect(run('/browser', 'connect')).rejects.toThrow('本机')
  expect(request).toHaveBeenCalledExactlyOnceWith('browser.manage', { ...owner, action: 'status' })
})

it('requires a verified native connection and consent before changing the live browser', async () => {
  const { request, confirm, run } = fixture()
  vi.stubGlobal('hermesLiteDesktop', { localConnection: vi.fn(async () => 'running') })
  confirm.mockReturnValueOnce(false)
  await expect(run('/browser', 'connect')).rejects.toThrow('取消')
  await expect(run('/browser', 'connect https://remote.invalid:9222')).rejects.toThrow('本机')
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce({ connected: true }).mockResolvedValueOnce({ connected: false })
  await run('/browser', 'connect localhost:9222')
  await run('/browser', 'disconnect')
  expect(request.mock.calls).toEqual([
    ['browser.manage', { ...owner, action: 'connect', url: 'http://localhost:9222/' }],
    ['browser.manage', { ...owner, action: 'disconnect' }]
  ])
})

it('lists pending memory for the selected profile with a read-only request and no approval side effects', async () => {
  const { request, confirm, run } = fixture()
  const get = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    write_approval: true, items: [{ id: '1234defa', target: 'user', action: 'add', summary: '偏好短答', stale: true }]
  }) })
  vi.stubGlobal('fetch', get)
  const result = await run('/memory', 'pending')
  expect(result).toMatchObject({ text: expect.stringContaining('1234defa') })
  expect(result).toMatchObject({ text: expect.stringContaining('偏好短答') })
  expect(get).toHaveBeenCalledExactlyOnceWith('/api/memory/pending?profile=writer', expect.objectContaining({ credentials: 'include' }))
  expect(request).not.toHaveBeenCalled()
  expect(confirm).not.toHaveBeenCalled()
})

it('sends a confirmed memory review once; refuses malformed identifiers, lost receipts and cancelled writes', async () => {
  const { request, confirm, run } = fixture()
  confirm.mockReturnValueOnce(false)
  await expect(run('/memory', 'approval off')).rejects.toThrow('取消')
  await expect(run('/memory', 'approve bogus')).rejects.toThrow('用法')
  request.mockResolvedValueOnce({ output: 'approved 1' }).mockRejectedValueOnce(new Error('lost reply'))
  expect(await run('/memory', 'approve 123456ab')).toEqual({ kind: 'output', text: 'approved 1' })
  await expect(run('/memory', 'reject all')).rejects.toThrow('lost reply')
  expect(request.mock.calls).toEqual([
    ['slash.exec', { ...owner, command: 'memory approve 123456ab' }],
    ['slash.exec', { ...owner, command: 'memory reject all' }]
  ])
})

it('waits for the gateway watcher before declaring handoff complete without replaying a lost receipt', async () => {
  vi.useFakeTimers()
  const { request, confirm, run } = fixture()
  const platform = 'telegram'
  confirm.mockReturnValueOnce(false)
  await expect(run('/handoff', platform)).rejects.toThrow('取消')
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce({ queued: true, platform }).mockRejectedValueOnce(new Error('gateway timeout'))
    .mockResolvedValueOnce({ state: 'running', platform }).mockResolvedValueOnce({ state: 'completed', platform })
  const task = run('/handoff', platform)
  await vi.advanceTimersByTimeAsync(2500)
  await expect(task).resolves.toMatchObject({ text: expect.stringContaining('已移交') })
  expect(request.mock.calls).toEqual([
    ['handoff.request', { ...owner, platform }], ['handoff.state', owner], ['handoff.state', owner], ['handoff.state', owner]
  ])
})

it('does not report success for a rejected or unresolved handoff', async () => {
  vi.useFakeTimers()
  const { request, run } = fixture()
  const platform = 'discord'
  request.mockResolvedValueOnce({ queued: true, platform }).mockResolvedValueOnce({ state: 'failed', platform })
    .mockResolvedValueOnce({ queued: true, platform }).mockResolvedValue({ state: 'pending', platform })
  const failed = run('/handoff', platform)
  await vi.advanceTimersByTimeAsync(800)
  await expect(failed).resolves.toMatchObject({ text: expect.stringContaining('失败') })
  const pending = run('/handoff', platform)
  await vi.advanceTimersByTimeAsync(61_000)
  await expect(pending).resolves.toMatchObject({ text: expect.stringContaining('尚未确认') })
  expect(request.mock.calls.filter(([method]) => method === 'handoff.request')).toHaveLength(2)
})

it('only sets an explicit session approval value after reading the actual owner and gaining consent', async () => {
  const { request, confirm, run } = fixture()
  const snapshot = { session_id: owner.session_id, info: { yolo: false } }
  request.mockResolvedValueOnce(snapshot).mockResolvedValueOnce(snapshot).mockResolvedValueOnce(snapshot)
    .mockResolvedValueOnce({ key: 'yolo', value: '1', scope: 'session' })
  await expect(run('/yolo', 'status')).resolves.toMatchObject({ text: expect.stringContaining('未启用') })
  confirm.mockReturnValueOnce(false)
  await expect(run('/yolo', 'on')).rejects.toThrow('取消')
  expect(request.mock.calls.every(([method]) => method === 'session.activate')).toBe(true)
  await run('/yolo')
  expect(request.mock.calls.filter(([method]) => method === 'config.set')).toEqual([
    ['config.set', { ...owner, key: 'yolo', value: '1', scope: 'session' }]
  ])
})

it('never toggles blind or silently changes global settings', async () => {
  const { request, run } = fixture()
  request.mockResolvedValueOnce({ session_id: 'a different session', info: { yolo: false } })
  await expect(run('/yolo')).rejects.toThrow('审批状态')
  await expect(run('/yolo', '--global')).rejects.toThrow('当前会话')
  expect(request).toHaveBeenCalledTimes(1)
})

it('only queries wake status without arming or stopping the listener', async () => {
  const { request, run } = fixture()
  request.mockResolvedValueOnce({ listening: false, enabled: true })
  await expect(run('/wake', 'status')).resolves.toMatchObject({ text: expect.stringContaining('未监听') })
  expect(request).toHaveBeenCalledExactlyOnceWith('wake.status', expect.objectContaining({ profile: 'writer' }))
})

it('stops polling when the initiating conversation is no longer mounted', async () => {
  vi.useFakeTimers()
  const { request } = fixture()
  const platform = 'telegram'
  let current = true
  request.mockResolvedValueOnce({ queued: true, platform })
  const task = runDesktopExtra(request, { profile: owner.profile, sessionId: owner.session_id, isCurrent: () => current }, '/handoff', platform)
  current = false
  await vi.advanceTimersByTimeAsync(900)
  await expect(task).resolves.toMatchObject({ text: expect.stringContaining('尚未确认') })
  expect(request).toHaveBeenCalledTimes(1)
})

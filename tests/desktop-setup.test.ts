// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { needsSetup, registerSetup } from '../desktop/setup.mjs'

const origin = 'http://127.0.0.1:9120'
const other = 'http://127.0.0.1:9220'
function fixture(initial: Record<string, unknown> = {}) {
  const config = { port: 4550, ...initial }
  const handles: Record<string, Function> = {}
  const frame = { isDestroyed: vi.fn(() => false) }
  const event = { senderFrame: frame, sender: { mainFrame: frame, send: vi.fn() } }
  const inspect = vi.fn(async () => ({ state: 'missing', origin }))
  const prepare = vi.fn(async (report: Function) => {
    report({ type: 'log', line: '正在安装' })
    return { state: 'stopped', origin }
  })
  let target = origin
  const save = vi.fn(values => Object.assign(config, values))
  const state = registerSetup({
    ipcMain: { handle: (channel: string, fn: Function) => { handles[channel] = fn } },
    assertAppSender: (sender: typeof event) => { if (sender.senderFrame !== sender.sender.mainFrame) throw new Error('forbidden') },
    saved: () => config, save, inspect, prepare, getTarget: () => target, selectTarget: (next: string) => { target = next },
  })
  const call = (name: string, argument?: string) => handles['desktop:setup-' + name](event, argument)
  return { call, config, state, inspect, prepare, save, event, frame, change: (next: string) => { target = next } }
}

describe('桌面首次设置 IPC', () => {
  it('仅检查不安装，主进程拒绝跳步和重复安装，完成回执可重读', async () => {
    const { call, prepare, save, config, state, event } = fixture()
    expect(await call('install')).toMatchObject({ state: 'blocked' })
    expect(await call('state')).toMatchObject({ state: 'missing' })
    expect(prepare).not.toHaveBeenCalled()
    expect(call('complete', origin)).toEqual({ ok: false })
    const first = call('install'), second = call('install')
    expect(state.installing()).toBe(true)
    expect(call('complete', origin)).toEqual({ ok: false })
    expect(await first).toEqual(await second)
    expect(prepare).toHaveBeenCalledOnce()
    expect(event.sender.send).toHaveBeenCalledWith('desktop:setup-progress', { type: 'log', line: '正在安装' })
    expect(await call('install')).toMatchObject({ state: 'blocked' })
    expect(save).not.toHaveBeenCalled()
    expect(call('complete', other)).toEqual({ ok: false })
    expect(call('complete', origin)).toEqual({ ok: true })
    expect(call('complete', origin)).toEqual({ ok: true })
    expect(save).toHaveBeenCalledOnce()
    expect(config).toEqual({ port: 4550, lastApi: origin, mode: 'local', onboardingCompletedVersion: 1 })
    expect(await call('state')).toEqual({ state: 'skip' })
    expect(await call('install')).toEqual({ state: 'skip' })
  })
  it('已有远程或完成标志直接走工作台，不检查或安装本机', async () => {
    for (const config of [{ mode: 'remote' }, { lastApi: 'https://example.test' }, { onboardingCompletedVersion: 1 }, { onboardingCompletedVersion: 3 }]) {
      const { call, inspect, prepare } = fixture(config)
      expect(await call('state')).toEqual({ state: 'skip' })
      expect(await call('install')).toEqual({ state: 'skip' })
      expect(inspect).not.toHaveBeenCalled()
      expect(prepare).not.toHaveBeenCalled()
    }
    expect(needsSetup({}, other)).toBe(false)
    expect(needsSetup({ onboardingCompletedVersion: '1', mode: 'local', lastApi: origin })).toBe(true)
  })
  it('只有检查过的页面可开始安装，离开页面后不传递安装结果或写标记', async () => {
    const { call, event, prepare, frame, save } = fixture()
    await call('state')
    event.senderFrame = { ...frame }
    expect(() => call('install')).toThrow('forbidden')
    event.sender.mainFrame = event.senderFrame
    expect(await call('install')).toMatchObject({ state: 'blocked' })
    await call('state')
    prepare.mockImplementationOnce(async report => {
      event.senderFrame.isDestroyed.mockReturnValue(true)
      report({ type: 'log', line: '安装结束' })
      return { state: 'running', origin }
    })
    expect(await call('install')).toMatchObject({ state: 'blocked' })
    expect(event.sender.send).not.toHaveBeenCalled()
    expect(call('complete', origin)).toEqual({ ok: false })
    expect(save).not.toHaveBeenCalled()
  })
  it('拒绝不同实例及跨目标的迟到结果', async () => {
    const { call, inspect, change, save } = fixture({ lastApi: other })
    expect(await call('state')).toMatchObject({ state: 'blocked' })
    inspect.mockImplementationOnce(async () => {
      change('https://example.test')
      return { state: 'running', origin: other }
    })
    expect(await call('state')).toMatchObject({ state: 'blocked' })
    expect(call('complete', other)).toEqual({ ok: false })
    expect(save).not.toHaveBeenCalled()
  })
  it('保留发现的非默认端口，写入失败时只需重试完成标记', async () => {
    const { call, inspect, save, state } = fixture()
    inspect.mockResolvedValue({ state: 'running', origin: other })
    expect(await call('state')).toMatchObject({ state: 'running', origin: other })
    save.mockImplementationOnce(() => { throw new Error('disk error') })
    expect(call('complete', other)).toEqual({ ok: false })
    expect(state.active()).toBe(true)
    expect(call('complete', other)).toEqual({ ok: true })
    expect(state.active()).toBe(false)
    expect(inspect).toHaveBeenCalledOnce()
  })
})

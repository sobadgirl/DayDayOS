// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HermesStatusPopover, summarizeLocalGateway } from '../src/components/HermesStatusPopover'
import type { LocalDiagnosticsSnapshot } from '../src/services/desktop'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function makeDiag(overrides: Partial<Extract<LocalDiagnosticsSnapshot, { available: true }>> = {}): Extract<LocalDiagnosticsSnapshot, { available: true }> {
  return {
    available: true,
    checkedAt: Date.parse('2026-12-30T16:34:02Z'),
    home: '/Users/demo/.hermes',
    port: 9120,
    portChecked: true,
    pid: 12345,
    pidAlive: false,
    listenerPid: null,
    gatewayState: 'stopped',
    startTime: null,
    updatedAt: null,
    activeAgents: null,
    restartRequested: false,
    exitReason: null,
    launchdStatus: null,
    logs: [],
    ...overrides,
  }
}

describe('summarizeLocalGateway', () => {
  it('returns null when online or diagnostics unavailable', () => {
    expect(summarizeLocalGateway({ phase: 'connected' }, makeDiag())).toBeNull()
    expect(summarizeLocalGateway({ phase: 'plugin_missing' }, makeDiag())).toBeNull()
    expect(summarizeLocalGateway({ phase: 'auth_required' }, makeDiag())).toBeNull()
    expect(summarizeLocalGateway({ phase: 'restarting' }, { available: false })).toBeNull()
  })

  it('distinguishes restarting, starting, stopping, and unresponsive listener', () => {
    expect(summarizeLocalGateway(
      { phase: 'restarting', reconnectAttempt: 3 },
      makeDiag({ restartRequested: true, gatewayState: 'restarting', pidAlive: true }),
    )).toMatchObject({ state: 'restarting', tone: 'connecting', text: '正在重启（第 3 次）', stopped: false })

    expect(summarizeLocalGateway(
      { phase: 'restarting', reconnectAttempt: 1 },
      makeDiag({ gatewayState: 'starting', pidAlive: true }),
    )).toMatchObject({ state: 'starting', tone: 'connecting', text: '正在启动（第 1 次）', stopped: false })

    expect(summarizeLocalGateway(
      { phase: 'error' },
      makeDiag({ gatewayState: 'stopping', pidAlive: true }),
    )).toMatchObject({ state: 'stopping', tone: 'error', text: '正在停止', stopped: false })

    expect(summarizeLocalGateway(
      { phase: 'restarting', reconnectAttempt: 2 },
      makeDiag({ listenerPid: 9999, pidAlive: true, gatewayState: 'running' }),
    )).toMatchObject({ state: 'running', tone: 'connecting', text: '进程在线 · 无响应（第 2 次）', stopped: false })
  })

  it('classifies stopped states accurately on POSIX and avoids false positives on Windows', () => {
    expect(summarizeLocalGateway(
      { phase: 'restarting', reconnectAttempt: 3 },
      makeDiag({ exitReason: 'SIGTERM received during upgrade' }),
    )).toMatchObject({ state: 'stopped', tone: 'error', stopped: true })

    expect(summarizeLocalGateway(
      { phase: 'restarting' },
      makeDiag({ launchdStatus: 'ai.hermes.gateway (未运行, 退出码 1)', pidAlive: null, gatewayState: null }),
    )).toMatchObject({ state: 'stopped', tone: 'error', text: '未运行（launchd 已退出）', stopped: true })

    expect(summarizeLocalGateway(
      { phase: 'restarting' },
      makeDiag({ portChecked: false, listenerPid: null, pidAlive: null, gatewayState: null }),
    )).toBeNull()

    expect(summarizeLocalGateway(
      { phase: 'restarting' },
      makeDiag({ portChecked: false, listenerPid: null, pidAlive: false, gatewayState: null }),
    )).toMatchObject({ state: 'stopped', tone: 'error', text: '已停止', stopped: true })
  })
})

describe('HermesStatusPopover proactive local status checks', () => {
  it('proactively inspects local diagnostics in restarting state (including password auth mode) and unlocks start action when stopped', async () => {
    const getLocalDiagnostics = vi.fn(async () => makeDiag({
      exitReason: 'unexpected exit',
      launchdStatus: 'ai.hermes.gateway (未运行, 退出码 1)',
    }))
    const gatewayAction = vi.fn(async () => ({ ok: true, native: true }))
    const onReconnect = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', {
      pickFolder: vi.fn(),
      getLocalDiagnostics,
      openLogsFolder: vi.fn(async () => ({ ok: true, native: true })),
      gatewayAction,
    })

    const view = render(
      <HermesStatusPopover
        status={{
          phase: 'restarting',
          origin: 'http://127.0.0.1:9120',
          reconnectAttempt: 3,
          authRequired: true,
          identity: { userId: 'u1', displayName: 'admin', provider: 'local' },
        }}
        onReconnect={onReconnect}
      />,
    )

    await waitFor(() => expect(getLocalDiagnostics).toHaveBeenCalledTimes(1))
    const trigger = screen.getByRole('button', { name: '正在重新连接…' })
    await waitFor(() => expect(trigger.getAttribute('title')).toContain('已停止（unexpected exit）'))

    fireEvent.click(trigger)
    await waitFor(() => expect(getLocalDiagnostics).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByText('连接设置'))
    expect(screen.getByText('账号登录（admin）')).toBeTruthy()
    expect(screen.getByText('已停止（unexpected exit）')).toBeTruthy()
    expect(screen.getByText('本机 Gateway 未运行，端口 9120 未监听（退出原因：unexpected exit）。')).toBeTruthy()

    const startBtn = screen.getByRole('button', { name: '启动' }) as HTMLButtonElement
    expect(startBtn.disabled).toBe(false)
    fireEvent.click(startBtn)
    fireEvent.click(screen.getByRole('button', { name: '确认启动' }))
    await waitFor(() => expect(gatewayAction).toHaveBeenCalledWith('start'))
    await waitFor(() => expect(onReconnect).toHaveBeenCalledOnce())

    view.rerender(
      <HermesStatusPopover
        status={{
          phase: 'restarting',
          origin: 'http://127.0.0.1:9120',
          reconnectAttempt: 4,
          authRequired: true,
          identity: { userId: 'u1', displayName: 'admin', provider: 'local' },
        }}
        onReconnect={onReconnect}
      />,
    )
    await waitFor(() => expect(getLocalDiagnostics).toHaveBeenCalledTimes(3))
  })

  it('does not proactively inspect when connected or on remote backends', async () => {
    const getLocalDiagnostics = vi.fn(async () => makeDiag())
    vi.stubGlobal('hermesLiteDesktop', {
      pickFolder: vi.fn(),
      getLocalDiagnostics,
    })

    const view = render(
      <HermesStatusPopover
        status={{ phase: 'connected', origin: 'http://127.0.0.1:9120', hermesVersion: '1.1.2' }}
      />,
    )
    view.rerender(
      <HermesStatusPopover
        status={{ phase: 'restarting', origin: 'https://hermes.example.com', reconnectAttempt: 2 }}
      />,
    )
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(getLocalDiagnostics).not.toHaveBeenCalled()
  })

  it('clears stale diagnostics and ignores late responses when local origin changes', async () => {
    let resolveFirst!: (value: LocalDiagnosticsSnapshot) => void
    const first = new Promise<LocalDiagnosticsSnapshot>(resolve => { resolveFirst = resolve })
    const getLocalDiagnostics = vi.fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(makeDiag({ port: 9121, listenerPid: 54321, pidAlive: true, gatewayState: 'running' }))
    vi.stubGlobal('hermesLiteDesktop', {
      pickFolder: vi.fn(),
      getLocalDiagnostics,
    })

    const view = render(
      <HermesStatusPopover
        status={{ phase: 'restarting', origin: 'http://127.0.0.1:9120', reconnectAttempt: 1 }}
      />,
    )
    await waitFor(() => expect(getLocalDiagnostics).toHaveBeenCalledTimes(1))

    view.rerender(
      <HermesStatusPopover
        status={{ phase: 'restarting', origin: 'http://127.0.0.1:9121', reconnectAttempt: 1 }}
      />,
    )
    await waitFor(() => expect(getLocalDiagnostics).toHaveBeenCalledTimes(2))
    const trigger = screen.getByRole('button', { name: '正在重新连接…' })
    await waitFor(() => expect(trigger.getAttribute('title')).toContain('进程在线 · 无响应（第 1 次）'))

    resolveFirst(makeDiag({ port: 9120, exitReason: 'stale error' }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(trigger.getAttribute('title')).toContain('进程在线 · 无响应（第 1 次）')
    expect(trigger.getAttribute('title')).not.toContain('stale error')
  })

  it('shows pidAlive and Windows portChecked fallback inside diagnostics panel', async () => {
    const getLocalDiagnostics = vi.fn(async () => makeDiag({
      portChecked: false,
      pid: 22222,
      pidAlive: false,
      listenerPid: null,
      gatewayState: 'stopped',
    }))
    vi.stubGlobal('hermesLiteDesktop', {
      pickFolder: vi.fn(),
      getLocalDiagnostics,
    })

    render(
      <HermesStatusPopover
        status={{ phase: 'error', origin: 'http://127.0.0.1:9120' }}
      />,
    )
    await waitFor(() => expect(getLocalDiagnostics).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: '工作台未连接' }))
    fireEvent.click(screen.getByText('连接设置'))
    fireEvent.click(screen.getByRole('button', { name: '诊断信息' }))
    expect(await screen.findByText('22222（已退出）')).toBeTruthy()
    expect(screen.getByText('未检测（当前系统）')).toBeTruthy()
  })
})

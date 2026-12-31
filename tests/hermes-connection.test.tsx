// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { probeHermesHealth } from '../src/services/hermes-health'
import { checkPluginHealth, PluginMissingError, PluginTransientError } from '../src/services/plugin-health'
import { HermesAuthError } from '../src/services/auth'
import { HermesStatusPopover } from '../src/components/HermesStatusPopover'
import { BackendSwitchDialog } from '../src/components/BackendSwitchDialog'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('Hermes health and plugin probes', () => {
  it('parses /api/health metadata including auth_required', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      version: '1.0.0',
      displayVersion: '1.0.0+abc',
      commit: 'abc',
      auth_required: true,
    }), { status: 200 })))
    await expect(probeHermesHealth()).resolves.toEqual({
      status: 'ok',
      info: { ok: true, version: '1.0.0', displayVersion: '1.0.0+abc', commit: 'abc', authRequired: true },
    })
  })

  it('classifies 502/503/504 as unreachable restarting state and 404 as unavailable fallback', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Bad Gateway', { status: 502 })))
    const down = await probeHermesHealth()
    expect(down.status).toBe('unreachable')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not found', { status: 404 })))
    await expect(probeHermesHealth()).resolves.toEqual({ status: 'unavailable' })
  })

  it('distinguishes auth failure, transient restart failure, and missing plugin in checkPluginHealth', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Unauthorized', { status: 401 })))
    await expect(checkPluginHealth()).rejects.toBeInstanceOf(HermesAuthError)

    vi.stubGlobal('fetch', vi.fn(async () => new Response('Bad Gateway', { status: 502 })))
    await expect(checkPluginHealth()).rejects.toBeInstanceOf(PluginTransientError)

    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })))
    await expect(checkPluginHealth()).rejects.toBeInstanceOf(PluginMissingError)

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, plugin: 'daydayos', version: '0.3.1' }), { status: 200 })))
    await expect(checkPluginHealth()).resolves.toEqual({ ok: true, plugin: 'daydayos', version: '0.3.1' })
  })
})

describe('HermesStatusPopover', () => {
  it('hides logout in loopback mode and exposes backend switch and version details', () => {
    const onSwitch = vi.fn()
    const onLogout = vi.fn()
    render(
      <HermesStatusPopover
        status={{
          phase: 'connected',
          origin: 'http://127.0.0.1:9120',
          hermesVersion: '1.0.0',
          pluginVersion: '0.3.1',
          authRequired: false,
          identity: { userId: 'local', displayName: 'Local', provider: 'loopback' },
        }}
        onSwitchBackend={onSwitch}
        onLogout={onLogout}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '已连接 Hermes' }))
    fireEvent.click(screen.getByText('连接设置'))
    expect(screen.getByText('本机免登录')).toBeTruthy()
    expect(screen.getByText('在线 · 1.0.0')).toBeTruthy()
    expect(screen.getByText('正常 · v0.3.1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '退出登录' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '切换后台' }))
    expect(onSwitch).toHaveBeenCalledOnce()
  })

  it('clearly separates online Hermes from missing DayDayOS plugin without exposing raw API paths', () => {
    render(
      <HermesStatusPopover
        status={{
          phase: 'plugin_missing',
          origin: 'http://127.0.0.1:9120',
          hermesVersion: '1.0.0',
          error: '未检测到 DayDayOS 后端插件（/api/plugins/daydayos/health）。请检查后重试。',
        }}
        onReconnect={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '插件未加载' }))
    fireEvent.click(screen.getByText('连接设置'))
    expect(screen.getByText('在线 · 1.0.0')).toBeTruthy()
    expect(screen.getByText('未加载')).toBeTruthy()
    expect(document.body.textContent).not.toContain('/api/plugins/daydayos/health')
    expect(screen.getByRole('alert').textContent).toBe('未检测到 DayDayOS 后端插件。请检查后重试。')
  })

  it('shows restarting attempt count, auth button when auth_required, and logout for webapp auth', () => {
    const onOpenAuth = vi.fn()
    const onLogout = vi.fn()
    const view = render(
      <HermesStatusPopover
        status={{
          phase: 'restarting',
          origin: 'https://hermes.example.com',
          reconnectAttempt: 3,
          error: 'Hermes 后端暂时不可用（HTTP 502）',
        }}
        onReconnect={vi.fn()}
        onOpenAuth={onOpenAuth}
        onLogout={onLogout}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '正在重启 / 重连中…' }))
    fireEvent.click(screen.getByText('连接设置'))
    expect(screen.getByText('重连中（第 3 次）')).toBeTruthy()
    expect(screen.getByText('远程')).toBeTruthy()

    view.rerender(
      <HermesStatusPopover
        status={{
          phase: 'auth_required',
          origin: 'https://hermes.example.com',
          authRequired: true,
        }}
        onOpenAuth={onOpenAuth}
        onSwitchBackend={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(onOpenAuth).toHaveBeenCalledOnce()

    view.rerender(
      <HermesStatusPopover
        status={{
          phase: 'connected',
          origin: 'https://hermes.example.com',
          authRequired: true,
          identity: { userId: 'u1', displayName: 'Alice', provider: 'local' },
        }}
        onLogout={onLogout}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '已连接 Hermes' }))
    fireEvent.click(screen.getByText('连接设置'))
    expect(screen.getByText('账号登录（Alice）')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }))
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('disables local diagnostics buttons on web and remote desktop backends', () => {
    const view = render(
      <HermesStatusPopover
        status={{ phase: 'restarting', origin: 'http://127.0.0.1:9120', reconnectAttempt: 2 }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '正在重启 / 重连中…' }))
    fireEvent.click(screen.getByText('连接设置'))
    expect((screen.getByRole('button', { name: '进程与日志' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '打开日志目录' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('仅桌面端连接本机 Hermes 时可用')).toBeTruthy()

    const getLocalDiagnostics = vi.fn()
    const openLogsFolder = vi.fn()
    vi.stubGlobal('hermesLiteDesktop', {
      pickFolder: vi.fn(),
      getLocalDiagnostics,
      openLogsFolder,
    })
    view.rerender(
      <HermesStatusPopover
        status={{ phase: 'restarting', origin: 'https://hermes.example.com', reconnectAttempt: 2 }}
      />,
    )
    expect((screen.getByRole('button', { name: '进程与日志' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '打开日志目录' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('仅连接本机 Hermes 时可用')).toBeTruthy()
    expect(getLocalDiagnostics).not.toHaveBeenCalled()
    expect(openLogsFolder).not.toHaveBeenCalled()
  })

  it('loads local PID, state, and log tails when running on desktop against local Hermes', async () => {
    const getLocalDiagnostics = vi.fn(async () => ({
      available: true as const,
      checkedAt: Date.now(),
      home: '/Users/demo/.hermes',
      port: 9120,
      pid: 98049,
      listenerPid: null,
      gatewayState: 'restarting',
      startTime: Date.parse('2026-12-25T09:04:34Z'),
      updatedAt: '2026-12-25T09:38:41Z',
      activeAgents: 1,
      restartRequested: true,
      exitReason: null,
      launchdStatus: 'ai.hermes.gateway (PID 97391)',
      logs: [
        { id: 'gateway', label: 'Gateway', file: 'gateway.log', path: '/Users/demo/.hermes/logs/gateway.log', tail: 'booting gateway...' },
        { id: 'gateway-error', label: 'Gateway 错误', file: 'gateway.error.log', path: '/Users/demo/.hermes/logs/gateway.error.log', tail: 'sample error line' },
      ],
    }))
    const openLogsFolder = vi.fn(async () => ({ ok: true, native: true }))
    vi.stubGlobal('hermesLiteDesktop', {
      pickFolder: vi.fn(),
      getLocalDiagnostics,
      openLogsFolder,
    })

    render(
      <HermesStatusPopover
        status={{ phase: 'restarting', origin: 'http://127.0.0.1:9120', reconnectAttempt: 5 }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '正在重启 / 重连中…' }))
    fireEvent.click(screen.getByText('连接设置'))
    const inspectBtn = screen.getByRole('button', { name: '进程与日志' }) as HTMLButtonElement
    const logsBtn = screen.getByRole('button', { name: '打开日志目录' }) as HTMLButtonElement
    expect(inspectBtn.disabled).toBe(false)
    expect(logsBtn.disabled).toBe(false)

    fireEvent.click(inspectBtn)
    expect(await screen.findByText('98049')).toBeTruthy()
    expect(screen.getByText('未监听')).toBeTruthy()
    expect(screen.getByText('已请求重启')).toBeTruthy()
    expect(screen.getByText('ai.hermes.gateway (PID 97391)')).toBeTruthy()
    expect(screen.getByText('booting gateway...')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Gateway 错误' }))
    expect(screen.getByText('sample error line')).toBeTruthy()

    fireEvent.click(logsBtn)
    await waitFor(() => expect(openLogsFolder).toHaveBeenCalledOnce())
  })
})

describe('BackendSwitchDialog', () => {
  it('switches to a chosen backend, supports preset reset, and retains errors inline', async () => {
    const onSwitch = vi.fn()
      .mockRejectedValueOnce(new Error('连接不上这个地址'))
      .mockResolvedValueOnce(undefined)
    const onClose = vi.fn()
    render(
      <BackendSwitchDialog
        currentOrigin="https://old.example.com"
        onSwitch={onSwitch}
        onClose={onClose}
      />,
    )
    const input = await screen.findByLabelText('Hermes 后台地址') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://new.example.com' } })
    fireEvent.click(await screen.findByRole('button', { name: '连接并切换' }))
    expect((await screen.findByRole('alert')).textContent).toBe('连接不上这个地址')
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /本机默认/ }))
    expect(input.value).toBe('http://127.0.0.1:9120')
    fireEvent.click(screen.getByRole('button', { name: '连接并切换' }))
    await waitFor(() => expect(onSwitch).toHaveBeenLastCalledWith('http://127.0.0.1:9120'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  })
})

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
    expect(screen.getByText('本机免认证（loopback）')).toBeTruthy()
    expect(screen.getByText('v0.3.1 · 正常')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '退出后端认证' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '切换后台' }))
    expect(onSwitch).toHaveBeenCalledOnce()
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
    expect(screen.getByText(/第 3 次/)).toBeTruthy()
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
    fireEvent.click(screen.getByRole('button', { name: '认证 Hermes 后端' }))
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
    expect(screen.getByText('Webapp 认证（Alice）')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '退出后端认证' }))
    expect(onLogout).toHaveBeenCalledOnce()
  })
})

describe('BackendSwitchDialog', () => {
  it('switches to a chosen backend, supports preset reset, and retains errors inline', async () => {
    const onSwitch = vi.fn()
      .mockRejectedValueOnce(new Error('连接不上这个地址'))
      .mockResolvedValueOnce(undefined)
    const onClose = vi.fn()
    const onOpenChooser = vi.fn()
    render(
      <BackendSwitchDialog
        currentOrigin="https://old.example.com"
        hasDesktopChooser
        onSwitch={onSwitch}
        onOpenChooser={onOpenChooser}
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

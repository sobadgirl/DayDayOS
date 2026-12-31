// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HermesStatusPopover } from '../src/components/HermesStatusPopover'
import { SystemSettingsDialog } from '../src/components/SystemSettingsDialog'

afterEach(() => {
  cleanup()
  delete (globalThis as { hermesLiteDesktop?: unknown }).hermesLiteDesktop
})

describe('HermesStatusPopover gateway controls', () => {
  it('stays dedicated to backend connection status and does not include chat mode switch', async () => {
    render(
      <HermesStatusPopover
        status={{ phase: 'connected', origin: 'http://127.0.0.1:9120', hermesVersion: '1.1.2' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '工作台已连接' }))
    expect(await screen.findByText('Hermes')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '对话模式' })).toBeNull()
  })

  it('requires secondary confirmation before restarting local gateway and triggers reconnect', async () => {
    const gatewayAction = vi.fn().mockResolvedValue({ ok: true, native: true })
    const onReconnect = vi.fn()
    ;(globalThis as { hermesLiteDesktop?: unknown }).hermesLiteDesktop = {
      pickFolder: vi.fn(),
      gatewayAction,
    }

    render(
      <HermesStatusPopover
        status={{ phase: 'connected', origin: 'http://127.0.0.1:9120', hermesVersion: '1.1.2' }}
        onReconnect={onReconnect}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '工作台已连接' }))
    fireEvent.click(await screen.findByRole('button', { name: '重启' }))

    expect(screen.getByRole('alertdialog', { name: '确认重启 Gateway' })).toBeTruthy()
    expect(gatewayAction).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(gatewayAction).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '重启' }))
    fireEvent.click(screen.getByRole('button', { name: '确认重启' }))
    await waitFor(() => expect(gatewayAction).toHaveBeenCalledWith('restart'))
    await waitFor(() => expect(onReconnect).toHaveBeenCalled())
  })
})

describe('SystemSettingsDialog', () => {
  it('switches chat mode between bot and session', () => {
    const onChatModeChange = vi.fn()
    const onClose = vi.fn()
    render(
      <SystemSettingsDialog
        chatMode="bot"
        onChatModeChange={onChatModeChange}
        onClose={onClose}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /经典会话/ }))
    expect(onChatModeChange).toHaveBeenCalledWith('session')
    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    expect(onClose).toHaveBeenCalled()
  })
})

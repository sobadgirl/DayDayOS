// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupCreatePanel, type GroupCreatePanelProps } from '../src/features/groups/GroupCreatePanel'
import type { GroupRequest } from '../src/features/groups/service'
import type { Bot } from '../src/domain/types'

afterEach(cleanup)
const bots: Bot[] = ['default', 'designer', 'parked'].map(id => ({ id, name: id, group: '', subtitle: '', description: '', emoji: '', accent: '', online: true, lastSeen: '' }))
const caps = { methods: ['groups.create'], driver: true, seatable_profiles: ['default', 'designer'] }
function props(overrides: Partial<GroupCreatePanelProps> = {}): GroupCreatePanelProps {
  return { bots, contextKey: 'account-1', initialOwner: 'default', connected: true, registry: new Map(), onCancel: vi.fn(), onCreated: vi.fn(), request: vi.fn().mockResolvedValue(caps) as GroupRequest, ...overrides }
}
async function fill() {
  await screen.findByRole('checkbox', { name: /^群成员 designer / })
  fireEvent.change(screen.getByRole('textbox', { name: '群名称' }), { target: { value: '设计讨论' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /^群成员 default / }))
  fireEvent.click(screen.getByRole('checkbox', { name: /^群成员 designer / }))
}

describe('GroupCreatePanel', () => {
  it('offers native seatable members only and creates under the chosen owner, not a selected member', async () => {
    const request = vi.fn().mockImplementation(async (method, frame) => method === 'groups.capabilities' ? caps : ({ room: { room_id: frame.room_id, name: frame.name, members: frame.members } }))
    const onCreated = vi.fn()
    render(<GroupCreatePanel {...props({ request: request as GroupRequest, onCreated, initialOwner: 'designer' })} />)
    await fill()
    expect(screen.queryByRole('checkbox', { name: /^群成员 parked / })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '创建群聊' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(request.mock.calls.find(call => call[0] === 'groups.create')?.[1].profile).toBe('designer')
    expect(onCreated.mock.calls[0][0]).toMatchObject({ ownerProfile: 'designer', name: '设计讨论' })
  })
  it('fences late capabilities after changing owner and clears old selected seats', async () => {
    let resolve!: (value: unknown) => void
    const request = vi.fn().mockImplementation((_method, frame) => frame.profile === 'default' ? new Promise(resolver => { resolve = resolver }) : Promise.resolve({ ...caps, seatable_profiles: ['designer', 'parked'] }))
    render(<GroupCreatePanel {...props({ request: request as GroupRequest })} />)
    fireEvent.click(screen.getByRole('combobox', { name: '群创建者' }))
    fireEvent.click(screen.getByRole('option', { name: /^designer/ }))
    await screen.findByRole('checkbox', { name: /^群成员 parked / })
    await act(async () => resolve(caps))
    expect(screen.queryByRole('checkbox', { name: /^群成员 default / })).toBeNull()
    expect(request.mock.calls.map(call => call[1].profile)).toEqual(['default', 'designer'])
  })
  it('keeps uncertain creation locked and restores the same intent after leaving and returning', async () => {
    let writes = 0
    const request = vi.fn().mockImplementation(async (method, frame) => {
      if (method === 'groups.capabilities') return caps
      if (++writes === 1) throw new Error('disconnected')
      return { room: { room_id: frame.room_id, name: frame.name, members: frame.members } }
    })
    const p = props({ request: request as GroupRequest })
    const view = render(<GroupCreatePanel {...p} />); await fill()
    fireEvent.click(screen.getByRole('button', { name: '创建群聊' }))
    await screen.findByRole('button', { name: '重试确认创建结果' })
    expect((screen.getByRole('textbox', { name: '群名称' }) as HTMLInputElement).disabled).toBe(true)
    view.unmount(); render(<GroupCreatePanel {...p} />)
    expect((screen.getByRole('textbox', { name: '群名称' }) as HTMLInputElement).value).toBe('设计讨论')
    expect(writes).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: '重试确认创建结果' }))
    await waitFor(() => expect(p.onCreated).toHaveBeenCalledOnce())
    const frames = request.mock.calls.filter(call => call[0] === 'groups.create')
    expect(frames[1]).toEqual(frames[0]); expect(p.registry!.size).toBe(0)
  })
  it('does not publish an old account receipt to the new identity or duplicate a pending submission', async () => {
    let resolve!: (value: unknown) => void; let frame!: Record<string, unknown>
    const request = vi.fn().mockImplementation((method, params) => method === 'groups.capabilities' ? Promise.resolve(caps) : new Promise(resolver => { resolve = resolver; frame = params }))
    const p = props({ request: request as GroupRequest }); const view = render(<GroupCreatePanel {...p} />); await fill()
    const button = screen.getByRole('button', { name: '创建群聊' })
    fireEvent.click(button); fireEvent.click(button)
    expect(request.mock.calls.filter(call => call[0] === 'groups.create')).toHaveLength(1)
    view.rerender(<GroupCreatePanel {...p} contextKey="account-2" />)
    await act(async () => resolve({ room: { room_id: frame.room_id, name: frame.name, members: frame.members } }))
    expect(p.onCreated).not.toHaveBeenCalled()
    expect((screen.getByRole('textbox', { name: '群名称' }) as HTMLInputElement).value).toBe('')
  })
  it('shows capability failure and retry, and never treats unsupported creation as an empty successful group', async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error('permission denied')).mockResolvedValueOnce({ ...caps, methods: [] })
    render(<GroupCreatePanel {...props({ request: request as GroupRequest })} />)
    await screen.findByRole('button', { name: '重试读取群聊能力' })
    fireEvent.click(screen.getByRole('button', { name: '重试读取群聊能力' }))
    await screen.findByText('当前 Hermes 连接不支持原生群聊创建。')
    expect((screen.getByRole('button', { name: '创建群聊' }) as HTMLButtonElement).disabled).toBe(true)
    expect(request.mock.calls.every(call => call[0] === 'groups.capabilities')).toBe(true)
  })
  it('does not navigate on a late receipt after disconnection, even if the connection has already returned', async () => {
    let resolve!: (value: unknown) => void; let frame!: Record<string, unknown>
    const request = vi.fn().mockImplementation((method, params) => method === 'groups.capabilities' ? Promise.resolve(caps) : new Promise(resolver => { resolve = resolver; frame = params }))
    const p = props({ request: request as GroupRequest }); const view = render(<GroupCreatePanel {...p} />); await fill()
    fireEvent.click(screen.getByRole('button', { name: '创建群聊' }))
    view.rerender(<GroupCreatePanel {...p} connected={false} />)
    view.rerender(<GroupCreatePanel {...p} connected />)
    await act(async () => resolve({ room: { room_id: frame.room_id, name: frame.name, members: frame.members } }))
    expect(p.onCreated).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '打开已创建的群聊' }))
    await waitFor(() => expect(p.onCreated).toHaveBeenCalledOnce())
    expect(request.mock.calls.filter(call => call[0] === 'groups.create')).toHaveLength(1)
  })
})

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BotCard } from '../src/components/BotCard'
import { BotProfileView } from '../src/components/BotProfileView'
import { BotSkillsPanel } from '../src/features/bot-profile/BotSkillsPanel'
import type { Bot } from '../src/domain/types'
import type { BotProfileManagementApi } from '../src/features/bot-profile/types'
import type { HubManagedStatusResponse, HubProfileManagedStatus } from '../src/features/hub/service'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const demoBot: Bot = {
  id: 'ops',
  name: '运维搭档',
  description: '负责部署与监控',
  accent: '#2563eb',
  online: true,
  model: 'gpt-5',
  provider: 'openai',
  tags: ['运维'],
}

const managedInfo: HubProfileManagedStatus = {
  profile: 'ops',
  managed: true,
  asset_id: 'prf_01OPS',
  hub_id: 'hub_team',
  hub_display_name: '团队空间',
  local_version: '0.2.0',
  remote_version: '0.3.0',
  remote_revision: 2,
  changelog: '优化巡检提示词',
  has_update: true,
  skill_update_count: 1,
  skill_updates: ['weekly-brief'],
  skills: {
    'weekly-brief': {
      mount_name: 'weekly-brief',
      asset_id: 'skl_01WEEKLY',
      hub_id: 'hub_team',
      hub_display_name: '团队空间',
      folder: 'ops',
      name: 'weekly-brief',
      local_version: '1.0.0',
      remote_version: '1.1.0',
      remote_revision: 3,
      changelog: '补充周报模板',
      symlinked: true,
      has_update: true,
    },
  },
}

const statusPayload: HubManagedStatusResponse = {
  loggedIn: true,
  offline: false,
  checkedRemote: true,
  profiles: { ops: managedInfo },
}

describe('Hub managed badges and version update UX', () => {
  it('renders subtle Hub mark and combined update pill on managed BotCard, and nothing on unmanaged cards', () => {
    const { rerender } = render(<BotCard bot={demoBot} selected={false} onOpen={vi.fn()} />)
    expect(screen.queryByLabelText(/由 DayDayOS Hub 托管/)).toBeNull()
    expect(screen.queryByText(/可更新/)).toBeNull()

    rerender(<BotCard bot={demoBot} selected={false} onOpen={vi.fn()} hubStatus={managedInfo} />)
    expect(screen.getByLabelText(/由 DayDayOS Hub 托管/)).toBeTruthy()
    expect(screen.getByText('可更新 · 含 1 技能')).toBeTruthy()

    rerender(<BotCard bot={demoBot} selected={false} onOpen={vi.fn()} hubStatus={{ ...managedInfo, managed: false, has_update: false }} />)
    expect(screen.queryByLabelText(/由 DayDayOS Hub 托管/)).toBeNull()
    expect(screen.getByText('1 技能可更新')).toBeTruthy()
  })

  it('opens profile Hub version popover, shows local vs cloud versions, and installs update', async () => {
    const installCalls: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/hub/managed-status')) {
        return new Response(JSON.stringify(statusPayload), { status: 200 })
      }
      if (url.includes('/hub/assets/prf_01OPS/install')) {
        installCalls.push({ url, body: JSON.parse(String(init?.body)) })
        return new Response(JSON.stringify({ installed: true, kind: 'profile', config_path: '~/.hermes/profiles/ops/config.yaml' }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }))

    render(<BotProfileView bot={demoBot} onChat={vi.fn()} />)
    const trigger = await screen.findByRole('button', { name: /v0\.2\.0 → v0\.3\.0/ })
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'BOT Hub 版本管理' })
    expect(within(dialog).getByText('v0.2.0')).toBeTruthy()
    expect(within(dialog).getByText('v0.3.0')).toBeTruthy()
    expect(within(dialog).getByText(/优化巡检提示词/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '更新至 v0.3.0' }))
    await waitFor(() => expect(installCalls.length).toBe(1))
    expect(installCalls[0].body).toEqual({ target_profile: 'ops', version: '0.3.0' })
    expect(await screen.findByText(/已更新至 v0\.3\.0/)).toBeTruthy()
  })

  it('shows Hub version popover on managed skill card and triggers symlink update', async () => {
    const installCalls: Array<unknown> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/hub/assets/skl_01WEEKLY/install')) {
        installCalls.push(JSON.parse(String(init?.body)))
        return new Response(JSON.stringify({ installed: true, kind: 'skill', symlink_path: '~/.hermes/profiles/ops/skills/weekly-brief' }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }))

    const api = {
      listSkills: vi.fn(async () => [{ name: 'weekly-brief', description: '周报汇总', category: 'ops', enabled: true, locked: false }]),
    } as unknown as BotProfileManagementApi

    render(
      <BotSkillsPanel
        api={api}
        profile="ops"
        canDiscard={() => true}
        onDirtyChange={vi.fn()}
        hubSkills={managedInfo.skills}
        hubLoggedIn
        hubOffline={false}
      />,
    )
    const trigger = await screen.findByRole('button', { name: /v1\.0\.0/ })
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: '技能 Hub 版本管理' })).toBeTruthy()
    expect(screen.getByText(/软链/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '更新至 v1.1.0' }))
    await waitFor(() => expect(installCalls.length).toBe(1))
    expect(installCalls[0]).toEqual({ target_profile: 'ops', folder: 'ops', version: '1.1.0' })
  })

  it('disables sync-to-Hub buttons when logged out', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/hub/managed-status')) {
        return new Response(JSON.stringify({ loggedIn: false, offline: false, checkedRemote: false, profiles: {} }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }))

    const { unmount } = render(<BotProfileView bot={demoBot} onChat={vi.fn()} />)
    const profBtn = await screen.findByRole('button', { name: '同步到 Hub' })
    expect((profBtn as HTMLButtonElement).disabled).toBe(true)
    unmount()

    const api = {
      listSkills: vi.fn(async () => [{ name: 'local-skill', description: '本地技能', category: 'ops', enabled: true, locked: false }]),
    } as unknown as BotProfileManagementApi
    render(<BotSkillsPanel api={api} profile="ops" canDiscard={() => true} onDirtyChange={vi.fn()} hubLoggedIn={false} />)
    const skillBtn = await screen.findByRole('button', { name: '同步技能 local-skill 到 Hub' })
    expect((skillBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens hub chooser & inline hub creation when syncing an unbound profile', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, body })
      if (url.includes('/hub/managed-status')) {
        return new Response(JSON.stringify({ loggedIn: true, offline: false, checkedRemote: true, profiles: {} }), { status: 200 })
      }
      if (url.endsWith('/hub/hubs') && method === 'GET') {
        return new Response(JSON.stringify({ session: { loggedIn: true }, offline: false, mine: [], discover: [] }), { status: 200 })
      }
      if (url.endsWith('/hub/hubs') && method === 'POST') {
        return new Response(JSON.stringify({ hub_id: 'hub_new', slug: 'team-ops', display_name: '运维组', visibility: 'private', owner_id: 'u1', owner_username: 'me', description: '', coordinate: 'me/team-ops', assets_count: 0, members_count: 1, created_at: 1 }), { status: 200 })
      }
      if (url.includes('/hub/profiles/ops/publish') && method === 'POST') {
        return new Response(JSON.stringify({ published: true, kind: 'profile', created: true, asset_id: 'prf_new', hub_id: 'hub_new', version: '0.1.0', revision: 1, content_hash: 'abc' }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }))

    render(<BotProfileView bot={demoBot} onChat={vi.fn()} />)
    const trigger = await screen.findByRole('button', { name: '同步到 Hub' })
    await waitFor(() => expect((trigger as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog', { name: /同步 BOT「运维搭档」到 Hub/ })
    fireEvent.change(await within(dialog).findByPlaceholderText('如 team-ops'), { target: { value: 'team-ops' } })
    fireEvent.change(within(dialog).getByPlaceholderText('如 运维团队 Hub'), { target: { value: '运维组' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '创建并选中' }))

    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: '目标 Hub' })).toBeTruthy())
    fireEvent.click(within(dialog).getByRole('button', { name: '同步到 Hub' }))
    expect(await within(dialog).findByText(/已创建并同步到 Hub/)).toBeTruthy()
    expect(within(dialog).getByText('prf_new')).toBeTruthy()
    expect(calls.find(c => c.url.includes('/hub/profiles/ops/publish'))?.body).toMatchObject({ hub_id: 'hub_new', version: '0.1.0' })
  })

  it('opens direct version-bump publish dialog for a bound skill', async () => {
    const calls: Array<{ url: string; body?: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (url.includes('/publish')) {
        calls.push({ url, body })
        return new Response(JSON.stringify({ published: true, kind: 'skill', created: false, asset_id: 'skl_01WEEKLY', hub_id: 'hub_team', version: '1.0.1', revision: 4, content_hash: 'def' }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }))

    const api = {
      listSkills: vi.fn(async () => [{ name: 'weekly-brief', description: '周报汇总', category: 'ops', enabled: true, locked: false }]),
    } as unknown as BotProfileManagementApi

    render(<BotSkillsPanel api={api} profile="ops" canDiscard={() => true} onDirtyChange={vi.fn()} hubSkills={managedInfo.skills} hubLoggedIn />)
    const syncBtn = await screen.findByRole('button', { name: '同步技能 weekly-brief 到 Hub' })
    fireEvent.click(syncBtn)
    const dialog = screen.getByRole('dialog', { name: /同步技能「weekly-brief」到 Hub/ })
    expect(within(dialog).getByText('skl_01WEEKLY')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '发布新版本' }))
    await waitFor(() => expect(calls.length).toBe(1))
    expect(calls[0].body).toMatchObject({ hub_id: 'hub_team', folder: 'ops', version: '1.0.1' })
    expect(await within(dialog).findByText(/已发布新版本到 Hub/)).toBeTruthy()
  })
})

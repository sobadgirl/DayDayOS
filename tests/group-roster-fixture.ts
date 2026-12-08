import { vi } from 'vitest'
import type { Bot } from '../src/domain/types'
import type { DepartmentRequest } from '../src/features/bot-directory/types'

export function profile(id: string, name: string, sectionId: string | null = null, sectionName: string | null = null) {
  return {
    name: id, display_name: name,
    ui_meta: { 'hermes-bots': { title: name, sectionId, sectionName } },
    ui_meta_revisions: { 'hermes-bots': 1 },
  }
}

/** Isolated native profile inventory shared by the directory and App journey tests. */
export function groupRoster(profiles: ReturnType<typeof profile>[]) {
  const rows = structuredClone(profiles)
  const transport = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (method === 'profiles.list') return { profiles: structuredClone(rows) }
    if (method !== 'profiles.configure') throw new Error('Unexpected fixture RPC ' + method)
    const row = rows.find(row => row.name === params.profile && row.name === params.name)
    if (!row) throw new Error('Missing BOT')
    const revision = row.ui_meta_revisions['hermes-bots']
    if ((params.ui_meta_expected_revisions as typeof row.ui_meta_revisions)['hermes-bots'] !== revision) {
      return { applied: { ui_meta: false, ui_meta_conflicts: { 'hermes-bots': revision } } }
    }
    row.ui_meta = structuredClone(params.ui_meta as typeof row.ui_meta)
    row.ui_meta_revisions['hermes-bots'] += 1
    return { applied: { ui_meta: true } }
  })
  const bots = (): Bot[] => rows.map(row => {
    const { title, sectionId, sectionName } = row.ui_meta['hermes-bots']
    return {
      id: row.name, name: title, group: sectionName ?? '未分组',
      sectionId: sectionId ?? undefined, sectionName: sectionName ?? undefined,
      subtitle: '', description: '', emoji: '', accent: '#6755df', online: true, lastSeen: '',
    }
  })
  const writes = () => transport.mock.calls.filter(([method]) => method === 'profiles.configure')
  return { rows, bots, transport, request: transport as DepartmentRequest, writes }
}

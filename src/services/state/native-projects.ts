import type { ProjectItem, ProjectMember } from '../../domain/types'
import type { NativeRequest } from './project-members'

/** A native project with an explicit agents array is not the legacy per-profile registry. */
export function nativeProjectAgents(value: unknown): string[] | undefined {
  if (value == null) return undefined
  if (!Array.isArray(value) || !value.length || !value.every(item => typeof item === 'string' && item.trim() === item && item.length > 0)) throw new Error('Hermes 返回的原生项目成员格式无效。')
  return [...new Set(value as string[])].sort()
}

export function projectProfiles(project: ProjectItem): string[] {
  return project.nativeAgents ?? (project.ownerProfile ? [project.ownerProfile] : [])
}

/** Keep old independent projects grouped by profile; dedupe only an explicitly shared native ID. */
export function coalesceNativeProjects(rows: ProjectItem[], previous: ProjectItem[] = [], preferred: Record<string, string> = {}): ProjectItem[] {
  const previousOwners = new Map(previous.map(p => [p.id, p.ownerProfile]))
  const buckets = new Map<string, ProjectItem[]>()
  const result: ProjectItem[] = []
  for (const row of rows) {
    if (!row.nativeAgents) { result.push(row); continue }
    const group = buckets.get(row.id)
    if (group) group.push(row)
    else { buckets.set(row.id, [row]); result.push(row) }
  }
  return result.map(row => {
    if (!row.nativeAgents) return row
    const group = buckets.get(row.id)!
    const agents = row.nativeAgents
    // Never union stale sets: prefer a consistent row, and use its actual routing profile.
    const same = group.filter(r => JSON.stringify(r.nativeAgents) === JSON.stringify(agents) && r.primaryPath === row.primaryPath)
    const owner = [preferred[row.id], previousOwners.get(row.id), ...agents].find(name => name && same.some(r => r.ownerProfile === name))
    const chosen = same.find(r => r.ownerProfile === owner) ?? row
    return { ...chosen, active: same.some(r => r.active), nativeAgents: [...agents] }
  })
}

/** Existing UI keeps one routing BOT in front. Native agents supply the other members, not ui_meta. */
export function nativeProjectMembers(project: ProjectItem): ProjectMember[] {
  if (!project.nativeAgents || !project.ownerProfile) return []
  return project.nativeAgents.filter(profileId => profileId !== project.ownerProfile).map(profileId => ({
    id: `${project.ownerProfile}:${project.id}:${profileId}`, profileId, addedAt: ''
  }))
}

export function projectVisibleTo(project: ProjectItem, profile: string | undefined): boolean {
  return Boolean(profile && projectProfiles(project).includes(profile))
}

const record = (x: unknown): Record<string, unknown> | undefined => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : undefined

/** Newer backend owns the entire membership set. Write only a current native set, then read back. */
export class NativeProjectMemberStore {
  private queues = new Map<string, Promise<unknown>>()
  constructor(private readonly request: NativeRequest) {}

  private async read(profile: string, id: string): Promise<string[]> {
    const result = record(await this.request('projects.get', { profile, id }))
    const row = record(result?.project)
    const agents = nativeProjectAgents(row?.agents)
    if (row?.id !== id || !agents || !agents.includes(profile)) throw new Error('Hermes 未返回可用的原生项目成员，请刷新项目。')
    return agents
  }

  change(profile: string, id: string, member: string, add: boolean): Promise<string[]> {
    if (!member || member === profile) return Promise.reject(new Error('当前项目入口 BOT 不能通过成员操作移除。'))
    const previous = this.queues.get(id) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(async () => {
      const before = await this.read(profile, id)
      const expected = [...new Set(add ? [...before, member] : before.filter(agent => agent !== member))].sort()
      if (JSON.stringify(before) === JSON.stringify(expected)) return before
      // set_agents replaces the full list. Reread just before writing; no native atomic CAS exists.
      const latest = await this.read(profile, id)
      if (JSON.stringify(latest) !== JSON.stringify(before)) throw new Error('原生项目成员发生并发修改，请刷新后重试。')
      let writeError: unknown
      try {
        const reply = record(await this.request('projects.set_agents', { profile, id, agents: expected }))
        const row = record(reply?.project)
        if (row?.id !== id || JSON.stringify(nativeProjectAgents(row.agents)) !== JSON.stringify(expected)) writeError = new Error('Hermes 未确认项目成员变更。')
      } catch (error) { writeError = error }
      const actual = await this.read(profile, id).catch(() => undefined)
      if (!actual || JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error('原生项目成员保存结果未确认，请刷新核对；不会自动重试。', { cause: writeError })
      }
      return actual
    })
    this.queues.set(id, next)
    void next.finally(() => { if (this.queues.get(id) === next) this.queues.delete(id) }).catch(() => undefined)
    return next
  }
}

/** Native shared identity is independent of the UI routing BOT; legacy per-profile keys stay valid. */
export const NATIVE_PROJECT_KEY_OWNER = '@shared'
export function projectIdentityKey(project: Pick<ProjectItem, 'id' | 'ownerProfile' | 'nativeAgents'>): string {
  return `${project.nativeAgents ? NATIVE_PROJECT_KEY_OWNER : project.ownerProfile ?? ''}:${project.id}`
}
export function legacyProjectKeys(project: ProjectItem): string[] {
  return project.nativeAgents ? project.nativeAgents.map(profile => `${profile}:${project.id}`) : []
}

/** Interpret existing pin keys as the shared project; preserve unrelated legacy keys. */
export function normalizeNativeProjectKeys(keys: Iterable<string>, projects: ProjectItem[]): string[] {
  // ids are unique on this native host. A former attached profile's old pin remains the
  // same project even after that profile is unshared. Legacy hosts keep profile-qualified ids.
  const shared = new Map(projects.filter(project => project.nativeAgents).map(project => [project.id, projectIdentityKey(project)]))
  return [...new Set([...keys].map(key => {
    const colon = key.indexOf(':')
    return colon > 0 ? shared.get(key.slice(colon + 1)) ?? key : key
  }))]
}

/** Presentation data only. Copy existing local UI preferences once to the stable native ID.
 * Leave the old entries untouched for a rollback to the v1.0.0 client. */
export function migrateNativeProjectUiPreferences(projects: ProjectItem[], storage: Storage | undefined = globalThis.localStorage): void {
  if (!storage) return
  for (const [key, prefix] of [
    ['daydayos.projectLastFile.v1', ''],
    ['daydayos.immersiveFileTabs.v1', 'project:'],
    ['daydayos.project-member-hidden-groups.v1', ''],
  ]) {
    try {
      const raw: unknown = JSON.parse(storage.getItem(key) ?? 'null')
      const entries = record(raw)
      if (!entries) continue
      let changed = false
      for (const project of projects.filter(p => p.nativeAgents)) {
        const target = prefix + projectIdentityKey(project)
        if (Object.hasOwn(entries, target)) continue
        const candidates = legacyProjectKeys(project).map(alias => entries[prefix + alias]).filter(value => value !== undefined)
        // Do not silently choose between different old drafts or workspaces.
        if (candidates.length && candidates.every(value => JSON.stringify(value) === JSON.stringify(candidates[0]))) {
          entries[target] = candidates[0]; changed = true
        }
      }
      if (changed) storage.setItem(key, JSON.stringify(entries))
    } catch { /* Unavailable storage is not a project write failure. */ }
  }
}

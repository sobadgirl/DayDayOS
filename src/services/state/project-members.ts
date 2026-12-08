import type { ProjectMember } from '../../domain/types'

/**
 * The only persisted product extension: project membership. It lives on the project's owner profile in
 * native `ui_meta['daydayos'].projectMembers[projectId]`, so `hermes backup` and a named
 * `hermes profile export` carry it. Callers identify a project as `<owner>:<projectId>`.
 */
const NS = 'daydayos'
/** Where members lived before; read once to move them into Hermes. */
export const LEGACY_PROJECT_MEMBERS_KEY = 'daydayos.project-members.v1'

export type NativeRequest = (method: string, params: Record<string, unknown>) => Promise<unknown>
type Entry = { profileId: string; addedAt: string }
type Projects = Record<string, Entry[]>

const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined

function entries(value: unknown): Entry[] {
  if (!Array.isArray(value)) return []
  const unique = new Map<string, Entry>()
  for (const item of value) {
    const { profileId, addedAt } = record(item) ?? {}
    if (typeof profileId !== 'string' || !profileId.trim() || typeof addedAt !== 'string' || !Number.isFinite(Date.parse(addedAt))) continue
    if (!unique.has(profileId)) unique.set(profileId, { profileId, addedAt })
  }
  return [...unique.values()]
}

function split(projectKey: string): [string, string] {
  const colon = projectKey.indexOf(':')
  const owner = projectKey.slice(0, colon), projectId = projectKey.slice(colon + 1)
  if (colon < 1 || !projectId.trim()) throw new Error('项目成员信息无效。')
  return [owner, projectId]
}

// Ids are derived, so a profile imported under another name keeps its members.
const members = (projectKey: string, list: Entry[] = []): ProjectMember[] => list.map(item => ({ id: `${projectKey}:${item.profileId}`, ...item }))

function readLegacy(): Record<string, unknown> {
  try { return record(JSON.parse(globalThis.localStorage?.getItem(LEGACY_PROJECT_MEMBERS_KEY) ?? 'null')) ?? {} }
  catch { return {} }
}

function dropLegacy(keys: string[]): void {
  try {
    const legacy = readLegacy()
    for (const key of keys) delete legacy[key]
    if (Object.keys(legacy).length) globalThis.localStorage.setItem(LEGACY_PROJECT_MEMBERS_KEY, JSON.stringify(legacy))
    else globalThis.localStorage.removeItem(LEGACY_PROJECT_MEMBERS_KEY)
  } catch { /* Left behind, it merges again next time. */ }
}

export class ProjectMemberStore {
  private queues = new Map<string, Promise<unknown>>()

  constructor(private readonly request: NativeRequest) {}

  /** Reads and writes of one owner run in order, so a slow read never overtakes a later write. */
  private queue<T>(owner: string, task: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(owner) ?? Promise.resolve()).catch(() => undefined).then(task)
    this.queues.set(owner, next)
    return next
  }

  private async read(owner: string) {
    const reply = record(await this.request('profiles.list', { profile: owner, include_sessions: false }))
    const rows = Array.isArray(reply?.profiles) ? reply.profiles : []
    const row = record(rows.find(item => record(item)?.name === owner))
    if (!row) throw new Error(`读不到项目所属的 BOT「${owner}」。`)
    const container = row.ui_meta == null ? {} : record(row.ui_meta)
    const raw = container?.[NS]
    const meta = raw == null ? {} : record(raw)
    const stored = meta?.projectMembers == null ? {} : record(meta.projectMembers)
    if (!container || !meta || !stored) throw new Error('项目成员资料格式异常，已停止读写以保留原数据。')
    const revisions = record(row.ui_meta_revisions)
    const revision = revisions ? Number(revisions[NS] ?? 0) : undefined
    const projects: Projects = Object.fromEntries(Object.entries(stored).map(([id, list]) => [id, entries(list)]))
    return { meta, stored, projects, revision }
  }

  /** Applies `change` to the latest native copy, retrying when another client wrote in between. */
  private async update(owner: string, change: (projects: Projects) => Projects | null): Promise<Projects> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const state = await this.read(owner)
      const changed = change(state.projects)
      if (!changed) return state.projects
      const stored: Record<string, unknown> = { ...state.stored }
      for (const [id, list] of Object.entries(changed)) {
        if (list.length) stored[id] = list
        else delete stored[id]
      }
      let reply: unknown
      try {
        reply = await this.request('profiles.configure', {
          profile: owner, name: owner, ui_meta: { [NS]: { ...state.meta, projectMembers: stored } },
          ...(state.revision === undefined ? {} : { ui_meta_expected_revisions: { [NS]: state.revision } })
        })
      } catch { throw new Error('项目成员的保存结果尚未确认，请刷新核对后再操作。') }
      const applied = record(record(reply)?.applied)
      if (record(applied?.ui_meta_conflicts)) continue
      if (applied?.ui_meta !== true) throw new Error('Hermes 未保存项目成员，请检查连接后重试。')
      return { ...state.projects, ...changed }
    }
    throw new Error('项目成员正在被其他窗口修改，请刷新后重试。')
  }

  /** Members of one owner's projects, keyed by project key. Moves any browser-stored records first. */
  load(owner: string, projectIds: string[]): Promise<Record<string, ProjectMember[]>> {
    return this.queue(owner, async () => {
      const legacy = readLegacy()
      const pending = projectIds.filter(id => Object.hasOwn(legacy, `${owner}:${id}`))
      const projects = pending.length
        ? await this.update(owner, current => Object.fromEntries(pending.map(id => [id, entries([...(current[id] ?? []), ...entries(legacy[`${owner}:${id}`])])])))
        : (await this.read(owner)).projects
      if (pending.length) dropLegacy(pending.map(id => `${owner}:${id}`))
      return Object.fromEntries(projectIds.map(id => [`${owner}:${id}`, members(`${owner}:${id}`, projects[id])]))
    })
  }

  private edit(projectKey: string, change: (list: Entry[]) => Entry[]): Promise<ProjectMember[]> {
    const [owner, projectId] = split(projectKey)
    return this.queue(owner, async () => {
      const projects = await this.update(owner, current => {
        const before = current[projectId] ?? []
        const after = change(before)
        return JSON.stringify(after) === JSON.stringify(before) ? null : { [projectId]: after }
      })
      return members(projectKey, projects[projectId])
    })
  }

  replace(projectKey: string, next: ProjectMember[]): Promise<ProjectMember[]> {
    return this.edit(projectKey, () => entries(next))
  }

  upsert(projectKey: string, member: ProjectMember): Promise<ProjectMember[]> {
    const [entry] = entries([member])
    if (!entry) return Promise.reject(new Error('项目成员信息无效。'))
    return this.edit(projectKey, list => [...list.filter(item => item.profileId !== entry.profileId), entry])
  }

  remove(projectKey: string, memberId: string): Promise<ProjectMember[]> {
    return this.edit(projectKey, list => list.filter(item => `${projectKey}:${item.profileId}` !== memberId))
  }
}

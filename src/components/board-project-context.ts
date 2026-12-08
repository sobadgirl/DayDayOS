import type { BoardItem, ProjectItem } from '../domain/types'

export type BoardProjectContext = { kind: 'linked' | 'independent' | 'ambiguous' | 'unresolved'; label: string; detail?: string }

function distinctProjects(projects: ProjectItem[]) {
  // Project IDs belong to profile stores; the same ID under another owner is not a duplicate.
  return [...new Map(projects.map(project => [JSON.stringify([project.ownerProfile ?? null, project.id]), project])).values()]
}
function projectContext(candidates: ProjectItem[]): BoardProjectContext | undefined {
  const distinct = distinctProjects(candidates)
  if (distinct.length === 1) return { kind: 'linked', label: distinct[0].name }
  if (distinct.length > 1) return {
    kind: 'ambiguous', label: '关联项目待确认',
    detail: `无法唯一确定关联项目：${distinct.map(project => `${project.name}（${project.ownerProfile ?? 'owner 未提供'}）`).join('、')}。请在 Hermes 中核对绑定。`
  }
}

/** Read-only display projection. Native boards are shared by slug; projects are profile-scoped. */
export function boardProjectContext(board: BoardItem, projects: ProjectItem[] = []): BoardProjectContext {
  // Native board metadata is authoritative when present. Its project ID is not a profile ID.
  if (board.projectName?.trim()) return { kind: 'linked', label: board.projectName }
  if (board.projectId) return projectContext(projects.filter(project => project.id === board.projectId))
    ?? { kind: 'unresolved', label: '已关联项目，项目名称暂不可用' }

  // projects.board_slug and board.json.project_id are independent native fields. The latter
  // may be absent; use an exact slug relation, never a display name/path or the first owner.
  const slug = board.slug ?? board.id
  return projectContext(projects.filter(project => project.boardSlug === slug))
    ?? (board.projectCount > 0 ? { kind: 'unresolved', label: '已关联项目，项目名称暂不可用' } : { kind: 'independent', label: '独立看板' })
}

export type DepartmentRef = { id: string; name: string }
export const BOT_PROFILE_TABS = ['soul', 'memories', 'journal', 'files', 'workspace', 'skills', 'projects', 'settings', 'automation', 'mcp'] as const
export type BotProfileTab = typeof BOT_PROFILE_TABS[number]
export type Department = DepartmentRef & {
  memberProfileIds: string[]
  /** A native multi-profile rename may be incomplete; never hide this disagreement. */
  namesConflict: boolean
  observedNames: string[]
}
export type DepartmentProfile = { id: string; name: string; sectionId?: string; sectionName?: string }
export type DepartmentSnapshot = { departments: Department[]; profiles: DepartmentProfile[] }
export type DepartmentFailureKind = 'conflict' | 'unsupported' | 'unavailable' | 'unknown' | 'invalid'
export type DepartmentFailure = { profile: string; kind: DepartmentFailureKind; message: string }
export type DepartmentMutationResult = {
  /** The requested destination, not a separately persisted or successfully created department. */
  target: DepartmentRef | null
  successProfileIds: string[]
  failures: DepartmentFailure[]
  complete: boolean
  snapshot?: DepartmentSnapshot
  refreshError?: string
}
export type DepartmentRequest = <T>(method: string, params: Record<string, unknown>) => Promise<T>


/**
 * DayDayOS Hub 前端客户端（仅调用官方插件代理 `/api/plugins/daydayos/hub/*`）。
 *
 * 安全约束：
 * - 浏览器端从不保存或接触 `access_token` / `refresh_token`；凭据仅由插件存于本机 `~/.daydayos-hub/providers.json`。
 * - 项目根目录 `.daydayos-hub.yaml` 仅存非敏感绑定信息（`endpoint`、`hub_id`、`project_id`）。
 */

export type HubUser = {
  user_id: string
  username: string
  is_platform_admin?: boolean
}

export type HubAuthStatus = {
  loggedIn: boolean
  endpoint: string | null
  user: HubUser | null
  updatedAt?: number
}

export type HubSummary = {
  hub_id: string
  slug: string
  owner_id: string
  owner_username: string
  display_name: string
  description: string
  visibility: 'public' | 'unlisted' | 'private'
  coordinate: string
  assets_count: number
  members_count: number
  created_at: number
}

export type HubListResponse = {
  session: HubAuthStatus
  offline: boolean
  error?: string
  mine: HubSummary[]
  discover: HubSummary[]
}

export type HubAssetItem = {
  asset_id: string
  hub_id: string
  kind: 'project' | 'profile' | 'skill' | 'kb' | 'template'
  name: string
  folder: string
  description: string
  current_version: string
  revision: number
  visibility: string
  updated_at: number
  project_id?: string
  role?: string
  access_mode?: 'read' | 'write'
}

export type HubOverviewResponse = {
  offline?: boolean
  error?: string
  hub?: HubSummary
  identity?: { user_id: string; username: string }
  role?: string
  access_mode?: 'read' | 'write'
  projects?: HubAssetItem[]
  profiles?: HubAssetItem[]
  skills?: HubAssetItem[]
  kbs?: HubAssetItem[]
  templates?: HubAssetItem[]
}

export type ProjectHubBinding = {
  version: number
  endpoint: string
  hub_id: string
  project_id: string
  project_name?: string
  collab_enabled: boolean
  sync_mode: 'auto' | 'manual'
  ignore: string[]
}

export type ProjectHubStatus = {
  bound: boolean
  binding: ProjectHubBinding | null
  status: 'local-only' | 'unauthenticated' | 'ready'
  session?: HubAuthStatus
  message?: string
}

export type HubMemberRole = 'owner' | 'admin' | 'contributor'

export type HubMember = {
  user_id: string
  username: string
  role: HubMemberRole | string
}

export type HubSubscriber = {
  hub_id?: string
  user_id: string
  username: string
  status: 'pending' | 'active' | 'rejected' | string
  requested_at?: number
}

export type HubAssetDetail = HubAssetItem & {
  manifest?: Record<string, unknown>
  versions?: Array<{ version: string; created_at?: number; changelog?: string }>
  download_url?: string
  note?: string
}

export type HubKbSearchResult = {
  score: number
  path: string
  chunk_index: number
  content: string
}

export type HubKbSearchResponse = {
  asset_id: string
  query: string
  note?: string
  results: HubKbSearchResult[]
}

export type HubAssetInstallInput = {
  target_profile?: string
  folder?: string
  target_dir?: string
  hub_name?: string
  version?: string
}

export type HubAssetInstallResponse = {
  asset_id?: string
  kind?: string
  mode?: string
  target_profile?: string
  target_dir?: string
  store_path?: string
  meta_path?: string
  installed_path?: string
  symlink_path?: string | null
  metadata_path?: string
  config_path?: string
  path?: string
  manifest_updated?: boolean
  files_count?: number
  files?: string[]
  message?: string
  note?: string
  warning?: string
  version?: string
  hub_id?: string
}

export type HubFileLock = {
  project_id?: string
  file_id: string
  user_id: string
  username: string
  acquired_at?: number
  expires_at?: number
}

export type HubProjectFile = {
  file_id: string
  project_id?: string
  doc_id?: string | null
  path: string
  kind: 'collab_text' | 'binary' | string
  mime?: string
  byte_size?: number
  sha256?: string
  object_key?: string
  version: number
  updated_by?: string
  updated_at?: number
  lock?: HubFileLock | null
}

export type HubProjectFilesResponse = {
  files: HubProjectFile[]
  offline?: boolean
  error?: string
  role?: string
  access_mode?: 'read' | 'write'
}

export type HubSyncDirection = 'bidirectional' | 'push' | 'pull'

export type HubSyncConflict = {
  path: string
  copyPath?: string
  reason?: string
}

export type HubSyncError = {
  path: string
  message: string
}

export type HubSyncResult = {
  status: 'ok' | 'offline' | 'readonly' | 'partial'
  offline?: boolean
  error?: string
  uploaded: string[]
  downloaded: string[]
  deletedRemote: string[]
  deletedLocal: string[]
  conflicts: HubSyncConflict[]
  skipped: string[]
  errors: HubSyncError[]
  syncedAt: number
  role?: string
  access_mode?: 'read' | 'write'
}

export type HubFileLockResponse = {
  lock: HubFileLock | null
  acquired?: boolean
  released?: boolean
  backend?: string
}

export type HubFileComment = {
  comment_id: string
  project_id?: string
  file_id?: string
  anchor?: Record<string, unknown>
  body: string
  author_id?: string
  author_username?: string
  resolved: boolean
  created_at?: number
  updated_at?: number
}

export type HubBindingChangeDetail = {
  owner: string
  projectId: string
  bound: boolean
}

const HUB_BINDING_EVENT = 'daydayos:hub-binding-changed'

export function notifyHubBindingChange(detail: HubBindingChangeDetail): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<HubBindingChangeDetail>(HUB_BINDING_EVENT, { detail }))
}

export function subscribeHubBindingChange(
  listener: (detail: HubBindingChangeDetail) => void,
): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<HubBindingChangeDetail>).detail
    if (detail) listener(detail)
  }
  window.addEventListener(HUB_BINDING_EVENT, handler)
  return () => window.removeEventListener(HUB_BINDING_EVENT, handler)
}

export type ProjectSyncTicket = {
  ticket: string
  ws_url: string
  hub_id: string
  project_id: string
  room_id: string
  mode: 'read' | 'write'
  role: string
  expires_at: number
  endpoint: string
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  })
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'detail' in data
      ? String((data as { detail: unknown }).detail)
      : `请求失败（HTTP ${response.status}）`
    throw new Error(detail)
  }
  return data as T
}

export const fetchHubAuth = () => requestJson<HubAuthStatus>('/api/plugins/daydayos/hub/auth')

export const loginHub = (input: { endpoint: string; username: string; password: string }) =>
  requestJson<HubAuthStatus>('/api/plugins/daydayos/hub/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const registerHub = (input: { endpoint: string; username: string; password: string; email?: string }) =>
  requestJson<HubAuthStatus>('/api/plugins/daydayos/hub/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const logoutHub = (endpoint?: string) =>
  requestJson<HubAuthStatus>('/api/plugins/daydayos/hub/auth/logout', {
    method: 'POST',
    body: JSON.stringify(endpoint ? { endpoint } : {}),
  })

export const fetchHubList = (query = '') =>
  requestJson<HubListResponse>(`/api/plugins/daydayos/hub/hubs${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`)

export const createHub = (input: { slug: string; display_name?: string; description?: string; visibility?: 'public' | 'unlisted' | 'private' }) =>
  requestJson<HubSummary>('/api/plugins/daydayos/hub/hubs', {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const subscribeHub = (hubId: string) =>
  requestJson<{ hub_id: string; status: string }>(`/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/subscribe`, {
    method: 'POST',
  })

export const fetchHubOverview = (hubId: string) =>
  requestJson<HubOverviewResponse>(`/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/overview`)

export const createHubProject = (hubId: string, input: { name: string; description?: string; visibility?: 'hub_internal' | 'private_backup' }) =>
  requestJson<HubAssetItem>(`/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/projects`, {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const fetchProjectHubBinding = (owner: string, projectId: string) =>
  requestJson<ProjectHubStatus>(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-binding?owner=${encodeURIComponent(owner)}`)

export const bindProjectToHub = (projectId: string, input: {
  owner: string
  endpoint: string
  hub_id: string
  project_id: string
  project_name?: string
  collab_enabled?: boolean
  sync_mode?: 'auto' | 'manual'
}) =>
  requestJson<ProjectHubStatus>(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-binding`, {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const unbindProjectFromHub = (owner: string, projectId: string) =>
  requestJson<{ removed: boolean; bound: false; status: 'local-only' }>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-binding?owner=${encodeURIComponent(owner)}`,
    { method: 'DELETE' },
  )

export const mintProjectHubSyncTicket = (
  owner: string,
  projectId: string,
  options?: string | { docId?: string; roomId?: string },
) => {
  const docId = typeof options === 'string' ? options : options?.docId
  const roomId = typeof options === 'string' ? undefined : options?.roomId
  return requestJson<ProjectSyncTicket>(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-sync-ticket`, {
    method: 'POST',
    body: JSON.stringify({
      owner,
      ...(docId ? { doc_id: docId } : {}),
      ...(roomId ? { room_id: roomId } : {}),
    }),
  })
}

export const fetchHubMembers = async (hubId: string): Promise<HubMember[]> => {
  const data = await requestJson<HubMember[] | { members?: HubMember[] }>(
    `/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/members`,
  )
  return Array.isArray(data) ? data : (data.members ?? [])
}

export const addHubMember = (hubId: string, input: { username: string; role: Exclude<HubMemberRole, 'owner'> }) =>
  requestJson<HubMember>(`/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/members`, {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const removeHubMember = (hubId: string, userId: string) =>
  requestJson<{ removed?: boolean; hub_id?: string; user_id?: string }>(
    `/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )

export const fetchHubSubscribers = async (hubId: string): Promise<HubSubscriber[]> => {
  const data = await requestJson<HubSubscriber[] | { subscribers?: HubSubscriber[] }>(
    `/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/subscribers`,
  )
  return Array.isArray(data) ? data : (data.subscribers ?? [])
}

export const approveHubSubscriber = (hubId: string, userId: string) =>
  requestJson<{ hub_id?: string; user_id?: string; status: string }>(
    `/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/subscribers/${encodeURIComponent(userId)}/approve`,
    { method: 'POST' },
  )

export const rejectHubSubscriber = (hubId: string, userId: string) =>
  requestJson<{ hub_id?: string; user_id?: string; status: string }>(
    `/api/plugins/daydayos/hub/hubs/${encodeURIComponent(hubId)}/subscribers/${encodeURIComponent(userId)}/reject`,
    { method: 'POST' },
  )

export const fetchHubAsset = (assetId: string) =>
  requestJson<HubAssetDetail>(`/api/plugins/daydayos/hub/assets/${encodeURIComponent(assetId)}`)

export const searchHubKb = (assetId: string, input: { query: string; top_k?: number }) =>
  requestJson<HubKbSearchResponse>(`/api/plugins/daydayos/hub/assets/${encodeURIComponent(assetId)}/kb/search`, {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const installHubAsset = (assetId: string, input: HubAssetInstallInput) =>
  requestJson<HubAssetInstallResponse>(`/api/plugins/daydayos/hub/assets/${encodeURIComponent(assetId)}/install`, {
    method: 'POST',
    body: JSON.stringify(input),
  })

export type HubManagedSkillStatus = {
  mount_name: string
  asset_id: string
  hub_id: string
  folder: string
  name: string
  local_version: string
  local_hash?: string
  symlinked: boolean
  store_path?: string
  remote_version: string | null
  remote_revision: number | null
  remote_hash?: string | null
  hub_slug?: string
  hub_display_name?: string
  changelog?: string
  remote_error?: string | null
  has_update: boolean
}

export type HubProfileManagedStatus = {
  profile: string
  managed: boolean
  asset_id: string | null
  hub_id: string
  local_version: string
  local_hash?: string
  remote_version: string | null
  remote_revision: number | null
  remote_hash?: string | null
  hub_slug?: string
  hub_display_name?: string
  changelog?: string
  remote_error?: string | null
  has_update: boolean
  skills: Record<string, HubManagedSkillStatus>
  skill_update_count: number
  skill_updates: string[]
}

export type HubManagedStatusResponse = {
  loggedIn: boolean
  offline: boolean
  error?: string | null
  checkedRemote: boolean
  profiles: Record<string, HubProfileManagedStatus>
}

export const HUB_MANAGED_CHANGED_EVENT = 'daydayos:hub-managed-changed'

export const notifyHubManagedChange = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HUB_MANAGED_CHANGED_EVENT))
}

export const subscribeHubManagedChange = (listener: () => void) => {
  if (typeof window === 'undefined') return () => {}
  const handler = () => listener()
  window.addEventListener(HUB_MANAGED_CHANGED_EVENT, handler)
  return () => window.removeEventListener(HUB_MANAGED_CHANGED_EVENT, handler)
}

export const fetchHubManagedStatus = (options: { checkRemote?: boolean; profile?: string; refresh?: boolean } = {}) => {
  const params = new URLSearchParams()
  if (options.checkRemote === false) params.set('check_remote', 'false')
  if (options.profile) params.set('target_profile', options.profile)
  if (options.refresh) params.set('refresh', 'true')
  const qs = params.toString()
  return requestJson<HubManagedStatusResponse>(`/api/plugins/daydayos/hub/managed-status${qs ? `?${qs}` : ''}`)
}

export type HubPublishResult = {
  published: boolean
  kind: 'profile' | 'skill'
  created: boolean
  asset_id: string
  hub_id: string
  folder?: string
  name?: string
  version: string
  revision: number
  content_hash: string
  config_path?: string
  meta_path?: string
}

export const publishProfileToHub = (profile: string, input: {
  hub_id?: string
  name?: string
  description?: string
  version?: string
  changelog?: string
}) =>
  requestJson<HubPublishResult>(`/api/plugins/daydayos/hub/profiles/${encodeURIComponent(profile)}/publish`, {
    method: 'POST',
    body: JSON.stringify(input),
  })

export const publishSkillToHub = (profile: string, skillName: string, input: {
  hub_id?: string
  folder?: string
  description?: string
  version?: string
  changelog?: string
}) => {
  const encodedSkill = skillName.split('/').map(encodeURIComponent).join('/')
  return requestJson<HubPublishResult>(
    `/api/plugins/daydayos/hub/profiles/${encodeURIComponent(profile)}/skills/${encodedSkill}/publish`,
    { method: 'POST', body: JSON.stringify(input) },
  )
}

export const fetchProjectHubFiles = (owner: string, projectId: string) =>
  requestJson<HubProjectFilesResponse>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files?owner=${encodeURIComponent(owner)}`,
  )

export const syncProjectWithHub = (owner: string, projectId: string, direction: HubSyncDirection = 'bidirectional') =>
  requestJson<HubSyncResult>(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-sync`, {
    method: 'POST',
    body: JSON.stringify({ owner, direction }),
  })

export const fetchProjectFileLock = (owner: string, projectId: string, fileId: string) =>
  requestJson<HubFileLockResponse>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files/${encodeURIComponent(fileId)}/lock?owner=${encodeURIComponent(owner)}`,
  )

export const acquireProjectFileLock = (
  owner: string,
  projectId: string,
  fileId: string,
  options?: { ttl_seconds?: number; force?: boolean },
) =>
  requestJson<HubFileLockResponse>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files/${encodeURIComponent(fileId)}/lock`,
    {
      method: 'POST',
      body: JSON.stringify({
        owner,
        ...(options?.ttl_seconds !== undefined ? { ttl_seconds: options.ttl_seconds } : {}),
        ...(options?.force !== undefined ? { force: options.force } : {}),
      }),
    },
  )

export const releaseProjectFileLock = (
  owner: string,
  projectId: string,
  fileId: string,
  options?: { force?: boolean },
) => {
  const params = new URLSearchParams({ owner })
  if (options?.force !== undefined) params.set('force', String(options.force))
  return requestJson<HubFileLockResponse>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files/${encodeURIComponent(fileId)}/lock?${params.toString()}`,
    { method: 'DELETE' },
  )
}

export const fetchProjectFileComments = async (owner: string, projectId: string, fileId: string): Promise<HubFileComment[]> => {
  const data = await requestJson<HubFileComment[] | { comments?: HubFileComment[] }>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files/${encodeURIComponent(fileId)}/comments?owner=${encodeURIComponent(owner)}`,
  )
  return Array.isArray(data) ? data : (data.comments ?? [])
}

export const createProjectFileComment = (
  owner: string,
  projectId: string,
  fileId: string,
  input: { body: string; anchor?: Record<string, unknown> },
) =>
  requestJson<HubFileComment>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files/${encodeURIComponent(fileId)}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({ owner, ...input }),
    },
  )

export const updateProjectFileComment = (
  owner: string,
  projectId: string,
  fileId: string,
  commentId: string,
  input: { resolved?: boolean; body?: string },
) =>
  requestJson<HubFileComment>(
    `/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/hub-files/${encodeURIComponent(fileId)}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ owner, ...input }),
    },
  )

/* 插件接口 `/api/plugins/daydayos/`。归属 BOT 放在请求体里，不能用 `?profile=`（见 plugin_api.py）。 */

export type MoveRequest = { projectId: string; owner: string; source: string; target: string }
/** 文档和它的同名文件夹是一对：移动或改名任何一边，另一边一起走。 */
export type MoveCompanion = { source: string; target: string }
export type MovePlan = {
  source: string; target: string; isFolder: boolean; token: string; truncated: boolean
  files: { path: string; newPath: string; changes: { before: string; after: string }[] }[]
  skipped: { path: string; reason: string }[]
  companion?: MoveCompanion | null
}
export type MoveResult = { source: string; target: string; updated: string[]; failed: { path: string; reason: string }[]; companion?: MoveCompanion | null }

async function post<T>({ projectId, ...body }: MoveRequest & { token?: string }, suffix: string, unknownOutcome: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/move${suffix}`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
  } catch {
    throw new Error(unknownOutcome)
  }
  const data = await response.json().catch(() => null) as (T & { detail?: unknown }) | null
  if (response.ok && data) return data
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  // 插件没装或没启用时，Hermes 回英文的 404 / 405。
  if (response.status === 405 || /^(Not Found|Plugin not found|No such API endpoint.*)$/i.test(detail) || response.status === 404 && !detail) {
    throw new Error('这台 Hermes 没有启用 daydayos 插件的移动接口。请安装并启用插件后重启 Hermes。')
  }
  if (response.status >= 500 || response.ok) throw new Error(detail || unknownOutcome)
  throw new Error(detail || `操作未完成（HTTP ${response.status}）。`)
}

export const previewMove = (request: MoveRequest) => post<MovePlan>(request, '/preview', '无法连接 Hermes，请检查连接后重试。')
export const applyMove = (request: MoveRequest, token: string) =>
  post<MoveResult>({ ...request, token }, '', '没有收到移动结果。请先刷新目录核对文件位置，再决定是否重试。')

/** `path` 在移动后的位置；不受影响时原样返回。 */
export const movedPath = (path: string, source: string, target: string) =>
  path === source || path.startsWith(`${source}/`) ? `${target}${path.slice(source.length)}` : path

/** 一次移动完成后 `path` 的新位置：文档和同名文件夹各自换算，只用第一个匹配的。 */
export function movedPathAfter(path: string, { source, target, companion }: Pick<MoveResult, 'source' | 'target' | 'companion'>) {
  const moved = movedPath(path, source, target)
  return moved !== path || !companion ? moved : movedPath(path, companion.source, companion.target)
}

export async function createProjectFolder(projectId: string, owner: string, path: string): Promise<{ created: string }> {
  let response: Response
  try {
    response = await fetch(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/mkdir`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owner, path }),
    })
  } catch {
    throw new Error('无法连接 Hermes，请检查连接后重试。')
  }
  const data = await response.json().catch(() => null) as { created?: string; detail?: unknown } | null
  if (response.ok && data) return { created: data.created ?? path }
  const detail = typeof data?.detail === 'string' ? data.detail : ''
  if (response.status === 405 || /^(Not Found|Plugin not found|No such API endpoint.*)$/i.test(detail) || response.status === 404 && !detail) {
    throw new Error('这台 Hermes 没有启用 daydayos 插件的新建文件夹接口。请更新插件并重启 Hermes。')
  }
  throw new Error(detail || `操作未完成（HTTP ${response.status}）。`)
}

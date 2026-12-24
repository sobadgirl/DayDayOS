import { createContext } from 'react'

const LAST_FILE_STORAGE_KEY = 'daydayos.projectLastFile.v1'

export type StoredProjectFile = {
  file: string
  path?: string
  anchor?: number
}

export type ProjectAnchorScope = {
  getAnchor: (file: string) => number | undefined
  setAnchor: (file: string, anchor: number) => void
}

export const ProjectAnchorContext = createContext<ProjectAnchorScope | null>(null)

function readAll(): Record<string, StoredProjectFile> {
  try {
    const raw = globalThis.localStorage?.getItem(LAST_FILE_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, StoredProjectFile> = {}
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue
      const candidate = entry as { file?: unknown; path?: unknown; anchor?: unknown }
      if (typeof candidate.file !== 'string' || !candidate.file) continue
      const anchor = typeof candidate.anchor === 'number' && Number.isFinite(candidate.anchor) && candidate.anchor >= 0
        ? candidate.anchor
        : undefined
      result[key] = {
        file: candidate.file,
        ...(typeof candidate.path === 'string' && candidate.path ? { path: candidate.path } : {}),
        ...(anchor !== undefined ? { anchor } : {}),
      }
    }
    return result
  } catch {
    return {}
  }
}

function writeAll(entries: Record<string, StoredProjectFile>): void {
  try {
    const keys = Object.keys(entries)
    if (!keys.length) globalThis.localStorage?.removeItem(LAST_FILE_STORAGE_KEY)
    else globalThis.localStorage?.setItem(LAST_FILE_STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

/** 读取指定项目上次打开的文件记录。 */
export function readProjectLastFile(projectKey: string): StoredProjectFile | undefined {
  return readAll()[projectKey]
}

/** 保存或清除指定项目上次打开的文件记录。 */
export function writeProjectLastFile(projectKey: string, value: StoredProjectFile | undefined): void {
  const all = readAll()
  if (value?.file) {
    const anchor = typeof value.anchor === 'number' && Number.isFinite(value.anchor) && value.anchor >= 0
      ? value.anchor
      : undefined
    all[projectKey] = {
      file: value.file,
      ...(value.path ? { path: value.path } : {}),
      ...(anchor !== undefined ? { anchor } : {}),
    }
  } else {
    if (!(projectKey in all)) return
    delete all[projectKey]
  }
  writeAll(all)
}

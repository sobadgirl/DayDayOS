/**
 * 未完成写入的临时恢复草稿（仅存 `sessionStorage`，不进 `localStorage`，不作为业务记录库）。
 * 仅在编辑器存在尚未落盘的修改期间暂存 `{ base, local, savedAt }`；
 * 保存成功、放弃修改、冲突解决、文件不存在、退出登录或超过 24 小时立即清除。
 * `sessionStorage` 不可用或写满时静默降级，不阻断编辑。
 */

export const LIVE_FILE_DRAFT_PREFIX = 'daydayos.live-file.draft.v1:'
export const LIVE_FILE_DRAFT_TTL_MS = 24 * 60 * 60 * 1000

export type PendingFileDraft = {
  base: string
  local: string
  savedAt: number
  /** 恢复读盘期间若新输入与旧草稿发生冲突且再次刷新，暂存新输入避免丢弃任一方。 */
  staged?: string
}

export interface LiveFileDraftStore {
  get(key: string): PendingFileDraft | null
  set(key: string, draft: PendingFileDraft): void
  remove(key: string): void
}

export function liveFileDraftKey(profile: string | undefined, path: string): string {
  return `${LIVE_FILE_DRAFT_PREFIX}${JSON.stringify([profile ?? '', path])}`
}

function defaultSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null
  } catch {
    return null
  }
}

export function createSessionDraftStore(
  getStorage: () => Storage | null = defaultSessionStorage,
  now: () => number = Date.now,
  ttlMs = LIVE_FILE_DRAFT_TTL_MS,
): LiveFileDraftStore {
  const remove = (key: string) => {
    try {
      getStorage()?.removeItem(key)
    } catch {
      // 存储不可用时静默忽略。
    }
  }
  return {
    get(key) {
      let raw: string | null = null
      try {
        raw = getStorage()?.getItem(key) ?? null
      } catch {
        return null
      }
      if (!raw) return null
      try {
        const parsed = JSON.parse(raw) as Partial<PendingFileDraft> | null
        if (
          !parsed
          || typeof parsed.base !== 'string'
          || typeof parsed.local !== 'string'
          || typeof parsed.savedAt !== 'number'
          || !Number.isFinite(parsed.savedAt)
          || (parsed.staged !== undefined && typeof parsed.staged !== 'string')
        ) {
          remove(key)
          return null
        }
        if ((parsed.base === parsed.local && !parsed.staged) || now() - parsed.savedAt > ttlMs) {
          remove(key)
          return null
        }
        return {
          base: parsed.base,
          local: parsed.local,
          savedAt: parsed.savedAt,
          ...(typeof parsed.staged === 'string' ? { staged: parsed.staged } : {}),
        }
      } catch {
        remove(key)
        return null
      }
    },
    set(key, draft) {
      if (draft.base === draft.local && !draft.staged) {
        remove(key)
        return
      }
      try {
        getStorage()?.setItem(key, JSON.stringify(draft))
      } catch {
        // sessionStorage 写满或受限时静默退回原行为。
      }
    },
    remove,
  }
}

export const sessionDraftStore: LiveFileDraftStore = createSessionDraftStore()

/** 退出登录或切换账号时清空当前会话里的全部未落盘临时恢复草稿。 */
export function clearAllLiveFileDrafts(storage: Storage | null = defaultSessionStorage()) {
  if (!storage) return
  try {
    const keys: string[] = []
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (key && key.startsWith(LIVE_FILE_DRAFT_PREFIX)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
  } catch {
    // 存储不可用时静默忽略。
  }
}

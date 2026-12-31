export type FileTabSource = 'tree' | 'chat'

export type FileTabHistoryEntry = {
  path: string
  source: FileTabSource
}

export type FileTab = {
  id: string
  /** null 表示空白标签页（点击 `+` 新建，等待选择文件填充）。 */
  path: string | null
  source: FileTabSource | null
  history: FileTabHistoryEntry[]
  historyIndex: number
  /** 固定标签始终位于最前（先固定的排在前面），不会被新文件替换或批量关闭。 */
  pinned?: boolean
}

export type FileTabsState = {
  tabs: FileTab[]
  activeId: string | null
}

export type OpenFileTabOptions = {
  /** 'tree' 目录树，'chat' AI 对话，'link' 正文链接（替换当前标签并继承原来源）。 */
  origin: FileTabSource | 'link'
  /** 按住 Alt/Option 或右键「在新标签打开」。 */
  newTab?: boolean
  /** 当前标签存在冲突、保存失败或文件被删除等异常态时，不覆盖原标签。 */
  protectActive?: boolean
  /** 达到标签上限时，自动关闭应跳过仍在编辑、保存或处理冲突的文件。 */
  protectedPaths?: ReadonlySet<string>
}

export type OpenFileTabResult = {
  state: FileTabsState
  /** true 表示因原标签有冲突/异常，已保留原标签并改为新开标签。 */
  preservedDirtyTab: boolean
}

export const FILE_TABS_STORAGE_KEY = 'daydayos.immersiveFileTabs.v1'
const MAX_TABS = 30
const MAX_HISTORY = 50

let fallbackCounter = 0

function nextTabId(): string {
  fallbackCounter += 1
  return `tab_${Date.now().toString(36)}_${fallbackCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

export function createEmptyFileTabsState(): FileTabsState {
  return { tabs: [], activeId: null }
}

function clampHistory(history: FileTabHistoryEntry[], index: number): { history: FileTabHistoryEntry[]; historyIndex: number } {
  if (history.length <= MAX_HISTORY) return { history, historyIndex: index }
  const drop = history.length - MAX_HISTORY
  return {
    history: history.slice(drop),
    historyIndex: Math.max(0, index - drop),
  }
}

function partitionPinned(tabs: FileTab[]): FileTab[] {
  const pinned: FileTab[] = []
  const unpinned: FileTab[] = []
  for (const tab of tabs) {
    if (tab.pinned) pinned.push(tab)
    else unpinned.push(tab)
  }
  return pinned.length && unpinned.length ? [...pinned, ...unpinned] : tabs
}

function appendTab(tabs: FileTab[], tab: FileTab, protectedPaths?: ReadonlySet<string>): FileTab[] {
  const next = partitionPinned([...tabs, tab])
  if (next.length <= MAX_TABS) return next
  // 只移除可释放的旧标签。全被固定或保护时允许暂时超额，下一次新增再尝试收回。
  const excess = next.length - MAX_TABS
  let dropped = 0
  return next.filter(item => {
    if (dropped < excess && item !== tab && !item.pinned && !(item.path && protectedPaths?.has(item.path))) {
      dropped += 1
      return false
    }
    return true
  })
}

function makeFileTab(path: string, source: FileTabSource): FileTab {
  return {
    id: nextTabId(),
    path,
    source,
    history: [{ path, source }],
    historyIndex: 0,
  }
}

function replaceTabContent(tab: FileTab, path: string, source: FileTabSource): FileTab {
  if (tab.path === path && tab.source === source) return tab
  const current = tab.historyIndex >= 0 ? tab.history.slice(0, tab.historyIndex + 1) : []
  const last = current[current.length - 1]
  const rawHistory = last && last.path === path && last.source === source
    ? current
    : [...current, { path, source }]
  const { history, historyIndex } = clampHistory(rawHistory, rawHistory.length - 1)
  return {
    ...tab,
    path,
    source,
    history,
    historyIndex,
  }
}

export function getActiveFileTab(state: FileTabsState): FileTab | null {
  if (!state.activeId) return null
  return state.tabs.find(tab => tab.id === state.activeId) ?? null
}

/**
 * 打开文件的标签路由规则：
 * - 普通点击时若已有同路径标签，直接聚焦该标签（不重复开）。
 * - Alt/新标签点击时，强制新开一个标签。
 * - 当前为空或无激活标签时，新建标签。
 * - 当前为空白标签时，直接占用当前空白标签。
 * - 正文链接（origin='link'）替换当前标签并继承原来源。
 * - 目录树与 AI 对话同源替换当前标签，异源新开标签。
 * - 若原标签处于冲突/保存异常态（protectActive），原应替换的操作改为保留原标签并新开标签。
 */
export function openFileTab(state: FileTabsState, path: string, options: OpenFileTabOptions): OpenFileTabResult {
  const active = getActiveFileTab(state)
  const resolvedSource: FileTabSource = options.origin === 'link'
    ? (active?.source ?? 'tree')
    : options.origin

  if (options.newTab) {
    const created = makeFileTab(path, resolvedSource)
    return {
      state: { tabs: appendTab(state.tabs, created, options.protectedPaths), activeId: created.id },
      preservedDirtyTab: false,
    }
  }

  const existing = state.tabs.find(tab => tab.path === path)
  if (existing) {
    if (state.activeId === existing.id) return { state, preservedDirtyTab: false }
    return {
      state: { ...state, activeId: existing.id },
      preservedDirtyTab: false,
    }
  }

  if (!active) {
    const created = makeFileTab(path, resolvedSource)
    return {
      state: { tabs: appendTab(state.tabs, created, options.protectedPaths), activeId: created.id },
      preservedDirtyTab: false,
    }
  }

  if (active.path === null) {
    const occupied = replaceTabContent(active, path, resolvedSource)
    return {
      state: {
        tabs: state.tabs.map(tab => tab.id === active.id ? occupied : tab),
        activeId: active.id,
      },
      preservedDirtyTab: false,
    }
  }

  const shouldReplace = !active.pinned && (options.origin === 'link' || active.source === options.origin)
  if (shouldReplace) {
    if (options.protectActive) {
      const created = makeFileTab(path, resolvedSource)
      return {
        state: { tabs: appendTab(state.tabs, created, options.protectedPaths), activeId: created.id },
        preservedDirtyTab: true,
      }
    }
    const updated = replaceTabContent(active, path, resolvedSource)
    return {
      state: {
        tabs: state.tabs.map(tab => tab.id === active.id ? updated : tab),
        activeId: active.id,
      },
      preservedDirtyTab: false,
    }
  }

  const created = makeFileTab(path, resolvedSource)
  return {
    state: { tabs: appendTab(state.tabs, created, options.protectedPaths), activeId: created.id },
    preservedDirtyTab: false,
  }
}

export function openBlankFileTab(state: FileTabsState, protectedPaths?: ReadonlySet<string>): FileTabsState {
  const existingBlank = state.tabs.find(tab => tab.path === null)
  if (existingBlank) {
    return state.activeId === existingBlank.id ? state : { ...state, activeId: existingBlank.id }
  }
  const blank: FileTab = {
    id: nextTabId(),
    path: null,
    source: null,
    history: [],
    historyIndex: -1,
  }
  return {
    tabs: appendTab(state.tabs, blank, protectedPaths),
    activeId: blank.id,
  }
}

export function activateFileTab(state: FileTabsState, id: string): { state: FileTabsState; path: string | null } {
  const target = state.tabs.find(tab => tab.id === id)
  if (!target) return { state, path: getActiveFileTab(state)?.path ?? null }
  return {
    state: state.activeId === id ? state : { ...state, activeId: id },
    path: target.path,
  }
}

export function togglePinFileTab(state: FileTabsState, id: string): FileTabsState {
  const index = state.tabs.findIndex(tab => tab.id === id)
  if (index < 0) return state
  const target = state.tabs[index]
  const rest = state.tabs.filter(tab => tab.id !== id)
  const pinnedRest = rest.filter(tab => tab.pinned)
  const unpinnedRest = rest.filter(tab => !tab.pinned)
  if (!target.pinned) {
    // 固定：放到已固定分组末尾（先固定的排在前面）。
    const nextTab: FileTab = { ...target, pinned: true }
    return { ...state, tabs: [...pinnedRest, nextTab, ...unpinnedRest] }
  }
  // 取消固定：放到非固定分组开头。
  const nextTab: FileTab = { ...target }
  delete nextTab.pinned
  return { ...state, tabs: [...pinnedRest, nextTab, ...unpinnedRest] }
}

export function closeFileTab(state: FileTabsState, id: string): { state: FileTabsState; nextPath: string | null } {
  const index = state.tabs.findIndex(tab => tab.id === id)
  if (index < 0) return { state, nextPath: getActiveFileTab(state)?.path ?? null }
  if (state.tabs[index].pinned) return { state, nextPath: getActiveFileTab(state)?.path ?? null }
  const nextTabs = state.tabs.filter(tab => tab.id !== id)
  if (state.activeId !== id) {
    const active = nextTabs.find(tab => tab.id === state.activeId) ?? null
    return { state: { tabs: nextTabs, activeId: active?.id ?? null }, nextPath: active?.path ?? null }
  }
  const nextActive = nextTabs[index] ?? nextTabs[index - 1] ?? null
  return {
    state: { tabs: nextTabs, activeId: nextActive?.id ?? null },
    nextPath: nextActive?.path ?? null,
  }
}

export type CloseFileTabsMode = 'others' | 'left' | 'right'

/** 批量关闭目标标签之外的其它/左侧/右侧标签；若当前激活标签被关闭，则切到目标标签。 */
export function closeFileTabs(
  state: FileTabsState,
  targetId: string,
  mode: CloseFileTabsMode,
): { state: FileTabsState; closedIds: string[]; nextPath: string | null } {
  const targetIndex = state.tabs.findIndex(tab => tab.id === targetId)
  if (targetIndex < 0) {
    return { state, closedIds: [], nextPath: getActiveFileTab(state)?.path ?? null }
  }
  const keep = (tab: FileTab, index: number) => {
    if (tab.pinned) return true
    return mode === 'others'
      ? index === targetIndex
      : mode === 'left'
        ? index >= targetIndex
        : index <= targetIndex
  }
  const nextTabs: FileTab[] = []
  const closedIds: string[] = []
  state.tabs.forEach((tab, index) => {
    if (keep(tab, index)) nextTabs.push(tab)
    else closedIds.push(tab.id)
  })
  if (!closedIds.length) {
    return { state, closedIds: [], nextPath: getActiveFileTab(state)?.path ?? null }
  }
  const nextActive = nextTabs.find(tab => tab.id === state.activeId) ?? state.tabs[targetIndex]
  return {
    state: { tabs: nextTabs, activeId: nextActive.id },
    closedIds,
    nextPath: nextActive.path,
  }
}

/** 拖动排序文件标签，保持激活标签不变。 */
export function reorderFileTab(
  state: FileTabsState,
  dragId: string,
  targetId: string,
  place: 'before' | 'after',
): FileTabsState {
  if (dragId === targetId) return state
  const fromIndex = state.tabs.findIndex(tab => tab.id === dragId)
  const dest = state.tabs.find(tab => tab.id === targetId)
  if (fromIndex < 0 || !dest) return state
  // 固定标签与非固定标签各自组内排序，禁止跨界拖放破坏“固定始终在前”的不变量。
  if (Boolean(state.tabs[fromIndex].pinned) !== Boolean(dest.pinned)) return state
  const nextTabs = [...state.tabs]
  const [moved] = nextTabs.splice(fromIndex, 1)
  const targetIndex = nextTabs.findIndex(tab => tab.id === targetId)
  nextTabs.splice(place === 'after' ? targetIndex + 1 : targetIndex, 0, moved)
  if (nextTabs.every((tab, index) => tab.id === state.tabs[index].id)) return state
  return { ...state, tabs: nextTabs }
}

export function navigateFileTabHistory(
  state: FileTabsState,
  direction: 'back' | 'forward',
): { state: FileTabsState; path: string | null; changed: boolean } {
  const active = getActiveFileTab(state)
  if (!active || active.history.length === 0) return { state, path: active?.path ?? null, changed: false }
  const nextIndex = direction === 'back' ? active.historyIndex - 1 : active.historyIndex + 1
  if (nextIndex < 0 || nextIndex >= active.history.length) return { state, path: active.path, changed: false }
  const entry = active.history[nextIndex]
  const updated: FileTab = {
    ...active,
    path: entry.path,
    source: entry.source,
    historyIndex: nextIndex,
  }
  return {
    state: {
      tabs: state.tabs.map(tab => tab.id === active.id ? updated : tab),
      activeId: active.id,
    },
    path: entry.path,
    changed: true,
  }
}

/**
 * 同步外部路由变化（深链、新建文档、浏览器前进/后退或切换目录清空 file）。
 */
export function syncExternalFile(state: FileTabsState, routeFile: string | null | undefined, protectedPaths?: ReadonlySet<string>): FileTabsState {
  if (!routeFile) {
    const active = getActiveFileTab(state)
    if (!active || active.path === null) return state
    return { ...state, activeId: null }
  }
  const active = getActiveFileTab(state)
  if (active?.path === routeFile) return state
  const existing = state.tabs.find(tab => tab.path === routeFile)
  if (existing) return { ...state, activeId: existing.id }
  const created = makeFileTab(routeFile, 'tree')
  return {
    tabs: appendTab(state.tabs, created, protectedPaths),
    activeId: created.id,
  }
}

export function applyFileTabMove(state: FileTabsState, mapPath: (path: string) => string): FileTabsState {
  let changed = false
  const tabs = state.tabs.map(tab => {
    const nextPath = tab.path ? mapPath(tab.path) : null
    let historyChanged = false
    const nextHistory = tab.history.map(entry => {
      const mapped = mapPath(entry.path)
      if (mapped !== entry.path) historyChanged = true
      return mapped === entry.path ? entry : { ...entry, path: mapped }
    })
    if (nextPath !== tab.path || historyChanged) {
      changed = true
      return { ...tab, path: nextPath, history: nextHistory }
    }
    return tab
  })
  return changed ? { ...state, tabs } : state
}

function isTabSource(value: unknown): value is FileTabSource {
  return value === 'tree' || value === 'chat'
}

function sanitizeHistory(raw: unknown): FileTabHistoryEntry[] {
  if (!Array.isArray(raw)) return []
  const items: FileTabHistoryEntry[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const candidate = entry as { path?: unknown; source?: unknown }
    if (typeof candidate.path !== 'string' || !candidate.path || !isTabSource(candidate.source)) continue
    items.push({ path: candidate.path, source: candidate.source })
  }
  return items.slice(-MAX_HISTORY)
}

function sanitizeState(raw: unknown): FileTabsState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return createEmptyFileTabsState()
  const candidate = raw as { tabs?: unknown; activeId?: unknown }
  if (!Array.isArray(candidate.tabs)) return createEmptyFileTabsState()
  const tabs: FileTab[] = []
  const seenIds = new Set<string>()
  for (const item of candidate.tabs) {
    if (!item || typeof item !== 'object') continue
    const row = item as { id?: unknown; path?: unknown; source?: unknown; history?: unknown; historyIndex?: unknown; pinned?: unknown }
    if (typeof row.id !== 'string' || !row.id || seenIds.has(row.id)) continue
    seenIds.add(row.id)
    const pinned = row.pinned === true
    if (row.path === null) {
      tabs.push({ id: row.id, path: null, source: null, history: [], historyIndex: -1, ...(pinned ? { pinned: true } : {}) })
      continue
    }
    if (typeof row.path !== 'string' || !row.path) continue
    const source: FileTabSource = isTabSource(row.source) ? row.source : 'tree'
    const rawHistory = sanitizeHistory(row.history)
    const history = rawHistory.length ? rawHistory : [{ path: row.path, source }]
    const rawIndex = typeof row.historyIndex === 'number' && Number.isInteger(row.historyIndex)
      ? row.historyIndex
      : history.length - 1
    const historyIndex = Math.max(0, Math.min(history.length - 1, rawIndex))
    tabs.push({ id: row.id, path: row.path, source, history, historyIndex, ...(pinned ? { pinned: true } : {}) })
  }
  const ordered = partitionPinned(tabs)
  const trimmed = ordered.length <= MAX_TABS ? ordered : (() => {
    const excess = ordered.length - MAX_TABS
    let dropped = 0
    return ordered.filter(item => {
      if (dropped < excess && !item.pinned) { dropped += 1; return false }
      return true
    })
  })()
  const activeId = typeof candidate.activeId === 'string' && trimmed.some(tab => tab.id === candidate.activeId)
    ? candidate.activeId
    : null
  return { tabs: trimmed, activeId }
}

function readAllStored(): Record<string, FileTabsState> {
  try {
    const raw = globalThis.localStorage?.getItem(FILE_TABS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, FileTabsState> = {}
    for (const [key, value] of Object.entries(parsed)) {
      const cleaned = sanitizeState(value)
      if (cleaned.tabs.length > 0) result[key] = cleaned
    }
    return result
  } catch {
    return {}
  }
}

function writeAllStored(entries: Record<string, FileTabsState>): void {
  try {
    if (!Object.keys(entries).length) globalThis.localStorage?.removeItem(FILE_TABS_STORAGE_KEY)
    else globalThis.localStorage?.setItem(FILE_TABS_STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function readFileTabs(storageKey: string | undefined): FileTabsState {
  if (!storageKey) return createEmptyFileTabsState()
  return readAllStored()[storageKey] ?? createEmptyFileTabsState()
}

export function writeFileTabs(storageKey: string | undefined, state: FileTabsState): void {
  if (!storageKey) return
  const all = readAllStored()
  if (state.tabs.length > 0) all[storageKey] = state
  else if (storageKey in all) delete all[storageKey]
  else return
  writeAllStored(all)
}

export function updateStoredFileTabsForMove(storageKey: string | undefined, mapPath: (path: string) => string): void {
  if (!storageKey) return
  const all = readAllStored()
  const existing = all[storageKey]
  if (!existing) return
  const updated = applyFileTabMove(existing, mapPath)
  if (updated === existing) return
  all[storageKey] = updated
  writeAllStored(all)
}

export function removeStoredFileTabs(storageKey: string | undefined): void {
  if (!storageKey) return
  const all = readAllStored()
  if (!(storageKey in all)) return
  delete all[storageKey]
  writeAllStored(all)
}

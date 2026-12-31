import { useCallback, useEffect, useImperativeHandle, useMemo, useReducer, useRef, useState, type ReactNode, type Ref } from 'react'
import type { FileContent, FileItem } from '../domain/types'
import { TabHoldContext, type TabHold } from '../features/file-tabs/tab-retention'
import { useTabViewState, type TabViewSnapshot } from '../features/file-tabs/tab-view-state'
import type { LiveFileIo } from '../features/live-file/sync-engine'
import { httpStatusOf } from '../features/live-file/sync-engine'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { binaryVisualKind } from '../features/viewers/kinds'
import { ProjectFileEditorState } from './file-editor-state'
import { FileEditor, type FileRoot } from './FileEditor'

export type FileTabsIo = {
  identity?: number
  readFile: (path: string) => Promise<FileContent>
  statFile?: (path: string) => Promise<{ stamp?: string; mtimeMs?: number; size?: number } | null | undefined>
  writeFile: (path: string, text: string) => Promise<unknown>
}

type EntryState = {
  file: FileContent | null
  loading: boolean
  error: string
  io: LiveFileIo
}

type ResidentTabEditorsProps = {
  paths: string[]
  activePath: string | null
  fileContextKey?: string
  previewProfile?: string
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  displayRoots?: readonly FileRoot[]
  emptyMessage: string
  agentSignal: string
  onOpenLink: (file: FileItem, options?: { newTab?: boolean }) => boolean | void
  onDirtyPathsChange: (dirtyPaths: string[]) => void
  protectedPathsRef?: Ref<() => ReadonlySet<string>>
  tabIo?: FileTabsIo
  renderFileActions?: (file: FileContent, options: { unavailable: boolean; dirty: boolean }) => ReactNode
  movedFileEvent?: { version: number; mapPath: (path: string) => string }
  fallbackFileContent?: FileContent | null
  fallbackLiveFile?: LiveFileSource['io'] | null
  fallbackLoading?: boolean
  fallbackError?: string
  fallbackRetry?: () => void
  fallbackFileActions?: ReactNode
}

/** 只限制编辑器实例，不限制标签数量。超出最近四个文件的未完成编辑额外保留。 */
const RESIDENT_LIMIT = 4

function createTabMemory(onReleased: () => void) {
  let count = 0
  const hold: TabHold = () => {
    count++
    let released = false
    return () => {
      if (released) return
      released = true
      if (--count === 0) onReleased()
    }
  }
  return { snapshot: {} as TabViewSnapshot, hold, get held() { return count > 0 } }
}
type TabMemory = ReturnType<typeof createTabMemory>

function createEntryIo(
  path: string,
  tabIo: FileTabsIo,
  identityRef: { current: number | undefined },
  onWrite: (text: string) => void,
): LiveFileIo & { close?: () => void } {
  const owner = tabIo.identity
  const ensureIdentity = () => {
    if (identityRef.current !== owner) {
      throw Object.assign(new Error('登录身份已切换，已停止保存。'), { status: 401 })
    }
  }
  return {
    read: async () => {
      ensureIdentity()
      try {
        return await tabIo.readFile(path)
      } catch (cause) {
        if (httpStatusOf(cause) === 404) return null
        throw cause
      }
    },
    stat: tabIo.statFile ? async () => {
      ensureIdentity()
      try {
        return await tabIo.statFile!(path)
      } catch (cause) {
        if (httpStatusOf(cause) === 404) return null
        throw cause
      }
    } : undefined,
    write: async text => {
      ensureIdentity()
      await tabIo.writeFile(path, text)
      onWrite(text)
    },
  }
}

function ResidentEditorPane({
  path,
  memory,
  hidden,
  active,
  inheritOuterView,
  file,
  live,
  loading,
  error,
  onRetry,
  contextKey,
  previewProfile,
  previewFullscreen,
  onPreviewFullscreenChange,
  displayRoots,
  headerActions,
  onOpenLink,
  onDirtyChange,
}: {
  path: string
  memory: TabMemory
  hidden: boolean
  active: boolean
  inheritOuterView: boolean
  file: FileContent | null
  live?: LiveFileSource
  loading: boolean
  error: string
  onRetry?: (path: string) => void
  contextKey: string
  previewProfile?: string
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  displayRoots?: readonly FileRoot[]
  headerActions?: ReactNode
  onOpenLink: (target: string, options?: { newTab?: boolean }) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const { paneRef, editorState, handleScrollCapture } = useTabViewState({
    path, hidden, inheritOuterView, loaded: Boolean(file), snapshot: memory.snapshot,
  })
  // 仅绑定本窗格路径，避免旧 React 节点经回调继续引用父层整批文件内容。
  const retry = useCallback(() => onRetry?.(path), [onRetry, path])

  return (
    <div
      ref={paneRef}
      className="ftb-pane"
      data-tab-path={path}
      hidden={hidden}
      onScrollCapture={handleScrollCapture}
    >
      <ProjectFileEditorState.Provider value={editorState}>
        <TabHoldContext.Provider value={memory.hold}>
          <FileEditor
            file={file}
            live={live}
            onDirtyChange={onDirtyChange}
            contextKey={contextKey}
            loading={loading}
            error={error}
            onRetry={onRetry ? retry : undefined}
            className="fw-file-editor"
            headerActions={headerActions}
            previewProfile={previewProfile}
            previewFullscreen={previewFullscreen}
            onPreviewFullscreenChange={onPreviewFullscreenChange}
            defaultView="live"
            displayRoots={displayRoots}
            onOpenLink={onOpenLink}
            active={active}
          />
        </TabHoldContext.Provider>
      </ProjectFileEditorState.Provider>
    </div>
  )
}

/** 旧实例销毁时仍要核对当前身份，禁止跨登录写入。 */
export function ResidentTabEditors(props: ResidentTabEditorsProps) {
  const identityRef = useRef(props.tabIo?.identity)
  identityRef.current = props.tabIo?.identity
  return <TabEditors key={JSON.stringify([props.fileContextKey, props.tabIo?.identity])} {...props} identityRef={identityRef} />
}

function TabEditors({
  identityRef,
  paths,
  activePath,
  fileContextKey = '',
  previewProfile,
  previewFullscreen,
  onPreviewFullscreenChange,
  displayRoots,
  emptyMessage,
  agentSignal,
  onOpenLink,
  onDirtyPathsChange,
  protectedPathsRef,
  tabIo,
  renderFileActions,
  movedFileEvent,
  fallbackFileContent,
  fallbackLiveFile,
  fallbackLoading = false,
  fallbackError = '',
  fallbackRetry,
  fallbackFileActions,
}: ResidentTabEditorsProps & { identityRef: { current: number | undefined } }) {
  const tabIoRef = useRef(tabIo)
  tabIoRef.current = tabIo
  const lastMoveVersion = useRef(movedFileEvent?.version ?? 0)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const [entries, setEntries] = useState<Record<string, EntryState>>({})
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  // Set 插入顺序表示实际访问顺序，固定和拖动标签不改变最近使用顺序。
  const [mountedPaths, setMountedPaths] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    if (activePath && paths.includes(activePath)) initial.add(activePath)
    return initial
  })
  const mountedPathsRef = useRef(mountedPaths)
  const memories = useRef(new Map<string, TabMemory>())
  const [releaseVersion, reconsider] = useReducer((n: number) => n + 1, 0)
  const onReleased = useCallback(() => {
    if (mountedPathsRef.current.size > RESIDENT_LIMIT) reconsider()
  }, [])
  const memoryFor = (path: string) => {
    let memory = memories.current.get(path)
    if (!memory) {
      memory = createTabMemory(onReleased)
      memories.current.set(path, memory)
    }
    return memory
  }
  const inFlightRef = useRef(new Map<string, LiveFileIo>())
  const dirtyPathsRef = useRef(new Set<string>())
  // 达到 30 个标签时，标签栏也要跳过进行中的工作，但不额外触发导航确认。
  useImperativeHandle(protectedPathsRef, () => () => {
    const protectedPaths = new Set(dirtyPathsRef.current)
    for (const [path, memory] of memories.current) if (memory.held) protectedPaths.add(path)
    return protectedPaths
  }, [])
  const [dirtySnapshot, setDirtySnapshot] = useState<string[]>([])
  const dirtyCallbackRef = useRef(onDirtyPathsChange)
  dirtyCallbackRef.current = onDirtyPathsChange
  const fallbackCacheRef = useRef(new Map<string, { file: FileContent; io?: LiveFileSource['io'] | null }>())

  const emitDirty = useCallback(() => {
    const next = Array.from(dirtyPathsRef.current)
    dirtyCallbackRef.current(next)
    setDirtySnapshot(prev => prev.length === next.length && prev.every((value, idx) => value === next[idx]) ? prev : next)
  }, [])

  const dirtyHandlersRef = useRef(new Map<string, (dirty: boolean) => void>())
  const getDirtyHandler = useCallback((path: string) => {
    let handler = dirtyHandlersRef.current.get(path)
    if (!handler) {
      handler = (dirty: boolean) => {
        const had = dirtyPathsRef.current.has(path)
        if (dirty && !had) {
          dirtyPathsRef.current.add(path)
          emitDirty()
        } else if (!dirty && had) {
          dirtyPathsRef.current.delete(path)
          emitDirty()
        }
      }
      dirtyHandlersRef.current.set(path, handler)
    }
    return handler
  }, [emitDirty])

  const ioFor = useCallback((path: string, config: FileTabsIo) => {
    const io = createEntryIo(path, config, identityRef, text => {
      if (!mountedRef.current) return
      setEntries(prev => {
        const existing = prev[path]
        if (!existing?.file || existing.io !== io) return prev
        return { ...prev, [path]: { ...existing, file: { ...existing.file, text } } }
      })
    })
    return io
  }, [identityRef])

  // 一次装载使用自己的 io 作为身份。同一路径回收再打开时，旧读写回执一律无效。
  const loadPath = useCallback((path: string) => {
    const config = tabIoRef.current
    if (!config || inFlightRef.current.has(path)) return
    const io = ioFor(path, config)
    inFlightRef.current.set(path, io)
    setEntries(prev => ({ ...prev, [path]: { file: null, loading: true, error: '', io } }))
    const finish = (file: FileContent | null, error: string) => {
      if (!mountedRef.current || inFlightRef.current.get(path) !== io) return
      inFlightRef.current.delete(path)
      setEntries(prev => prev[path]?.io !== io ? prev : {
        ...prev, [path]: { file, loading: false, error, io },
      })
    }
    const read = binaryVisualKind(path)
      ? Promise.resolve<FileContent>({ path, text: '', binary: true, truncated: false })
      : config.readFile(path)
    void read.then(file => finish(file, ''), cause => finish(null, cause instanceof Error ? cause.message : String(cause)))
  }, [ioFor])

  const pathsKey = paths.join('\0')
  const hasIo = Boolean(tabIo)
  useEffect(() => {
    // 父组件在同一轮 effect 内更新标签路径，此处先按移动后的路径计算，避免误删快照。
    const move = movedFileEvent && movedFileEvent.version !== lastMoveVersion.current ? movedFileEvent : null
    const config = tabIoRef.current
    const mapPath = move?.mapPath ?? ((path: string) => path)
    const open = new Set(paths.map(mapPath))
    const active = activePath && mapPath(activePath)
    if (move) {
      lastMoveVersion.current = move.version
      memories.current = new Map(Array.from(memories.current, ([path, memory]) => [mapPath(path), memory]))
      if (dirtyPathsRef.current.size > 0) {
        dirtyPathsRef.current = new Set(Array.from(dirtyPathsRef.current, mapPath))
        emitDirty()
      }
      if (!config) {
        const moved = new Map<string, { file: FileContent; io?: LiveFileSource['io'] | null }>()
        for (const [path, cached] of fallbackCacheRef.current) {
          const mapped = mapPath(path)
          moved.set(mapped, mapped === path ? cached : { ...cached, file: { ...cached.file, path: mapped } })
        }
        fallbackCacheRef.current = moved
      }
    }

    const previous = mountedPathsRef.current
    const recent = new Set(Array.from(previous, mapPath).filter(path => open.has(path)))
    if (active && open.has(active)) {
      recent.delete(active)
      recent.add(active)
    }
    const oldest = Array.from(recent).slice(0, -RESIDENT_LIMIT)
    for (const path of oldest) {
      if (!memories.current.get(path)?.held && !dirtyPathsRef.current.has(path)) recent.delete(path)
    }
    const previousOrder = Array.from(previous)
    if (recent.size !== previous.size || Array.from(recent).some((path, i) => path !== previousOrder[i])) {
      mountedPathsRef.current = recent
      setMountedPaths(recent)
    }

    let dirtyChanged = false
    for (const path of dirtyPathsRef.current) {
      if (!open.has(path)) {
        dirtyPathsRef.current.delete(path)
        dirtyChanged = true
      }
    }
    if (dirtyChanged) emitDirty()
    for (const path of memories.current.keys()) {
      if (!open.has(path)) memories.current.delete(path)
    }
    for (const cache of [dirtyHandlersRef.current, fallbackCacheRef.current, inFlightRef.current]) {
      for (const path of cache.keys()) {
        if (!recent.has(path)) cache.delete(path)
      }
    }

    // 同时释放正文和写入通道。移动中的未完成读取须在新路径重发。
    const current = entriesRef.current
    const next: Record<string, EntryState> = {}
    let changed = false
    for (const [path, entry] of Object.entries(current)) {
      const mapped = mapPath(path)
      if (!config || !recent.has(mapped)) {
        changed = true
      } else if (mapped !== path) {
        changed = true
        if (entry.file) next[mapped] = { ...entry, file: { ...entry.file, path: mapped }, io: ioFor(mapped, config) }
      } else {
        next[path] = entry
      }
    }
    if (changed) {
      entriesRef.current = next
      setEntries(next)
    }
    if (config) {
      for (const path of recent) {
        if (!next[path]) loadPath(path)
      }
    }
  }, [pathsKey, activePath, hasIo, movedFileEvent, dirtySnapshot, releaseVersion, emitDirty, ioFor, loadPath])

  // 降级调用方的正文由上层提供，切换途中不得将上个文件作为新文件显示。
  if (!tabIo && activePath && fallbackFileContent?.path === activePath && paths.includes(activePath)) {
    fallbackCacheRef.current.set(activePath, { file: fallbackFileContent, io: fallbackLiveFile })
  }

  const retryPath = useCallback((path: string) => {
    if (hasIo) loadPath(path)
    else fallbackRetry?.()
  }, [hasIo, loadPath, fallbackRetry])

  const openLinkCallback = useCallback((target: string, options?: { newTab?: boolean }) => {
    const item: FileItem = {
      name: target.split('/').filter(Boolean).at(-1) ?? target,
      path: target,
      kind: 'file',
      meta: '',
      color: 'var(--mute)',
    }
    if (options?.newTab) onOpenLink(item, options)
    else onOpenLink(item)
  }, [onOpenLink])

  const dirtySet = useMemo(() => new Set(dirtySnapshot), [dirtySnapshot])
  const [initialPath] = useState(activePath)
  const showEmpty = !activePath || !paths.includes(activePath)

  return (
    <div className="ftb-pane-host">
      {showEmpty && (
        <section className="file-editor-panel is-live-file fw-file-editor" aria-label="文件内容">
          <div className="file-editor-empty">{emptyMessage}</div>
        </section>
      )}
      {paths.filter(path => mountedPaths.has(path) || path === activePath).map(path => {
        const isActive = path === activePath
        if (tabIo) {
          const entry = entries[path]
          const file = entry?.file ?? null
          const loading = !entry || entry.loading
          const error = entry?.error ?? ''
          const live = entry?.io
            ? { io: entry.io, signal: isActive ? agentSignal : undefined, active: isActive }
            : undefined
          const headerActions = file && renderFileActions
            ? renderFileActions(file, { unavailable: loading || Boolean(error), dirty: dirtySet.has(path) })
            : undefined
          return (
            <ResidentEditorPane
              key={path}
              memory={memoryFor(path)}
              path={path}
              hidden={!isActive}
              active={isActive}
              inheritOuterView={path === initialPath}
              file={file}
              live={live}
              loading={loading}
              error={error}
              onRetry={retryPath}
              contextKey={fileContextKey}
              previewProfile={previewProfile}
              previewFullscreen={isActive ? previewFullscreen : false}
              onPreviewFullscreenChange={isActive ? onPreviewFullscreenChange : undefined}
              displayRoots={displayRoots}
              headerActions={headerActions}
              onOpenLink={openLinkCallback}
              onDirtyChange={getDirtyHandler(path)}
            />
          )
        }

        const cached = fallbackCacheRef.current.get(path)
        const file = cached?.file ?? null
        const io = cached?.io
        const live = io ? { io, signal: isActive ? agentSignal : undefined, active: isActive } : undefined
        const headerActions = isActive ? fallbackFileActions : undefined
        return (
          <ResidentEditorPane
            key={path}
            memory={memoryFor(path)}
            path={path}
            hidden={!isActive}
            active={isActive}
            inheritOuterView={path === initialPath}
            file={file}
            live={live}
            loading={isActive ? fallbackLoading : false}
            error={isActive ? fallbackError : ''}
            onRetry={isActive && fallbackRetry ? retryPath : undefined}
            contextKey={fileContextKey}
            previewProfile={previewProfile}
            previewFullscreen={isActive ? previewFullscreen : false}
            onPreviewFullscreenChange={isActive ? onPreviewFullscreenChange : undefined}
            displayRoots={displayRoots}
            headerActions={headerActions}
            onOpenLink={openLinkCallback}
            onDirtyChange={getDirtyHandler(path)}
          />
        )
      })}
    </div>
  )
}

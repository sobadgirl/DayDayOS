import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FileContent, FileItem } from '../domain/types'
import type { LiveFileIo } from '../features/live-file/sync-engine'
import { httpStatusOf } from '../features/live-file/sync-engine'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import { binaryVisualKind } from '../features/viewers/kinds'
import { createFileEditorState, ProjectFileEditorState } from './file-editor-state'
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
  revision: number
  writes: number
  io: (LiveFileIo & { close?: () => void }) | null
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

const SCROLL_SELECTOR = '.live-file-editor-slot, .file-reading-surface, .cm-scroller'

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
  hidden: boolean
  active: boolean
  inheritOuterView: boolean
  file: FileContent | null
  live?: LiveFileSource
  loading: boolean
  error: string
  onRetry?: () => void
  contextKey: string
  previewProfile?: string
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  displayRoots?: readonly FileRoot[]
  headerActions?: ReactNode
  onOpenLink: (target: string, options?: { newTab?: boolean }) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const paneRef = useRef<HTMLDivElement>(null)
  const outerEditorState = useContext(ProjectFileEditorState)
  const [editorState] = useState(() => {
    const next = createFileEditorState()
    if (inheritOuterView) {
      const inherited = outerEditorState?.getSnapshot()
      if (inherited?.markdownView) next.update(inherited)
    }
    return next
  })
  useEffect(() => {
    if (hidden || !outerEditorState || !inheritOuterView) return
    return editorState.subscribe(() => {
      outerEditorState.update(editorState.getSnapshot())
    })
  }, [hidden, outerEditorState, inheritOuterView, editorState])
  const scrollCache = useRef(new WeakMap<Element, { top: number; left: number }>())
  const wasHidden = useRef(hidden)

  // display: none 可能让部分浏览器归零 scrollTop；在可见时记录，切回时还原。
  useLayoutEffect(() => {
    if (wasHidden.current && !hidden && paneRef.current) {
      const restore = () => {
        const root = paneRef.current
        if (!root) return
        root.querySelectorAll<HTMLElement>(SCROLL_SELECTOR).forEach(node => {
          const saved = scrollCache.current.get(node)
          if (!saved) return
          node.scrollTop = saved.top
          node.scrollLeft = saved.left
        })
      }
      restore()
      const frame = requestAnimationFrame(restore)
      wasHidden.current = hidden
      return () => cancelAnimationFrame(frame)
    }
    wasHidden.current = hidden
  }, [hidden])

  const handleScrollCapture = (event: React.UIEvent<HTMLDivElement>) => {
    if (hidden) return
    const target = event.target
    if (target instanceof HTMLElement && target.matches(SCROLL_SELECTOR)) {
      scrollCache.current.set(target, { top: target.scrollTop, left: target.scrollLeft })
    }
  }

  return (
    <div
      ref={paneRef}
      className="ftb-pane"
      data-tab-path={path}
      hidden={hidden}
      onScrollCapture={handleScrollCapture}
    >
      <ProjectFileEditorState.Provider value={editorState}>
        <FileEditor
          file={file}
          live={live}
          onDirtyChange={onDirtyChange}
          contextKey={contextKey}
          loading={loading}
          error={error}
          onRetry={onRetry}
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
      </ProjectFileEditorState.Provider>
    </div>
  )
}

/**
 * 为已打开的文件标签保持常驻编辑实例：切换标签仅切换 hidden，不重新请求、不卸载编辑器，
 * 保留光标、滚动位置、撤销记录、阅读/编辑/源码模式以及冲突状态。
 */
export function ResidentTabEditors({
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
  tabIo,
  renderFileActions,
  movedFileEvent,
  fallbackFileContent,
  fallbackLiveFile,
  fallbackLoading = false,
  fallbackError = '',
  fallbackRetry,
  fallbackFileActions,
}: ResidentTabEditorsProps) {
  const identityRef = useRef(tabIo?.identity)
  identityRef.current = tabIo?.identity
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
  // 懒挂载：初始仅挂载当前激活标签；访问过的标签保持常驻以保留光标/滚动/撤销，关闭时移除。
  const [mountedPaths, setMountedPaths] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    if (activePath && paths.includes(activePath)) initial.add(activePath)
    return initial
  })
  const mountedPathsRef = useRef(mountedPaths)
  mountedPathsRef.current = mountedPaths
  const inFlightRef = useRef(new Set<string>())
  const dirtyPathsRef = useRef(new Set<string>())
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

  const loadPath = useCallback((path: string, revision: number) => {
    const ioConfig = tabIoRef.current
    if (!ioConfig) return
    const key = `${path}#${revision}`
    if (inFlightRef.current.has(key)) return
    inFlightRef.current.add(key)

    const currentEntry = entriesRef.current[path]
    const writeCountBefore = currentEntry?.writes ?? 0
    const fileIo = currentEntry?.io ?? createEntryIo(path, ioConfig, identityRef, text => {
      setEntries(prev => {
        const existing = prev[path]
        if (!existing || !existing.file) return prev
        return {
          ...prev,
          [path]: {
            ...existing,
            writes: existing.writes + 1,
            file: { ...existing.file, text },
            loading: false,
            error: '',
          },
        }
      })
    })

    setEntries(prev => {
      const existing = prev[path]
      return {
        ...prev,
        [path]: {
          file: existing?.file ?? null,
          loading: true,
          error: '',
          revision,
          writes: existing?.writes ?? 0,
          io: fileIo,
        },
      }
    })

    const readPromise = binaryVisualKind(path)
      ? Promise.resolve<FileContent>({ path, text: '', binary: true, truncated: false })
      : ioConfig.readFile(path)

    void readPromise.then(content => {
      if (!mountedRef.current) return
      setEntries(prev => {
        const existing = prev[path]
        if (!existing || existing.revision !== revision || existing.writes !== writeCountBefore) return prev
        return {
          ...prev,
          [path]: {
            ...existing,
            file: content,
            loading: false,
            error: '',
          },
        }
      })
    }).catch(cause => {
      if (!mountedRef.current) return
      const message = cause instanceof Error ? cause.message : String(cause)
      setEntries(prev => {
        const existing = prev[path]
        if (!existing || existing.revision !== revision || existing.writes !== writeCountBefore) return prev
        return {
          ...prev,
          [path]: {
            ...existing,
            loading: false,
            error: message,
          },
        }
      })
    }).finally(() => {
      inFlightRef.current.delete(key)
    })
  }, [])

  // 同步外部重命名/移动，让常驻实例跟着切换路径与读写目标。
  useEffect(() => {
    if (!movedFileEvent || movedFileEvent.version === lastMoveVersion.current) return
    lastMoveVersion.current = movedFileEvent.version
    const ioConfig = tabIoRef.current
    if (dirtyPathsRef.current.size > 0) {
      const nextDirty = new Set<string>()
      for (const path of dirtyPathsRef.current) nextDirty.add(movedFileEvent.mapPath(path))
      dirtyPathsRef.current = nextDirty
      emitDirty()
    }
    setMountedPaths(prev => {
      let moved = false
      const next = new Set<string>()
      for (const p of prev) {
        const mapped = movedFileEvent.mapPath(p)
        if (mapped !== p) moved = true
        next.add(mapped)
      }
      if (!moved) return prev
      mountedPathsRef.current = next
      return next
    })
    if (!ioConfig) {
      const nextFallback = new Map<string, { file: FileContent; io?: LiveFileSource['io'] | null }>()
      for (const [path, cached] of fallbackCacheRef.current) {
        const mapped = movedFileEvent.mapPath(path)
        nextFallback.set(mapped, mapped === path ? cached : { ...cached, file: { ...cached.file, path: mapped } })
      }
      fallbackCacheRef.current = nextFallback
      return
    }
    let migrated: Record<string, EntryState> | null = null
    const current = entriesRef.current
    let changed = false
    const next: Record<string, EntryState> = {}
    for (const [path, entry] of Object.entries(current)) {
      const mapped = movedFileEvent.mapPath(path)
      if (mapped === path) {
        next[path] = entry
        continue
      }
      changed = true
      const nextIo = createEntryIo(mapped, ioConfig, identityRef, text => {
        setEntries(latest => {
          const existing = latest[mapped]
          if (!existing || !existing.file) return latest
          return {
            ...latest,
            [mapped]: { ...existing, writes: existing.writes + 1, file: { ...existing.file, text }, loading: false, error: '' },
          }
        })
      })
      next[mapped] = {
        ...entry,
        file: entry.file ? { ...entry.file, path: mapped } : null,
        io: nextIo,
      }
    }
    if (changed) {
      migrated = next
      entriesRef.current = migrated
      setEntries(migrated)
    }
  }, [movedFileEvent, emitDirty])

  // 为新打开的标签发起一次读取；关闭/替换掉的标签清理缓存并释放编辑器。
  const pathsKey = paths.join('\0')
  useEffect(() => {
    const keep = new Set(paths)
    let dirtyChanged = false
    for (const dirtyPath of [...dirtyPathsRef.current]) {
      if (!keep.has(dirtyPath)) {
        dirtyPathsRef.current.delete(dirtyPath)
        dirtyHandlersRef.current.delete(dirtyPath)
        dirtyChanged = true
      }
    }
    if (dirtyChanged) emitDirty()

    setMountedPaths(prev => {
      let changed = false
      const next = new Set<string>()
      for (const p of prev) {
        if (keep.has(p)) next.add(p)
        else changed = true
      }
      if (activePath && keep.has(activePath) && !next.has(activePath)) {
        next.add(activePath)
        changed = true
      }
      if (!changed) return prev
      mountedPathsRef.current = next
      return next
    })

    if (!tabIo) {
      for (const cachedPath of [...fallbackCacheRef.current.keys()]) {
        if (!keep.has(cachedPath)) fallbackCacheRef.current.delete(cachedPath)
      }
      return
    }

    setEntries(prev => {
      let removed = false
      const next: Record<string, EntryState> = {}
      for (const [path, entry] of Object.entries(prev)) {
        if (keep.has(path)) next[path] = entry
        else removed = true
      }
      return removed ? next : prev
    })

    // 懒加载：仅对已挂载或当前激活的标签发起读取，避免恢复历史标签时批量发请求。
    for (const path of paths) {
      if ((path === activePath || mountedPathsRef.current.has(path)) && !entriesRef.current[path]) loadPath(path, 0)
    }
  }, [pathsKey, activePath, tabIo, loadPath, emitDirty])

  // 无 tabIo 时（如组件测试或降级调用方），缓存每次传入的 fallbackFileContent。
  if (!tabIo && fallbackFileContent?.path && paths.includes(fallbackFileContent.path)) {
    fallbackCacheRef.current.set(fallbackFileContent.path, { file: fallbackFileContent, io: fallbackLiveFile })
  }

  const retryPath = useCallback((path: string) => {
    if (!tabIo) {
      fallbackRetry?.()
      return
    }
    const nextRevision = (entriesRef.current[path]?.revision ?? 0) + 1
    loadPath(path, nextRevision)
  }, [tabIo, loadPath, fallbackRetry])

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
              path={path}
              hidden={!isActive}
              active={isActive}
              inheritOuterView={path === initialPath}
              file={file}
              live={live}
              loading={loading}
              error={error}
              onRetry={() => retryPath(path)}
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
        const file = cached?.file ?? (isActive ? fallbackFileContent ?? null : null)
        const io = cached?.io ?? (isActive ? fallbackLiveFile : undefined)
        const live = io ? { io, signal: isActive ? agentSignal : undefined, active: isActive } : undefined
        const headerActions = isActive ? fallbackFileActions : undefined
        return (
          <ResidentEditorPane
            key={path}
            path={path}
            hidden={!isActive}
            active={isActive}
            inheritOuterView={path === initialPath}
            file={file}
            live={live}
            loading={isActive ? fallbackLoading : false}
            error={isActive ? fallbackError : ''}
            onRetry={isActive ? fallbackRetry : undefined}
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

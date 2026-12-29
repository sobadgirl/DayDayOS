import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FileContent, FileItem } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'
import { httpStatusOf, type DiskStat, type LiveFileIo } from '../../features/live-file/sync-engine'
import { binaryVisualKind } from '../../features/viewers/kinds'
import { statTextFile } from '../../services/file-text'

type FileApi = Pick<HermesDomainApi, 'getWorkspacePath' | 'listFiles' | 'readFileContent' | 'writeFile'>
type Options = { enabled: boolean; scope: string; profile?: string; path?: string; file?: string; root?: string; requireRoot?: boolean; identity?: number; skipFile?: boolean }
type Directory = { key: string; files: FileItem[]; path: string; root: string; loading: boolean; error: string }
type Preview = { key: string; file: FileContent | null; loading: boolean; error: string }
const VISIBLE_POLL_MS = 15000
const HIDDEN_POLL_MS = 30000
const FOCUS_REFRESH_THROTTLE_MS = 30000
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)
const directorySignature = (files: FileItem[]) => JSON.stringify(files.map(item => [item.path, item.kind, item.meta]))

/** URL-owned file selection. Async results and writes stay scoped to their original owner/file. */
export function useFileWorkspace(api: FileApi, options: Options) {
  const { enabled, scope, profile, path, file, root, requireRoot, identity, skipFile = false } = options
  const directoryKey = JSON.stringify([identity, scope, profile, path, root])
  const fileKey = JSON.stringify([identity, scope, profile, file])
  // Reopening the same path creates a new editor lifetime. A layout-only change keeps it.
  const target = useMemo(() => enabled && !skipFile && profile && file ? { key: fileKey, writes: 0 } : null, [enabled, skipFile, profile, file, fileKey])
  const activeTarget = useRef(target)
  useLayoutEffect(() => {
    activeTarget.current = target
    return () => { activeTarget.current = null }
  }, [target])
  const [directory, setDirectory] = useState<Directory | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [directoryRevision, reloadDirectory] = useState(0)
  const [fileRevision, reloadFile] = useState(0)
  const [treeRefreshSignal, setTreeRefreshSignal] = useState(0)
  const identityRef = useRef(identity)
  identityRef.current = identity
  const directoryRef = useRef(directory)
  directoryRef.current = directory
  const refreshingKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!enabled || !profile) { setDirectory(null); return }
    let canceled = false
    setDirectory({ key: directoryKey, files: [], path: path ?? root ?? '', root: root ?? '', loading: true, error: '' })
    void (async () => {
      if (requireRoot && !root) throw new Error('这个项目还没有配置文件目录，请在 Hermes 中添加项目目录。')
      const base = root || (await api.getWorkspacePath(profile)).cwd
      if (canceled) return
      const selectedPath = path || base
      const files = await api.listFiles(profile, selectedPath)
      if (!canceled) setDirectory({ key: directoryKey, files, path: selectedPath, root: base, loading: false, error: '' })
    })().catch(cause => {
      if (!canceled) setDirectory(current => ({ key: directoryKey, files: [], path: current?.path ?? '', root: root ?? '', loading: false, error: messageOf(cause) }))
    })
    return () => { canceled = true }
  }, [api, enabled, scope, profile, path, root, requireRoot, directoryKey, directoryRevision])

  useEffect(() => {
    if (!target || !profile || !file) { setPreview(null); return }
    let canceled = false
    const writesBeforeRead = target.writes
    // A same-file retry must not unmount the editor and discard a draft.
    setPreview(current => ({ key: fileKey, file: current?.key === fileKey ? current.file : null, loading: true, error: '' }))
    // 图片、音视频、Office 等不按文本读：大文件会被文本接口拒绝，内容由各自的查看器去取。
    const read = binaryVisualKind(file) ? Promise.resolve<FileContent>({ path: file, text: '', binary: true, truncated: false }) : api.readFileContent(file, profile)
    void read.then(content => {
      if (!canceled && target.writes === writesBeforeRead) setPreview({ key: fileKey, file: content, loading: false, error: '' })
    }).catch(cause => {
      if (!canceled && target.writes === writesBeforeRead) setPreview(current => ({ key: fileKey, file: current?.key === fileKey ? current.file : null, loading: false, error: messageOf(cause) }))
    })
    return () => { canceled = true }
  }, [api, target, profile, file, fileKey, fileRevision])

  /**
   * 实时编辑的读写通道：始终读写打开时的 profile 与路径。切换文件或离开页面后，
   * 未写完的内容仍会写回原文件；登录身份变化后拒绝写入。
   */
  const live = useMemo<(LiveFileIo & { close: () => void }) | null>(() => {
    if (!target || !profile || !file) return null
    const owner = identity
    const ensureIdentity = () => {
      if (identityRef.current !== owner) throw Object.assign(new Error('登录身份已切换，已停止保存。'), { status: 401 })
    }
    return {
      read: async () => {
        ensureIdentity()
        try {
          return await api.readFileContent(file, profile)
        } catch (cause) {
          if (httpStatusOf(cause) === 404) return null
          throw cause
        }
      },
      stat: async (): Promise<DiskStat | null | undefined> => {
        ensureIdentity()
        try {
          return await statTextFile(file, profile)
        } catch (cause) {
          if (httpStatusOf(cause) === 404) return null
          throw cause
        }
      },
      write: async text => {
        ensureIdentity()
        await api.writeFile(file, text, profile)
        target.writes++
        setPreview(current => current?.key === target.key && current.file
          ? { ...current, file: { ...current.file, text }, loading: false, error: '' } : current)
      },
      // 实时编辑结束后重读一次，让只读预览显示磁盘上的最新内容。
      close: () => { if (activeTarget.current === target) reloadFile(revision => revision + 1) },
    }
  }, [api, target, profile, file, identity])

  /** 静默重读当前目录并通知已展开的子目录刷新（手动刷新、移动/创建/删除、对账版本变化或切回窗口）。 */
  const refreshDirectory = useCallback((notifyTree = true) => {
    const current = directoryRef.current
    if (!enabled || !profile || !current || current.key !== directoryKey || current.loading || current.error) return
    if (notifyTree) setTreeRefreshSignal(value => value + 1)
    if (refreshingKeyRef.current === current.key) return
    refreshingKeyRef.current = current.key
    void api.listFiles(profile, current.path).then(files => {
      let changed = false
      setDirectory(latest => {
        if (!latest || latest.key !== current.key || latest.loading) return latest
        if (directorySignature(latest.files) === directorySignature(files)) return latest
        changed = true
        return { ...latest, files }
      })
      if (!notifyTree && changed) setTreeRefreshSignal(value => value + 1)
    }).catch(() => undefined).finally(() => {
      if (refreshingKeyRef.current === current.key) refreshingKeyRef.current = null
    })
  }, [api, enabled, profile, directoryKey])

  // 定时静默检查当前打开目录（无变化时不触发整棵目录树重拉）；窗口切回按 30s 节流，避免来回切换窗口/DevTools 时爆发 list + children。
  const lastFocusRefreshAtRef = useRef(0)
  useEffect(() => {
    if (!enabled || !profile) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(tick, document.visibilityState === 'visible' ? VISIBLE_POLL_MS : HIDDEN_POLL_MS)
    }
    const tick = () => {
      if (document.visibilityState === 'visible') refreshDirectory(false)
      schedule()
    }
    const wake = () => {
      if (document.visibilityState !== 'visible') { schedule(); return }
      const now = Date.now()
      if (now - lastFocusRefreshAtRef.current >= FOCUS_REFRESH_THROTTLE_MS) {
        lastFocusRefreshAtRef.current = now
        refreshDirectory(true)
      }
      schedule()
    }
    lastFocusRefreshAtRef.current = Date.now()
    schedule()
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [enabled, profile, refreshDirectory])

  const currentDirectory = enabled && directory?.key === directoryKey ? directory : null
  const currentPreview = enabled && file && preview?.key === fileKey ? preview : null
  return {
    files: currentDirectory?.files ?? [], path: currentDirectory?.path ?? path ?? root ?? '', root: currentDirectory?.root ?? root ?? '',
    loading: enabled && (!currentDirectory || currentDirectory.loading), error: currentDirectory?.error ?? '',
    fileContent: currentPreview?.file ?? null, fileLoading: Boolean(enabled && file && (!currentPreview || currentPreview.loading)), fileError: currentPreview?.error ?? '',
    retryDirectory: () => reloadDirectory(value => value + 1), retryFile: () => reloadFile(value => value + 1), live, refreshDirectory, treeRefreshSignal,
  }
}

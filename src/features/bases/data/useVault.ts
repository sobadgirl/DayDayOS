import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BaseScopeValue } from '../context'
import { scanNative } from './nativeScan'
import { buildVault, scanVault, type Scan } from './vault'

/** 读取并持有笔记清单。写入成功后先改本地副本，再重新扫描核对。 */
export function useVault(scope: BaseScopeValue | undefined, path: string) {
  const [state, setState] = useState<{ scan?: Scan; error: string; loading: boolean }>({ error: '', loading: true })
  const [revision, setRevision] = useState(0)
  // 写入前发出的扫描结果已经过时，丢弃。
  const writes = useRef(0)
  const signature = useRef('')
  const projectId = scope?.projectId, owner = scope?.owner, root = scope?.root

  useEffect(() => {
    if (!owner || !projectId && !root) return
    const controller = new AbortController()
    const startedAt = writes.current
    setState(current => ({ ...current, error: '', loading: true }))
    const request = projectId ? scanVault(projectId, owner, path, controller.signal) : scanNative(root!, owner, controller.signal)
    void request.then(scan => {
      if (startedAt !== writes.current) { setRevision(value => value + 1); return }
      const next = JSON.stringify(scan)
      const changed = next !== signature.current
      signature.current = next
      setState(current => ({ scan: changed ? scan : current.scan, error: '', loading: false }))
    }).catch(cause => {
      if (!controller.signal.aborted) setState(current => ({ ...current, error: cause instanceof Error ? cause.message : '读取笔记清单失败。', loading: false }))
    })
    return () => controller.abort()
  }, [projectId, owner, root, path, revision])

  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') setRevision(value => value + 1) }
    window.addEventListener('focus', wake)
    return () => window.removeEventListener('focus', wake)
  }, [])

  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const patch = useCallback((change: (files: Scan['files']) => Scan['files']) => {
    writes.current++
    signature.current = ''
    setState(current => current.scan ? { ...current, scan: { ...current.scan, files: change(current.scan.files) } } : current)
    setRevision(value => value + 1)
  }, [])
  const vault = useMemo(() => state.scan && buildVault(state.scan), [state.scan])
  return { vault, error: state.error, loading: state.loading, refresh, patch }
}

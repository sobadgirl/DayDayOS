/* 点引用的文件时先在弹窗里看。`expand` 是原来的整页打开；没有它的页面链接照旧不可点。 */
import { lazy, Suspense, useCallback, useContext, useRef, useState } from 'react'
import { PeekContext } from './context'
import { PopupLayer } from './popup-layer'

// 弹窗里又用到文件编辑器，按需加载顺便避免循环引用。
const FilePeek = lazy(() => import('./FilePeek'))

export function useFilePeek(expand: ((path: string, options?: { newTab?: boolean }) => void) | undefined, profile: string | undefined) {
  const inside = useContext(PeekContext)
  const closeOuter = useContext(PopupLayer)
  const [path, setPath] = useState<string>()
  const latest = useRef({ expand, profile, inside, closeOuter })
  latest.current = { expand, profile, inside, closeOuter }
  // 引用保持不变，数据库视图不会因为父组件重画而重建。
  const stable = useCallback((next: string, options?: { newTab?: boolean }) => {
    const { expand, profile, inside, closeOuter } = latest.current
    // 开新标签时把盖在上面的弹窗一起关掉。
    if (options?.newTab) { setPath(undefined); closeOuter?.(); expand?.(next, options) }
    else if (inside) inside(next)
    // 目录和不知道归属的文件直接整页打开。
    else if (!profile || /[\\/]$/.test(next)) {
      if (options?.newTab) expand?.(next, options)
      else expand?.(next)
    }
    else setPath(next)
  }, [])
  const node = path && expand && profile
    ? <Suspense fallback={null}><FilePeek key={path} path={path} profile={profile} onExpand={expand} onClose={() => setPath(undefined)} /></Suspense>
    : null
  return { open: expand ? stable : undefined, node }
}

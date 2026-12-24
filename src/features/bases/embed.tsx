/*
 * 笔记里的 `![名称](相对路径.dbase)` / `![名称](相对路径.dbase#视图名)`：只读嵌入。
 * 嵌入点在 CodeMirror 小部件里，用独立的 React 根渲染，上下文由调用方传入。
 */
import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FileDisplayRootsContext, type FileRoot } from '../../components/FileEditor'
import { baseName, insideRoot } from '../file-links/file-links'
import { WikiScope, type WikiScopeValue } from '../wiki-links/wiki-links'
import { BaseScope, type BaseScopeValue } from './context'

const BaseView = lazy(() => import('./BaseView'))

type Props = { path: string; view?: string; wiki: WikiScopeValue; scope: BaseScopeValue; displayRoots?: readonly FileRoot[]; onOpenLink?: (path: string) => void }

function Embedded({ path, view, wiki, scope, displayRoots, onOpenLink }: Props) {
  const name = baseName(path)
  const [state, setState] = useState<{ path?: string; text?: string; error?: string }>({})
  useEffect(() => {
    let canceled = false
    void (async () => {
      if (!insideRoot(wiki, path)) throw new Error(`不在当前工作目录内：${name}`)
      const response = await fetch(`/api/fs/read-text?${new URLSearchParams({ path, profile: wiki.profile })}`, { credentials: 'include' })
      if (!response.ok) throw new Error(response.status === 404 ? `找不到 ${name}` : `无法读取 ${name}`)
      const { text = '' } = await response.json() as { text?: string }
      if (!canceled) setState({ path, text })
    })().catch(cause => { if (!canceled) setState({ error: cause instanceof Error ? cause.message : '无法嵌入数据库。' }) })
    return () => { canceled = true }
  }, [path, name, wiki])
  if (state.error) return <small role="alert">{state.error}</small>
  if (state.text === undefined) return <small role="status">正在读取 {name}…</small>
  return <FileDisplayRootsContext.Provider value={displayRoots}><WikiScope.Provider value={wiki}><BaseScope.Provider value={scope}>
    <Suspense fallback={<small role="status">正在加载…</small>}><BaseView text={state.text} path={state.path!} initialView={view} onOpenLink={onOpenLink} /></Suspense>
  </BaseScope.Provider></WikiScope.Provider></FileDisplayRootsContext.Provider>
}

/** 在给定元素里挂载；返回卸载函数。卸载延后一拍，避免在 React 渲染过程中同步卸载另一个根。 */
export function mountBaseEmbed(element: HTMLElement, props: Props) {
  const host = document.createElement('div')
  host.className = 'base-embed file-editor-panel'
  element.append(host)
  const root = createRoot(host)
  root.render(<Embedded {...props} />)
  return () => { host.remove(); setTimeout(() => root.unmount()) }
}

/** 独立嵌入组件（接收已解析的绝对路径）。 */
export function BaseEmbed({ path, view, onOpenLink }: { path: string; view?: string; onOpenLink?: (path: string) => void }) {
  const wiki = useContext(WikiScope)
  const scope = useContext(BaseScope)
  const displayRoots = useContext(FileDisplayRootsContext)
  const element = useRef<HTMLSpanElement>(null)
  const open = useRef(onOpenLink)
  open.current = onOpenLink
  useEffect(() => {
    if (!element.current || !wiki || !scope) return
    return mountBaseEmbed(element.current, { path, view, wiki, scope, displayRoots, onOpenLink: next => open.current?.(next) })
  }, [path, view, wiki, scope, displayRoots])
  return <span ref={element} className="base-embed-slot">{!wiki || !scope ? <small>{baseName(path)}（这里暂不支持嵌入数据库）</small> : null}</span>
}

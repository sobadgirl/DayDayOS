/*
 * 笔记里的 `![[x.base]]` / `![[x.base#视图名]]`：只读嵌入。
 * 嵌入点在 Markdown 段落或 CodeMirror 小部件里，用独立的 React 根渲染，上下文由调用方传入。
 */
import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { findWikiTarget, WikiScope, type WikiScopeValue } from '../wiki-links/wiki-links'
import { BaseScope, type BaseScopeValue } from './context'

const BaseView = lazy(() => import('./BaseView'))

type Props = { target: string; view?: string; wiki: WikiScopeValue; scope: BaseScopeValue; onOpenLink?: (path: string) => void }

function Embedded({ target, view, wiki, scope, onOpenLink }: Props) {
  const [state, setState] = useState<{ path?: string; text?: string; error?: string }>({})
  useEffect(() => {
    let canceled = false
    void (async () => {
      const path = await findWikiTarget(wiki, target)
      if (!path) throw new Error(`找不到 ${target}`)
      const response = await fetch(`/api/fs/read-text?${new URLSearchParams({ path, profile: wiki.profile })}`, { credentials: 'include' })
      if (!response.ok) throw new Error(`无法读取 ${target}`)
      const { text = '' } = await response.json() as { text?: string }
      if (!canceled) setState({ path, text })
    })().catch(cause => { if (!canceled) setState({ error: cause instanceof Error ? cause.message : '无法嵌入数据库。' }) })
    return () => { canceled = true }
  }, [target, wiki])
  if (state.error) return <small role="alert">{state.error}</small>
  if (state.text === undefined) return <small role="status">正在读取 {target}…</small>
  return <WikiScope.Provider value={wiki}><BaseScope.Provider value={scope}>
    <Suspense fallback={<small role="status">正在加载…</small>}><BaseView text={state.text} path={state.path!} initialView={view} onOpenLink={onOpenLink} /></Suspense>
  </BaseScope.Provider></WikiScope.Provider>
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

/** 阅读模式里的嵌入点。 */
export function BaseEmbed({ target, view, onOpenLink }: { target: string; view?: string; onOpenLink?: (path: string) => void }) {
  const wiki = useContext(WikiScope)
  const scope = useContext(BaseScope)
  const element = useRef<HTMLSpanElement>(null)
  const open = useRef(onOpenLink)
  open.current = onOpenLink
  useEffect(() => {
    if (!element.current || !wiki || !scope) return
    return mountBaseEmbed(element.current, { target, view, wiki, scope, onOpenLink: path => open.current?.(path) })
  }, [target, view, wiki, scope])
  return <span ref={element} className="base-embed-slot">{!wiki || !scope ? <small>{target}（这里暂不支持嵌入数据库）</small> : null}</span>
}

import { useContext, useEffect, useRef, useState } from 'react'
import { WikiScope } from '../wiki-links/wiki-links'
import { baseName, fileMissing, findMoved, relativePath } from './file-links'

type Broken = { missing: string; matches: string[] }
export type Relink = (missing: string, next: string) => boolean

/**
 * 打开文件链接前确认目标还在；不在就按文件名查找，让用户决定打开哪个、要不要改链接。
 */
export function useLinkRepair(document: string, onOpen: ((path: string) => void) | undefined, relink: { current: Relink | null }) {
  const scope = useContext(WikiScope)
  const [broken, setBroken] = useState<Broken>()
  const attempt = useRef(0)
  useEffect(() => () => { attempt.current = -1 }, [])
  useEffect(() => { setBroken(undefined) }, [document])

  const open = onOpen && (async (path: string) => {
    if (!scope) { onOpen(path); return }
    const current = ++attempt.current
    setBroken(undefined)
    const missing = await fileMissing(scope, path)
    if (attempt.current !== current) return
    if (!missing) { onOpen(path); return }
    const matches = await findMoved(scope, path).catch(() => [])
    if (attempt.current === current) setBroken({ missing: path, matches })
  })

  const choose = (next: string, update: boolean) => {
    if (!broken) return
    if (update && !relink.current?.(broken.missing, next)) return
    setBroken(undefined)
    onOpen?.(next)
  }

  const panel = broken && <div className="live-file-banner" role="alert">
    <p><strong>链接失效：找不到 {baseName(broken.missing)}。</strong>{broken.matches.length
      ? '工作目录里有同名文件，请确认是不是它。'
      : '工作目录里没有找到同名文件，可能改过名或已删除，请用 @ 重新引用。'}</p>
    {broken.matches.map(match => <div className="live-file-banner-actions" key={match}>
      <code title={match}>{relativePath(document, match)}</code>
      <button type="button" className="ghost-action" onClick={() => choose(match, true)}>打开并更新链接</button>
      <button type="button" className="ghost-action" onClick={() => choose(match, false)}>仅打开</button>
    </div>)}
    <div className="live-file-banner-actions"><button type="button" className="ghost-action" onClick={() => setBroken(undefined)}>关闭</button></div>
  </div>

  return { open, panel }
}

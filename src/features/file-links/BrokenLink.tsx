import { useContext, useEffect, useRef, useState } from 'react'
import { findDocs } from '../doc-store/service'
import { EditorAssetContext } from '../editor-assets/service'
import { WikiScope } from '../wiki-links/wiki-links'
import { baseName, fileMissing, findMoved, relativePath } from './file-links'

/** byId：按链接里的编号找到的（改名、移动都不影响）；否则是按文件名猜的。 */
type Broken = { missing: string; matches: string[]; byId: boolean }
export type Relink = (missing: string, next: string) => boolean

/**
 * 打开文件链接前确认目标还在；不在就按文件名查找，让用户决定打开哪个、要不要改链接。
 */
export function useLinkRepair(document: string, onOpen: ((path: string, options?: { newTab?: boolean }) => void) | undefined, relink: { current: Relink | null }) {
  const scope = useContext(WikiScope)
  const docs = useContext(EditorAssetContext)
  const [broken, setBroken] = useState<Broken>()
  const attempt = useRef(0)
  useEffect(() => () => { attempt.current = -1 }, [])
  useEffect(() => { setBroken(undefined) }, [document])

  const open = onOpen && (async (path: string, id?: string, options?: { newTab?: boolean }) => {
    const forward = (target: string) => options?.newTab ? onOpen(target, options) : onOpen(target)
    if (!scope) { forward(path); return }
    const current = ++attempt.current
    setBroken(undefined)
    const missing = await fileMissing(scope, path)
    if (attempt.current !== current) return
    if (!missing) { forward(path); return }
    // 链接带编号时先按编号找（文档改名、移动后仍然是它）；找不到再按文件名猜。
    const byId = id && docs?.projectId
      ? await findDocs({ projectId: docs.projectId, owner: docs.owner }, { id }).then(found => found.map(item => item.path).filter(item => item !== path), () => [])
      : []
    const matches = byId.length ? byId : await findMoved(scope, path).catch(() => [])
    if (attempt.current === current) setBroken({ missing: path, matches, byId: byId.length > 0 })
  })

  const choose = (next: string, update: boolean) => {
    if (!broken) return
    if (update && !relink.current?.(broken.missing, next)) return
    setBroken(undefined)
    onOpen?.(next)
  }

  const panel = broken && <div className="live-file-banner" role="alert">
    <p><strong>链接失效：找不到 {baseName(broken.missing)}。</strong>{broken.matches.length
      ? broken.byId ? '按链接里的编号找到了这篇文档（它被改名或移动过）。' : '工作目录里有同名文件，请确认是不是它。'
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

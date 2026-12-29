/* 引用文件的弹窗：就地查看和编辑；左上角回到原来的整页打开。 */
import { ArrowLeft, Maximize2, X } from 'lucide-react'
import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { FileEditor, type FileRoot } from '../../components/FileEditor'
import { ProjectFileEditorState } from '../../components/file-editor-state'
import type { FileContent } from '../../domain/types'
import { readTextContent, writeTextContent } from '../../services/file-text'
import { FileMoveContext } from '../file-move/context'
import { httpStatusOf } from '../live-file/sync-engine'
import { binaryVisualKind } from '../viewers/kinds'
import { PeekContext } from './context'
import { PeekModal } from './PeekModal'
import { PeekPathLabel } from './PeekPathLabel'
import { modifiedClick, PopupLayer } from './popup-layer'

type Props = { path: string; profile: string; displayRoots?: readonly FileRoot[]; onExpand: (path: string, options?: { newTab?: boolean }) => void; onClose: () => void }

export default function FilePeek({ path, profile, displayRoots, onExpand, onClose }: Props) {
  // 弹窗里点过的链接，可以退回上一篇。
  const [trail, setTrail] = useState([path])
  const current = trail[trail.length - 1]
  const name = current.split(/[\\/]/).filter(Boolean).at(-1) ?? current
  const push = useCallback((next: string) => setTrail(items => items[items.length - 1] === next ? items : [...items, next]), [])

  const closeOuter = useContext(PopupLayer)
  const closeAll = useCallback(() => { onClose(); closeOuter?.() }, [onClose, closeOuter])
  // 二级弹窗（叠在别的弹窗上，或已经在弹窗里点进了下一篇）放大时开新标签，不顶掉下面那一层。
  const secondary = closeOuter !== null || trail.length > 1
  const expand = (next: string, newTab: boolean) => {
    if (newTab) { closeAll(); onExpand(next, { newTab: true }) }
    else { onClose(); onExpand(next) }
  }
  const follow = (next: string, options?: { newTab?: boolean }) => { if (options?.newTab) expand(next, true); else push(next) }

  const key = JSON.stringify([profile, current])
  const [loaded, setLoaded] = useState<{ key: string; file?: FileContent; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let canceled = false
    // 图片、PDF 等不按文本读，由查看器自己取内容。
    const read = binaryVisualKind(current)
      ? Promise.resolve<FileContent>({ path: current, text: '', binary: true, truncated: false })
      : readTextContent(current, profile)
    void read.then(
      file => { if (!canceled) setLoaded({ key, file }) },
      cause => { if (!canceled) setLoaded({ key, error: cause instanceof Error ? cause.message : '无法打开这个文件。' }) })
    return () => { canceled = true }
  }, [current, profile, key, attempt])
  const ready = loaded?.key === key ? loaded : undefined

  const live = useMemo(() => ({ io: {
    read: async () => {
      try { return await readTextContent(current, profile) } catch (cause) {
        if (httpStatusOf(cause) === 404) return null
        throw cause
      }
    },
    write: async (text: string) => {
      await writeTextContent(current, text, profile)
    },
  } }), [current, profile])

  return <PeekModal label={`文件 ${name}`} onClose={onClose}>
    <div className="peek-bar">
      <button type="button" className="peek-button" aria-label="打开完整页面" title={secondary ? '在新标签打开完整页面' : '打开完整页面（按住 Shift、⌘ 或 Alt 在新标签打开）'} onClick={event => expand(current, secondary || modifiedClick(event))}><Maximize2 size={16} /></button>
      {trail.length > 1 && <button type="button" className="peek-button" aria-label="返回上一篇" title="返回上一篇" onClick={() => setTrail(items => items.slice(0, -1))}><ArrowLeft size={16} /></button>}
      <PeekPathLabel fullPath={current} displayRoots={displayRoots} />
      <button type="button" className="peek-button" aria-label="关闭" onClick={onClose}><X size={16} /></button>
    </div>
    <div className="peek-file">
      <PopupLayer.Provider value={closeAll}>
      <PeekContext.Provider value={follow}>
        <ProjectFileEditorState.Provider value={null}>
          <FileMoveContext.Provider value={null}>
            <FileEditor key={key} file={ready?.file ?? null} live={live} loading={!ready} error={ready?.error} onRetry={() => { setLoaded(undefined); setAttempt(value => value + 1) }}
              previewProfile={profile} displayRoots={displayRoots} onOpenLink={follow} defaultView="live" />
          </FileMoveContext.Provider>
        </ProjectFileEditorState.Provider>
      </PeekContext.Provider>
      </PopupLayer.Provider>
    </div>
  </PeekModal>
}

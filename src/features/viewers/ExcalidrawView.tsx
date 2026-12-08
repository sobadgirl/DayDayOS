import { Excalidraw, getSceneVersion, serializeAsJSON } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { VisualProps } from './kinds'
import './viewers.css'

// 字体从应用自己的目录读取，不向外部站点请求（构建时复制，见 vite.config.ts）。
;(window as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = new URL('excalidraw-assets/', document.baseURI).href

type Scene = { elements?: never[]; appState?: Record<string, unknown>; files?: never }

function Board({ initial, readOnly, onChange }: { initial: Scene; readOnly: boolean; onChange: (text: string) => void }) {
  const signature = useRef<string>(undefined)
  return <Excalidraw
    langCode="zh-CN"
    viewModeEnabled={readOnly}
    initialData={{ elements: initial.elements ?? [], appState: { ...initial.appState, collaborators: new Map() }, files: initial.files, scrollToContent: true }}
    onChange={(elements, appState, files) => {
      // 选择、滚动也会触发；只在内容变化时写盘。
      const next = JSON.stringify([getSceneVersion(elements), Object.keys(files).length, appState.viewBackgroundColor])
      const previous = signature.current
      signature.current = next
      if (previous !== undefined && previous !== next && !readOnly) onChange(serializeAsJSON(elements, appState, files, 'local'))
    }} />
}

export default function ExcalidrawView({ text, readOnly, onChange }: VisualProps) {
  // 自己写出的内容回到 props 时不重建画板；外部改动才重新载入。
  const written = useRef(text)
  const [revision, setRevision] = useState(0)
  const loaded = useRef(text)
  useEffect(() => {
    if (text === written.current) return
    written.current = text
    loaded.current = text
    setRevision(value => value + 1)
  }, [text])
  const scene = useMemo(() => { try { return (loaded.current.trim() ? JSON.parse(loaded.current) : {}) as Scene } catch { return null } }, [revision])
  return <div className="viewer-surface excalidraw-viewer">
    {scene
      ? <div className="viewer-fill"><Board key={revision} initial={scene} readOnly={readOnly || !onChange}
          onChange={next => { written.current = next; onChange?.(next) }} /></div>
      : <p className="file-editor-empty" role="alert">画板内容无法解析，请切到“源码”查看。</p>}
  </div>
}

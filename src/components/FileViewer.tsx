import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { detectTextFormat } from '../features/live-file/text-format'
import { useLiveFile, type LiveFileSource } from '../features/live-file/useLiveFile'

const LiveCodeEditor = lazy(() => import('./LiveCodeEditor'))

/** 只读时的通道：内容跟随调用方给的文本，永远不写盘。 */
export function useReadOnlySource(text: string): LiveFileSource {
  const latest = useRef(text)
  latest.current = text
  const [io] = useState(() => ({
    read: async () => ({ text: latest.current }),
    write: async () => { throw Object.assign(new Error('这个文件只读。'), { status: 403 }) },
  }))
  return useMemo(() => ({ io, signal: text }), [io, text])
}

type Props = { text: string; path?: string; onOpenLink?: (path: string) => void }

function Viewer({ text, path = 'preview.md', onOpenLink }: Props) {
  const source = useReadOnlySource(text)
  const { engine } = useLiveFile(path, text, source)
  const format = useMemo(() => detectTextFormat(text), [path])
  useEffect(() => { void engine?.check() }, [engine, text])
  const markdown = /\.(md|markdown)$/i.test(path)
  return <div className="embedded-viewer">
    {engine && <Suspense fallback={null}>
      <LiveCodeEditor engine={engine} path={path} format={format} readOnly preview={markdown} label={`查看文件 ${path}`} onOpenLink={onOpenLink} commentCards={false} />
    </Suspense>}
  </div>
}

/** 嵌在别处的只读查看（悬停预览、记录正文、运行输出）：与编辑器同一套 CodeMirror 渲染，高度随内容。 */
export function FileViewer(props: Props) {
  return <Viewer key={props.path} {...props} />
}

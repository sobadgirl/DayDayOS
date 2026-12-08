import { useEffect, useRef } from 'react'
import { createJSONEditor, type Content, type JsonEditor, type MenuItem } from 'vanilla-jsoneditor'
import type { VisualProps } from './kinds'
import './viewers.css'

const indentOf = (text: string) => /^[ \t]+/m.exec(text)?.[0] ?? '  '
const toText = (content: Content, previous: string) => 'text' in content && content.text !== undefined
  ? content.text
  : JSON.stringify((content as { json: unknown }).json, null, indentOf(previous)) + (previous.endsWith('\n') ? '\n' : '')

/** 树形查看与编辑。改动后按原缩进写回。 */
export default function JsonTree({ text, readOnly, onChange }: VisualProps) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<JsonEditor | null>(null)
  const current = useRef(text)
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    editor.current = createJSONEditor({
      target: host.current!,
      props: {
        content: { text: current.current },
        mode: 'tree' as never,
        readOnly,
        // 不提供切到文本模式的按钮：改源码走上面的“源码”。
        onRenderMenu: (items: MenuItem[]) => items.filter(item => !('text' in item && ['text', 'tree', 'table'].includes(String(item.text)))),
        onChange: (content: Content) => {
          const next = toText(content, current.current)
          if (next === current.current) return
          current.current = next
          change.current?.(next)
        },
      },
    })
    return () => { void editor.current?.destroy(); editor.current = null }
  }, [])
  useEffect(() => { void editor.current?.updateProps({ readOnly }) }, [readOnly])
  useEffect(() => {
    if (text === current.current) return
    current.current = text
    void editor.current?.set({ text })
  }, [text])

  return <div ref={host} className="viewer-surface json-viewer" />
}

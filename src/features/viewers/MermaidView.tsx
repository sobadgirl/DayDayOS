import { useEffect, useState } from 'react'
import type { VisualProps } from './kinds'
import './viewers.css'

let sequence = 0

/** 按源码画图；输入停顿后重画。mermaid 只在打开时下载。 */
export default function MermaidView({ text }: VisualProps) {
  const [result, setResult] = useState<{ svg?: string; error?: string }>({})
  useEffect(() => {
    let canceled = false
    const timer = setTimeout(() => {
      void (async () => {
        const mermaid = (await import('mermaid')).default
        // strict：文本按纯文字处理，不执行图里带的脚本和点击事件。
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', suppressErrorRendering: true })
        const { svg } = await mermaid.render(`hermes-mermaid-${++sequence}`, text)
        if (!canceled) setResult({ svg })
      })().catch(cause => { if (!canceled) setResult({ error: cause instanceof Error ? cause.message : '无法画出这张图。' }) })
    }, 300)
    return () => { canceled = true; clearTimeout(timer) }
  }, [text])
  return <div className="viewer-surface mermaid-viewer">
    {result.error ? <p className="file-editor-empty" role="alert">{result.error}</p>
      : result.svg ? <div dangerouslySetInnerHTML={{ __html: result.svg }} />
        : <p className="file-editor-empty" role="status">正在画图…</p>}
  </div>
}

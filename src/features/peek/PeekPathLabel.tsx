import { Check, Copy } from 'lucide-react'
import { HoverCard } from 'radix-ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FileRoot } from '../../components/FileEditor'
import './peek.css'

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '')
}

function resolveRelativePath(fullPath: string, relativePath?: string, displayRoots?: readonly FileRoot[]): string {
  if (relativePath && relativePath.trim()) return relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
  const normFull = normalizePath(fullPath)
  if (displayRoots?.length) {
    const matched = [...displayRoots]
      .sort((a, b) => normalizePath(b.path).length - normalizePath(a.path).length)
      .find(root => {
        const base = normalizePath(root.path)
        return normFull === base || normFull.startsWith(`${base}/`)
      })
    if (matched) {
      const base = normalizePath(matched.path)
      return normFull.slice(base.length).replace(/^\/+/, '') || matched.label || normFull
    }
  }
  return fullPath
}

export function PeekPathLabel({
  fullPath,
  relativePath,
  displayRoots,
}: {
  fullPath: string
  relativePath?: string
  displayRoots?: readonly FileRoot[]
}) {
  const rel = useMemo(() => resolveRelativePath(fullPath, relativePath, displayRoots), [fullPath, relativePath, displayRoots])
  const [copied, setCopied] = useState<'relative' | 'full' | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  const copy = (kind: 'relative' | 'full') => {
    const text = kind === 'full' ? fullPath : rel
    if (!text) return
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => {
        setCopied(kind)
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(null), 1500)
      })
      .catch(() => undefined)
  }

  return (
    <HoverCard.Root openDelay={350} closeDelay={140}>
      <HoverCard.Trigger asChild>
        <div className="peek-path-wrap">
          <button
            type="button"
            className="peek-path-btn"
            title={copied ? (copied === 'relative' ? '已复制相对路径' : '已复制完整路径') : `点击复制相对路径：${rel}`}
            onClick={() => copy('relative')}
          >
            <span className="peek-path-text">{rel}</span>
          </button>
          <button
            type="button"
            className={'peek-path-copy' + (copied ? ' is-copied' : '')}
            aria-label={copied === 'relative' ? '已复制相对路径' : copied === 'full' ? '已复制完整路径' : '复制路径'}
            title={copied === 'relative' ? '已复制相对路径' : copied === 'full' ? '已复制完整路径' : '点击复制相对路径'}
            onClick={() => copy('relative')}
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          </button>
        </div>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content className="peek-path-popover" side="bottom" align="start" sideOffset={4} collisionPadding={10}>
          <button type="button" className="peek-path-option" onClick={() => copy('relative')}>
            <Copy size={13} aria-hidden="true" />
            <span>复制相对路径</span>
            {copied === 'relative' && <Check size={13} className="peek-path-check" aria-hidden="true" />}
          </button>
          <button type="button" className="peek-path-option" onClick={() => copy('full')}>
            <Copy size={13} aria-hidden="true" />
            <span>复制完整路径</span>
            {copied === 'full' && <Check size={13} className="peek-path-check" aria-hidden="true" />}
          </button>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  )
}

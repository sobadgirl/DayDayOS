import { useEffect, useState, type ReactNode } from 'react'
import type { ThemedToken } from 'shiki'

/** Larger blocks stay plain so a huge paste cannot stall the page. */
const MAX_CHARS = 60_000

/** Shiki tokens rendered as React spans (no injected HTML). Grammars load on first use. */
export function HighlightedCode({ code, language, className }: { code: string; language: string; className?: string }) {
  const [result, setResult] = useState<{ code: string; language: string; lines: ThemedToken[][] }>()
  useEffect(() => {
    if (code.length > MAX_CHARS) return
    let current = true
    void import('shiki')
      .then(({ codeToTokens, bundledLanguages }) => language in bundledLanguages
        // The app only ships a light theme.
        ? codeToTokens(code, { lang: language as keyof typeof bundledLanguages, theme: 'github-light' })
        : undefined)
      .then(value => { if (current && value) setResult({ code, language, lines: value.tokens }) })
      .catch(() => { /* an unavailable grammar leaves the plain code readable */ })
    return () => { current = false }
  }, [code, language])
  // While a reply streams, keep the highlighted prefix and show the new tail plain instead of flickering.
  const ready = result && result.language === language && code.startsWith(result.code) ? result : undefined
  return <code className={className}>{ready
    ? <>{ready.lines.map((line, index) => <span key={index}>{index > 0 && '\n'}{line.map((token, at) => <span key={at} style={{ color: token.color }}>{token.content}</span>)}</span>)}{code.slice(ready.code.length)}</>
    : code}</code>
}

/** `code` override for the Markdown renderer: only fenced blocks that name a language are highlighted. */
export function MarkdownCode({ className, children }: { className?: string; children?: ReactNode }) {
  const language = /language-([\w+#-]+)/.exec(className ?? '')?.[1]?.toLowerCase()
  return language
    ? <HighlightedCode code={String(children).replace(/\n$/, '')} language={language} className={className} />
    : <code className={className}>{children}</code>
}

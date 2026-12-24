/* 记录正文的纯文字摘要（卡片预览和动态视图用）。按路径和修改时间缓存，只读。 */
import { useEffect, useState } from 'react'
import { readBody } from '../data/notes'
import { useBase } from '../session'

const cache = new Map<string, string>()

export const plainText = (markdown: string) => markdown
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
  .replace(/[*_~`]{1,3}/g, '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\n{2,}/g, '\n')
  .trim()

export function BodyExcerpt({ path, limit, className = 'base-excerpt' }: { path: string; limit: number; className?: string }) {
  const { vault, owner } = useBase()
  const key = `${owner}\n${vault.root}/${path}\n${vault.file(path)?.mtime}`
  const [text, setText] = useState(() => cache.get(key) ?? '')
  useEffect(() => {
    const known = cache.get(key)
    if (known !== undefined) { setText(known); return }
    if (!path.toLowerCase().endsWith('.md')) return
    let canceled = false
    void readBody(owner, `${vault.root}/${path}`).then(body => {
      const plain = plainText(body).slice(0, 2000)
      if (cache.size > 500) cache.clear()
      cache.set(key, plain)
      if (!canceled) setText(plain)
    }, () => undefined)
    return () => { canceled = true }
  }, [key, owner, path, vault.root])
  if (!text) return null
  return <p className={className}>{text.length > limit ? `${text.slice(0, limit)}…` : text}</p>
}

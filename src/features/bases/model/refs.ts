/*
 * 关联值的读写。`.dbase` 写 `[显示内容](相对路径 "id:编号")`：路径给别的工具用，编号在改名、移动后仍能找到目标。
 * `[[笔记名]]`（`.base` 和旧数据）照常能读。
 */

export type Ref = { kind: 'wiki' | 'markdown'; path: string; label?: string; id?: string }

const WIKI = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$/
const MARKDOWN = /^\[((?:\\[\s\S]|[^\\\]])*)\]\(\s*(?:<([^<>\n]*)>|((?:[^\s()]|\([^\s()]*\))+))(?:\s+(?:"id:([^"\s]+)"|'id:([^'\s]+)'|\(id:([^)\s]+)\)))?\s*\)$/

export function parseRef(value: unknown): Ref | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const wiki = WIKI.exec(text)
  if (wiki) return { kind: 'wiki', path: wiki[1], label: wiki[2] }
  const link = MARKDOWN.exec(text)
  if (!link) return null
  const written = (link[2] ?? link[3]).split('#')[0]
  if (!written || written.startsWith('//') || /^[a-z][a-z0-9+.-]+:/i.test(written)) return null
  let path = written
  try { path = decodeURIComponent(written) } catch { /* 不是合法的百分号编码就按原样 */ }
  return { kind: 'markdown', path, label: link[1].replace(/\\([[\]\\])/g, '$1'), id: link[4] ?? link[5] ?? link[6] }
}

/** 给 `from` 这篇笔记写的、指向 `target` 的链接；两者都是库内路径。 */
export function formatRef(target: string, from: string, id: string | undefined, label: string) {
  const here = from.split('/').slice(0, -1)
  const there = target.split('/')
  let shared = 0
  while (shared < here.length && shared < there.length - 1 && here[shared] === there[shared]) shared++
  // 除了链接语法里的特殊字符，引号和反斜杠也编码：属性区是 YAML，它们会打乱引号。
  const path = [...Array<string>(here.length - shared).fill('..'), ...there.slice(shared)].join('/')
    .replace(/[%#<>'"\\]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
  return `[${label.replace(/[[\]\\]/g, '\\$&')}](${/[\s()]/.test(path) ? `<${path}>` : path}${id ? ` "id:${id}"` : ''})`
}

const stem = (path: string) => path.split('/').at(-1)!.replace(/\.md$/i, '')
const parent = (path: string) => path.split('/').at(-2) ?? ''

/** 链接显示什么：显示内容本来就是文件名（或记录文件夹名）时跟着现在的名字走，自己写的显示内容照用。 */
export function refName(ref: Ref, target: string | null) {
  if (!target) return ref.label || stem(ref.path)
  if (!ref.label || ref.label === stem(ref.path)) return stem(target)
  return ref.label === parent(ref.path) ? parent(target) || ref.label : ref.label
}

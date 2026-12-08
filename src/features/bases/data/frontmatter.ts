/*
 * 只改笔记 frontmatter 里的一个顶层键，其余字节原样保留（换行符、BOM、注释、顺序、正文）。
 * 改完会重新解析核对：其他键有任何变化就放弃写入。
 */
import { readYaml, writeYaml } from '@type32/obsidian-bases-parser'

const BLOCK = /^(﻿?---[ \t]*\r?\n)([\s\S]*?)(\r?\n?)((?:---|\.\.\.)[ \t]*(?=\r?\n|$))/

type Mapping = Record<string, unknown>

function parse(front: string): Mapping {
  if (!front.trim()) return {}
  let value: unknown
  try { value = readYaml(front) } catch { throw new Error('这篇笔记的属性格式有误，请先在源码里修正。') }
  if (value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('这篇笔记的属性格式有误，请先在源码里修正。')
  return value as Mapping
}

/** 顶层键各占的行区间 [start, end)。缩进行、`- ` 项属于上一个键；尾部空行和注释不算在内。 */
function segments(lines: string[]) {
  const starts = lines.flatMap((line, index) => /^[^\s#-]/.test(line) ? [index] : [])
  return starts.map((start, at) => {
    let end = starts[at + 1] ?? lines.length
    while (end > start + 1 && /^\s*(#.*)?$/.test(lines[end - 1])) end--
    let key: string | undefined
    try { key = Object.keys(readYaml(lines.slice(start, end).join('\n')) as Mapping)[0] } catch { key = undefined }
    return { start, end, key }
  })
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** `value` 为 undefined 时删除这个属性。 */
export function setFrontmatter(text: string, key: string, value: unknown): string {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const block = BLOCK.exec(text)
  const written = value === undefined ? [] : writeYaml({ [key]: value }).replace(/\n+$/, '').split('\n')
  if (!block) {
    if (!written.length) return text
    const bom = text.startsWith('﻿') ? '﻿' : ''
    return `${bom}${['---', ...written, '---', ''].join(newline)}${text.slice(bom.length)}`
  }
  const [whole, open, front, , close] = block
  const before = parse(front)
  const lines = front ? front.split(/\r?\n/) : []
  const segment = segments(lines).find(item => item.key === key)
  if (segment) lines.splice(segment.start, segment.end - segment.start, ...written)
  else if (Object.hasOwn(before, key)) throw new Error(`无法安全地修改“${key}”，请在源码里编辑。`)
  else lines.push(...written)
  const next = lines.join(newline)
  const after = parse(next)
  const expected: Mapping = { ...before }
  if (value === undefined) delete expected[key]
  else expected[key] = value
  const keys = new Set([...Object.keys(after), ...Object.keys(expected)])
  if ([...keys].some(name => !same(after[name], expected[name]))) throw new Error(`无法安全地修改“${key}”，请在源码里编辑。`)
  return `${open}${next}${next ? newline : ''}${close}${text.slice(whole.length)}`
}

/** 拆成 frontmatter 段（含结束行的换行）和正文，两段拼回去与原文一致。 */
export function splitNote(text: string) {
  let end = BLOCK.exec(text)?.[0].length ?? 0
  if (end) end += /^\r?\n/.exec(text.slice(end))?.[0].length ?? 0
  const head = text.slice(0, end)
  return { head: head && !head.endsWith('\n') ? `${head}\n` : head, body: text.slice(end) }
}

export const bodyOf = (text: string) => text.slice(BLOCK.exec(text)?.[0].length ?? 0).replace(/^\s*\n/, '')

/** 扫描结果里的 frontmatter 原文。 */
export const frontmatterOf = (text: string) => BLOCK.exec(text)?.[2] ?? null

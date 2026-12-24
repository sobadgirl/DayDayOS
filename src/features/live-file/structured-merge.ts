import { mergeThreeWay, splitLines, type MergeOutcome } from './merge'

const FRONT_MATTER_RE = /^(\uFEFF?)---[ \t]*(\r?\n)([\s\S]*?\r?\n)?(---|\.\.\.)[ \t]*(\r?\n|$)/
const TOP_KEY_RE = /^([^#\s:][^:]*):(?:[ \t]|$)/

export type ParsedFrontMatter = {
  bom: string
  newline: string
  closing: string
  trailing: string
  /** 顶层键与对应原始行块（含紧随的缩进行或注释），保留原文格式与顺序。 */
  entries: Array<{ key: string; raw: string }>
  leadingComments: string
  rawBody: string
  body: string
}

export type StructuredMergeOutcome = MergeOutcome & {
  frontmatterConflicts?: string[]
  bodyConflicts?: number
}

function parseTopLevelEntries(block: string): { leadingComments: string; entries: Array<{ key: string; raw: string }> } | null {
  if (!block) return { leadingComments: '', entries: [] }
  const lines = splitLines(block)
  let leadingComments = ''
  const entries: Array<{ key: string; raw: string }> = []
  const seen = new Set<string>()
  let current: { key: string; raw: string } | null = null

  for (const line of lines) {
    const trimmed = line.trim()
    if (!current) {
      if (!trimmed || trimmed.startsWith('#')) {
        leadingComments += line
        continue
      }
      const match = TOP_KEY_RE.exec(line)
      if (!match) return null
      const key = match[1].trim()
      if (!key || seen.has(key)) return null
      seen.add(key)
      current = { key, raw: line }
      continue
    }
    const isTopLevel = !line.startsWith(' ') && !line.startsWith('\t') && trimmed.length > 0 && !trimmed.startsWith('#')
    if (isTopLevel) {
      const match = TOP_KEY_RE.exec(line)
      if (!match) return null
      const key = match[1].trim()
      if (!key || seen.has(key)) return null
      seen.add(key)
      entries.push(current)
      current = { key, raw: line }
    } else {
      current.raw += line
    }
  }
  if (current) entries.push(current)
  return { leadingComments, entries }
}

export function splitLosslessFrontMatter(text: string): ParsedFrontMatter | null {
  const match = FRONT_MATTER_RE.exec(text)
  if (!match) return null
  const [full, bom, newline, rawBlock = '', closing, trailing] = match
  const parsed = parseTopLevelEntries(rawBlock)
  if (!parsed) return null
  return {
    bom,
    newline,
    closing,
    trailing,
    leadingComments: parsed.leadingComments,
    entries: parsed.entries,
    rawBody: rawBlock,
    body: text.slice(full.length),
  }
}

function renderFrontMatter(meta: { bom: string; newline: string; closing: string; trailing: string; leadingComments: string }, entries: Array<{ key: string; raw: string }>): string {
  if (!entries.length && !meta.leadingComments) return meta.bom
  const content = meta.leadingComments + entries.map(entry => {
    return entry.raw.endsWith('\n') ? entry.raw : `${entry.raw}${meta.newline}`
  }).join('')
  return `${meta.bom}---${meta.newline}${content}${meta.closing}${meta.trailing || meta.newline}`
}

/**
 * 针对 Markdown 的结构化三方合并：
 * - YAML front matter 按顶层字段做三方合并（不同字段并发修改不会撞车，也不会拼出非法 YAML）；
 * - 保护 `_id` 不被意外删除；
 * - 正文沿用行级 diff3（`mergeThreeWay`）。
 * 任一版本不含合法可拆分 front matter 时，自动回退为整篇 `mergeThreeWay`。
 */
export function mergeStructuredMarkdown(base: string, local: string, disk: string): StructuredMergeOutcome {
  if (local === disk) return { clean: true, text: local }
  if (local === base) return { clean: true, text: disk }
  if (disk === base) return { clean: true, text: local }

  const pBase = splitLosslessFrontMatter(base)
  const pLocal = splitLosslessFrontMatter(local)
  const pDisk = splitLosslessFrontMatter(disk)

  // 三方只要有结构不一致（如某一方新增/删掉了整块 front matter 或格式损坏），安全退回全文 diff3。
  if (!pBase || !pLocal || !pDisk) {
    const plain = mergeThreeWay(base, local, disk)
    return plain.clean ? plain : { ...plain, bodyConflicts: plain.conflicts }
  }

  const baseMap = new Map(pBase.entries.map(e => [e.key, e.raw]))
  const localMap = new Map(pLocal.entries.map(e => [e.key, e.raw]))
  const diskMap = new Map(pDisk.entries.map(e => [e.key, e.raw]))

  const order: string[] = []
  const pushKey = (key: string) => { if (!order.includes(key)) order.push(key) }
  for (const e of pBase.entries) pushKey(e.key)
  for (const e of pLocal.entries) pushKey(e.key)
  for (const e of pDisk.entries) pushKey(e.key)

  const mineEntries: Array<{ key: string; raw: string }> = []
  const theirsEntries: Array<{ key: string; raw: string }> = []
  const frontmatterConflicts: string[] = []

  for (const key of order) {
    const b = baseMap.get(key)
    const l = localMap.get(key)
    const d = diskMap.get(key)

    // 保护系统文档编号 _id 不被单侧意外抹除。
    if (key === '_id' && b !== undefined) {
      const kept = l ?? d ?? b
      mineEntries.push({ key, raw: kept })
      theirsEntries.push({ key, raw: kept })
      continue
    }

    if (l === d) {
      if (l !== undefined) {
        mineEntries.push({ key, raw: l })
        theirsEntries.push({ key, raw: l })
      }
      continue
    }
    if (l === b) {
      if (d !== undefined) {
        mineEntries.push({ key, raw: d })
        theirsEntries.push({ key, raw: d })
      }
      continue
    }
    if (d === b) {
      if (l !== undefined) {
        mineEntries.push({ key, raw: l })
        theirsEntries.push({ key, raw: l })
      }
      continue
    }

    frontmatterConflicts.push(key)
    if (l !== undefined) mineEntries.push({ key, raw: l })
    if (d !== undefined) theirsEntries.push({ key, raw: d })
  }

  const bodyResult = mergeThreeWay(pBase.body, pLocal.body, pDisk.body)
  const meta = {
    bom: pLocal.bom || pDisk.bom || pBase.bom,
    newline: pLocal.newline || pDisk.newline || pBase.newline,
    closing: pLocal.closing || pDisk.closing || pBase.closing,
    trailing: pLocal.trailing || pDisk.trailing || pBase.trailing,
    leadingComments: pLocal.leadingComments || pDisk.leadingComments || pBase.leadingComments,
  }

  const bodyConflicts = bodyResult.clean ? 0 : bodyResult.conflicts
  const totalConflicts = frontmatterConflicts.length + bodyConflicts

  if (totalConflicts === 0 && bodyResult.clean) {
    return {
      clean: true,
      text: renderFrontMatter(meta, mineEntries) + bodyResult.text,
    }
  }

  const mineBody = bodyResult.clean ? bodyResult.text : bodyResult.mine
  const theirsBody = bodyResult.clean ? bodyResult.text : bodyResult.theirs
  return {
    clean: false,
    mine: renderFrontMatter(meta, mineEntries) + mineBody,
    theirs: renderFrontMatter(meta, theirsEntries) + theirsBody,
    conflicts: totalConflicts,
    frontmatterConflicts,
    bodyConflicts,
  }
}

/*
 * Markdown 正文与属性（YAML frontmatter）统一分离层：
 * - splitMarkdownFrontmatter 只把真正合法的 YAML 键值块从正文里拆开（假分隔线 `---\n\n---` 和损坏的 YAML 留在正文里）。
 * - createSplitBodyEngine 在完整文件同步引擎之上投影出“仅正文”视图，改属性和改正文走同一个保存/冲突队列，互不覆盖。
 */
import { readYaml } from '@type32/obsidian-bases-parser'
import type { LiveFileSync } from '../live-file/sync-engine'

const FRONTMATTER_BLOCK = /^(﻿?---[ \t]*\r?\n)([\s\S]*?)(\r?\n?)((?:---|\.\.\.)[ \t]*(?=\r?\n|$))/
const HAS_YAML_KEY = /^[ \t]*[^\s#][^:\n]*:/m

export type FrontmatterProperty = [string, unknown]

export type SplitMarkdown = {
  /** 包含闭合分隔符与后续换行的原始头部字节（无合法 frontmatter 时为空串）。 */
  rawHead: string
  /** 正文部分；恒满足 rawHead + body === 原文。 */
  body: string
  /** 全部顶层键值对（含 `_id` 等内部字段；面板展示时再过滤 `_` 前缀）。 */
  entries: FrontmatterProperty[]
  /** 是否存在可安全拆分编辑的 YAML frontmatter。 */
  hasFrontmatter: boolean
}

export function isInternalFrontmatterKey(key: string): boolean {
  return key.startsWith('_')
}

const READONLY_KEYS = new Set([
  '_id',
  '创建时间',
  '修改时间',
  '更新时间',
  '上次编辑时间',
  'created',
  'createdat',
  'created_at',
  'updated',
  'updatedat',
  'updated_at',
  'modified',
  'modifiedat',
  'modified_at',
  'lastedited',
  'last_edited',
  'lasteditedat',
  'last_edited_at',
])

/** 面板中需要展示但禁止用户编辑/改名/删除的属性（文档 ID、创建/更新时间等）。 */
export function isReadOnlyFrontmatterKey(key: string): boolean {
  return READONLY_KEYS.has(key.trim().toLowerCase())
}

/** 面板里显示的属性名（`_id` 显示为“文档 ID”）。 */
export function frontmatterKeyLabel(key: string): string {
  return key === '_id' ? '文档 ID' : key
}

export function splitMarkdownFrontmatter(text: string): SplitMarkdown {
  const match = FRONTMATTER_BLOCK.exec(text)
  if (!match) return { rawHead: '', body: text, entries: [], hasFrontmatter: false }
  const front = match[2]
  if (!front.trim() || !HAS_YAML_KEY.test(front)) {
    return { rawHead: '', body: text, entries: [], hasFrontmatter: false }
  }
  let parsed: unknown
  try {
    parsed = readYaml(front)
  } catch {
    return { rawHead: '', body: text, entries: [], hasFrontmatter: false }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { rawHead: '', body: text, entries: [], hasFrontmatter: false }
  }
  const entries = Object.entries(parsed as Record<string, unknown>)
  if (!entries.length) {
    return { rawHead: '', body: text, entries: [], hasFrontmatter: false }
  }
  let end = match[0].length
  end += /^\r?\n/.exec(text.slice(end))?.[0].length ?? 0
  return {
    rawHead: text.slice(0, end),
    body: text.slice(end),
    entries,
    hasFrontmatter: true,
  }
}

export function joinHeadAndBody(rawHead: string, body: string): string {
  if (!rawHead) return body
  if (!body) return rawHead
  if (rawHead.endsWith('\n')) return `${rawHead}${body}`
  const newline = rawHead.includes('\r\n') ? '\r\n' : '\n'
  return `${rawHead}${newline}${body}`
}

export type BodyEditorEngine = Pick<
  LiveFileSync,
  'getState' | 'edit' | 'flush' | 'setComposing' | 'resolveConflict' | 'onRemote'
>

/** 基于完整文件引擎投影出“仅正文”的编辑引擎；属性改动不触发正文远程替换，避免光标闪烁。 */
export function createSplitBodyEngine(engine: LiveFileSync): BodyEditorEngine {
  let lastBody = splitMarkdownFrontmatter(engine.getState().text).body
  return {
    getState: () => {
      const state = engine.getState()
      const split = splitMarkdownFrontmatter(state.text)
      lastBody = split.body
      return { ...state, text: split.body }
    },
    edit: (nextBody: string) => {
      const current = engine.getState().text
      const { rawHead } = splitMarkdownFrontmatter(current)
      lastBody = nextBody
      engine.edit(joinHeadAndBody(rawHead, nextBody))
    },
    flush: () => engine.flush(),
    setComposing: value => engine.setComposing(value),
    resolveConflict: (nextBody: string) => {
      const { rawHead } = splitMarkdownFrontmatter(engine.getState().text)
      lastBody = nextBody
      engine.resolveConflict(joinHeadAndBody(rawHead, nextBody))
    },
    onRemote: listener => engine.onRemote(fullText => {
      const nextBody = splitMarkdownFrontmatter(fullText).body
      if (nextBody === lastBody) return
      lastBody = nextBody
      listener(nextBody)
    }),
  }
}

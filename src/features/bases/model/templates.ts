/* 记录模板：存放在 `.dbase` 伴生隐藏目录 `.<stem>_dbase_config/templates/<名称>.md`，重复计划存在 `templates.json`。 */
import { readYaml, type Base } from '@type32/obsidian-bases-parser'
import { splitNote, setFrontmatter } from '../data/frontmatter'
import type { Changes } from '../data/notes'
import type { DbTemplateRepeat, DbTemplateSummary } from '../../doc-store/service'

export const REPEATS = { daily: '每天', weekly: '每周', monthly: '每月' } as const
export type Repeat = DbTemplateRepeat
export type TemplateEntry = DbTemplateSummary
export type LegacyTemplate = { name: string; properties: Record<string, unknown>; body: string; repeat?: Repeat; last?: string }
export type Template = LegacyTemplate

/** 读取旧版 `.dbase` 顶层 `schema.templates`，用于一次性自动迁入 `.<stem>_dbase_config/templates/`。 */
export function readLegacyTemplates(base: Base): LegacyTemplate[] {
  const raw = (base.schema as { templates?: unknown } | undefined)?.templates
  return (Array.isArray(raw) ? raw : []).flatMap((item: Partial<LegacyTemplate> | null): LegacyTemplate[] => typeof item?.name === 'string' && item.name
    ? [{
      name: item.name,
      properties: item.properties && typeof item.properties === 'object' ? item.properties : {},
      body: typeof item.body === 'string' ? item.body : '',
      ...item.repeat && item.repeat in REPEATS ? { repeat: item.repeat, ...typeof item.last === 'string' ? { last: item.last } : {} } : {},
    }]
    : [])
}

export function stripLegacyTemplates(base: Base): Base {
  const schema = base.schema as Record<string, unknown> | undefined
  if (!schema || !('templates' in schema)) return base
  const next = { ...schema }
  delete next.templates
  return { ...base, schema: next }
}

export const todayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** 该生成下一条的重复模板（来自 `templates.json`）。错过多个周期只补一条。 */
export function dueTemplateEntries(templates: TemplateEntry[], now: Date) {
  return templates.filter(template => {
    if (!template.repeat) return false
    if (!template.last) return true
    const [year, month, date] = template.last.split('-').map(Number)
    const next = template.repeat === 'monthly' ? new Date(year, month, date) : new Date(year, month - 1, date + (template.repeat === 'weekly' ? 7 : 1))
    return todayKey(next) <= todayKey(now)
  })
}

/** 解析模板 `.md`：剥离 `_id`，返回 frontmatter 属性与正文。 */
export function parseTemplateMarkdown(text: string): { properties: Record<string, unknown>; body: string } {
  const { head, body } = splitNote(text)
  const frontMatch = /^(?:\ufeff?---[ \t]*\r?\n)([\s\S]*?)(?:\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(head)
  let properties: Record<string, unknown> = {}
  if (frontMatch?.[1]?.trim()) {
    try {
      const parsed = readYaml(frontMatch[1])
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        properties = Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([key]) => key !== '_id'))
      }
    } catch {
      properties = {}
    }
  }
  return { properties, body }
}

/** 把属性改动应用到模板 `.md` 原文（保留其余属性、注释和正文）。 */
export function applyTemplateProperties(text: string, changes: Changes): string {
  return Object.entries(changes).reduce((current, [key, value]) => key === '_id' ? current : setFrontmatter(current, key, value), text)
}

/** 替换模板 `.md` 的正文，保留磁盘/内存中最新的 frontmatter。 */
export function replaceTemplateBody(text: string, body: string): string {
  const { head } = splitNote(text)
  return `${head}${body}`
}

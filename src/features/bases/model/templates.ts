/* 记录模板：存在 `.base` 的 `schema.templates`，新建时带上属性和正文。 */
import type { Base } from '@type32/obsidian-bases-parser'
import { SCHEMA_VERSION } from './schema'

export const REPEATS = { daily: '每天', weekly: '每周', monthly: '每月' } as const
export type Repeat = keyof typeof REPEATS
export type Template = { name: string; properties: Record<string, unknown>; body: string; repeat?: Repeat; last?: string }

export function readTemplates(base: Base): Template[] {
  const raw = (base.schema as { templates?: unknown } | undefined)?.templates
  return (Array.isArray(raw) ? raw : []).flatMap((item: Partial<Template> | null): Template[] => typeof item?.name === 'string' && item.name
    ? [{ name: item.name, properties: item.properties && typeof item.properties === 'object' ? item.properties : {}, body: typeof item.body === 'string' ? item.body : '',
      ...item.repeat && item.repeat in REPEATS ? { repeat: item.repeat, ...typeof item.last === 'string' ? { last: item.last } : {} } : {} }]
    : [])
}

const write = (change: (templates: Template[]) => Template[]) => (base: Base): Base => ({
  ...base,
  schema: { version: SCHEMA_VERSION, properties: [], ...base.schema as object | undefined, templates: change(readTemplates(base)) },
})

/** 同名模板直接替换。 */
export const saveTemplate = (template: Template) => write(templates => [...templates.filter(item => item.name !== template.name), template])
export const removeTemplate = (name: string) => write(templates => templates.filter(item => item.name !== name))

const day = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** 该生成下一条的重复模板。错过多个周期只补一条。 */
export function dueTemplates(base: Base, now: Date) {
  return readTemplates(base).filter(template => {
    if (!template.repeat) return false
    if (!template.last) return true
    const [year, month, date] = template.last.split('-').map(Number)
    const next = template.repeat === 'monthly' ? new Date(year, month, date) : new Date(year, month - 1, date + (template.repeat === 'weekly' ? 7 : 1))
    return day(next) <= day(now)
  })
}

export const markCreated = (name: string, now: Date) => write(templates => templates.map(item => item.name === name ? { ...item, last: day(now) } : item))
export const setRepeat = (name: string, repeat: Repeat | undefined) => write(templates => templates.map(item => item.name === name ? { name: item.name, properties: item.properties, body: item.body, ...repeat ? { repeat } : {} } : item))

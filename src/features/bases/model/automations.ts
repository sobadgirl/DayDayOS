/*
 * 自动化（对应 Notion 的数据库自动化）：新建记录时，或某个属性改成某个值时，写几个属性。
 * 只在应用里做修改时执行；自动化写入的结果不会再触发其他自动化。
 */
import type { Base } from '@type32/obsidian-bases-parser'
import type { Changes } from '../data/notes'
import { actionChanges } from './computed'
import { readActions, SCHEMA_VERSION, type Action, type Field } from './schema'

export type Automation = { name: string; on: 'create' | 'change'; property?: string; value?: string; actions: Action[] }

export function readAutomations(base: Base): Automation[] {
  const raw = (base.schema as { automations?: unknown } | undefined)?.automations
  return (Array.isArray(raw) ? raw : []).flatMap((item: Record<string, unknown> | null): Automation[] => {
    if (typeof item?.name !== 'string' || !item.name) return []
    const on = item.on === 'change' ? 'change' : 'create'
    return [{ name: item.name, on, ...on === 'change' && typeof item.property === 'string' ? { property: item.property } : {},
      ...on === 'change' && typeof item.value === 'string' && item.value ? { value: item.value } : {}, actions: readActions({ actions: item.actions }) }]
  })
}

export const writeAutomations = (automations: Automation[]) => (base: Base): Base => {
  const schema: Record<string, unknown> = { version: SCHEMA_VERSION, properties: [], ...base.schema as object | undefined }
  // 动作总是写成列表：触发条件也用 `value` 键，不能像按钮那样简写成 set / value。
  if (automations.length) schema.automations = automations.map(({ actions, ...rest }) => ({ ...rest, actions: actions.map(action => ({ ...action })) }))
  else delete schema.automations
  return { ...base, schema }
}

const matches = (value: unknown, expected: string | undefined) => expected === undefined
  || (Array.isArray(value) ? value : [value]).some(item => String(item ?? '') === expected)

/** 这次事件要追加写入的属性；没有匹配的自动化时返回 undefined。 */
export function automationChanges(base: Base, event: { on: 'create' } | { on: 'change'; changes: Changes }, fieldOf: (name: string) => Field | undefined): Changes | undefined {
  const actions = readAutomations(base).filter(item => item.on === event.on && (event.on === 'create'
    || item.property !== undefined && item.property in event.changes && matches(event.changes[item.property], item.value))).flatMap(item => item.actions)
  return actions.length ? actionChanges(actions, fieldOf) : undefined
}

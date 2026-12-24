/* 系统生成和联动的字段值：编号、按钮动作、双向关联。 */
import type { Changes } from '../data/notes'
import type { Vault } from '../data/vault'
import { dayKey } from './dates'
import { linkedRecords } from './relations'
import { isComputed, isMultiple, type Action, type Field } from './schema'

/** 新记录要带的系统值。编号取现有最大值加一。 */
export function systemValues(fields: Field[], vault: Vault, records: string[]): Changes {
  const values: Changes = {}
  for (const field of fields) {
    if (field.type === 'id') values[field.name] = nextId(field, vault, records)
  }
  return values
}

const idNumber = (value: unknown) => Number(/(\d+)$/.exec(String(value ?? ''))?.[1] ?? 0)
const formatId = (field: Field, number: number) => field.prefix ? `${field.prefix}-${number}` : number

export const nextId = (field: Field, vault: Vault, records: string[]) =>
  formatId(field, records.reduce((max, path) => Math.max(max, idNumber(vault.file(path)?.values[field.name])), 0) + 1)

/** 给还没有编号的记录按路径顺序补号。 */
export function missingIds(field: Field, vault: Vault, records: string[]) {
  let number = records.reduce((max, path) => Math.max(max, idNumber(vault.file(path)?.values[field.name])), 0)
  return [...records].sort().filter(path => !vault.file(path)?.values[field.name]).map(path => ({ path, value: formatId(field, ++number) }))
}

/** 按钮和自动化要写的值。`@today` 表示当天、`@now` 表示此刻，复选框用 `true`/`false`，空字符串表示清空。 */
export function actionChanges(actions: Action[], fieldOf: (name: string) => Field | undefined): Changes | undefined {
  const changes: Changes = {}
  for (const action of actions) {
    const target = fieldOf(action.set)
    if (!target || isComputed(target.type)) continue
    const raw = action.value
    const now = new Date()
    changes[target.name] = raw === '@today' ? dayKey(now)
      : raw === '@now' ? `${dayKey(now)}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        : target.type === 'checkbox' ? raw === 'true'
          : target.type === 'number' && raw !== '' ? Number(raw)
            : raw === '' ? undefined
              : isMultiple(target.type) ? [raw] : raw
  }
  return Object.keys(changes).length ? changes : undefined
}

/**
 * 双向关联：`path` 的 `field` 从 `before` 改成当前值后，返回对方记录的反向字段要改成什么。
 */
export function reverseChanges(vault: Vault, path: string, field: Field, before: string[], after: string[]) {
  const reverse = field.reverse
  if (!reverse) return []
  const name = path.split('/').at(-1)!.replace(/\.md$/i, '')
  const self = vault.host.resolve(name, path) === path ? `[[${name}]]` : `[[${path.replace(/\.md$/i, '')}|${name}]]`
  const current = (target: string) => {
    const value = vault.file(target)?.values[reverse]
    return (Array.isArray(value) ? value : value ? [value] : []).map(String)
  }
  const points = (target: string, link: string) => vault.resolveRef(link, target) === path
  return [
    ...after.filter(target => !before.includes(target) && !linkedRecords(vault, target, reverse).includes(path))
      .map(target => ({ path: target, changes: { [reverse]: [...current(target), self] } as Changes })),
    ...before.filter(target => !after.includes(target))
      .map(target => ({ path: target, changes: { [reverse]: current(target).filter(link => !points(target, link)) } as Changes })),
  ]
}

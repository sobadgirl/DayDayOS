/*
 * 列汇总（对应 Notion 的 Calculate）。解析库内置的直接用名字；其余写成 `summaries` 里的自定义公式，
 * 只在第一次选用时加进数据库文件。
 */
import { setSummary, setSummaryFormula, toText, type Base } from '@type32/obsidian-bases-parser'
import { formatDate } from './dates'
import type { Value } from './properties'
import type { FieldType } from './schema'

export const BUILTIN_LABELS: Record<string, string> = {
  Filled: '非空', Empty: '空', Unique: '唯一值', Sum: '合计', Average: '平均', Median: '中位数', Min: '最小', Max: '最大', Range: '范围', Stddev: '标准差',
  Earliest: '最早', Latest: '最晚', Checked: '已勾选', Unchecked: '未勾选',
}

const FILLED = 'values.filter(!value.isEmpty())'
const percent = (part: string) => `if(values.length, (${part}.length / values.length * 100).round(1), 0)`
export const CUSTOM_SUMMARIES: Record<string, string> = {
  全部计数: 'values.length',
  值计数: `${FILLED}.flat().length`,
  空值占比: percent('values.filter(value.isEmpty())'),
  非空占比: percent(FILLED),
  勾选占比: percent('values.filter(value == true)'),
  未勾选占比: percent('values.filter(value != true)'),
  日期跨度: `if(${FILLED}.length, (${FILLED}.latest() - ${FILLED}.earliest()).days, 0)`,
}

export function summariesFor(kind: FieldType, extra: string[]) {
  const dated = kind === 'date' || kind === 'datetime' || kind === 'created_time' || kind === 'updated_time'
  return [...new Set([
    '全部计数', '值计数', 'Unique', 'Empty', 'Filled', '空值占比', '非空占比',
    ...kind === 'number' ? ['Sum', 'Average', 'Median', 'Min', 'Max', 'Range', 'Stddev'] : [],
    ...dated ? ['Earliest', 'Latest', '日期跨度'] : [],
    ...kind === 'checkbox' ? ['Checked', 'Unchecked', '勾选占比', '未勾选占比'] : [],
    ...extra,
  ])]
}

export const chooseSummary = (view: string, property: string, name: string | null) => (base: Base): Base => {
  const defined = name && name in CUSTOM_SUMMARIES && !base.summaries?.[name] ? setSummaryFormula(base, name, CUSTOM_SUMMARIES[name]) : base
  return setSummary(defined, view, property, name)
}

export function summaryText(value: Value, name: string) {
  if (value.type === 'Date') return formatDate(value.ms, value.time)
  if (value.type !== 'Number') return toText(value)
  const text = String(Math.round(value.value * 100) / 100)
  return name.endsWith('占比') ? `${text}%` : name === '日期跨度' ? `${text} 天` : text
}

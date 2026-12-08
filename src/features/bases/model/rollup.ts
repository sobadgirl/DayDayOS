/*
 * 汇总（对应 Notion 的 Rollup）：沿关联字段取目标记录的某个属性再聚合。
 * 生成标准公式写进 `formulas`，解析库和 Obsidian 都能直接计算。
 */
export const AGGREGATIONS = ['show', 'unique', 'count', 'count_values', 'count_unique', 'count_empty', 'count_filled', 'percent_empty', 'percent_filled',
  'sum', 'average', 'median', 'min', 'max', 'range', 'earliest', 'latest', 'date_range'] as const
export type Aggregation = typeof AGGREGATIONS[number]
export const AGGREGATION_LABELS: Record<Aggregation, string> = {
  show: '显示原值', unique: '唯一值', count: '全部计数', count_values: '值计数', count_unique: '唯一值计数', count_empty: '空值计数', count_filled: '非空计数',
  percent_empty: '空值百分比', percent_filled: '非空百分比', sum: '合计', average: '平均', median: '中位数', min: '最小', max: '最大', range: '范围',
  earliest: '最早日期', latest: '最晚日期', date_range: '日期跨度',
}

const quote = (name: string) => JSON.stringify(name)

export function rollupExpression(relation: string, target: string, aggregation: Aggregation) {
  const records = `list(note[${quote(relation)}])`
  if (aggregation === 'count') return `if(note[${quote(relation)}], ${records}.length, 0)`
  const values = `${records}.map(value.asFile().properties[${quote(target)}])`
  const numbers = `${values}.filter(value.isType("number"))`
  const empty = `${values}.filter(value.isType("null")).length`
  const present = `${values}.filter(!value.isType("null"))`
  const percent = (part: string) => `if(note[${quote(relation)}], (${part} / ${records}.length * 100).round(1), 0)`
  switch (aggregation) {
    case 'count_values': return `${present}.flat().length`
    case 'count_unique': return `${present}.flat().unique().length`
    case 'count_empty': return empty
    case 'count_filled': return `${present}.length`
    case 'percent_empty': return percent(empty)
    case 'percent_filled': return percent(`${present}.length`)
    case 'median': return `${numbers}.median()`
    case 'range': return `${numbers}.max() - ${numbers}.min()`
    case 'date_range': return `${present}.latest() - ${present}.earliest()`
    case 'show': return `${values}.filter(value.isTruthy())`
    case 'unique': return `${values}.filter(value.isTruthy()).unique()`
    case 'sum': return `${numbers}.reduce(acc + value, 0)`
    case 'average': return `${numbers}.mean()`
    case 'min': return `${numbers}.min()`
    case 'max': return `${numbers}.max()`
    case 'earliest': return `${values}.filter(value.isTruthy()).earliest()`
    case 'latest': return `${values}.filter(value.isTruthy()).latest()`
  }
}

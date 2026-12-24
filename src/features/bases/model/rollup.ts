/*
 * 汇总（对应 Notion 的 Rollup）：沿关联字段取目标记录的某个属性再聚合。
 * 统一生成 ANTLR4 `[关联].[目标]` 公式，写入 `schema.properties`（`type: formula`）。
 */
export const AGGREGATIONS = ['show', 'unique', 'count', 'count_values', 'count_unique', 'count_empty', 'count_filled', 'percent_empty', 'percent_filled',
  'sum', 'average', 'min', 'max', 'range'] as const
export type Aggregation = typeof AGGREGATIONS[number]
export const AGGREGATION_LABELS: Record<Aggregation, string> = {
  show: '显示原值', unique: '唯一值', count: '全部计数', count_values: '值计数', count_unique: '唯一值计数', count_empty: '空值计数', count_filled: '非空计数',
  percent_empty: '空值百分比', percent_filled: '非空百分比', sum: '合计', average: '平均', min: '最小', max: '最大', range: '范围',
}

const ref = (name: string) => `[${name.replace(/\\/g, '\\\\').replace(/\]/g, '\\]')}]`

export function rollupExpression(relation: string, target: string, aggregation: Aggregation) {
  const rel = ref(relation)
  if (aggregation === 'count') return `LEN(${rel})`
  const values = `${rel}.${ref(target)}`
  const filled = `COMPACT(${values})`
  const unique = `UNIQUE(${values})`
  switch (aggregation) {
    case 'show': return `JOIN(${values}, "、")`
    case 'unique': return `JOIN(${unique}, "、")`
    case 'count_values': return `LEN(${filled})`
    case 'count_unique': return `LEN(${unique})`
    case 'count_empty': return `LEN(${rel}) - LEN(${filled})`
    case 'count_filled': return `LEN(${filled})`
    case 'percent_empty': return `IF(LEN(${rel}) = 0, 0, ROUND((LEN(${rel}) - LEN(${filled})) / LEN(${rel}) * 100, 1))`
    case 'percent_filled': return `IF(LEN(${rel}) = 0, 0, ROUND(LEN(${filled}) / LEN(${rel}) * 100, 1))`
    case 'sum': return `SUM(${values})`
    case 'average': return `AVG(${values})`
    case 'min': return `MIN(${values})`
    case 'max': return `MAX(${values})`
    case 'range': return `MAX(${values}) - MIN(${values})`
  }
}

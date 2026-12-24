/* 分组标题和看板列头里显示本组的汇总值。 */
import type { QueryGroup } from '@type32/obsidian-bases-parser'
import { labelOf, lookup, bare } from '../model/properties'
import { BUILTIN_LABELS, summaryText } from '../model/summaries'
import { useBase } from '../session'

export function SummaryLine({ group }: { group: Pick<QueryGroup, 'summaries'> }) {
  const { base, view } = useBase()
  if (!group.summaries.size) return null
  return <span className="base-summary-line">{[...group.summaries].map(([property, value]) => {
    const name = lookup(view.summaries, property) ?? lookup(view.summaries, bare(property)) ?? ''
    return <span key={property}>{labelOf(base, property)} <small>{BUILTIN_LABELS[name] ?? name}</small> {summaryText(value, name)}</span>
  })}</span>
}

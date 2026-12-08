import { diff3Merge } from 'node-diff3'

export type MergeOutcome =
  | { clean: true; text: string }
  /** mine / theirs：非冲突部分已合并，冲突处分别取本地与磁盘。 */
  | { clean: false; mine: string; theirs: string; conflicts: number }

/** 按行切分并保留行尾（含 \r\n），拼回去与原文逐字节一致。 */
export function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/**
 * 三方合并：base 是上次与磁盘一致的内容，local 是编辑器内容，disk 是磁盘最新内容。
 * 两边改的不是同一处就自动合并；改到同一处则返回冲突，不替用户做选择。
 */
export function mergeThreeWay(base: string, local: string, disk: string): MergeOutcome {
  if (local === disk) return { clean: true, text: local }
  if (local === base) return { clean: true, text: disk }
  if (disk === base) return { clean: true, text: local }
  const regions = diff3Merge(splitLines(local), splitLines(base), splitLines(disk), { excludeFalseConflicts: true })
  let mine = '', theirs = '', conflicts = 0
  for (const region of regions) {
    if (region.ok) {
      const text = region.ok.join('')
      mine += text
      theirs += text
    } else if (region.conflict) {
      conflicts++
      mine += region.conflict.a.join('')
      theirs += region.conflict.b.join('')
    }
  }
  return conflicts ? { clean: false, mine, theirs, conflicts } : { clean: true, text: mine }
}

/*
 * 用上游函数剔除批注标记（表格单元格只显示正文）。
 */
import { applyChanges, computeDeleteComment, existingIds } from './upstream'

/** 没有批注标记的文本原样返回。 */
export function withoutComments(text: string) {
  if (!text.includes('<!--c')) return text
  let result = text
  for (const id of existingIds(text)) {
    const changes = computeDeleteComment(result, id)
    if (changes.isOk()) result = applyChanges(result, changes.value)
  }
  return result
}

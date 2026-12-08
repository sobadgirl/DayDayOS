/*
 * 表格在第一个没有 `|` 的行上结束，和 Obsidian 的显示一致。
 * GFM 标准会把紧跟表格的普通文字算作表格的一行，实时预览里看不到源码，容易让段落“掉进”表格。
 */
import type { MarkdownConfig } from '@lezer/markdown'

const DELIMITER = /^[\s>]*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/
const hasPipe = (text: string) => /(^|[^\\])\|/.test(text)

export const tableEndsWithoutPipe: MarkdownConfig = {
  parseBlock: [{
    name: 'TableEndsWithoutPipe',
    endLeaf(_context, line, leaf) {
      const [header, delimiter] = leaf.content.split('\n')
      return delimiter !== undefined && hasPipe(header) && DELIMITER.test(delimiter) && !hasPipe(line.text.slice(line.basePos))
    },
  }],
}

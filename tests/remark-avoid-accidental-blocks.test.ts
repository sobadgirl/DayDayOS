import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { describe, expect, it } from 'vitest'
import { remarkAvoidAccidentalBlocks } from '../src/features/chat-messages/remark-avoid-accidental-blocks'

/* 聊天里的 Markdown 与编辑器同一套取舍：随手打的 `-`、缩进不变成标题或代码块。 */

const render = (doc: string) => {
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkAvoidAccidentalBlocks).parse(doc)
  return tree.children.map(node => node.type + ('depth' in node ? node.depth : ''))
}

describe('聊天 Markdown 不误判结构', () => {
  it('段落后单独一行 `-` 仍是段落', () => {
    expect(render('共维护 4 个账号。\n-\n- 个人 IP 账号')).toEqual(['paragraph', 'list'])
  })

  it('段落后 `---` 是分隔线', () => {
    expect(render('一段话\n---\n下一段')).toEqual(['paragraph', 'thematicBreak', 'paragraph'])
  })

  it('四个空格缩进不是代码块', () => {
    expect(render('普通段落\n\n    这行缩进四个空格')).toEqual(['paragraph', 'paragraph'])
  })

  it('`#` 标题和围栏代码块照常', () => {
    expect(render('## 标题\n\n```js\ncode\n```')).toEqual(['heading2', 'code'])
  })

  it('不挤掉 GFM 等其他扩展', () => {
    expect(render('| a | b |\n|---|---|\n| 1 | 2 |\n\n~~删~~')).toEqual(['table', 'paragraph'])
  })

  it('笔记里的 `[注1]: 说明` 与 `<div>` 保留为普通段落，不整行消失', () => {
    expect(render('[注1]: 待确认\n\n<div>这是 **重点**</div>')).toEqual(['paragraph', 'paragraph'])
  })
})

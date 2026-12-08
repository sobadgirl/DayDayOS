import type { Processor } from 'unified'

/*
 * 聊天与文档里的 Markdown 渲染沿用编辑器（markdown-syntax.ts）的取舍：
 * 段落下单独一行 `-` / `===` 不把上一段变成标题，四个空格缩进不变成代码块，
 * 普通笔记里的 `<div>` 或 `[注1]: 说明` 也不吞掉段落格式或整行消失。
 */
export const remarkAvoidAccidentalBlocks = function (this: Processor) {
  const data = this.data() as { micromarkExtensions?: unknown[] }
  const extensions = data.micromarkExtensions ?? (data.micromarkExtensions = [])
  extensions.push({ disable: { null: ['setextUnderline', 'codeIndented', 'htmlFlow', 'definition'] } })
}

/* 实时预览里的公式：解析 `$…$` 与 `$$…$$`，用 KaTeX 画出来。光标进入时露出源码。 */
import type { EditorState } from '@codemirror/state'
import { EditorView, WidgetType } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { MarkdownConfig } from '@lezer/markdown'
import katex from 'katex'
import 'katex/dist/katex.min.css'

// 结束的 `$` 前不能是空格、后面不能紧跟数字，避免把金额当公式。
const INLINE = /^(\$\$?)(?!\s)((?:\\.|[^$\\\n])+?)(?<![\s\\])\1(?!\d)/

export const mathSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'InlineMath', style: tags.special(tags.content) }, { name: 'BlockMath', block: true, style: tags.special(tags.content) }],
  parseInline: [{
    name: 'InlineMath',
    before: 'Emphasis',
    parse(context, next, pos) {
      if (next !== 36 /* $ */) return -1
      const match = INLINE.exec(context.slice(pos, context.end))
      return match ? context.addElement(context.elt('InlineMath', pos, pos + match[0].length)) : -1
    },
  }],
  parseBlock: [{
    name: 'BlockMath',
    parse(context, line) {
      const head = line.text.slice(line.pos).trimEnd()
      if (!head.startsWith('$$')) return false
      const single = head.length > 4 && head.endsWith('$$')
      if (!single && head !== '$$') return false
      const from = context.lineStart + line.pos
      let to = context.lineStart + line.text.length
      if (!single) while (context.nextLine()) {
        to = context.lineStart + line.text.length
        if (line.text.slice(line.pos).trim() === '$$') break
      }
      context.nextLine()
      context.addElement(context.elt('BlockMath', from, to))
      return true
    },
    endLeaf: (_context, line) => line.text.slice(line.pos).startsWith('$$'),
  }],
}

/** 去掉定界符和引用前缀；没闭合时返回 null。 */
export function mathSource(text: string) {
  const mark = text.startsWith('$$') ? 2 : 1
  if (text.length <= mark * 2 || !text.endsWith('$'.repeat(mark))) return null
  return text.slice(mark, -mark).replace(/\n[ \t]*>[ \t]?/g, '\n').trim()
}

/** 正在编辑这一处公式（可编辑、有焦点、选区碰到它）。 */
export const editingMath = (state: EditorState, focused: boolean, from: number, to: number) =>
  !state.readOnly && focused && state.selection.main.from <= to && state.selection.main.to >= from

export class MathWidget extends WidgetType {
  constructor(readonly source: string, readonly display: boolean) { super() }
  eq(other: MathWidget) { return other.source === this.source && other.display === this.display }
  toDOM(view: EditorView) {
    const wrap = document.createElement(this.display ? 'div' : 'span')
    wrap.className = this.display ? 'cm-md-math is-block' : 'cm-md-math'
    // KaTeX 默认不信任输入（不执行链接、HTML 类命令），出错时原样标红。
    katex.render(this.source, wrap, { displayMode: this.display, throwOnError: false })
    wrap.addEventListener('mousedown', event => {
      if (view.state.readOnly) return
      event.preventDefault()
      view.dispatch({ selection: { anchor: view.posAtDOM(wrap) + (this.display ? 2 : 1) } })
      view.focus()
    })
    return wrap
  }
  ignoreEvent() { return true }
}

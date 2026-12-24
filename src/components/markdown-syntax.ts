import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { tags } from '@lezer/highlight'
import { InlineContext, type MarkdownConfig } from '@lezer/markdown'
import { mathSyntax } from './markdown-live-math'
import { tableEndsWithoutPipe } from './markdown-table-end'

/*
 * 实时预览用的 Markdown 解析规则。按 Notion 的体验取舍：
 * 只把“明确想表达结构”的写法当结构，普通人在正文里随手打的符号保持原样。
 */

// 单个 `~`、`^` 不作下标、上标（Obsidian 也没有）：否则路径里的 `~/` 会连成一段并吞掉后面的删除线。
const noSubSuperscript = { remove: ['Subscript', 'Superscript'] }

// 只有 `#` 才算标题。标准 Markdown 允许在段落下面写一行 `-` 或 `===` 把上一段变成
// 一、二级标题，中文正文里“段落后单独一个 -”太常见（想写分隔线、想开列表都会出现），
// 会把整段文字突然放大成标题，所以不解析这种标题；`---` 仍然画成分隔线。
const atxHeadingsOnly = { remove: ['SetextHeading'] }

// 行首缩进是排版，不是代码：四个空格或一个制表符缩进的正文、列表不再变成代码块
// （Tab 两次就把段落变成代码块尤其反直觉）。代码块统一用 ``` 围栏或斜杠命令插入。
const noIndentedCode = { remove: ['IndentedCode'] }

// 普通笔记里的 `<div>`、未闭合 `<!--` 或 `[注1]: 说明` 不吞掉后续段落格式或整行内容。
const noAccidentalHtmlOrRef = { remove: ['HTMLBlock', 'LinkReference'] }

export const markdownHighlight = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--code-number)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--code-comment)', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--code-type)' },
  { tag: [tags.propertyName, tags.attributeName, tags.definition(tags.variableName)], color: 'var(--code-property)' },
  { tag: [tags.tagName, tags.function(tags.variableName)], color: 'var(--code-function)' },
  { tag: [tags.meta, tags.processingInstruction, tags.punctuation], color: 'var(--code-meta)' },
  { tag: tags.heading, color: 'var(--ink)', fontWeight: '700' },
  { tag: [tags.link, tags.url], color: 'var(--accent)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.invalid, color: 'var(--bad)' },
]))

const PUNCT = /[\p{S}\p{P}]/u
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const ASCII_WORD = /[A-Za-z0-9]/

// 1) 中文语境下 `**「重点」**说明`、`**50%**以上` 等紧邻标点与汉字的加粗/斜体照常生效；
// 2) 单个 `*` 两侧紧贴英文或数字（如 `1920*1080`、`2*3*4`）视为乘号，不吞掉星号变斜体。
const friendlyEmphasis: MarkdownConfig = {
  parseInline: [{
    name: 'Emphasis',
    parse(cx, next, start) {
      if (next !== 95 /* _ */ && next !== 42 /* * */) return -1
      let pos = start + 1
      while (cx.char(pos) === next) pos++
      const count = pos - start
      const before = start > cx.offset ? cx.slice(start - 1, start) : ''
      const after = pos < cx.end ? cx.slice(pos, pos + 1) : ''
      if (next === 42 && count === 1 && ASCII_WORD.test(before) && ASCII_WORD.test(after)) return pos
      const pBefore = PUNCT.test(before), pAfter = PUNCT.test(after)
      const sBefore = !before || /\s/.test(before), sAfter = !after || /\s/.test(after)
      const cjkBefore = CJK.test(before), cjkAfter = CJK.test(after)
      const leftFlanking = !sAfter && (!pAfter || sBefore || pBefore || cjkBefore)
      const rightFlanking = !sBefore && (!pBefore || sAfter || pAfter || cjkAfter)
      const canOpen = leftFlanking && (next === 42 || !rightFlanking || pBefore)
      const canClose = rightFlanking && (next === 42 || !leftFlanking || pAfter)
      return cx.addDelimiter(next === 95 ? InlineContext.emphasisUnderscore : InlineContext.emphasisAsterisk, start, pos, canOpen, canClose)
    },
  }],
}

// 对齐 Notion 块边界：
// 1) 在段落正下方输入 `- `（含空列表项）或任意 `2. ` 有序列表项时立即结束上一段并变成列表；
// 2) 列表、引用、Callout 下一行若去掉了前缀或缩进，不再被“懒续行”吸回上方块内。
const notionBlockBoundaries: MarkdownConfig = {
  parseBlock: [{
    name: 'NotionBlockBoundaries',
    endLeaf(cx, line) {
      const lineDepth = (line as unknown as { depth?: number }).depth
      if (lineDepth !== undefined && lineDepth < cx.depth) return true
      return /^(?:[-+*]|\d{1,9}[.)])[ \t]+/.test(line.text.slice(line.pos))
    },
  }],
}

/**
 * 主编辑器（实时预览与源码同用一份解析）的 Markdown 语法：
 * GFM（表格、任务列表、删除线）+ 标准 Markdown 超链接/图片 + `$…$` 公式，去掉易误触写法并补齐中文/块边界规则。
 * 明确不支持 Obsidian `[[...]]` / `![[...]]` 语法。只影响显示，写回磁盘的文本仍是用户输入的原始 Markdown。
 */
export const markdownSyntax = () => markdown({
  base: markdownLanguage,
  codeLanguages: languages,
  extensions: [
    mathSyntax,
    noSubSuperscript,
    atxHeadingsOnly,
    noIndentedCode,
    noAccidentalHtmlOrRef,
    friendlyEmphasis,
    notionBlockBoundaries,
    tableEndsWithoutPipe,
  ],
})

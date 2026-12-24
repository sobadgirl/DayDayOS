import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { focusTableAt } from './markdown-live-table'

/*
 * 行内输入 `/` 弹出常用块命令。写进文件的仍是标准 Markdown。
 */

export type SlashOption = Completion & { glyph: string }

/** 行首：引用前缀、缩进、已有的标题或列表标记。 */
const LINE_PREFIX = /^((?:[ \t]*>[ \t]?)*)([ \t]*)(#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?)?/

/** 把当前行改成指定类型的块；已有的标题、列表标记被替换。 */
const turnInto = (marker: string, kind: 'heading' | 'list' | 'quote' | 'text') => (view: EditorView, pos: number) => {
  const { doc } = view.state
  const line = doc.lineAt(pos)
  const [whole, quote, indent] = LINE_PREFIX.exec(line.text)!
  const rest = line.text.slice(whole.length)
  const prefix = kind === 'text' ? '' : kind === 'list' ? `${quote}${indent}${marker}` : kind === 'quote' ? `${quote}> ` : `${quote}${marker}`
  const anchor = line.from + prefix.length + Math.max(0, pos - line.from - whole.length)
  view.dispatch({ changes: { from: line.from, to: line.to, insert: prefix + rest }, selection: { anchor }, userEvent: 'input.complete' })
}

/** 插入独占几行的块：当前行有内容就放在它下面，前后各留一个空行。返回块的起始位置。 */
function insertBlock(view: EditorView, pos: number, lines: string[], caret: (block: string) => number) {
  const { doc } = view.state
  const line = doc.lineAt(pos)
  const quote = LINE_PREFIX.exec(line.text)![1]
  const empty = !line.text.slice(quote.length).trim()
  const blank = (number: number) => number < 1 || number > doc.lines || !doc.line(number).text.slice(quote.length).trim()
  const before = empty ? blank(line.number - 1) ? '' : `${quote}\n` : `\n${quote}\n`
  const block = lines.map(text => quote + text).join('\n')
  const after = line.number === doc.lines ? '\n' : blank(line.number + 1) ? '' : `\n${quote}`
  const from = empty ? line.from : line.to
  const start = from + before.length
  view.dispatch({ changes: { from, to: line.to, insert: before + block + after }, selection: { anchor: start + caret(block) }, userEvent: 'input.complete', scrollIntoView: true })
  return start
}

/** 把选区涉及的每一行转成指定类型；供右键菜单使用。 */
const eachSelectedLine = (run: (view: EditorView, pos: number) => void) => (view: EditorView) => {
  const { from, to } = view.state.selection.main
  const first = view.state.doc.lineAt(from).number, last = view.state.doc.lineAt(to > from ? to - 1 : to).number
  // 从后往前改，前面行的行号不受影响。
  for (let number = last; number >= first; number--) run(view, view.state.doc.line(number).from)
}

export const blockTypes = [
  { label: '正文', glyph: 'T', apply: eachSelectedLine(turnInto('', 'text')) },
  { label: '一级标题', glyph: 'H1', apply: eachSelectedLine(turnInto('# ', 'heading')) },
  { label: '二级标题', glyph: 'H2', apply: eachSelectedLine(turnInto('## ', 'heading')) },
  { label: '三级标题', glyph: 'H3', apply: eachSelectedLine(turnInto('### ', 'heading')) },
  { label: '无序列表', glyph: '•', apply: eachSelectedLine(turnInto('- ', 'list')) },
  { label: '有序列表', glyph: '1.', apply: eachSelectedLine(turnInto('1. ', 'list')) },
  { label: '待办列表', glyph: '☑', apply: eachSelectedLine(turnInto('- [ ] ', 'list')) },
  { label: '引用', glyph: '❝', apply: eachSelectedLine(turnInto('> ', 'quote')) },
]

type Command = { label: string; detail: string; glyph: string; words: string; blockOnly?: boolean; run: (view: EditorView, pos: number) => void }

const commands: Command[] = [
  { label: '正文', detail: '去掉标题、列表和引用格式', glyph: 'T', words: 'text zhengwen duanluo 段落', run: turnInto('', 'text') },
  { label: '一级标题', detail: '章节大标题', glyph: 'H1', words: 'h1 heading biaoti', run: turnInto('# ', 'heading') },
  { label: '二级标题', detail: '小节标题', glyph: 'H2', words: 'h2 heading biaoti', run: turnInto('## ', 'heading') },
  { label: '三级标题', detail: '更小的标题', glyph: 'H3', words: 'h3 heading biaoti', run: turnInto('### ', 'heading') },
  { label: '无序列表', detail: '项目符号列表', glyph: '•', words: 'ul bullet list liebiao', run: turnInto('- ', 'list') },
  { label: '有序列表', detail: '带编号的列表', glyph: '1.', words: 'ol number list liebiao 编号', run: turnInto('1. ', 'list') },
  { label: '待办列表', detail: '可勾选的任务', glyph: '☑', words: 'todo task checkbox daiban renwu 任务', run: turnInto('- [ ] ', 'list') },
  { label: '引用', detail: '引用一段话', glyph: '❝', words: 'quote yinyong', run: turnInto('> ', 'quote') },
  { label: '提示框', detail: '高亮提示或注意卡片', glyph: '💡', words: 'callout tip info warning note tishi zhuyi 提示 注意', blockOnly: true, run: (view, pos) => {
    insertBlock(view, pos, ['> [!info] 提示', '> '], block => block.length)
  } },
  { label: '代码块', detail: '多行代码', glyph: '</>', words: 'code daima', blockOnly: true, run: (view, pos) => { insertBlock(view, pos, ['```', '', '```'], block => block.indexOf('\n') + 1) } },
  { label: '表格', detail: '三列表格', glyph: '▦', words: 'table biaoge', blockOnly: true, run: (view, pos) => {
    const start = insertBlock(view, pos, ['|  |  |  |', '| --- | --- | --- |', '|  |  |  |'], () => 0)
    focusTableAt(view, start)
  } },
  { label: '分隔线', detail: '分开上下内容', glyph: '—', words: 'divider hr fengexian', blockOnly: true, run: (view, pos) => {
    const start = insertBlock(view, pos, ['---'], block => block.length)
    // 光标落到分隔线下一行，方便继续写。
    const line = view.state.doc.lineAt(start)
    if (line.number < view.state.doc.lines) view.dispatch({ selection: { anchor: line.to + 1 } })
  } },
  { label: '引用文件', detail: '链接到工作目录里的文件', glyph: '@', words: 'file link mention wenjian lianjie 链接', run: (view, pos) => {
    view.dispatch({ changes: { from: pos, insert: '@' }, selection: { anchor: pos + 1 }, userEvent: 'input.type' })
    startCompletion(view)
  } },
  { label: '今天日期', detail: '插入年-月-日', glyph: '📅', words: 'date today riqi jintian', run: (view, pos) => {
    const now = new Date()
    const text = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
    view.dispatch({ changes: { from: pos, insert: text }, selection: { anchor: pos + text.length }, userEvent: 'input.complete' })
  } },
]

const SECTION = { name: '插入或转换', rank: 0 }

export type UploadRequest = (kind: 'image' | 'file', pos: number) => void
export type SubPageRequest = (pos: number) => void

export function createSlashSource(onUpload?: () => UploadRequest | undefined, onSubPage?: () => SubPageRequest | undefined, options?: { inline?: boolean }) {
  const inline = Boolean(options?.inline)
  return function slashSource(context: CompletionContext): CompletionResult | null {
    const match = context.matchBefore(/\/[^\s/]*/)
    if (!match || context.state.readOnly) return null
    const line = context.state.doc.lineAt(match.from)
    const before = context.state.sliceDoc(line.from, match.from)
    // 路径、网址和 `@目录/` 里的斜杠不算命令。
    if (/[A-Za-z0-9_/:.<-]$/.test(before) || /@\S*$/.test(before)) return null
    for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(context.state).resolveInner(match.from, -1); node; node = node.parent) {
      if (/^(FencedCode|CodeBlock|InlineCode|URL)$/.test(node.name)) return null
    }
    const query = match.text.slice(1).toLowerCase()
    const upload = inline ? undefined : onUpload?.()
    const subPage = inline ? undefined : onSubPage?.()
    const uploadCommands: Command[] = upload ? [
      { label: '插入图片', detail: '上传图片到 .assets 目录', glyph: '🖼', words: 'image picture photo tupian charu 图片 上传', run: (_view, pos) => upload('image', pos) },
      { label: '插入附件', detail: '上传文件到 .assets 目录', glyph: '📎', words: 'attachment file upload fujian wenjian 附件 上传', run: (_view, pos) => upload('file', pos) },
    ] : []
    const subPageCommands: Command[] = subPage ? [
      { label: '子文档', detail: '创建子文档并插入链接', glyph: '📄', words: 'sub-page subpage sub page child zidocument ziwendang 子文档 子页面 新建子文档', run: (_view, pos) => subPage(pos) },
    ] : []
    const baseCommands = inline ? commands.filter(command => !command.blockOnly) : commands
    const optionsList: SlashOption[] = [...uploadCommands, ...subPageCommands, ...baseCommands]
      .filter(command => `${command.label} ${command.words}`.toLowerCase().includes(query))
      .map(command => ({
        label: command.label,
        detail: command.detail,
        glyph: command.glyph,
        section: SECTION,
        // 先删掉输入的 `/…`，再按剩下的行内容处理。
        apply: (view, _, from, to) => {
          view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete' })
          command.run(view, from)
        },
      }))
    return optionsList.length ? { from: match.from, options: optionsList, filter: false } : null
  }
}

export const slashSource = createSlashSource()

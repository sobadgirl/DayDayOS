/*
 * 编辑器适配：按上游 main.ts 里 registerEditorExtension 的组装方式，把它的扩展挂到本应用的 CodeMirror 上，
 * 并以相同的命令 ID 提供命令。增删改、解析、卡片和高亮都是上游代码。
 */
import { syntaxTree } from '@codemirror/language'
import { Compartment, Facet, type EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import 'document-comments/styles.css'
import type { TabHold } from '../file-tabs/tab-retention'
import { AUTHOR } from './author'
import { COMPACT_BELOW, compactComments } from './compact'
import { installObsidianDom } from './obsidian/dom'
import { host } from './obsidian/host'
import {
  commentConfig, commentField, computeRepairAnchors, draftField, editorLayoutField, findHighlightAtSelection,
  marginPlugin, setDraft, tableHighlightPlugin, type CommentConfig,
} from './upstream'
import './doc-comments.css'

installObsidianDom()

type Visibility = { comments: boolean; resolved: boolean }
let visibility: Visibility = { comments: true, resolved: false }

/** `compact`：空间不够，卡片列关掉，改为行尾数量和弹出面板。 */
const config = (compact: boolean): CommentConfig => ({
  author: () => AUTHOR,
  colorForAuthor: () => null,
  highlightColorForAuthor: () => null,
  showComments: () => visibility.comments && !compact,
  showResolved: () => visibility.resolved,
  showHighlights: () => true,
  centerText: () => false,
  expandCards: () => false,
  allowEmptyComments: () => false,
  sidebarOpen: () => false,
  isMobile: () => false,
})

const configured = new Compartment()
/** 每个编辑器各自是否收起卡片。 */
const compacted = new WeakMap<EditorView, boolean>()
/** 始终收起卡片的编辑器（记录侧栏这类固定的窄面板）。 */
const narrowOnly = Facet.define<boolean, boolean>({ combine: values => values.some(Boolean) })
const isCompact = (view: EditorView) => compacted.get(view) ?? view.state.facet(narrowOnly)
const configure = (compact: boolean) => commentConfig.of(config(compact))
const reconfigure = (view: EditorView) => configured.reconfigure(configure(isCompact(view)))

function toggle(view: EditorView, key: keyof Visibility) {
  visibility = { ...visibility, [key]: !visibility[key] }
  view.dispatch({ effects: reconfigure(view) })
  return true
}

const compact = (hold?: TabHold) => compactComments({
  hold,
  compact: isCompact,
  visible: () => visibility,
  resize: (view, width) => {
    // 固定窄面板不用量宽度；其余宽度为 0 表示还没排版或被隐藏，保持原状。
    const fixed = view.state.facet(narrowOnly)
    if (!fixed && !width) return null
    const next = fixed || width < COMPACT_BELOW
    if (compacted.get(view) === next) return null
    compacted.set(view, next)
    return reconfigure(view)
  },
})

const FORMATS: Record<string, string> = { Emphasis: 'EmphasisMark', StrongEmphasis: 'EmphasisMark', Strikethrough: 'StrikethroughMark', Link: 'LinkMark' }

/**
 * 选区盖住一段格式的全部内容（或跨过它的边界）时，扩到格式标记外面。否则批注标记会落在 `**` 里侧，
 * 按 Markdown 的规则加粗等格式随即失效、露出星号。只扩大选区，写入仍由上游完成。
 */
export function anchorAroundFormats(state: EditorState, from: number, to: number) {
  for (let changed = true; changed;) {
    changed = false
    syntaxTree(state).iterate({
      from, to,
      enter: ({ node }) => {
        const mark = FORMATS[node.name]
        if (!mark || node.from >= from && node.to <= to) return
        const marks = node.getChildren(mark)
        if (marks.length < 2) return
        const contentFrom = marks[0].to, contentTo = node.name === 'Link' ? marks[1].from : marks[marks.length - 1].from
        const coversContent = from <= contentFrom && to >= contentTo
        const crosses = from < node.from && to > node.from || to > node.to && from < node.to
        if (!coversContent && !crosses) return
        from = Math.min(from, node.from)
        to = Math.max(to, node.to)
        changed = true
      },
    })
  }
  return { from, to }
}

/**
 * 命令 ID 与插件一致。上游的命令入口在 main.ts 的私有方法里，离开 Obsidian 调不到，
 * 这里照它的做法（取选区、发草稿）再交给上游的卡片和增删改函数。
 */
export const commentCommands = {
  'add-comment': (view: EditorView) => {
    const selection = view.state.selection.main
    if (selection.empty) { host().notify('请先选中要批注的文字。'); return false }
    const { from, to } = anchorAroundFormats(view.state, selection.from, selection.to)
    const targetHighlightId = findHighlightAtSelection(view.state.doc.toString(), from, to)?.id
    view.dispatch({ effects: setDraft.of({ from, to, targetHighlightId }) })
    return true
  },
  'repair-table-comments': (view: EditorView) => {
    const result = computeRepairAnchors(view.state.doc.toString())
    if (result.isErr()) host().notify(`无法修复批注：${result.error}`)
    else if (!result.value.length) host().notify('没有需要修复的批注。')
    else view.dispatch({ changes: result.value })
    return true
  },
  'toggle-comments': (view: EditorView) => toggle(view, 'comments'),
  'toggle-resolved': (view: EditorView) => toggle(view, 'resolved'),
}

export type CommentCommand = keyof typeof commentCommands

/** `cards` 为假时永远不占右侧一列，只用行尾数量和弹出面板。 */
export const docComments = (cards = true, hold?: TabHold): Extension => [
  commentField,
  tableHighlightPlugin,
  draftField,
  narrowOnly.of(!cards),
  configured.of(configure(false)),
  editorLayoutField,
  marginPlugin,
  compact(hold),
  keymap.of([{ key: 'Mod-Shift-m', run: commentCommands['add-comment'] }]),
]

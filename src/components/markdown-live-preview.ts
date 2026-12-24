import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { decodePercent, insideRoot, readLocalImage } from '../features/file-links/file-links'
import { linkId, type DocTarget } from '../features/doc-store/service'
import { fileMention } from './markdown-file-links'
import { markdownLinkTarget } from './markdown-link-target'
import { createRefIcon, linkRefKind, type RefKind } from '../features/chat-messages/ref-icon'
import { linkHover } from './markdown-live-hover'
import { editingFrontmatter, focusField, FrontmatterWidget, previewFocus } from './markdown-live-frontmatter'
import { editingMath, mathSource, MathWidget } from './markdown-live-math'
import { frontMatterEnd, isFileReference, markdownLiveEditing } from './markdown-live-editing'
import { openImageLightbox, type LightboxImage } from './markdown-lightbox'
import { markdownBlockHandle } from './markdown-block-handle'
import { markdownLists } from './markdown-lists'
import { mediaRow, mediaRowDrag } from './markdown-media-row'
import { tableKeymap, tableSelection, TableWidget, type TableHooks } from './markdown-live-table'
import { markdownSyntax } from './markdown-syntax'
import { BaseEmbedWidget, wikiScopeChanged, type WikiHost, type WikiImageCache } from './markdown-live-wiki'

/*
 * Markdown 实时预览：在 CodeMirror 里按语法树给源码加装饰，让文档按渲染后的样子显示。
 * 文本本身始终是原来的 Markdown，只是标记被隐藏或换成小部件，所以写回磁盘逐字节不变。
 * 标记一直隐藏，光标经过也不露出；删除、回车和格式操作见 markdown-live-editing。
 */

type TreeNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>
export type MarkdownLivePreviewOptions = { path?: string; openLink: (href: string, id?: string, options?: { newTab?: boolean }) => void; wiki: WikiHost; table?: TableHooks; canToggleTask?: () => boolean; nested?: boolean; docs?: () => DocTarget | undefined }

export { previewFocus }

const hidden = Decoration.replace({})
const lineClass = (name: string) => Decoration.line({ class: name })
const markClass = (name: string, attributes?: Record<string, string>) => Decoration.mark({ class: name, attributes })

/** 链接前的类型图标，与对话里的引用一致。 */
class RefIconWidget extends WidgetType {
  constructor(readonly kind: RefKind, readonly attributes: Record<string, string>) { super() }
  eq(other: RefIconWidget) { return other.kind === this.kind && JSON.stringify(other.attributes) === JSON.stringify(this.attributes) }
  toDOM() {
    return createRefIcon(this.kind, this.attributes) as unknown as HTMLElement
  }
  ignoreEvent() { return false }
}

/** 按层级换序号样式：1 → a → i，第四层起循环。 */
export function ordinalLabel(value: number, depth: number) {
  if (depth % 3 === 1) {
    let label = ''
    for (let rest = value; rest > 0; rest = Math.floor((rest - 1) / 26)) label = String.fromCharCode(97 + (rest - 1) % 26) + label
    return label || '0'
  }
  if (depth % 3 === 2 && value > 0 && value < 4000) {
    const steps: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
    let label = '', rest = value
    for (const [size, text] of steps) while (rest >= size) { label += text; rest -= size }
    return label
  }
  return String(value)
}

/** 外面套了几层列表（有序、无序都算）。 */
function listDepth(list: TreeNode) {
  let depth = -1
  for (let node: TreeNode | null = list; node; node = node.parent) if (node.name === 'OrderedList' || node.name === 'BulletList') depth++
  return depth
}

/** 序号按列表起始号加位置计算（和渲染出来的 Markdown 一致），层级按外面套了几层列表。 */
function ordinalOf(state: EditorState, mark: TreeNode) {
  const item = mark.parent!, list = item.parent!
  let position = 0
  for (let sibling = item.prevSibling; sibling; sibling = sibling.prevSibling) if (sibling.name === 'ListItem') position++
  const first = list.getChild('ListItem')?.getChild('ListMark')
  const start = first ? parseInt(state.sliceDoc(first.from, first.to), 10) : 1
  const depth = listDepth(list)
  const delimiter = state.sliceDoc(mark.to - 1, mark.to)
  return `${ordinalLabel(start + position, depth)}${delimiter}`
}

const CALLOUT = /^((?:\s*>)+\s*)\[!([a-zA-Z-]+)\][+-]?[ \t]*(.*)$/
const CALLOUT_KINDS: Record<string, [string, string]> = {
  note: ['info', '笔记'], info: ['info', '信息'], abstract: ['info', '摘要'], summary: ['info', '摘要'], todo: ['info', '待办'], question: ['info', '问题'], example: ['info', '示例'],
  tip: ['tip', '提示'], hint: ['tip', '提示'], success: ['tip', '完成'], check: ['tip', '完成'],
  warning: ['warning', '注意'], caution: ['warning', '注意'], attention: ['warning', '注意'], important: ['warning', '重要'],
  danger: ['danger', '危险'], error: ['danger', '错误'], bug: ['danger', '问题'], failure: ['danger', '失败'],
}

/** Obsidian 的 `> [!tip]` 写法：没写标题时用类型名，编辑态点击可直接填入并改名。 */
class CalloutTitleWidget extends WidgetType {
  constructor(readonly label: string) { super() }
  eq(other: CalloutTitleWidget) { return other.label === this.label }
  toDOM() {
    const title = document.createElement('span')
    title.className = 'cm-md-callout-title cm-md-callout-default'
    title.dataset.label = this.label
    title.textContent = this.label
    return title
  }
  ignoreEvent() { return false }
}

class CopyWidget extends WidgetType {
  constructor(readonly code: string) { super() }
  eq(other: CopyWidget) { return other.code === this.code }
  toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-md-copy'
    button.textContent = '复制'
    button.addEventListener('mousedown', event => event.preventDefault())
    button.addEventListener('click', () => {
      void Promise.resolve().then(() => navigator.clipboard.writeText(this.code))
        .then(() => { button.textContent = '已复制' }, () => { button.textContent = '复制失败' })
      setTimeout(() => { button.textContent = '复制' }, 1600)
    })
    return button
  }
  ignoreEvent() { return true }
}

class OrdinalWidget extends WidgetType {
  constructor(readonly label: string) { super() }
  eq(other: OrdinalWidget) { return other.label === this.label }
  toDOM() {
    const mark = document.createElement('span')
    mark.className = 'cm-md-ordinal'
    mark.textContent = this.label
    return mark
  }
}

/** 无序列表按层级换标记：实心圆 → 空心圆 → 小方块，第四层起循环。 */
export const BULLETS = ['•', '◦', '▪']

class BulletWidget extends WidgetType {
  constructor(readonly depth: number) { super() }
  eq(other: BulletWidget) { return other.depth % 3 === this.depth % 3 }
  toDOM() {
    const bullet = document.createElement('span')
    bullet.className = 'cm-md-bullet'
    bullet.dataset.level = String(this.depth % 3)
    bullet.textContent = BULLETS[this.depth % 3]
    return bullet
  }
}

type TaskState = 'todo' | 'done' | 'canceled'

const TASK_LABEL: Record<TaskState, string> = {
  todo: '未完成，点击标记完成',
  done: '已完成，点击标记放弃',
  canceled: '已放弃，点击恢复未完成',
}

class TaskWidget extends WidgetType {
  constructor(readonly state: TaskState) { super() }
  eq(other: TaskWidget) { return other.state === this.state }
  toDOM() {
    const box = document.createElement('span')
    box.className = 'cm-md-task'
    box.dataset.state = this.state
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', this.state === 'done' ? 'true' : this.state === 'canceled' ? 'mixed' : 'false')
    box.setAttribute('aria-label', TASK_LABEL[this.state])
    return box
  }
  ignoreEvent() { return false }
}

type LocalImage = { scope: NonNullable<ReturnType<WikiHost['scope']>>; path: string }

/** 工作目录里的图片直接显示；网络图片和目录外的路径只显示占位，不自动加载。 */
class ImageWidget extends WidgetType {
  private controller?: AbortController
  constructor(readonly alt: string, readonly src: string, readonly local: LocalImage | null, readonly images: WikiImageCache) { super() }
  private get key() { return this.local ? JSON.stringify([this.local.scope.profile, this.local.scope.root, this.local.path]) : '' }
  eq(other: ImageWidget) { return other.alt === this.alt && other.src === this.src && other.key === this.key }
  toDOM(view: EditorView) {
    if (!this.local) return this.chip(/^https?:\/\//i.test(this.src) ? '网络图片不自动加载' : '图片')
    const wrap = document.createElement('span')
    wrap.className = 'cm-md-embed'
    const chip = this.chip('图片加载中')
    const note = chip.querySelector('small')!
    wrap.append(chip)
    const { scope, path } = this.local
    const key = this.key
    let source = this.images.get(key)
    if (!source) this.images.set(key, source = readLocalImage(scope, path))
    const controller = this.controller = new AbortController()
    void source.then(url => {
      if (controller.signal.aborted) return
      const image = document.createElement('img')
      image.alt = this.alt
      // 拖动由图片分栏处理，不要浏览器自带的拖图。
      image.draggable = false
      image.onload = () => {
        // 同一排里按宽高比分配宽度，使各图等高；单独一行时不受影响。
        if (image.naturalHeight) wrap.style.flexGrow = String(image.naturalWidth / image.naturalHeight)
        view.requestMeasure()
      }
      image.onerror = () => {
        if (controller.signal.aborted) return
        this.images.delete(key)
        note.textContent = '图片无法显示'
        wrap.replaceChildren(chip)
        view.requestMeasure()
      }
      image.src = url
      wrap.replaceChildren(image)
      view.requestMeasure()
    }).catch(cause => {
      this.images.delete(key)
      if (controller.signal.aborted) return
      note.textContent = cause instanceof Error && cause.message === 'outside' ? '目录外图片' : '图片读取失败'
      chip.title = `${this.src}${cause instanceof Error && cause.message ? `（${cause.message}）` : ''}`
    })
    return wrap
  }
  destroy() { this.controller?.abort() }
  private chip(labelText: string) {
    const chip = document.createElement('span')
    chip.className = 'cm-md-image'
    chip.title = this.src
    const label = document.createElement('small')
    label.textContent = labelText
    chip.append(label, document.createTextNode(this.alt || this.src || '未命名图片'))
    return chip
  }
  ignoreEvent() { return false }
}

/** 表格要整块替换（跨行），只能由状态字段提供。引用和列表里的表格连同行首前缀一起替换。 */
function buildTables(state: EditorState, hooks: TableHooks): DecorationSet {
  const focused = state.field(focusField, false) ?? false
  const skip = frontMatterEnd(state)
  const ranges: Range<Decoration>[] = []
  if (skip > 0) {
    const blockTo = state.doc.lineAt(skip - 1).to
    if (!editingFrontmatter(state, focused, 0, blockTo)) {
      const widget = FrontmatterWidget.from(state.sliceDoc(0, blockTo), state.readOnly)
      if (widget) ranges.push(Decoration.replace({ widget, block: true }).range(0, blockTo))
    }
  }
  syntaxTree(state).iterate({
    enter: node => {
      if (/^(Document|Blockquote|BulletList|OrderedList|ListItem)$/.test(node.name)) return
      if (node.name === 'BlockMath') {
        const line = state.doc.lineAt(node.from)
        const source = mathSource(state.sliceDoc(node.from, node.to))
        if (source && /^[ \t>]*$/.test(state.sliceDoc(line.from, node.from)) && state.doc.lineAt(node.to).to === node.to && !editingMath(state, focused, node.from, node.to)) {
          ranges.push(Decoration.replace({ widget: new MathWidget(source, true), block: true }).range(line.from, node.to))
        }
        return false
      }
      if (node.name === 'Table' && node.from >= skip) {
        const line = state.doc.lineAt(node.from)
        if (/^[ \t>]*$/.test(state.sliceDoc(line.from, node.from)) && state.doc.lineAt(node.to).to === node.to) {
          const widget = TableWidget.from(state.sliceDoc(line.from, node.to), state.readOnly, hooks)
          if (widget) ranges.push(Decoration.replace({ widget, block: true }).range(line.from, node.to))
        }
      }
      return false
    },
  })
  return Decoration.set(ranges)
}

const tableField = (hooks: TableHooks) => StateField.define<DecorationSet>({
  create: state => buildTables(state, hooks),
  update: (decorations, transaction) =>
    transaction.docChanged
      || transaction.selection !== undefined
      || transaction.startState.field(focusField, false) !== transaction.state.field(focusField, false)
      || transaction.startState.readOnly !== transaction.state.readOnly
      || syntaxTree(transaction.state) !== syntaxTree(transaction.startState)
      ? buildTables(transaction.state, hooks) : decorations,
  provide: field => EditorView.decorations.from(field),
})

const textOf = (state: EditorState, node: TreeNode | null) => node ? state.sliceDoc(node.from, node.to) : ''

function inFence(state: EditorState, pos: number) {
  for (let node: TreeNode | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
  return false
}

/** units 收集文件引用的整体范围，光标不能停在里面。 */
function buildInline(view: EditorView, wiki: WikiHost, images: WikiImageCache, path: string | undefined, units: Range<Decoration>[]): DecorationSet {
  const { state } = view
  const { doc } = state
  const skip = frontMatterEnd(state)
  const ranges: Range<Decoration>[] = []
  const { from: viewFrom, to: viewTo } = view.viewport
  // 替换只能在一行之内。
  const hide = (from: number, to: number) => {
    if (to > from && doc.lineAt(from).number === doc.lineAt(to).number) ranges.push(hidden.range(from, to))
  }
  const eachLine = (from: number, to: number, decorate: (lineFrom: number, first: boolean, last: boolean) => void) => {
    const first = doc.lineAt(Math.max(from, viewFrom)).number
    const last = doc.lineAt(Math.min(to, viewTo)).number
    const start = doc.lineAt(from).number, end = doc.lineAt(to).number
    for (let number = first; number <= last; number++) decorate(doc.line(number).from, number === start, number === end)
  }
  // 链接：有类型的按引用样式加图标。
  const link = (from: number, to: number, kind: RefKind | null, attributes: Record<string, string>) => {
    if (kind) ranges.push(Decoration.widget({ widget: new RefIconWidget(kind, attributes), side: 1 }).range(from))
    ranges.push(markClass(kind ? 'cm-md-link ref' : 'cm-md-link', kind ? { ...attributes, 'data-ref': kind } : attributes).range(from, to))
  }
  const spaceAfter = (pos: number) => /[ \t]/.test(doc.sliceString(pos, pos + 1)) ? 1 : 0
  const spaceBefore = (pos: number) => /[ \t]/.test(doc.sliceString(pos - 1, pos)) ? 1 : 0

  if (skip > 0 && viewFrom < skip) eachLine(0, skip - 1, lineFrom => ranges.push(lineClass('cm-md-frontmatter').range(lineFrom)))

  syntaxTree(state).iterate({
    from: viewFrom,
    to: viewTo,
    enter: ref => {
      const { name, from, to } = ref
      if (name === 'Document') return
      if (from < skip) return false
      const node = ref.node
      const parent = node.parent?.name ?? ''

      // 只有 `#` 标题：解析时已经去掉 `-`/`=` 下划线式标题（见 markdown-syntax）。
      const heading = /^ATXHeading(\d)$/.exec(name)
      if (heading) {
        eachLine(from, to, lineFrom => ranges.push(lineClass(`cm-md-h${heading[1]}`).range(lineFrom)))
        return
      }

      switch (name) {
        case 'ListItem': {
          // 层级缩进由行样式给，源码里的前导空格收起。子列表的行由它们自己处理。
          const depth = listDepth(node.parent!)
          const child = node.getChild('BulletList') ?? node.getChild('OrderedList')
          const end = child ? Math.max(from, doc.lineAt(child.from).from - 1) : to
          eachLine(from, end, (lineFrom, first) => {
            const line = doc.lineAt(lineFrom)
            if (!first && inFence(state, line.from)) return
            ranges.push(Decoration.line({ class: first ? 'cm-md-li' : 'cm-md-li-more', attributes: { style: `--md-depth:${depth}` } }).range(line.from))
            const indent = /^[ \t]*/.exec(line.text)![0].length
            if (indent) hide(line.from, line.from + indent)
          })
          return
        }
        case 'HeaderMark':
          // 行首 `#` 只在后面已经有空格时收起，正在输入的 `#` 先保留，避免字符刚打出就消失。
          if (from === node.parent!.from) { if (spaceAfter(to)) hide(from, to + 1) }
          else hide(from - spaceBefore(from), to)
          return
        case 'EmphasisMark':
        case 'StrikethroughMark':
          hide(from, to)
          return
        case 'Escape':
          hide(from, from + 1)
          return
        case 'InlineMath': {
          const source = mathSource(textOf(state, node))
          if (source && !editingMath(state, state.field(focusField), from, to)) {
            ranges.push(Decoration.replace({ widget: new MathWidget(source, false), math: true }).range(from, to))
          }
          return false
        }
        case 'BlockMath':
          // 整块公式由 tableField 渲染；这里只保留正在编辑时的源码。
          return false
        case 'InlineCode':
          ranges.push(markClass('cm-md-code').range(from, to))
          for (const mark of node.getChildren('CodeMark')) hide(mark.from, mark.to)
          return false
        case 'Blockquote': {
          const head = doc.lineAt(from)
          const match = CALLOUT.exec(head.text)
          if (!match) { eachLine(from, to, lineFrom => ranges.push(lineClass('cm-md-quote').range(lineFrom))); return }
          const [, prefix, type, title] = match
          const [kind, label] = CALLOUT_KINDS[type.toLowerCase()] ?? ['info', type]
          eachLine(from, to, (lineFrom, first, last) => ranges.push(lineClass(
            `cm-md-callout cm-md-callout-${kind}${first ? ' cm-md-callout-start' : ''}${last ? ' cm-md-callout-end' : ''}`,
          ).range(lineFrom)))
          const start = head.from + prefix.length
          if (head.from >= viewFrom && head.from <= viewTo) {
            if (title) {
              hide(start, head.to - title.length)
              ranges.push(markClass('cm-md-callout-title').range(head.to - title.length, head.to))
            } else ranges.push(Decoration.replace({ widget: new CalloutTitleWidget(label) }).range(start, head.to))
          }
          return
        }
        case 'QuoteMark':
          hide(from, to + spaceAfter(to))
          return
        case 'ListMark': {
          const task = node.nextSibling?.name === 'Task'
          const afterMark = to + spaceAfter(to)
          const canceledTask = !task && node.parent?.parent?.name === 'BulletList'
            && spaceAfter(to) > 0
            && /^\[-\](?:[ \t]|$)/.test(doc.sliceString(afterMark, Math.min(doc.length, afterMark + 4)))
          // 标记后还没打空格时保持原样，避免正在输入的字符消失。
          if (task) hide(from, afterMark)
          else if (canceledTask) {
            hide(from, afterMark)
            const markerTo = afterMark + 3
            ranges.push(Decoration.replace({ widget: new TaskWidget('canceled') }).range(afterMark, markerTo))
            const para = node.nextSibling
            if (para && para.to > markerTo) ranges.push(markClass('cm-md-task-canceled').range(markerTo, para.to))
          } else if (node.parent?.parent?.name === 'BulletList') {
            if (spaceAfter(to)) ranges.push(Decoration.replace({ widget: new BulletWidget(listDepth(node.parent.parent)) }).range(from, to + 1))
          } else if (node.parent?.parent?.name === 'OrderedList') {
            if (spaceAfter(to)) ranges.push(Decoration.replace({ widget: new OrdinalWidget(ordinalOf(state, node)) }).range(from, to + 1))
          }
          return
        }
        case 'TaskMarker': {
          const checked = /x/i.test(textOf(state, node))
          ranges.push(Decoration.replace({ widget: new TaskWidget(checked ? 'done' : 'todo') }).range(from, to))
          const task = node.parent
          if (checked && task && task.to > to) ranges.push(markClass('cm-md-task-done').range(to, task.to))
          return
        }
        case 'Link': {
          const marks = node.getChildren('LinkMark')
          const url = node.getChild('URL')
          // 只有 [文字] 没有地址的写法可能只是普通方括号，保持原样。
          if (!url || marks.length < 2) return
          const textFrom = marks[0].to, textTo = marks[1].from
          if (textTo <= textFrom) return false
          const href = textOf(state, url).replace(/^<|>$/g, '')
          // 标题 "id:编号" 是文档的稳定编号；路径过期时用它找回。
          const title = node.getChild('LinkTitle')
          const id = title ? linkId(textOf(state, title).slice(1, -1)) : undefined
          link(textFrom, textTo, linkRefKind(href), id ? { 'data-md-href': href, 'data-md-id': id } : { 'data-md-href': href })
          if (isFileReference(href)) units.push(markClass('cm-md-unit').range(from, to))
          hide(from, textFrom)
          hide(textTo, to)
          return
        }
        case 'Image': {
          const marks = node.getChildren('LinkMark')
          const url = node.getChild('URL')
          // 只有 `![文字]` 没有地址（包括 Obsidian `![[...]]`）时按普通文本保留原样。
          if (!url || marks.length < 2 || doc.lineAt(from).number !== doc.lineAt(to).number) return false
          const alt = state.sliceDoc(marks[0].to, marks[1].from)
          const src = textOf(state, url).replace(/^<|>$/g, '')
          const hash = src.indexOf('#')
          const rawPath = hash < 0 ? src : src.slice(0, hash)
          const viewName = hash < 0 ? '' : decodePercent(src.slice(hash + 1))
          const scope = wiki.scope()
          const target = path && scope ? markdownLinkTarget(rawPath, path) : null
          const isDatabase = target
            ? target.kind === 'file' && /\.dbase$/i.test(target.path)
            : !/^[a-z][a-z0-9+.-]*:/i.test(rawPath) && /\.dbase$/i.test(rawPath)
          if (isDatabase) {
            const localPath = scope && target?.kind === 'file' && insideRoot(scope, target.path) ? target.path : null
            ranges.push(Decoration.replace({ widget: new BaseEmbedWidget(alt || rawPath, localPath, viewName, wiki) }).range(from, to))
            return false
          }
          const imageTarget = path && scope ? markdownLinkTarget(src, path) : null
          const local = scope && imageTarget?.kind === 'file' && insideRoot(scope, imageTarget.path) ? { scope, path: imageTarget.path } : null
          ranges.push(Decoration.replace({ widget: new ImageWidget(alt, src, local, images) }).range(from, to))
          return false
        }
        case 'Autolink':
          for (const mark of node.getChildren('LinkMark')) hide(mark.from, mark.to)
          return
        case 'URL':
          if (parent === 'Link' || parent === 'Image' || parent === 'LinkReference') return
          ranges.push(markClass('cm-md-link', { 'data-md-href': textOf(state, node) }).range(from, to))
          return
        case 'HorizontalRule':
          ranges.push(lineClass('cm-md-hr').range(doc.lineAt(from).from))
          hide(from, to)
          return
        case 'FencedCode':
        case 'CodeBlock':
          eachLine(from, to, (lineFrom, first, last) => ranges.push(lineClass(
            `cm-md-codeblock${first ? ' cm-md-codeblock-start' : ''}${last ? ' cm-md-codeblock-end' : ''}`,
          ).range(lineFrom)))
          if (name === 'FencedCode' && from >= viewFrom) {
            const code = node.getChildren('CodeText').map(part => state.sliceDoc(part.from, part.to)).join('')
            if (code) ranges.push(Decoration.widget({ widget: new CopyWidget(code), side: 1 }).range(doc.lineAt(from).to))
          }
          // 围栏还没闭合时（正在输入 ```）保留标记。
          if (node.getChildren('CodeMark').length > 1) for (const mark of node.getChildren('CodeMark')) hide(mark.from, mark.to)
          for (const info of node.getChildren('CodeInfo')) ranges.push(markClass('cm-md-code-info').range(info.from, info.to))
          return false
        case 'Table':
          // 由 tableField 渲染成可编辑表格；无法整块替换的少数写法才按这个样式显示源码。
          eachLine(from, to, lineFrom => ranges.push(lineClass('cm-md-table-source').range(lineFrom)))
          return false
        case 'HTMLBlock':
        case 'CommentBlock':
        case 'ProcessingInstructionBlock':
        case 'LinkReference':
          return false
      }
    },
  })
  // 空行单独标出来，排版上收窄。
  for (let number = doc.lineAt(viewFrom).number; number <= doc.lineAt(viewTo).number; number++) {
    const line = doc.line(number)
    if (!line.text.trim() && line.from >= skip && !inFence(state, line.from)) ranges.push(lineClass('cm-md-blank').range(line.from))
    else if (line.from >= skip && (mediaRow(state, number)?.length ?? 0) > 1) ranges.push(lineClass('cm-md-media-row').range(line.from))
  }
  return Decoration.set(ranges, true)
}

/** 本文里能直接显示的图片，按出现顺序；网络图片、目录外图片和 `.dbase` 嵌入不算。 */
function documentImages(state: EditorState, wiki: WikiHost, path: string | undefined, cache: WikiImageCache) {
  const found: (LightboxImage & { from: number })[] = []
  const scope = wiki.scope()
  if (!path || !scope) return found
  const skip = frontMatterEnd(state)
  ;(ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)).iterate({
    enter: ref => {
      if (ref.name !== 'Image' || ref.from < skip) return
      const url = ref.node.getChild('URL')
      const marks = ref.node.getChildren('LinkMark')
      if (!url || marks.length < 2) return false
      const src = textOf(state, url).replace(/^<|>$/g, '')
      const target = markdownLinkTarget(src, path)
      if (target?.kind !== 'file' || !insideRoot(scope, target.path) || /\.dbase$/i.test(target.path)) return false
      const key = JSON.stringify([scope.profile, scope.root, target.path])
      found.push({
        from: ref.from,
        alt: state.sliceDoc(marks[0].to, marks[1].from),
        load: () => {
          let source = cache.get(key)
          if (!source) {
            cache.set(key, source = readLocalImage(scope, target.path))
            source.catch(() => cache.delete(key))
          }
          return source
        },
      })
      return false
    },
  })
  return found
}

const inlinePreview = (wiki: WikiHost, path?: string) => ViewPlugin.fromClass(class {
  decorations!: DecorationSet
  atomic!: DecorationSet
  images: WikiImageCache = new Map()
  constructor(view: EditorView) {
    ;[this.decorations, this.atomic] = build(view, wiki, this.images, path)
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || update.selectionSet
      || update.startState.readOnly !== update.state.readOnly
      || update.startState.field(focusField) !== update.state.field(focusField)
      || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(wikiScopeChanged)))
      || syntaxTree(update.state) !== syntaxTree(update.startState)) {
      ;[this.decorations, this.atomic] = build(update.view, wiki, this.images, path)
    }
  }
}, {
  decorations: plugin => plugin.decorations,
  eventHandlers: {
    dblclick(event, view) {
      const element = event.target instanceof Element ? event.target.closest('.cm-md-embed:not(.base-embed-slot)') : null
      if (!element) return false
      const images = documentImages(view.state, wiki, path, this.images)
      const start = images.findIndex(image => image.from === view.posAtDOM(element))
      if (start < 0) return false
      event.preventDefault()
      openImageLightbox(images, start)
      return true
    },
  },
  // 光标整体跨过隐藏的标记，不停在中间。
  provide: plugin => EditorView.atomicRanges.of(view => view.plugin(plugin)?.atomic ?? Decoration.none),
})

/** 返回显示用的装饰，以及光标要整体跨过的范围：隐藏的标记、小部件和整个文件引用。 */
function build(view: EditorView, wiki: WikiHost, images: WikiImageCache, path?: string): [DecorationSet, DecorationSet] {
  const units: Range<Decoration>[] = []
  const decorations = buildInline(view, wiki, images, path, units)
  const atomic = units
  for (const cursor = decorations.iter(); cursor.value; cursor.next()) {
    if (cursor.value.point && cursor.to > cursor.from && !cursor.value.spec.math) atomic.push(cursor.value.range(cursor.from, cursor.to))
  }
  return [decorations, Decoration.set(atomic, true)]
}

const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')

/** 文内锚点：滚到同名标题。 */
function scrollToHeading(view: EditorView, fragment: string) {
  let wanted = fragment
  try { wanted = decodeURIComponent(fragment) } catch { /* 不是编码过的地址，按原文匹配 */ }
  for (let number = 1; number <= view.state.doc.lines; number++) {
    const line = view.state.doc.line(number)
    const heading = /^#{1,6}[ \t]+(.*?)[ \t#]*$/.exec(line.text)
    if (heading && slug(heading[1]) === slug(wanted)) {
      view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start' }) })
      return
    }
  }
}

function openPreviewLink(view: EditorView, options: MarkdownLivePreviewOptions, href: string, id?: string, openOptions?: { newTab?: boolean }) {
  if (href.startsWith('#')) scrollToHeading(view, href.slice(1))
  else if (id && openOptions) options.openLink(href, id, openOptions)
  else if (id) options.openLink(href, id)
  else if (openOptions) options.openLink(href, undefined, openOptions)
  else options.openLink(href)
}

/** 点复选框切换完成状态；链接在只读态或原子文件芯片上单击打开，普通文本链接在编辑态单击落光标、⌘/Ctrl+单击打开。 */
function previewEvents(options: MarkdownLivePreviewOptions) {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      const target = event.target instanceof Element ? event.target : null
      const box = target?.closest('.cm-md-task')
      if (box) {
        event.preventDefault()
        const writable = options.canToggleTask ? options.canToggleTask() : !view.state.readOnly
        if (!writable) return true
        const pos = view.posAtDOM(box)
        const marker = view.state.sliceDoc(pos, pos + 3)
        if (/^\[[ xX-]\]$/.test(marker)) {
          const next = marker[1] === ' ' ? 'x' : /x/i.test(marker[1]) ? '-' : ' '
          view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: next } })
        }
        return true
      }
      const calloutTitle = !view.state.readOnly && event.button === 0 ? target?.closest<HTMLElement>('.cm-md-callout-default') : null
      if (calloutTitle) {
        event.preventDefault()
        const label = calloutTitle.dataset.label ?? '提示'
        const line = view.state.doc.lineAt(view.posAtDOM(calloutTitle))
        const space = /[ \t]$/.test(line.text) ? '' : ' '
        const from = line.to + space.length
        view.dispatch({
          changes: { from: line.to, insert: `${space}${label}` },
          selection: { anchor: from, head: from + label.length },
          userEvent: 'input',
        })
        view.focus()
        return true
      }
      const open = event.button === 0
      const newTab = open && (event.altKey || event.shiftKey)
      const openOptions = newTab ? { newTab: true } : undefined
      const modOpen = open && (event.metaKey || event.ctrlKey)
      const link = open ? target?.closest('[data-md-href]') : null
      const ref = link?.getAttribute('data-ref') ?? null
      const fileRef = ref !== null && ref !== 'url'
      if (link && (view.state.readOnly || modOpen || newTab || fileRef)) {
        event.preventDefault()
        const href = link.getAttribute('data-md-href') ?? ''
        const id = link.getAttribute('data-md-id') ?? undefined
        openPreviewLink(view, options, href, id, openOptions)
        return true
      }
      return false
    },
  })
}

export function markdownLivePreview(options: MarkdownLivePreviewOptions): Extension {
  const cellExtensions = options.nested
    ? undefined
    : () => [
        markdownSyntax(),
        markdownLists,
        fileMention(options.path ?? '', options.path ? options.wiki.scope : () => undefined, undefined, options.docs, undefined, { inline: true }),
        markdownLivePreview({ ...options, nested: true }),
      ]
  return [
    focusField,
    EditorView.focusChangeEffect.of((_, focusing) => previewFocus(focusing)),
    EditorView.editorAttributes.of({ class: 'cm-md-live' }),
    inlinePreview(options.wiki, options.path),
    linkHover(options.wiki, options.path),
    options.nested ? [] : [
      tableField({
        ...options.table,
        cellExtensions,
        openLink: (view, href, id, openOptions) => openPreviewLink(view, options, href, id, openOptions),
      }),
      tableKeymap,
      tableSelection,
      markdownBlockHandle(),
      mediaRowDrag,
    ],
    markdownLiveEditing(focusField),
    previewEvents(options),
  ]
}

import { completionStatus } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { Annotation, EditorState, Prec, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, keymap, tooltips, ViewPlugin, WidgetType, type Command, type ViewUpdate } from '@codemirror/view'
import { markdownLists } from './markdown-lists'
import { renderCellContent, toggleCellTask } from './markdown-live-table-cell'
import { tableControls } from './markdown-live-table-controls'
import { markdownHighlight, markdownSyntax } from './markdown-syntax'
import { cellEditText, insertRow, parseTable, setCell, type Table, type TextChange } from './markdown-table'

/*
 * 实时预览里的可编辑表格：直接在格子里改，不切到源码。
 * 格子没有焦点时显示去掉标记的文字，有焦点时显示该格的 Markdown；每次输入只改文档里这一格。
 */

export type TableHooks = {
  save?: () => void
  composing?: (active: boolean) => void
  cellExtensions?: () => Extension
  openLink?: (view: EditorView, href: string, id?: string, options?: { newTab?: boolean }) => void
}

/** 每个已渲染表格当前对应的源码与容器。 */
const rendered = new WeakMap<HTMLElement, { text: string; table: Table }>()
const boxes = new WeakMap<HTMLElement, HTMLElement>()
type ActiveCellEditor = { cell: HTMLElement; row: number; column: number; editor: EditorView; destroy: () => void; selectAll: () => boolean }
const activeEditors = new WeakMap<HTMLElement, ActiveCellEditor>()
const pointerClicks = new WeakMap<HTMLElement, { x: number; y: number }>()
const fromOuter = Annotation.define<boolean>()

type Position = { row: number; column: number }
const positionOf = (cell: HTMLElement): Position => ({ row: Number(cell.dataset.row), column: Number(cell.dataset.column) })
const cellAt = (wrap: HTMLElement, row: number, column: number) => (boxes.get(wrap) ?? wrap).querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`)

function focusCell(wrap: HTMLElement, row: number, column: number) {
  const cell = cellAt(wrap, row, column)
  if (!cell) return false
  const active = activeEditors.get(wrap)
  if (active && active.cell === cell) {
    active.editor.focus()
    active.editor.dispatch({ selection: { anchor: active.editor.state.doc.length } })
    return true
  }
  pointerClicks.delete(cell)
  cell.focus()
  return true
}

function wrapAt(view: EditorView, from: number) {
  return [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-table')].find(wrap => view.posAtDOM(wrap) === from)
}

/** 把焦点放进指定位置那张表的第一格（刚插入表格时用）。 */
export function focusTableAt(view: EditorView, from: number) {
  const wrap = wrapAt(view, from)
  if (wrap) focusCell(wrap, 0, 0)
}

/** 当前表格在文档里的位置；文档和渲染对不上时放弃操作。 */
function locate(view: EditorView, wrap: HTMLElement) {
  const data = rendered.get(wrap)
  if (!data || !wrap.isConnected) return null
  const from = view.posAtDOM(wrap)
  return view.state.sliceDoc(from, from + data.text.length) === data.text ? { ...data, from, to: from + data.text.length } : null
}

function apply(view: EditorView, from: number, changes: TextChange | TextChange[], userEvent: string) {
  const list = Array.isArray(changes) ? changes : [changes]
  view.dispatch({ changes: list.map(change => ({ from: from + change.from, to: from + change.to, insert: change.insert })), userEvent })
}

function commitValue(view: EditorView, wrap: HTMLElement, row: number, column: number, value: string) {
  const found = locate(view, wrap)
  if (!found || view.state.readOnly) return
  const change = setCell(found.table, row, column, value)
  if (change) apply(view, found.from, change, 'input.type')
}

/** 做一次增删行列，然后把焦点放回指定格子（行列数变化后表格会重新生成）。 */
function restructure(view: EditorView, wrap: HTMLElement, build: (found: NonNullable<ReturnType<typeof locate>>) => TextChange | TextChange[] | null, focus: Position) {
  const found = locate(view, wrap)
  if (!found || view.state.readOnly) return
  const changes = build(found)
  if (!changes || (Array.isArray(changes) && !changes.length)) return
  apply(view, found.from, changes, 'input')
  const next = wrapAt(view, found.from)
  if (next) focusCell(next, focus.row, focus.column)
}

/** 离开表格，把编辑器光标放到表格上方或下方的行。 */
function leave(view: EditorView, wrap: HTMLElement, direction: -1 | 1, createLine = false) {
  const found = locate(view, wrap)
  if (!found) return
  const { doc } = view.state
  let anchor = direction < 0 ? found.from - 1 : found.to + 1
  if (anchor < 0 || anchor > doc.length) {
    if (!createLine || view.state.readOnly) return
    const at = direction < 0 ? 0 : doc.length
    view.dispatch({ changes: { from: at, insert: '\n' }, userEvent: 'input' })
    anchor = direction < 0 ? 0 : view.state.doc.length
  }
  view.focus()
  view.dispatch({ selection: { anchor }, scrollIntoView: true })
}

function mountCellEditor(view: EditorView, wrap: HTMLElement, cell: HTMLElement, row: number, column: number, hooks: TableHooks) {
  const existing = activeEditors.get(wrap)
  if (existing?.cell === cell) return
  existing?.destroy()

  const source = rendered.get(wrap)?.table.rows[row]?.cells[column]?.source ?? ''
  const initialText = cellEditText(source)
  const click = pointerClicks.get(cell)
  pointerClicks.delete(cell)
  let composing = false
  let destroyed = false

  cell.replaceChildren()

  const edgeLine = (cellEditor: EditorView, direction: -1 | 1) => {
    const { doc, selection } = cellEditor.state
    const range = selection.main
    if (!range.empty) return false
    const line = doc.lineAt(range.head).number
    return direction < 0 ? line === 1 : line === doc.lines
  }

  const moveHorizontal = (step: -1 | 1) => {
    const found = locate(view, wrap)
    if (!found) return false
    const { columns, rows } = found.table
    const next = row * columns + column + step
    if (next < 0) leave(view, wrap, -1)
    else if (next < rows.length * columns) focusCell(wrap, Math.floor(next / columns), next % columns)
    else restructure(view, wrap, ({ text, table }) => insertRow(text, table, row), { row: row + 1, column: 0 })
    return true
  }

  const moveVertical = (cellEditor: EditorView, direction: -1 | 1) => {
    if (!edgeLine(cellEditor, direction)) return false
    if (!focusCell(wrap, row + direction, column)) leave(view, wrap, direction)
    return true
  }

  const destroy = () => {
    if (destroyed) return
    destroyed = true
    if (activeEditors.get(wrap)?.cell === cell) activeEditors.delete(wrap)
    if (composing) { composing = false; hooks.composing?.(false) }
    cellEditor.destroy()
  }

  const selectAllInCellOrTable = () => {
    const { main } = cellEditor.state.selection
    const length = cellEditor.state.doc.length
    if (length > 0 && (main.from !== 0 || main.to !== length)) {
      cellEditor.dispatch({ selection: { anchor: 0, head: length } })
      const selection = cell.ownerDocument.getSelection()
      if (selection) {
        const range = cell.ownerDocument.createRange()
        range.selectNodeContents(cellEditor.contentDOM)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      return true
    }
    const found = locate(view, wrap)
    if (!found) return false
    destroy()
    renderCell(view, wrap, cell, found.table.rows[row]?.cells[column]?.source ?? '', row, column, hooks)
    view.focus()
    view.dispatch({ selection: { anchor: found.from, head: found.to }, userEvent: 'select' })
    return true
  }

  const cellEditor = new EditorView({
    parent: cell,
    state: EditorState.create({
      doc: initialText,
      extensions: [
        history(),
        EditorView.lineWrapping,
        drawSelection(),
        tooltips({ parent: cell.ownerDocument.body, position: 'fixed' }),
        markdownHighlight,
        hooks.cellExtensions?.() ?? [markdownSyntax(), markdownLists],
        Prec.highest(keymap.of([
          { key: 'Mod-a', run: selectAllInCellOrTable },
          { key: 'Tab', run: target => completionStatus(target.state) === 'active' ? false : moveHorizontal(1) },
          { key: 'Shift-Tab', run: target => completionStatus(target.state) === 'active' ? false : moveHorizontal(-1) },
          { key: 'Mod-Enter', run: () => { if (!focusCell(wrap, row + 1, column)) leave(view, wrap, 1, true); return true } },
          { key: 'Mod-s', preventDefault: true, run: () => { commitValue(view, wrap, row, column, cellEditor.state.doc.toString()); hooks.save?.(); return true } },
          { key: 'Escape', run: target => { if (completionStatus(target.state) !== null) return false; if (wrap.classList.contains('is-fullscreen')) { cellEditor.contentDOM.blur(); return true } leave(view, wrap, 1, true); return true } },
          { key: 'ArrowUp', run: target => completionStatus(target.state) === 'active' ? false : moveVertical(target, -1) },
          { key: 'ArrowDown', run: target => completionStatus(target.state) === 'active' ? false : moveVertical(target, 1) },
        ])),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of(update => {
          if (destroyed || !update.docChanged || composing) return
          if (update.transactions.some(transaction => transaction.annotation(fromOuter))) return
          commitValue(view, wrap, row, column, update.state.doc.toString())
        }),
        EditorView.domEventHandlers({
          compositionstart: () => { composing = true; hooks.composing?.(true) },
          compositionend: () => {
            composing = false
            hooks.composing?.(false)
            commitValue(view, wrap, row, column, cellEditor.state.doc.toString())
          },
          blur: () => {
            if (destroyed) return
            const finalValue = cellEditor.state.doc.toString()
            destroy()
            commitValue(view, wrap, row, column, finalValue)
            const latestSource = rendered.get(wrap)?.table.rows[row]?.cells[column]?.source ?? ''
            renderCell(view, wrap, cell, latestSource, row, column, hooks)
            view.requestMeasure()
            hooks.save?.()
          },
        }),
      ],
    }),
  })

  activeEditors.set(wrap, { cell, row, column, editor: cellEditor, destroy, selectAll: selectAllInCellOrTable })
  cellEditor.focus()
  const pos = click ? cellEditor.posAtCoords(click) : null
  cellEditor.dispatch({ selection: { anchor: pos ?? initialText.length } })
  view.requestMeasure()
}

function buildCell(view: EditorView, wrap: HTMLElement, tag: 'th' | 'td', row: number, column: number, hooks: TableHooks) {
  const outer = document.createElement(tag)
  const cell = document.createElement('div')
  cell.className = 'cm-md-cell'
  cell.dataset.row = String(row)
  cell.dataset.column = String(column)
  cell.setAttribute('aria-label', row ? `第 ${row} 行第 ${column + 1} 列` : `表头第 ${column + 1} 列`)
  cell.setAttribute('role', 'textbox')
  if (!view.state.readOnly) {
    cell.tabIndex = 0
    cell.addEventListener('mousedown', event => {
      if (event.button === 0) pointerClicks.set(cell, { x: event.clientX, y: event.clientY })
    })
    cell.addEventListener('focus', () => {
      if (activeEditors.get(wrap)?.cell === cell) return
      mountCellEditor(view, wrap, cell, row, column, hooks)
    })
    cell.addEventListener('keydown', event => {
      if (event.defaultPrevented) return
      const mod = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? event.metaKey : event.ctrlKey
      if (mod && event.key.toLowerCase() === 'a') {
        const active = activeEditors.get(wrap)
        if (active?.cell === cell && active.selectAll()) event.preventDefault()
      }
    })
    // 点格子的留白处也进入编辑。
    outer.addEventListener('mousedown', event => {
      if (event.target !== outer) return
      event.preventDefault()
      focusCell(wrap, row, column)
    })
  }
  outer.append(cell)
  return outer
}

/** 每张表的控件清理函数与全屏状态。 */
const controls = new WeakMap<HTMLElement, { setFullscreen: (next: boolean) => void; destroy: () => void }>()
const fullscreenPos = new WeakMap<EditorView, number>()

function install(view: EditorView, wrap: HTMLElement, box: HTMLElement, element: HTMLTableElement, readOnly: boolean) {
  const controller = tableControls(wrap, box, element, {
    current: () => locate(view, wrap),
    apply: change => {
      const found = locate(view, wrap)
      if (found && !view.state.readOnly) apply(view, found.from, change, 'input')
    },
    undo: redoInstead => { (redoInstead ? redo : undo)(view) },
    readOnly,
    onFullscreenChange: active => {
      if (!active) { fullscreenPos.delete(view); return }
      const found = locate(view, wrap)
      if (found) fullscreenPos.set(view, found.from)
    },
  })
  controls.set(wrap, controller)
  if (fullscreenPos.has(view)) {
    queueMicrotask(() => {
      if (!wrap.isConnected) return
      const activeFrom = fullscreenPos.get(view)
      if (activeFrom !== undefined && view.posAtDOM(wrap) === activeFrom) controller.setFullscreen(true)
    })
  }
}

function renderCell(view: EditorView, wrap: HTMLElement, cell: HTMLElement, source: string, row: number, column: number, hooks: TableHooks) {
  renderCellContent(cell, source, {
    readOnly: view.state.readOnly,
    onOpenLink: hooks.openLink ? (href, id, openOptions) => hooks.openLink!(view, href, id, openOptions) : undefined,
    onToggleTask: (lineIndex, nextChecked) => {
      const found = locate(view, wrap)
      if (!found || view.state.readOnly) return
      const currentSource = found.table.rows[row]?.cells[column]?.source ?? ''
      const next = toggleCellTask(currentSource, lineIndex, nextChecked)
      if (!next) return
      const change = setCell(found.table, row, column, cellEditText(next))
      if (!change) return
      apply(view, found.from, change, 'input')
      hooks.save?.()
    },
  })
}

function fill(view: EditorView, wrap: HTMLElement, table: Table, hooks: TableHooks) {
  const active = activeEditors.get(wrap)
  for (const cell of (boxes.get(wrap) ?? wrap).querySelectorAll<HTMLElement>('.cm-md-cell')) {
    const { row, column } = positionOf(cell)
    const source = table.rows[row]?.cells[column]?.source ?? ''
    const align = table.align[column] ?? ''
    cell.parentElement!.style.textAlign = align
    cell.classList.toggle('dc-cell', source.includes('<!--c:'))
    if (active && active.cell === cell) {
      const nextText = cellEditText(source)
      if (nextText !== active.editor.state.doc.toString().trim()) {
        active.editor.dispatch({
          changes: { from: 0, to: active.editor.state.doc.length, insert: nextText },
          selection: { anchor: nextText.length },
          annotations: fromOuter.of(true),
        })
      }
      continue
    }
    renderCell(view, wrap, cell, source, row, column, hooks)
  }
}

const shape = (wrap: HTMLElement) => `${wrap.dataset.rows}x${wrap.dataset.columns}:${wrap.dataset.readonly}`

export class TableWidget extends WidgetType {
  constructor(readonly text: string, readonly table: Table, readonly readOnly: boolean, readonly hooks: TableHooks) { super() }
  static from(text: string, readOnly: boolean, hooks: TableHooks) {
    const table = parseTable(text)
    return table && new TableWidget(text, table, readOnly, hooks)
  }
  private get shape() { return `${this.table.rows.length}x${this.table.columns}:${this.readOnly}` }
  eq(other: TableWidget) { return other.text === this.text && other.readOnly === this.readOnly }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-table'
    wrap.dataset.rows = String(this.table.rows.length)
    wrap.dataset.columns = String(this.table.columns)
    wrap.dataset.readonly = String(this.readOnly)
    rendered.set(wrap, { text: this.text, table: this.table })
    const element = document.createElement('table')
    const thead = document.createElement('thead')
    const tbody = document.createElement('tbody')
    this.table.rows.forEach((_, row) => {
      const tr = document.createElement('tr')
      for (let column = 0; column < this.table.columns; column++) tr.append(buildCell(view, wrap, row ? 'td' : 'th', row, column, this.hooks))
      ;(row ? tbody : thead).append(tr)
    })
    element.append(thead, tbody)
    const box = document.createElement('div')
    box.className = 'cm-md-table-box'
    box.append(element)
    boxes.set(wrap, box)
    wrap.append(box)
    install(view, wrap, box, element, this.readOnly)
    fill(view, wrap, this.table, this.hooks)
    return wrap
  }
  updateDOM(wrap: HTMLElement, view: EditorView) {
    if (shape(wrap) !== this.shape) return false
    rendered.set(wrap, { text: this.text, table: this.table })
    fill(view, wrap, this.table, this.hooks)
    return true
  }
  destroy(wrap: HTMLElement) { activeEditors.get(wrap)?.destroy(); controls.get(wrap)?.destroy() }
  /** 表格里的键鼠和输入事件由单元格自己处理。 */
  ignoreEvent() { return true }
}

/** 编辑器光标从上下方向进入表格时落到格子里，而不是露出源码；相邻处的删除键也不破坏表格。 */
function enter(direction: -1 | 1, deleting: boolean, horizontal: boolean): Command {
  return view => {
    const { state } = view
    const range = state.selection.main
    if (!range.empty) return false
    const line = state.doc.lineAt(range.head)
    if (horizontal && range.head !== (direction < 0 ? line.from : line.to)) return false
    const number = line.number + direction
    if (number < 1 || number > state.doc.lines) return false
    const target = state.doc.line(number)
    for (const wrap of view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-table')) {
      const found = locate(view, wrap)
      if (!found || state.readOnly || target.from < found.from || target.from > found.to) continue
      // 当前行是空行时，删除键照常删掉这个空行。
      if (deleting && !line.length) return false
      return direction < 0
        ? focusCell(wrap, found.table.rows.length - 1, found.table.columns - 1)
        : focusCell(wrap, 0, 0)
    }
    return false
  }
}

export const tableKeymap: Extension = Prec.high(keymap.of([
  { key: 'ArrowUp', run: enter(-1, false, false) },
  { key: 'ArrowDown', run: enter(1, false, false) },
  { key: 'ArrowLeft', run: enter(-1, false, true) },
  { key: 'ArrowRight', run: enter(1, false, true) },
  { key: 'Backspace', run: enter(-1, true, true) },
  { key: 'Delete', run: enter(1, true, true) },
]))

/** 表格是整块小部件，浏览器选区底色盖不到格子上，被选区完整覆盖时单独标出。 */
export const tableSelection: Extension = ViewPlugin.fromClass(class {
  constructor(view: EditorView) { this.mark(view) }
  update(update: ViewUpdate) { if (update.selectionSet || update.docChanged || update.viewportChanged || update.focusChanged) this.mark(update.view) }
  mark(view: EditorView) {
    // 等本次更新写完 DOM 再读位置。
    view.requestMeasure({
      key: this,
      read: () => [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-table')].map(wrap => {
        const data = rendered.get(wrap)
        const from = view.posAtDOM(wrap)
        const { main } = view.state.selection
        return { wrap, selected: Boolean(data && !main.empty && main.from <= from && main.to >= from + data.text.length) }
      }),
      write: found => { for (const { wrap, selected } of found) wrap.classList.toggle('is-selected', selected) },
    })
  }
})

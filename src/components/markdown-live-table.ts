import { redo, undo } from '@codemirror/commands'
import { Prec, type Extension } from '@codemirror/state'
import { EditorView, keymap, ViewPlugin, WidgetType, type Command, type ViewUpdate } from '@codemirror/view'
import { withoutComments } from '../features/doc-comments/reading'
import { wikiParts } from './markdown-live-wiki'
import { tableControls } from './markdown-live-table-controls'
import { cellEditText, insertRow, parseTable, setCell, type Table, type TextChange } from './markdown-table'

/*
 * 实时预览里的可编辑表格：直接在格子里改，不切到源码。
 * 格子没有焦点时显示去掉标记的文字，有焦点时显示该格的 Markdown；每次输入只改文档里这一格。
 */

export type TableHooks = { save?: () => void; composing?: (active: boolean) => void }

/** 非编辑态的单元格文字：去掉常见的行内标记和转义。 */
function cellText(source: string) {
  // 文内批注标记不显示；聚焦单元格时仍给出带标记的原文。
  return withoutComments(source)
    .replace(/!?\[\[[^[\]\n]+\]\]/g, wiki => wikiParts(wiki).label)
    .replace(/\\\|/g, '|')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/([*_])(.+?)\1/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, '$1')
}

/** 每个已渲染表格当前对应的源码；事件发生时据此定位，避免用到过期位置。 */
const rendered = new WeakMap<HTMLElement, { text: string; table: Table }>()
const composingCells = new WeakSet<HTMLElement>()

type Position = { row: number; column: number }
const positionOf = (cell: HTMLElement): Position => ({ row: Number(cell.dataset.row), column: Number(cell.dataset.column) })
const cellAt = (wrap: HTMLElement, row: number, column: number) => wrap.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`)

function caretToEnd(cell: HTMLElement) {
  const selection = cell.ownerDocument.getSelection()
  if (!selection) return
  const range = cell.ownerDocument.createRange()
  range.selectNodeContents(cell)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

function focusCell(wrap: HTMLElement, row: number, column: number) {
  const cell = cellAt(wrap, row, column)
  if (!cell) return false
  cell.focus()
  caretToEnd(cell)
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

function commit(view: EditorView, wrap: HTMLElement, cell: HTMLElement) {
  const found = locate(view, wrap)
  if (!found || view.state.readOnly) return
  const { row, column } = positionOf(cell)
  const change = setCell(found.table, row, column, cell.textContent ?? '')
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

/** 第一次选中格子里的文字；已经全选（或格子是空的）时返回 false，交给上一级。 */
function selectCellText(cell: HTMLElement) {
  const text = cell.textContent ?? ''
  const selection = cell.ownerDocument.getSelection()
  if (!text || !selection || selection.toString() === text) return false
  const range = cell.ownerDocument.createRange()
  range.selectNodeContents(cell)
  selection.removeAllRanges()
  selection.addRange(range)
  return true
}

/** 选中整张表：焦点回到编辑器，之后删除、复制和继续扩大选区都按文档处理。 */
function selectTable(view: EditorView, wrap: HTMLElement) {
  const found = locate(view, wrap)
  if (!found) return
  view.focus()
  view.dispatch({ selection: { anchor: found.from, head: found.to }, userEvent: 'select' })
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

const isMac = () => /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)

function onKeydown(event: KeyboardEvent, view: EditorView, wrap: HTMLElement, cell: HTMLElement, hooks: TableHooks) {
  if (event.isComposing || composingCells.has(cell)) return
  const found = locate(view, wrap)
  if (!found) return
  const { row, column } = positionOf(cell)
  const { columns, rows } = found.table
  const mod = event.metaKey || event.ctrlKey
  const key = event.key.toLowerCase()
  const handled = () => event.preventDefault()
  // 全选只认本系统的修饰键，macOS 的 Ctrl+A 留给“到行首”。
  if ((isMac() ? event.metaKey : event.ctrlKey) && key === 'a') { handled(); if (!selectCellText(cell)) selectTable(view, wrap) }
  else if (mod && key === 's') { handled(); commit(view, wrap, cell); hooks.save?.() }
  else if (mod && (key === 'z' || key === 'y')) { handled(); (key === 'y' || event.shiftKey ? redo : undo)(view) }
  else if (event.key === 'Escape') { handled(); leave(view, wrap, 1, true) }
  else if (event.key === 'Tab') {
    handled()
    const next = row * columns + column + (event.shiftKey ? -1 : 1)
    if (next < 0) leave(view, wrap, -1)
    else if (next < rows.length * columns) focusCell(wrap, Math.floor(next / columns), next % columns)
    else restructure(view, wrap, ({ text, table }) => insertRow(text, table, row), { row: row + 1, column: 0 })
  } else if (event.key === 'Enter') {
    handled()
    if (!focusCell(wrap, row + 1, column)) leave(view, wrap, 1, true)
  } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !mod && !event.shiftKey && !event.altKey) {
    const direction = event.key === 'ArrowUp' ? -1 : 1
    handled()
    if (!focusCell(wrap, row + direction, column)) leave(view, wrap, direction)
  }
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
    cell.setAttribute('contenteditable', 'plaintext-only')
    cell.tabIndex = 0
    cell.spellcheck = false
    cell.addEventListener('focus', () => {
      const source = rendered.get(wrap)?.table.rows[row]?.cells[column]?.source ?? ''
      const text = cellEditText(source)
      // 内容和显示一致时不替换节点，保留鼠标点中的光标位置。
      if (cell.textContent !== text) { cell.textContent = text; caretToEnd(cell) }
      view.requestMeasure()
    })
    cell.addEventListener('blur', () => {
      composingCells.delete(cell)
      commit(view, wrap, cell)
      cell.textContent = cellText(rendered.get(wrap)?.table.rows[row]?.cells[column]?.source ?? '')
      view.requestMeasure()
      hooks.save?.()
    })
    cell.addEventListener('compositionstart', () => { composingCells.add(cell); hooks.composing?.(true) })
    cell.addEventListener('compositionend', () => {
      composingCells.delete(cell)
      commit(view, wrap, cell)
      hooks.composing?.(false)
    })
    cell.addEventListener('input', event => {
      if (!composingCells.has(cell) && !(event as InputEvent).isComposing) commit(view, wrap, cell)
    })
    cell.addEventListener('keydown', event => onKeydown(event, view, wrap, cell, hooks))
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

/** 每张表的控件清理函数。 */
const controls = new WeakMap<HTMLElement, () => void>()

function install(view: EditorView, wrap: HTMLElement, box: HTMLElement, element: HTMLTableElement) {
  controls.set(wrap, tableControls(wrap, box, element, {
    current: () => locate(view, wrap),
    apply: change => {
      const found = locate(view, wrap)
      if (found && !view.state.readOnly) apply(view, found.from, change, 'input')
    },
    undo: redoInstead => { (redoInstead ? redo : undo)(view) },
  }))
}

function fill(wrap: HTMLElement, table: Table) {
  for (const cell of wrap.querySelectorAll<HTMLElement>('.cm-md-cell')) {
    const { row, column } = positionOf(cell)
    const source = table.rows[row]?.cells[column]?.source ?? ''
    const align = table.align[column] ?? ''
    cell.parentElement!.style.textAlign = align
    cell.classList.toggle('dc-cell', source.includes('<!--c:'))
    if (cell.ownerDocument.activeElement !== cell) cell.textContent = cellText(source)
    // 正在输入的格子只在文档与它不一致时（撤销、外部修改）改写。
    else if (!composingCells.has(cell) && cellEditText(source) !== (cell.textContent ?? '').trim()) {
      cell.textContent = cellEditText(source)
      caretToEnd(cell)
    }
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
    wrap.append(box)
    if (!this.readOnly) install(view, wrap, box, element)
    fill(wrap, this.table)
    return wrap
  }
  updateDOM(wrap: HTMLElement) {
    if (shape(wrap) !== this.shape) return false
    rendered.set(wrap, { text: this.text, table: this.table })
    fill(wrap, this.table)
    return true
  }
  destroy(wrap: HTMLElement) { controls.get(wrap)?.() }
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

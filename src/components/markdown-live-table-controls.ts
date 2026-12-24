import { cellEditText, clearCells, editColumns, editRows, moveItem, type CellRect, type Table, type TextChange } from './markdown-table'

/*
 * 表格上的鼠标操作：行列手柄（拖动排序、点击出菜单）、底部和右侧的加号、拖动框选多个格子。
 * 只负责界面；写文档交给调用方。
 */

export type TableHost = {
  /** 当前表格源码和解析结果；对不上时返回 null。 */
  current: () => { text: string; table: Table } | null
  /** 应用一次相对表格开头的改动。 */
  apply: (change: TextChange) => void
  undo: (redoInstead: boolean) => void
  readOnly?: boolean
  onFullscreenChange?: (active: boolean) => void
}

type Axis = 'row' | 'column'
const DRAG_THRESHOLD = 4

const ICONS = {
  up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M19 12l-7 7-7-7', left: 'M19 12H5M12 19l-7-7 7-7', right: 'M5 12h14M12 5l7 7-7 7',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', clear: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9 9l6 6M15 9l-6 6',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', plus: 'M12 5v14M5 12h14',
  maximize: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  minimize: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
  pin: 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
} as const

function svg(path: string) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
}

function element(tag: string, className: string, label?: string) {
  const node = document.createElement(tag)
  node.className = className
  if (label) { node.setAttribute('aria-label', label); node.title = label }
  if (tag === 'button') (node as HTMLButtonElement).type = 'button'
  return node
}

const cellOf = (target: EventTarget | null) => target instanceof Element ? target.closest('th, td')?.querySelector<HTMLElement>(':scope > .cm-md-cell') ?? null : null
const position = (cell: HTMLElement) => ({ row: Number(cell.dataset.row), column: Number(cell.dataset.column) })

/** 在 wrap 里装上操作控件，返回清理函数。box 是和表格同尺寸的定位容器。 */
export function tableControls(wrap: HTMLElement, box: HTMLElement, table: HTMLTableElement, host: TableHost) {
  let menu: { node: HTMLElement; close: () => void } | null = null
  let picked: CellRect | null = null
  let fullscreen = false
  const cells = () => [...table.querySelectorAll<HTMLElement>('.cm-md-cell')]

  const closeMenu = () => { menu?.close(); menu = null }

  // --- 全屏模态框查看/编辑 ----------------------------------------------------
  const fullscreenBtn = element('button', 'cm-md-table-fullscreen', '全屏') as HTMLButtonElement
  fullscreenBtn.innerHTML = svg(ICONS.maximize)
  fullscreenBtn.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })

  const modalBackdrop = element('div', 'cm-md-table-modal-backdrop')
  modalBackdrop.setAttribute('role', 'dialog')
  modalBackdrop.setAttribute('aria-modal', 'true')
  modalBackdrop.setAttribute('aria-label', '表格全屏视图')
  const modalDialog = element('div', 'cm-md-table-modal')
  const fullscreenBar = element('div', 'cm-md-table-fullscreen-bar')
  const fullscreenTitle = element('span', 'cm-md-table-fullscreen-title')
  const fullscreenActions = element('div', 'cm-md-table-fullscreen-actions')
  const stickyColBtn = element('button', 'cm-md-table-fullscreen-action', '固定首列') as HTMLButtonElement
  stickyColBtn.setAttribute('aria-pressed', 'false')
  stickyColBtn.innerHTML = `${svg(ICONS.pin)}<span>固定首列</span>`
  stickyColBtn.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
  const exitFullscreenBtn = element('button', 'cm-md-table-fullscreen-exit', '退出全屏') as HTMLButtonElement
  exitFullscreenBtn.innerHTML = `${svg(ICONS.minimize)}<span>退出全屏</span>`
  exitFullscreenBtn.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
  fullscreenActions.append(stickyColBtn, exitFullscreenBtn)
  fullscreenBar.append(fullscreenTitle, fullscreenActions)
  const modalBody = element('div', 'cm-md-table-modal-body')
  modalDialog.append(fullscreenBar, modalBody)
  modalBackdrop.append(modalDialog)

  let stickyCol = false
  stickyColBtn.addEventListener('click', event => {
    event.stopPropagation()
    stickyCol = !stickyCol
    stickyColBtn.setAttribute('aria-pressed', String(stickyCol))
    modalBody.classList.toggle('is-sticky-col', stickyCol)
  })

  const onFullscreenEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !fullscreen || menu) return
    event.preventDefault()
    event.stopPropagation()
    setFullscreen(false, true)
  }

  const mountModal = () => {
    wrap.style.minHeight = wrap.offsetHeight ? `${wrap.offsetHeight}px` : ''
    modalBody.append(box)
    document.body.append(modalBackdrop)
  }

  const unmountModal = () => {
    if (modalBackdrop.isConnected) modalBackdrop.remove()
    if (box.parentElement !== wrap) wrap.append(box)
    wrap.style.minHeight = ''
  }

  const setFullscreen = (next: boolean, notify = false) => {
    if (fullscreen === next) return
    fullscreen = next
    wrap.classList.toggle('is-fullscreen', next)
    fullscreenBtn.setAttribute('aria-label', next ? '退出全屏' : '全屏')
    fullscreenBtn.title = next ? '退出全屏' : '全屏'
    if (next) {
      const found = host.current()
      fullscreenTitle.textContent = found
        ? `表格 · ${found.table.rows.length} 行 × ${found.table.columns} 列`
        : '表格全屏'
      mountModal()
      document.addEventListener('keydown', onFullscreenEscape, true)
    } else {
      document.removeEventListener('keydown', onFullscreenEscape, true)
      unmountModal()
    }
    if (notify) host.onFullscreenChange?.(next)
  }

  modalBackdrop.addEventListener('mousedown', event => {
    if (event.target === modalBackdrop) {
      event.preventDefault()
      closeMenu()
      setFullscreen(false, true)
    }
  })

  fullscreenBtn.addEventListener('click', event => {
    event.stopPropagation()
    closeMenu()
    setFullscreen(!fullscreen, true)
  })
  exitFullscreenBtn.addEventListener('click', event => {
    event.stopPropagation()
    closeMenu()
    setFullscreen(false, true)
  })
  box.append(fullscreenBtn)

  const appendFullscreenItem = (node: HTMLElement) => {
    const button = element('button', 'cm-md-table-menu-item') as HTMLButtonElement
    button.setAttribute('role', 'menuitem')
    button.innerHTML = svg(fullscreen ? ICONS.minimize : ICONS.maximize)
    button.append(fullscreen ? '退出全屏' : '全屏')
    button.addEventListener('click', () => { closeMenu(); setFullscreen(!fullscreen, true) })
    node.append(button)
  }

  const showFloatingMenu = (node: HTMLElement, x: number, y: number, onDismiss?: () => void) => {
    document.body.append(node)
    node.style.left = `${Math.max(8, Math.min(x, window.innerWidth - node.offsetWidth - 8))}px`
    node.style.top = `${y + node.offsetHeight + 8 > window.innerHeight ? Math.max(8, y - node.offsetHeight - 4) : y + 4}px`
    const away = (event: Event) => { if (!node.contains(event.target as Node)) { closeMenu(); onDismiss?.() } }
    const keys = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(); onDismiss?.() } }
    document.addEventListener('mousedown', away, true)
    document.addEventListener('keydown', keys, true)
    window.addEventListener('wheel', away, true)
    menu = { node, close: () => {
      document.removeEventListener('mousedown', away, true)
      document.removeEventListener('keydown', keys, true)
      window.removeEventListener('wheel', away, true)
      node.remove()
    } }
    node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }

  box.addEventListener('contextmenu', event => {
    event.preventDefault()
    event.stopPropagation()
    closeMenu()
    const node = element('div', 'cm-md-table-menu')
    node.setAttribute('role', 'menu')
    node.setAttribute('aria-label', '表格操作')
    appendFullscreenItem(node)
    const cell = !host.readOnly ? cellOf(event.target) : null
    const found = cell ? host.current() : null
    if (cell && found) {
      const { row, column } = position(cell)
      const addItem = (label: string, icon: keyof typeof ICONS, build: (data: { text: string; table: Table }) => TextChange | null) => {
        const button = element('button', 'cm-md-table-menu-item') as HTMLButtonElement
        button.setAttribute('role', 'menuitem')
        button.innerHTML = svg(ICONS[icon])
        button.append(label)
        button.addEventListener('click', () => { closeMenu(); clearPick(); run(build) })
        node.append(button)
      }
      const empty = () => Array<string>(found.table.columns).fill('')
      addItem('在上面插入行', 'up', ({ text, table: parsed }) => editRows(text, parsed, all => { all.splice(row, 0, empty()) }))
      addItem('在下面插入行', 'down', ({ text, table: parsed }) => editRows(text, parsed, all => { all.splice(row + 1, 0, empty()) }))
      addItem('在左侧插入列', 'left', ({ text, table: parsed }) => editColumns(text, parsed, (line, blank) => { line.splice(column, 0, blank) }))
      addItem('在右侧插入列', 'right', ({ text, table: parsed }) => editColumns(text, parsed, (line, blank) => { line.splice(column + 1, 0, blank) }))
    }
    showFloatingMenu(node, event.clientX, event.clientY)
  })

  if (host.readOnly) {
    return {
      setFullscreen: (next: boolean) => setFullscreen(next, false),
      destroy: () => { closeMenu(); document.removeEventListener('keydown', onFullscreenEscape, true); unmountModal() },
    }
  }

  // --- 选中范围 --------------------------------------------------------------
  const paint = () => {
    for (const cell of cells()) {
      const { row, column } = position(cell)
      cell.parentElement!.classList.toggle('is-picked', Boolean(picked && row >= picked.top && row <= picked.bottom && column >= picked.left && column <= picked.right))
    }
  }
  const outside = (event: Event) => { if (!wrap.contains(event.target as Node) && !menu?.node.contains(event.target as Node)) clearPick() }
  const clearPick = () => {
    if (!picked) return
    picked = null
    paint()
    document.removeEventListener('mousedown', outside, true)
  }
  const pick = (rect: CellRect) => {
    if (!picked) document.addEventListener('mousedown', outside, true)
    picked = rect
    paint()
    // 焦点交给表格本身：删除、复制按框选范围处理。
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    document.getSelection()?.removeAllRanges()
    wrap.focus({ preventScroll: true })
    paint()
  }
  const span = (a: { row: number; column: number }, b: { row: number; column: number }): CellRect =>
    ({ top: Math.min(a.row, b.row), bottom: Math.max(a.row, b.row), left: Math.min(a.column, b.column), right: Math.max(a.column, b.column) })

  const copyText = () => {
    const found = host.current()
    if (!found || !picked) return ''
    const lines: string[] = []
    for (let row = picked.top; row <= picked.bottom; row++) {
      const values: string[] = []
      for (let column = picked.left; column <= picked.right; column++) values.push(cellEditText(found.table.rows[row]?.cells[column]?.source ?? ''))
      lines.push(values.join('\t'))
    }
    return lines.join('\n')
  }
  const run = (build: (found: { text: string; table: Table }) => TextChange | null) => {
    const found = host.current()
    const change = found && build(found)
    if (change) host.apply(change)
  }
  const clearPicked = () => { const rect = picked; if (rect) run(({ text, table: parsed }) => clearCells(text, parsed, rect)) }

  wrap.tabIndex = -1
  wrap.addEventListener('keydown', event => {
    if (event.target !== wrap || !picked) return
    const mod = event.metaKey || event.ctrlKey
    if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); clearPicked(); paint() }
    else if (event.key === 'Escape') { event.preventDefault(); clearPick() }
    else if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); host.undo(event.shiftKey); paint() }
  })
  for (const type of ['copy', 'cut'] as const) wrap.addEventListener(type, event => {
    if (event.target !== wrap || !picked) return
    event.preventDefault()
    ;(event as ClipboardEvent).clipboardData?.setData('text/plain', copyText())
    if (type === 'cut') { clearPicked(); paint() }
  })

  // 按下后拖到别的格子就进入框选；Shift 点击从当前格扩展。
  table.addEventListener('mousedown', event => {
    const start = cellOf(event.target)
    if (!start || event.button !== 0) return
    const active = document.activeElement instanceof HTMLElement && table.contains(document.activeElement) ? document.activeElement : null
    if (event.shiftKey && active && active !== start) { event.preventDefault(); pick(span(position(active), position(start))); return }
    clearPick()
    const over = (next: Event) => {
      const cell = cellOf(next.target)
      if (!cell || (cell === start && !picked)) return
      pick(span(position(start), position(cell)))
    }
    const up = () => { table.removeEventListener('mouseover', over); window.removeEventListener('mouseup', up) }
    table.addEventListener('mouseover', over)
    window.addEventListener('mouseup', up)
  })

  // --- 菜单 -------------------------------------------------------------------
  const lineRect = (axis: Axis, index: number): CellRect => {
    const found = host.current()!
    return axis === 'row'
      ? { top: index, bottom: index, left: 0, right: found.table.columns - 1 }
      : { top: 0, bottom: found.table.rows.length - 1, left: index, right: index }
  }
  const openMenu = (axis: Axis, index: number, anchor: HTMLElement) => {
    closeMenu()
    const found = host.current()
    if (!found) return
    pick(lineRect(axis, index))
    const node = element('div', 'cm-md-table-menu')
    node.setAttribute('role', 'menu')
    node.setAttribute('aria-label', axis === 'row' ? '行操作' : '列操作')
    const item = (label: string, icon: keyof typeof ICONS, build: (found: { text: string; table: Table }) => TextChange | null, disabled = false) => {
      const button = element('button', 'cm-md-table-menu-item') as HTMLButtonElement
      button.setAttribute('role', 'menuitem')
      button.disabled = disabled
      button.innerHTML = svg(ICONS[icon])
      button.append(label)
      button.addEventListener('click', () => { closeMenu(); clearPick(); run(build) })
      node.append(button)
    }
    const rows = (change: (rows: string[][]) => void) => ({ text, table: parsed }: { text: string; table: Table }) => editRows(text, parsed, change)
    const columns = (change: (cells: string[], blank: string) => void) => ({ text, table: parsed }: { text: string; table: Table }) => editColumns(text, parsed, change)
    const empty = () => Array<string>(found.table.columns).fill('')
    if (axis === 'row') {
      item('在上面插入', 'up', rows(all => { all.splice(index, 0, empty()) }))
      item('在下面插入', 'down', rows(all => { all.splice(index + 1, 0, empty()) }))
      item('创建副本', 'copy', rows(all => { all.splice(index + 1, 0, [...all[index]]) }))
      item('清除内容', 'clear', ({ text, table: parsed }) => clearCells(text, parsed, lineRect('row', index)))
      item('删除', 'trash', rows(all => { all.splice(index, 1) }), found.table.rows.length < 2)
    } else {
      item('在左侧插入', 'left', columns((line, blank) => { line.splice(index, 0, blank) }))
      item('在右侧插入', 'right', columns((line, blank) => { line.splice(index + 1, 0, blank) }))
      item('创建副本', 'copy', columns(line => { line.splice(index + 1, 0, line[index]) }))
      item('清除内容', 'clear', ({ text, table: parsed }) => clearCells(text, parsed, lineRect('column', index)))
      item('删除', 'trash', columns(line => { line.splice(index, 1) }), found.table.columns < 2)
    }
    appendFullscreenItem(node)
    const rect = anchor.getBoundingClientRect()
    showFloatingMenu(node, rect.left, rect.bottom, clearPick)
  }

  // --- 手柄与拖动排序 ----------------------------------------------------------
  const marker = element('div', 'cm-md-drop')
  marker.hidden = true
  const hovered = { row: 0, column: 0 }
  const handle = (axis: Axis) => {
    const node = element('button', `cm-md-handle is-${axis}`, axis === 'row' ? '拖动调整行顺序，点击打开行操作' : '拖动调整列顺序，点击打开列操作')
    node.tabIndex = -1
    node.hidden = true
    node.addEventListener('mousedown', event => {
      if (event.button !== 0) return
      event.preventDefault()
      closeMenu()
      const from = hovered[axis]
      const start = { x: event.clientX, y: event.clientY }
      let insertion: number | null = null
      let dragged = false
      const items = () => axis === 'row' ? [...table.rows] : [...table.rows[0].cells]
      const move = (next: MouseEvent) => {
        if (!dragged && Math.hypot(next.clientX - start.x, next.clientY - start.y) < DRAG_THRESHOLD) return
        if (!dragged) { dragged = true; pick(lineRect(axis, from)) }
        const rects = items().map(item => item.getBoundingClientRect())
        const at = axis === 'row' ? next.clientY : next.clientX
        const middle = (rect: DOMRect) => axis === 'row' ? rect.top + rect.height / 2 : rect.left + rect.width / 2
        const found = rects.findIndex(rect => at < middle(rect))
        insertion = found < 0 ? rects.length : found
        const origin = box.getBoundingClientRect()
        const edge = insertion < rects.length ? (axis === 'row' ? rects[insertion].top : rects[insertion].left) : (axis === 'row' ? rects.at(-1)!.bottom : rects.at(-1)!.right)
        marker.hidden = false
        marker.className = `cm-md-drop is-${axis}`
        marker.style.top = axis === 'row' ? `${edge - origin.top - 1}px` : '0'
        marker.style.left = axis === 'row' ? '0' : `${edge - origin.left - 1}px`
      }
      const up = () => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        marker.hidden = true
        if (!dragged) { openMenu(axis, from, node); return }
        clearPick()
        if (insertion === null) return
        const to = insertion > from ? insertion - 1 : insertion
        if (to === from) return
        run(({ text, table: parsed }) => axis === 'row'
          ? editRows(text, parsed, all => moveItem(all, from, to))
          : editColumns(text, parsed, line => moveItem(line, from, to)))
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    })
    return node
  }
  // --- 列宽拖动调整 ------------------------------------------------------------
  const colResizer = element('div', 'cm-md-col-resize', '拖动调整列宽，双击恢复默认')
  colResizer.setAttribute('role', 'separator')
  colResizer.setAttribute('aria-orientation', 'vertical')
  colResizer.hidden = true
  let resizingCol = 0
  let draggingCol = false
  let colWidths: number[] | null = null

  const applyColWidths = (widths: number[]) => {
    colWidths = widths
    let group = table.querySelector('colgroup')
    if (!group) {
      group = document.createElement('colgroup')
      table.prepend(group)
    }
    group.replaceChildren(...widths.map(width => {
      const col = document.createElement('col')
      col.style.width = `${width}px`
      return col
    }))
    table.style.tableLayout = 'fixed'
    table.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`
  }

  colResizer.addEventListener('mousedown', event => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    closeMenu()
    const headerCells = [...(table.rows[0]?.cells ?? [])]
    if (!headerCells.length) return
    const widths = colWidths && colWidths.length === headerCells.length
      ? [...colWidths]
      : headerCells.map(cell => Math.max(48, Math.round(cell.getBoundingClientRect().width)))
    const colIndex = Math.min(resizingCol, widths.length - 1)
    const startX = event.clientX
    const startWidth = widths[colIndex]
    draggingCol = true
    colResizer.classList.add('is-dragging')
    applyColWidths(widths)

    const onMove = (moveEvent: MouseEvent) => {
      widths[colIndex] = Math.max(48, Math.round(startWidth + (moveEvent.clientX - startX)))
      applyColWidths(widths)
      const targetCell = table.rows[0]?.cells[colIndex]
      if (targetCell) {
        colResizer.style.left = `${targetCell.offsetLeft + targetCell.offsetWidth - 3}px`
        colResizer.style.height = `${table.offsetHeight}px`
      }
    }
    const onUp = () => {
      draggingCol = false
      colResizer.classList.remove('is-dragging')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  })

  colResizer.addEventListener('dblclick', event => {
    event.preventDefault()
    event.stopPropagation()
    colWidths = null
    table.querySelector('colgroup')?.remove()
    table.style.tableLayout = ''
    table.style.width = ''
  })

  const rowHandle = handle('row')
  const columnHandle = handle('column')
  box.addEventListener('mouseover', event => {
    const cell = cellOf(event.target)
    if (!cell || draggingCol) return
    Object.assign(hovered, position(cell))
    const outer = cell.parentElement!
    rowHandle.hidden = false
    rowHandle.style.top = `${outer.offsetTop + outer.offsetHeight / 2}px`
    columnHandle.hidden = false
    columnHandle.style.left = `${outer.offsetLeft + outer.offsetWidth / 2}px`
    resizingCol = hovered.column
    colResizer.hidden = false
    colResizer.style.left = `${outer.offsetLeft + outer.offsetWidth - 3}px`
    colResizer.style.height = `${table.offsetHeight}px`
  })
  box.addEventListener('mouseleave', () => {
    rowHandle.hidden = true
    columnHandle.hidden = true
    if (!draggingCol) colResizer.hidden = true
  })

  // --- 末尾加号 ----------------------------------------------------------------
  const adder = (axis: Axis) => {
    const node = element('button', `cm-md-add is-${axis}`, axis === 'row' ? '在末尾添加行' : '在末尾添加列')
    node.innerHTML = svg(ICONS.plus)
    node.addEventListener('mousedown', event => event.preventDefault())
    node.addEventListener('click', () => {
      clearPick()
      run(({ text, table: parsed }) => axis === 'row'
        ? editRows(text, parsed, all => { all.push(Array<string>(parsed.columns).fill('')) })
        : editColumns(text, parsed, (line, blank) => { line.push(blank) }))
    })
    return node
  }

  box.append(rowHandle, columnHandle, colResizer, marker, adder('row'), adder('column'))
  return {
    setFullscreen: (next: boolean) => setFullscreen(next, false),
    destroy: () => { closeMenu(); clearPick(); document.removeEventListener('keydown', onFullscreenEscape, true); unmountModal() },
  }
}

/*
 * Notion 风格左侧块手柄（`+` 插入 / `⋮⋮` 拖动移动 & 点击块菜单）。
 * 仅在 Markdown 实时预览且非只读模式下生效；写回文件的仍是标准 Markdown。
 */
import { startCompletion } from '@codemirror/autocomplete'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { deleteBlock, duplicateBlock, moveBlock, resolveBlockAtLine, type BlockRange } from './markdown-blocks'
import { blockTypes } from './markdown-slash'
import './markdown-block-handle.css'

const HANDLE_WIDTH = 42
const HANDLE_HEIGHT = 24
const DRAG_THRESHOLD = 4

const svg = (path: string, size = 15) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`

const ICONS = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  grip: `<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
    <circle cx="5.5" cy="3.5" r="1.25"/><circle cx="10.5" cy="3.5" r="1.25"/>
    <circle cx="5.5" cy="8" r="1.25"/><circle cx="10.5" cy="8" r="1.25"/>
    <circle cx="5.5" cy="12.5" r="1.25"/><circle cx="10.5" cy="12.5" r="1.25"/>
  </svg>`,
  chevron: svg('<path d="m9 18 6-6-6-6"/>', 16),
  duplicate: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', 16),
  copy: svg('<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>', 16),
  trash: svg('<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z"/>', 16),
  plusMenu: svg('<path d="M12 5v14M5 12h14"/>', 16),
}

type DropTarget = { line: number; pos: 'before' | 'after'; indicatorY: number }

function isHandleEnabled(view: EditorView): boolean {
  return (
    !view.state.readOnly &&
    view.dom.classList.contains('cm-md-live') &&
    !view.dom.closest('.embedded-viewer')
  )
}

function blockPreviewLabel(view: EditorView, block: BlockRange): string {
  const first = view.state.doc.line(block.firstLine).text.trim()
  if (!first) return '空行'
  return first.length > 26 ? `${first.slice(0, 26)}…` : first
}

function menuRow(label: string, icon: string, onClick: () => void, danger = false): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = danger ? 'md-menu-row is-danger' : 'md-menu-row'
  button.setAttribute('role', 'menuitem')
  button.innerHTML = icon
  button.append(Object.assign(document.createElement('span'), { textContent: label }))
  button.addEventListener('click', onClick)
  return button
}

export function markdownBlockHandle() {
  return ViewPlugin.fromClass(class {
    handle: HTMLDivElement
    plusBtn: HTMLButtonElement
    dragBtn: HTMLButtonElement
    indicator: HTMLDivElement
    sourceHighlight: HTMLDivElement
    ghost: HTMLDivElement | null = null
    menu: HTMLDivElement | null = null

    private hoveredBlock: BlockRange | null = null
    private dragging = false
    private dropTarget: DropTarget | null = null
    private disposeMenu: (() => void) | null = null
    private disposeDrag: (() => void) | null = null

    constructor(readonly view: EditorView) {
      this.handle = document.createElement('div')
      this.handle.className = 'md-block-handle'
      this.handle.hidden = true
      this.handle.setAttribute('aria-hidden', 'true')

      this.plusBtn = document.createElement('button')
      this.plusBtn.type = 'button'
      this.plusBtn.className = 'md-block-btn md-block-plus'
      this.plusBtn.title = '点击在下方插入内容'
      this.plusBtn.setAttribute('aria-label', '在下方插入块')
      this.plusBtn.innerHTML = ICONS.plus

      this.dragBtn = document.createElement('button')
      this.dragBtn.type = 'button'
      this.dragBtn.className = 'md-block-btn md-block-drag'
      this.dragBtn.title = '拖动以移动 · 点击打开菜单'
      this.dragBtn.setAttribute('aria-label', '拖动移动或打开块菜单')
      this.dragBtn.innerHTML = ICONS.grip

      this.handle.append(this.plusBtn, this.dragBtn)

      this.indicator = document.createElement('div')
      this.indicator.className = 'md-drop-indicator'
      this.indicator.hidden = true

      this.sourceHighlight = document.createElement('div')
      this.sourceHighlight.className = 'md-block-drag-source'
      this.sourceHighlight.hidden = true

      view.scrollDOM.append(this.sourceHighlight, this.indicator, this.handle)

      view.scrollDOM.addEventListener('mousemove', this.onMouseMove)
      view.scrollDOM.addEventListener('mouseleave', this.onMouseLeave)
      this.plusBtn.addEventListener('pointerdown', e => e.preventDefault())
      this.plusBtn.addEventListener('click', this.onPlusClick)
      this.dragBtn.addEventListener('pointerdown', this.onGripPointerDown)
    }

    private contentBounds() {
      const scrollRect = this.view.scrollDOM.getBoundingClientRect()
      const contentRect = this.view.contentDOM.getBoundingClientRect()
      const gutter = parseFloat(getComputedStyle(this.view.dom).getPropertyValue('--md-gutter')) || 54
      return { scrollRect, contentRect, gutter }
    }

    private lineFromClientY(clientY: number): number | null {
      const { contentRect } = this.contentBounds()
      if (clientY < contentRect.top - 4 || clientY > contentRect.bottom + 4) return null
      const clampedY = Math.max(contentRect.top + 1, Math.min(clientY, contentRect.bottom - 1))
      const probeX = contentRect.left + Math.min(contentRect.width / 2, 120)
      const pos = this.view.posAtCoords({ x: probeX, y: clampedY }, false)
      if (pos !== null) return this.view.state.doc.lineAt(pos).number
      const block = this.view.lineBlockAtHeight(clampedY - this.view.documentTop)
      return this.view.state.doc.lineAt(block.from).number
    }

    private schedulePosition() {
      this.view.requestMeasure({
        key: this,
        read: () => {
          if (!this.hoveredBlock || !isHandleEnabled(this.view)) return null
          const lineNum = Math.min(this.hoveredBlock.firstLine, this.view.state.doc.lines)
          const lineFrom = this.view.state.doc.line(lineNum).from
          const coords = this.view.coordsAtPos(lineFrom)
          if (!coords) return null
          const { scrollRect, contentRect, gutter } = this.contentBounds()
          return {
            coords,
            scrollRect,
            contentRect,
            gutter,
            scrollTop: this.view.scrollDOM.scrollTop,
            scrollLeft: this.view.scrollDOM.scrollLeft,
          }
        },
        write: measure => {
          if (!measure) {
            this.hideHandle()
            return
          }
          const { coords, scrollRect, contentRect, gutter, scrollTop, scrollLeft } = measure
          const lineHeight = Math.max(18, coords.bottom - coords.top)
          const top = coords.top - scrollRect.top + scrollTop + Math.max(0, (lineHeight - HANDLE_HEIGHT) / 2)
          const contentLeft = contentRect.left - scrollRect.left + scrollLeft
          const left = Math.max(4, contentLeft + Math.max(4, gutter - HANDLE_WIDTH - 8))

          this.handle.style.top = `${Math.round(top)}px`
          this.handle.style.left = `${Math.round(left)}px`
          this.handle.hidden = false
          this.handle.removeAttribute('aria-hidden')
        },
      })
    }

    private positionHandle(block: BlockRange) {
      this.hoveredBlock = block
      this.schedulePosition()
    }

    private hideHandle() {
      this.hoveredBlock = null
      this.handle.hidden = true
      this.handle.setAttribute('aria-hidden', 'true')
    }

    private onMouseMove = (event: MouseEvent) => {
      if (this.dragging || this.menu) return
      if (!isHandleEnabled(this.view)) {
        this.hideHandle()
        return
      }
      // 鼠标已经在手柄自身上时保持当前锁定块，避免抖动。
      if (this.handle.contains(event.target as Node)) return

      const lineNumber = this.lineFromClientY(event.clientY)
      if (lineNumber === null) {
        this.hideHandle()
        return
      }
      const block = resolveBlockAtLine(this.view.state, lineNumber)
      if (!block) {
        this.hideHandle()
        return
      }
      this.hoveredBlock = block
      this.positionHandle(block)
    }

    private onMouseLeave = (event: MouseEvent) => {
      if (this.dragging || this.menu) return
      const related = event.relatedTarget as Node | null
      if (related && this.handle.contains(related)) return
      this.hideHandle()
    }

    private insertSlashBelow(block: BlockRange) {
      this.view.focus()
      if (block.kind === 'blank') {
        this.view.dispatch({
          changes: { from: block.from, to: block.to, insert: '/' },
          selection: { anchor: block.from + 1 },
          userEvent: 'input.type',
        })
      } else {
        const end = this.view.state.doc.line(block.lastLine).to
        this.view.dispatch({
          changes: { from: end, to: end, insert: '\n/' },
          selection: { anchor: end + 2 },
          userEvent: 'input.type',
          scrollIntoView: true,
        })
      }
      startCompletion(this.view)
      this.hideHandle()
    }

    private onPlusClick = (event: MouseEvent) => {
      event.stopPropagation()
      if (!this.hoveredBlock || !isHandleEnabled(this.view)) return
      const block = resolveBlockAtLine(this.view.state, this.hoveredBlock.firstLine)
      if (block) this.insertSlashBelow(block)
    }

    private onGripPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !this.hoveredBlock || !isHandleEnabled(this.view)) return
      event.preventDefault()
      event.stopPropagation()
      const block = resolveBlockAtLine(this.view.state, this.hoveredBlock.firstLine)
      if (!block) return

      const startX = event.clientX
      const startY = event.clientY
      this.dropTarget = null

      const onMove = (moveEvent: PointerEvent) => {
        if (!this.dragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > DRAG_THRESHOLD) {
          this.startDrag(block, moveEvent)
        }
        if (this.dragging) this.updateDrag(block, moveEvent)
      }

      const onUp = () => {
        cleanup()
        if (this.dragging) {
          this.finishDrag(block)
        } else {
          this.openMenu(block)
        }
      }

      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape' && this.dragging) {
          keyEvent.preventDefault()
          cleanup()
          this.cancelDrag()
        }
      }

      const cleanup = () => {
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        document.removeEventListener('pointercancel', onUp)
        document.removeEventListener('keydown', onKeyDown, true)
        this.disposeDrag = null
      }

      this.disposeDrag = cleanup
      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      document.addEventListener('pointercancel', onUp)
      document.addEventListener('keydown', onKeyDown, true)
    }

    private startDrag(block: BlockRange, event: PointerEvent) {
      this.dragging = true
      this.view.dom.classList.add('cm-md-dragging')

      // 高亮源块区域
      const topCoords = this.view.coordsAtPos(block.from)
      const bottomCoords = this.view.coordsAtPos(block.to)
      if (topCoords && bottomCoords) {
        const { scrollRect, contentRect, gutter } = this.contentBounds()
        const scrollTop = this.view.scrollDOM.scrollTop
        const scrollLeft = this.view.scrollDOM.scrollLeft
        this.sourceHighlight.style.top = `${Math.round(topCoords.top - scrollRect.top + scrollTop)}px`
        this.sourceHighlight.style.left = `${Math.round(contentRect.left - scrollRect.left + scrollLeft + gutter - 4)}px`
        this.sourceHighlight.style.width = `${Math.max(40, Math.round(contentRect.width - gutter * 2 + 8))}px`
        this.sourceHighlight.style.height = `${Math.max(20, Math.round(bottomCoords.bottom - topCoords.top))}px`
        this.sourceHighlight.hidden = false
      }

      this.ghost = document.createElement('div')
      this.ghost.className = 'md-block-drag-ghost'
      this.ghost.textContent = blockPreviewLabel(this.view, block)
      document.body.append(this.ghost)
      this.positionGhost(event)
    }

    private positionGhost(event: PointerEvent) {
      if (!this.ghost) return
      this.ghost.style.left = `${event.clientX + 12}px`
      this.ghost.style.top = `${event.clientY + 12}px`
    }

    private updateDrag(dragBlock: BlockRange, event: PointerEvent) {
      this.positionGhost(event)
      const { scrollRect, contentRect, gutter } = this.contentBounds()
      const lineNumber = this.lineFromClientY(event.clientY)
      if (lineNumber === null) {
        this.dropTarget = null
        this.indicator.hidden = true
        return
      }
      const targetBlock = resolveBlockAtLine(this.view.state, lineNumber)
      if (!targetBlock) {
        this.dropTarget = null
        this.indicator.hidden = true
        return
      }

      const firstCoords = this.view.coordsAtPos(this.view.state.doc.line(targetBlock.firstLine).from)
      const lastCoords = this.view.coordsAtPos(this.view.state.doc.line(targetBlock.lastLine).to)
      if (!firstCoords || !lastCoords) {
        this.dropTarget = null
        this.indicator.hidden = true
        return
      }

      const midY = (firstCoords.top + lastCoords.bottom) / 2
      const pos: 'before' | 'after' = event.clientY < midY ? 'before' : 'after'
      const targetLine = pos === 'before' ? targetBlock.firstLine : targetBlock.lastLine

      if (!moveBlock(this.view.state, dragBlock, targetLine, pos)) {
        this.dropTarget = null
        this.indicator.hidden = true
        return
      }

      const indicatorY = (pos === 'before' ? firstCoords.top : lastCoords.bottom) - scrollRect.top + this.view.scrollDOM.scrollTop
      this.dropTarget = { line: targetLine, pos, indicatorY }
      this.indicator.style.top = `${Math.round(indicatorY)}px`
      this.indicator.style.left = `${Math.round(contentRect.left - scrollRect.left + this.view.scrollDOM.scrollLeft + gutter)}px`
      this.indicator.style.width = `${Math.max(40, Math.round(contentRect.width - gutter * 2))}px`
      this.indicator.hidden = false
    }

    private finishDrag(dragBlock: BlockRange) {
      const target = this.dropTarget
      this.cancelDrag()
      if (!target) return
      const spec = moveBlock(this.view.state, dragBlock, target.line, target.pos)
      if (spec) {
        this.view.dispatch(spec)
        const anchor = (spec.selection as { anchor: number } | undefined)?.anchor
        if (anchor !== undefined) {
          const movedLine = this.view.state.doc.lineAt(anchor).number
          const movedBlock = resolveBlockAtLine(this.view.state, movedLine)
          if (movedBlock) this.positionHandle(movedBlock)
        }
        this.view.focus()
      }
    }

    private cancelDrag() {
      this.dragging = false
      this.dropTarget = null
      this.view.dom.classList.remove('cm-md-dragging')
      this.indicator.hidden = true
      this.sourceHighlight.hidden = true
      this.ghost?.remove()
      this.ghost = null
    }

    private closeMenu(refocus = false) {
      this.disposeMenu?.()
      this.disposeMenu = null
      this.menu?.remove()
      this.menu = null
      this.view.dom.classList.remove('md-menu-open')
      if (refocus) this.view.focus()
    }

    private openMenu(block: BlockRange) {
      this.closeMenu()
      const menu = document.createElement('div')
      menu.className = 'md-menu md-block-menu'
      menu.setAttribute('role', 'menu')
      menu.setAttribute('aria-label', '块操作')

      const close = (refocus = false) => this.closeMenu(refocus)

      // 1. 转换为子菜单（复用 blockTypes）
      const types = document.createElement('div')
      types.className = 'md-menu-sub'
      types.setAttribute('role', 'menu')
      types.setAttribute('aria-label', '转换为')
      types.hidden = true
      for (const type of blockTypes) {
        const btn = menuRow(type.label, `<b>${type.glyph}</b>`, () => {
          close()
          this.view.dispatch({ selection: { anchor: block.from, head: block.to } })
          type.apply(this.view)
          this.view.dispatch({ selection: { anchor: this.view.state.doc.line(block.firstLine).from } })
          this.view.focus()
        })
        types.append(btn)
      }

      const toggle = document.createElement('button')
      toggle.type = 'button'
      toggle.className = 'md-menu-row'
      toggle.setAttribute('role', 'menuitem')
      toggle.setAttribute('aria-haspopup', 'menu')
      toggle.innerHTML = '<b>T</b>'
      toggle.append(Object.assign(document.createElement('span'), { textContent: '转换为' }))
      toggle.insertAdjacentHTML('beforeend', `<i>${ICONS.chevron}</i>`)
      const showSub = () => { types.hidden = false; toggle.setAttribute('aria-expanded', 'true') }
      toggle.addEventListener('click', () => {
        if (types.hidden) showSub()
        else { types.hidden = true; toggle.setAttribute('aria-expanded', 'false') }
      })
      toggle.addEventListener('mouseenter', showSub)

      const typeSection = document.createElement('div')
      typeSection.className = 'md-menu-section md-menu-types'
      typeSection.append(toggle, types)

      // 2. 常用块操作
      const actionSection = document.createElement('div')
      actionSection.className = 'md-menu-section'
      actionSection.append(
        menuRow('在下方插入', ICONS.plusMenu, () => {
          close()
          this.insertSlashBelow(block)
        }),
        menuRow('创建副本', ICONS.duplicate, () => {
          close()
          this.view.dispatch(duplicateBlock(this.view.state, block))
          this.view.focus()
        }),
        menuRow('复制内容', ICONS.copy, () => {
          close()
          const text = this.view.state.sliceDoc(block.from, block.to)
          void navigator.clipboard?.writeText(text).catch(() => undefined)
          this.view.focus()
        }),
      )

      // 3. 删除
      const deleteSection = document.createElement('div')
      deleteSection.className = 'md-menu-section'
      deleteSection.append(
        menuRow('删除', ICONS.trash, () => {
          close()
          this.view.dispatch(deleteBlock(this.view.state, block))
          this.view.focus()
        }, true),
      )

      menu.append(typeSection, actionSection, deleteSection)
      document.body.append(menu)
      this.menu = menu
      this.view.dom.classList.add('md-menu-open')

      // 定位到 ⋮⋮ 按钮旁
      const gripRect = this.dragBtn.getBoundingClientRect()
      const menuRect = menu.getBoundingClientRect()
      const margin = 8
      const left = Math.min(window.innerWidth - menuRect.width - margin, Math.max(margin, gripRect.right + 6))
      const top = Math.min(window.innerHeight - menuRect.height - margin, Math.max(margin, gripRect.top))
      menu.style.left = `${left}px`
      menu.style.top = `${top}px`
      if (left + menuRect.width + 176 > window.innerWidth) menu.classList.add('is-left')

      const onPointerDown = (e: PointerEvent) => {
        if (!menu.contains(e.target as Node)) close()
      }
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { e.preventDefault(); close(true) }
      }
      const onScroll = () => close()

      document.addEventListener('pointerdown', onPointerDown, true)
      document.addEventListener('keydown', onKeyDown, true)
      this.view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
      this.disposeMenu = () => {
        document.removeEventListener('pointerdown', onPointerDown, true)
        document.removeEventListener('keydown', onKeyDown, true)
        this.view.scrollDOM.removeEventListener('scroll', onScroll)
      }
    }

    update(update: ViewUpdate) {
      if (!isHandleEnabled(this.view)) {
        this.hideHandle()
        this.closeMenu()
        return
      }
      if (this.hoveredBlock && (update.docChanged || update.geometryChanged)) {
        const refreshed = resolveBlockAtLine(this.view.state, Math.min(this.hoveredBlock.firstLine, this.view.state.doc.lines))
        if (refreshed) {
          this.hoveredBlock = refreshed
          this.positionHandle(refreshed)
        } else {
          this.hideHandle()
        }
      }
    }

    destroy() {
      this.disposeDrag?.()
      this.cancelDrag()
      this.closeMenu()
      this.view.scrollDOM.removeEventListener('mousemove', this.onMouseMove)
      this.view.scrollDOM.removeEventListener('mouseleave', this.onMouseLeave)
      this.handle.remove()
      this.indicator.remove()
      this.sourceHighlight.remove()
    }
  })
}

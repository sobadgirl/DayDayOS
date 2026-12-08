/*
 * 选中文字后弹出的菜单（版式参考 Notion）。拖选、双击松开鼠标时自动弹出（实时预览），右键在任何编辑模式都能打开：转换块类型、行内格式、批注、复制剪切。
 * 命令复用编辑器现有的实现；写进文件的仍是 Markdown。
 */
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { clearFormats, formatCommands } from './markdown-live-editing'
import { blockTypes } from './markdown-slash'
import './markdown-selection-menu.css'

export type SelectionMenuOptions = {
  /** 添加批注；不支持批注的地方不传。 */
  comment?: (view: EditorView) => void
}

type Item = { label: string; icon: string; text?: string; run: () => void; active?: boolean }

const svg = (path: string) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
const ICONS = {
  bold: svg('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>'),
  italic: svg('<path d="M19 4h-9M14 20H5M15 4 9 20"/>'),
  strike: svg('<path d="M16 4H9a3 3 0 0 0-2.8 4M14 12a4 4 0 0 1 0 8H6M4 12h16"/>'),
  code: svg('<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>'),
  link: svg('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  math: svg('<path d="M3 12h3l3 7 4-14h8M15 11l5 6M20 11l-5 6"/>'),
  clear: svg('<path d="M4 7V5h11v2M9 5v14M7 19h4M16 14l5 5M21 14l-5 5"/>'),
  comment: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5"/>'),
  copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  cut: svg('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>'),
  chevron: svg('<path d="m9 18 6-6-6-6"/>'),
}

function button(item: Item, className: string, close: () => void) {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = className
  element.setAttribute('role', 'menuitem')
  element.setAttribute('aria-label', item.label)
  element.title = item.label
  element.innerHTML = item.icon
  if (item.text) element.append(Object.assign(document.createElement('span'), { textContent: item.text }))
  if (item.active) element.dataset.active = 'true'
  element.addEventListener('click', () => { close(); item.run() })
  return element
}

const group = (className: string, ...children: HTMLElement[]) => {
  const element = document.createElement('div')
  element.className = className
  element.append(...children)
  return element
}

function currentBlock(view: EditorView) {
  const text = view.state.doc.lineAt(view.state.selection.main.from).text.replace(/^(?:[ \t]*>[ \t]?)+(?=#|[-+*\d])/, '').trimStart()
  const heading = /^(#{1,3}) /.exec(text)
  if (heading) return ['一级标题', '二级标题', '三级标题'][heading[1].length - 1]
  if (/^[-+*] \[[ xX-]\] /.test(text)) return '待办列表'
  if (/^[-+*] /.test(text)) return '无序列表'
  if (/^\d+[.)] /.test(text)) return '有序列表'
  return view.state.doc.lineAt(view.state.selection.main.from).text.startsWith('>') ? '引用' : '正文'
}

function buildMenu(view: EditorView, options: SelectionMenuOptions, close: () => void) {
  const menu = document.createElement('div')
  menu.className = 'md-menu'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', '选中文字操作')
  const run = (task: () => void) => () => { task(); view.focus() }
  const copy = () => {
    const { from, to } = view.state.selection.main
    void navigator.clipboard.writeText(view.state.sliceDoc(from, to)).catch(() => undefined)
  }

  if (!view.state.readOnly) {
    const current = currentBlock(view)
    const types = group('md-menu-sub', ...blockTypes.map(type => button({
      label: type.label, text: type.label, icon: `<b>${type.glyph}</b>`, active: type.label === current, run: run(() => type.apply(view)),
    }, 'md-menu-row', close)))
    types.setAttribute('role', 'menu')
    types.setAttribute('aria-label', '转换为')
    types.hidden = true
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'md-menu-row'
    toggle.setAttribute('role', 'menuitem')
    toggle.setAttribute('aria-haspopup', 'menu')
    toggle.innerHTML = '<b>T</b>'
    toggle.append(Object.assign(document.createElement('span'), { textContent: current === '正文' ? '普通文本' : current }))
    toggle.insertAdjacentHTML('beforeend', `<i>${ICONS.chevron}</i>`)
    const show = () => { types.hidden = false; toggle.setAttribute('aria-expanded', 'true') }
    toggle.addEventListener('click', () => { if (types.hidden) show(); else { types.hidden = true; toggle.setAttribute('aria-expanded', 'false') } })
    toggle.addEventListener('mouseenter', show)
    menu.append(group('md-menu-section md-menu-types', toggle, types))

    const formats: Item[] = [
      { label: '加粗', icon: ICONS.bold, run: run(() => formatCommands.bold(view)) },
      { label: '斜体', icon: ICONS.italic, run: run(() => formatCommands.italic(view)) },
      { label: '删除线', icon: ICONS.strike, run: run(() => formatCommands.strike(view)) },
      { label: '行内代码', icon: ICONS.code, run: run(() => formatCommands.code(view)) },
      // 链接要填地址，浮层里的输入框自己接管焦点。
      { label: '链接', icon: ICONS.link, run: () => { formatCommands.link(view) } },
      { label: '公式', icon: ICONS.math, run: run(() => formatCommands.math(view)) },
      { label: '清除格式', icon: ICONS.clear, run: run(() => clearFormats(view)) },
    ]
    menu.append(group('md-menu-section md-menu-grid', ...formats.map(item => button(item, 'md-menu-icon', close))))
    if (options.comment) {
      menu.append(group('md-menu-section', button({ label: '评论', text: '评论', icon: ICONS.comment, run: () => options.comment!(view) }, 'md-menu-row', close)))
    }
  }
  menu.append(group('md-menu-section',
    button({ label: '复制', text: '复制', icon: ICONS.copy, run: run(copy) }, 'md-menu-row', close),
    ...view.state.readOnly ? [] : [button({ label: '剪切', text: '剪切', icon: ICONS.cut, run: run(() => { copy(); view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.cut' }) }) }, 'md-menu-row', close)],
  ))
  return menu
}

export function selectionMenu(options: SelectionMenuOptions = {}) {
  const plugin = ViewPlugin.fromClass(class {
    menu: HTMLElement | null = null
    private dispose: (() => void) | null = null
    private release: (() => void) | null = null
    constructor(readonly view: EditorView) {
      // 鼠标可能在编辑器外松开，所以在 document 上等 mouseup。
      view.contentDOM.addEventListener('mousedown', this.press)
    }

    press = (down: MouseEvent) => {
      this.release?.()
      if (down.button !== 0 || (down.target as HTMLElement).closest?.('.cm-md-table')) return
      const up = (event: MouseEvent) => {
        this.release?.()
        // 等编辑器按这次手势更新完选区。
        setTimeout(() => {
          const { view } = this
          if (!view.dom.isConnected || view.state.readOnly || !view.dom.classList.contains('cm-md-live') || view.state.selection.main.empty) return
          this.open(event.clientX, event.clientY + 14)
        })
      }
      document.addEventListener('mouseup', up)
      this.release = () => { document.removeEventListener('mouseup', up); this.release = null }
    }

    close(refocus = false) {
      this.dispose?.()
      this.dispose = null
      this.menu?.remove()
      this.menu = null
      this.view.dom.classList.remove('md-menu-open')
      if (refocus) this.view.focus()
    }

    open(x: number, y: number) {
      this.close()
      const menu = this.menu = buildMenu(this.view, options, () => this.close())
      // 菜单打开时收起选区上方的小工具条，避免两层浮层叠在一起。
      this.view.dom.classList.add('md-menu-open')
      document.body.append(menu)
      const box = menu.getBoundingClientRect()
      menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - box.width - 8))}px`
      menu.style.top = `${Math.max(8, y + box.height > window.innerHeight - 8 ? y - box.height : y)}px`
      menu.classList.toggle('is-left', x + box.width + 180 > window.innerWidth)

      const outside = (event: Event) => { if (!menu.contains(event.target as Node)) this.close() }
      const keys = (event: KeyboardEvent) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(true); return }
        // 焦点还在编辑器时，方向键照常移动光标。
        if (!menu.contains(document.activeElement) || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
        const items = [...menu.querySelectorAll<HTMLButtonElement>('button')].filter(item => !item.closest('[hidden]'))
        const at = items.indexOf(document.activeElement as HTMLButtonElement)
        event.preventDefault()
        items[(at + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : items.length - 1) + items.length) % items.length]?.focus()
      }
      // 按下菜单时不丢失编辑器选区。
      menu.addEventListener('mousedown', event => event.preventDefault())
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('keydown', keys, true)
      window.addEventListener('resize', outside)
      this.view.scrollDOM.addEventListener('scroll', outside)
      this.dispose = () => {
        document.removeEventListener('mousedown', outside, true)
        document.removeEventListener('keydown', keys, true)
        window.removeEventListener('resize', outside)
        this.view.scrollDOM.removeEventListener('scroll', outside)
      }
    }

    update(update: ViewUpdate) { if (this.menu && (update.docChanged || update.selectionSet)) this.close() }
    destroy() {
      this.release?.()
      this.view.contentDOM.removeEventListener('mousedown', this.press)
      this.close()
    }
  })

  return [plugin, EditorView.domEventHandlers({
    contextmenu: (event, view) => {
      // 没有选区时不接管；表格单元格自己处理编辑。
      if (view.state.selection.main.empty || (event.target as HTMLElement).closest?.('.cm-md-table, .doc-comment-margin')) return false
      event.preventDefault()
      view.plugin(plugin)?.open(event.clientX, event.clientY)
      return true
    },
    // 右键按下时保留现有选区。
    mousedown: (event, view) => {
      if (event.button !== 2 || view.state.selection.main.empty) return false
      event.preventDefault()
      return true
    },
  })]
}

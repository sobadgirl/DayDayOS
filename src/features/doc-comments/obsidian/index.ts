/*
 * 上游批注插件用到的那一小部分 `obsidian` 接口（vite 和 tsconfig 把 `obsidian` 指到这里）。
 * 只提供它真正调用的东西；升级后用到别的接口时，类型检查和构建会报缺少导出。
 */
import { StateField } from '@codemirror/state'
import { setHost, host } from './host'

export { setHost }

/** 上游只把它当句柄传递。 */
export class App {
  workspace = { openLinkText: async (href: string, _source?: string, _newLeaf?: boolean) => host().openLink(href), getActiveViewOfType: () => null, getLeavesOfType: () => [] as WorkspaceLeaf[] }
  /** 本应用的批注都经实时编辑器写盘，不直接改文件。 */
  vault: Vault = { read: async () => { throw new Error('不支持直接读写文件') }, process: async () => { throw new Error('不支持直接读写文件') } }
}
export class Component { load() {} unload() {} }
export class TFile { path = ''; extension = 'md' }
export class MarkdownView { file: TFile | null = null; containerEl = document.createElement('div'); getMode() { return 'preview' } getViewData() { return '' } }
export type WorkspaceLeaf = { view: unknown }
export type Vault = { read(file: TFile): Promise<string>; process(file: TFile, change: (data: string) => string): Promise<string> }
export type MarkdownPostProcessorContext = { sourcePath: string; getSectionInfo(element: HTMLElement): MarkdownSectionInformation | null }
export type MarkdownSectionInformation = { text: string; lineStart: number; lineEnd: number }

export const editorInfoField = StateField.define<{ file?: { path: string } } | null>({ create: () => null, update: value => value })

export class Notice {
  constructor(message: string) { host().notify(message) }
}

export const Keymap = { isModEvent: (event?: MouseEvent | KeyboardEvent | null) => Boolean(event && (event.metaKey || event.ctrlKey)) }

/** 评论正文按纯文本显示；链接语法保留原样。 */
export const MarkdownRenderer = {
  render: async (_app: App, markdown: string, element: HTMLElement, _sourcePath?: string, _component?: Component) => {
    element.textContent = markdown
  },
}

const ICONS: Record<string, string> = {
  check: '<path d="M20 6 9 17l-5-5"/>', 'arrow-up': '<path d="m5 12 7-7 7 7M12 19V5"/>', 'alert-triangle': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', reply: '<path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  'more-horizontal': '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>', trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  'smile-plus': '<path d="M22 11v1a10 10 0 1 1-9-10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01M16 5h6M19 2v6"/>',
  'message-square': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
}
ICONS['trash-2'] = ICONS.trash

export function setIcon(element: HTMLElement, name: string) {
  element.dataset.icon = name
  element.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? '<circle cx="12" cy="12" r="3"/>'}</svg>`
}

type MenuEntry = { title: string; run: () => void }
class MenuItem {
  entry: MenuEntry = { title: '', run: () => {} }
  setTitle(title: string) { this.entry.title = title; return this }
  setIcon(_icon?: string) { return this }
  setSection(_section?: string) { return this }
  setWarning(_warning?: boolean) { return this }
  onClick(run: () => void) { this.entry.run = run; return this }
}

/** 卡片里的“更多”菜单。 */
export class Menu {
  private entries: MenuEntry[] = []
  addItem(configure: (item: MenuItem) => void) {
    const item = new MenuItem()
    configure(item)
    this.entries.push(item.entry)
    return this
  }
  addSeparator() { return this }
  showAtMouseEvent(event: MouseEvent) {
    const menu = document.createElement('div')
    menu.className = 'dc-menu'
    menu.setAttribute('role', 'menu')
    const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true) }
    const outside = (down: Event) => { if (!menu.contains(down.target as Node)) close() }
    for (const entry of this.entries) {
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('role', 'menuitem')
      button.textContent = entry.title
      button.addEventListener('click', () => { close(); entry.run() })
      menu.append(button)
    }
    document.body.append(menu)
    menu.style.left = `${Math.min(event.clientX, window.innerWidth - menu.offsetWidth - 8)}px`
    menu.style.top = `${Math.min(event.clientY, window.innerHeight - menu.offsetHeight - 8)}px`
    setTimeout(() => document.addEventListener('mousedown', outside, true))
  }
}

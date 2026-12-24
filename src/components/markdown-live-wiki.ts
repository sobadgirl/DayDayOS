import { StateEffect } from '@codemirror/state'
import { type EditorView, WidgetType } from '@codemirror/view'
import type { BaseScopeValue } from '../features/bases/context'
import type { WikiScopeValue } from '../features/wiki-links/wiki-links'
import type { FileRoot } from './FileEditor'

/*
 * 实时预览里的工作区范围与 `.dbase` 嵌入小部件。
 * 文本编辑明确不支持 Obsidian `[[...]]` / `![[...]]` 语法，仅支持标准 Markdown 超链接与图片语法；
 * 数据库视图通过标准写法 `![名称](路径.dbase)` 或 `![名称](路径.dbase#视图名)` 嵌入。
 */

export type WikiHost = {
  /** 查找范围；随会话或项目变化，所以每次现取。 */
  scope: () => WikiScopeValue | undefined
  openFile: ((path: string, options?: { newTab?: boolean }) => void) | undefined
  /** 嵌入数据库需要的访问范围。 */
  base?: () => BaseScopeValue | undefined
  /** 文件头路径展示所用的项目根目录列表（供嵌入数据库内弹窗继承）。 */
  displayRoots?: () => readonly FileRoot[] | undefined
}

/** 查找范围变化后让装饰重建。 */
export const wikiScopeChanged = StateEffect.define<null>()
export const wikiScopeKey = (scope: WikiScopeValue | undefined) => JSON.stringify([scope?.profile, scope?.root])

/** 光标进出所在行会反复创建小部件，同一张图只读一次；读取失败不缓存。 */
export type WikiImageCache = Map<string, Promise<string>>

/** 实时预览里的 `![名称](路径.dbase)` / `![名称](路径.dbase#视图名)`。 */
export class BaseEmbedWidget extends WidgetType {
  private unmount: (() => void) | undefined
  private observer: ResizeObserver | undefined
  private destroyed = false
  constructor(
    readonly label: string,
    readonly path: string | null,
    readonly view: string,
    readonly host: WikiHost,
    readonly key = JSON.stringify([wikiScopeKey(host.scope()), host.base?.(), path, view, label]),
  ) { super() }
  eq(other: BaseEmbedWidget) { return other.key === this.key }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span')
    wrap.className = 'cm-md-embed base-embed-slot'
    const wiki = this.host.scope(), scope = this.host.base?.()
    if (!wiki || !scope) { wrap.textContent = `${this.label}（这里暂不支持嵌入数据库）`; return wrap }
    if (!this.path) { wrap.textContent = `${this.label}（仅支持嵌入当前工作目录内的 .dbase 文件）`; return wrap }
    const targetPath = this.path
    if (typeof ResizeObserver !== 'undefined') {
      let lastHeight: number | undefined
      this.observer = new ResizeObserver(entries => {
        if (this.destroyed) return
        const entryHeight = entries?.[0]?.contentRect?.height
        const height = typeof entryHeight === 'number' ? entryHeight : wrap.getBoundingClientRect().height
        if (lastHeight !== undefined && height === lastHeight && height > 0) return
        lastHeight = height
        view.requestMeasure()
      })
      this.observer.observe(wrap)
    }
    // 打开 .dbase 时才下载数据库代码。
    void import('../features/bases/embed').then(({ mountBaseEmbed }) => {
      if (!this.destroyed) {
        this.unmount = mountBaseEmbed(wrap, { path: targetPath, view: this.view || undefined, wiki, scope, displayRoots: this.host.displayRoots?.(), onOpenLink: this.host.openFile })
        view.requestMeasure()
      }
    })
    return wrap
  }
  destroy() {
    this.destroyed = true
    this.observer?.disconnect()
    this.observer = undefined
    this.unmount?.()
    this.unmount = undefined
  }
  ignoreEvent() { return true }
}

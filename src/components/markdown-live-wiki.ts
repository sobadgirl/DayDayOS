import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { MarkdownConfig } from '@lezer/markdown'
import type { BaseScopeValue } from '../features/bases/context'
import { findWikiTarget, isWikiImage, readWikiImage, type WikiScopeValue } from '../features/wiki-links/wiki-links'

/*
 * 实时预览里的 Obsidian 双链：编辑器的解析器本身不认识 `[[…]]`，这里补一个行内语法
 * （行内代码、代码块和 `\[[` 转义照常优先），查找和读图与阅读模式共用 wiki-links。
 */

const SYNTAX = /^!?\[\[([^[\]\n]+)\]\]/

export const wikiSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'WikiLink', style: tags.link }, { name: 'WikiEmbed', style: tags.link }],
  parseInline: [{
    name: 'Wiki',
    before: 'Link',
    parse(context, next, pos) {
      if (next !== 91 /* [ */ && next !== 33 /* ! */) return -1
      const match = SYNTAX.exec(context.slice(pos, context.end))
      if (!match) return -1
      return context.addElement(context.elt(match[0].startsWith('!') ? 'WikiEmbed' : 'WikiLink', pos, pos + match[0].length))
    },
  }],
}

export type WikiParts = { target: string; heading: string; label: string; labelFrom: number; labelTo: number; image: boolean; width?: number }

/** `source` 是整段 `[[…]]` / `![[…]]`；labelFrom/labelTo 是预览时保留可见的那一段。 */
export function wikiParts(source: string): WikiParts {
  const embed = source.startsWith('!')
  const open = embed ? 3 : 2
  const inner = source.slice(open, -2)
  // 表格里别名分隔符写作 `\|`。
  const pipe = /\\?\|/.exec(inner)
  const value = pipe ? inner.slice(0, pipe.index) : inner
  const alias = pipe ? inner.slice(pipe.index + pipe[0].length) : ''
  const [, name = '', heading = ''] = /^([^#]*)(?:#(.*))?$/s.exec(value) ?? []
  const target = name.trim()
  const image = embed && isWikiImage(target)
  const width = image ? Number(/^\s*(\d+)(?:x\d+)?\s*$/.exec(alias)?.[1]) || undefined : undefined
  const aliased = Boolean(alias.trim()) && !image
  const labelFrom = aliased ? open + pipe!.index + pipe![0].length : open
  const labelTo = aliased || !pipe ? source.length - 2 : open + pipe.index
  return { target, heading: heading.trim(), label: source.slice(labelFrom, labelTo), labelFrom, labelTo, image, width }
}

export type WikiHost = {
  /** 查找范围；随会话或项目变化，所以每次现取。 */
  scope: () => WikiScopeValue | undefined
  openFile: ((path: string) => void) | undefined
  /** 嵌入数据库需要的访问范围。 */
  base?: () => BaseScopeValue | undefined
}

/** 查找范围变化后让装饰重建。 */
export const wikiScopeChanged = StateEffect.define<null>()
export const wikiScopeKey = (scope: WikiScopeValue | undefined) => JSON.stringify([scope?.profile, scope?.root])

/** 光标进出所在行会反复创建小部件，同一张图只读一次；读取失败不缓存。 */
export type WikiImageCache = Map<string, Promise<string>>

export class WikiImageWidget extends WidgetType {
  private controller = new AbortController()
  constructor(readonly target: string, readonly width: number | undefined, readonly host: WikiHost, readonly cache: WikiImageCache,
    readonly key = JSON.stringify([wikiScopeKey(host.scope()), target])) { super() }
  eq(other: WikiImageWidget) { return other.key === this.key && other.width === this.width }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span')
    wrap.className = 'cm-md-embed'
    const chip = document.createElement('span')
    chip.className = 'cm-md-image'
    const note = document.createElement('small')
    chip.append(note, document.createTextNode(this.target))
    wrap.append(chip)
    const scope = this.host.scope()
    if (!scope) { note.textContent = '图片暂不预览'; return wrap }
    note.textContent = '正在读取图片…'
    let source = this.cache.get(this.key)
    if (!source) {
      source = readWikiImage(scope, this.target)
      this.cache.set(this.key, source)
      source.catch(() => this.cache.delete(this.key))
    }
    const { signal } = this.controller = new AbortController()
    source.then(url => {
      if (signal.aborted) return
      const image = document.createElement('img')
      image.className = 'file-wiki-image'
      image.alt = this.target
      if (this.width) image.width = this.width
      image.onload = () => view.requestMeasure()
      image.src = url
      wrap.replaceChildren(image)
      view.requestMeasure()
    }, () => { if (!signal.aborted) note.textContent = '没找到或无法读取' })
    return wrap
  }
  destroy() { this.controller.abort() }
  ignoreEvent() { return false }
}

/** 实时预览里的 `![[x.base]]`。 */
export class WikiBaseWidget extends WidgetType {
  private unmount: (() => void) | undefined
  private destroyed = false
  constructor(readonly target: string, readonly view: string, readonly host: WikiHost,
    readonly key = JSON.stringify([wikiScopeKey(host.scope()), host.base?.(), target, view])) { super() }
  eq(other: WikiBaseWidget) { return other.key === this.key }
  toDOM() {
    const wrap = document.createElement('span')
    wrap.className = 'cm-md-embed base-embed-slot'
    const wiki = this.host.scope(), scope = this.host.base?.()
    if (!wiki || !scope) { wrap.textContent = `${this.target}（这里暂不支持嵌入数据库）`; return wrap }
    // 打开 .base 时才下载数据库代码。
    void import('../features/bases/embed').then(({ mountBaseEmbed }) => {
      if (!this.destroyed) this.unmount = mountBaseEmbed(wrap, { target: this.target, view: this.view || undefined, wiki, scope, onOpenLink: this.host.openFile })
    })
    return wrap
  }
  destroy() { this.destroyed = true; this.unmount?.() }
  ignoreEvent() { return true }
}

class StatusWidget extends WidgetType {
  constructor(readonly text: string) { super() }
  eq(other: StatusWidget) { return other.text === this.text }
  toDOM() {
    const note = document.createElement('small')
    note.className = 'cm-md-wiki-status'
    note.setAttribute('role', 'status')
    note.textContent = `（${this.text}）`
    return note
  }
}

const setStatus = StateEffect.define<{ pos: number; text: string } | null>()
const statusField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged) value = Decoration.none
    for (const effect of transaction.effects) {
      if (!effect.is(setStatus)) continue
      value = effect.value ? Decoration.set(Decoration.widget({ widget: new StatusWidget(effect.value.text), side: 1 }).range(effect.value.pos)) : Decoration.none
    }
    return value
  },
  provide: field => EditorView.decorations.from(field),
})

const headingLine = (state: EditorState, heading: string) => {
  const wanted = heading.toLowerCase()
  for (let number = 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number)
    if (/^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line.text)?.[1].toLowerCase() === wanted) return line
  }
}

/** 点开双链。只有最后一次点击、且文档没换没改时才跳转。 */
export function wikiOpener(host: WikiHost) {
  const plugin = ViewPlugin.fromClass(class {
    attempt = 0
    update(update: { docChanged: boolean }) { if (update.docChanged) this.attempt++ }
    destroy() { this.attempt = -1 }
  })
  const open = async (view: EditorView, source: string, end: number) => {
    const instance = view.plugin(plugin)
    if (!instance) return
    const current = ++instance.attempt
    const report = (text: string) => view.dispatch({ effects: setStatus.of(text ? { pos: end, text } : null) })
    const { target, heading } = wikiParts(source)
    if (!target) {
      const line = headingLine(view.state, heading)
      if (line) view.dispatch({ effects: [setStatus.of(null), EditorView.scrollIntoView(line.from, { y: 'start' })] })
      else report('没找到')
      return
    }
    const scope = host.scope()
    if (!scope || !host.openFile) { report('这里暂不支持打开双链'); return }
    report('查找中…')
    try {
      const path = await findWikiTarget(scope, target)
      if (instance.attempt !== current) return
      report(path ? '' : '没找到')
      if (path) host.openFile(path)
    } catch {
      if (instance.attempt === current) report('查找失败')
    }
  }
  return { extension: [plugin, statusField], open }
}

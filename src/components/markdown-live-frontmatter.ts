/* 实时预览里的 YAML front matter：解析后渲染为属性卡片，编辑态点击可切回源码修改。 */
import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import { EditorView, WidgetType } from '@codemirror/view'
import { readYaml } from '@type32/obsidian-bases-parser'

const setFocus = StateEffect.define<boolean>()
/** 切到实时预览时编辑器可能已有焦点，用它补上当前焦点状态。 */
export const previewFocus = (focused: boolean) => setFocus.of(focused)
export const focusField = StateField.define<boolean>({
  create: () => false,
  update: (value, transaction) => {
    for (const effect of transaction.effects) if (effect.is(setFocus)) value = effect.value
    return value
  },
})

const FRONTMATTER_BODY = /^---[ \t]*\r?\n([\s\S]*?)(?:---|\.\.\.)[ \t]*$/

export type FrontmatterEntry = [string, unknown]

/** 以下划线开头的属性（如 `_id`）由程序维护，不显示给用户；它们仍在文件里，源码视图可见。 */
export const isInternalProperty = (key: string) => key.startsWith('_')

/** 解析 front matter 块里的顶层键值对；格式无效或非对象时返回 null（回退为源码显示）。 */
export function parseFrontmatterEntries(source: string): FrontmatterEntry[] | null {
  const match = FRONTMATTER_BODY.exec(source)
  if (!match) return null
  const body = match[1]
  if (!body.trim()) return null
  try {
    const parsed = readYaml(body)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const entries = Object.entries(parsed as Record<string, unknown>)
    return entries.length > 0 ? entries : null
  } catch {
    return null
  }
}

/** 正在编辑 front matter（可编辑、有焦点、选区碰到它）。 */
export const editingFrontmatter = (state: EditorState, focused: boolean, from: number, to: number) =>
  !state.readOnly && focused && state.selection.main.from <= to && state.selection.main.to >= from

function formatScalar(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString().slice(0, 10)
  if (typeof value === 'object' && value !== null) return JSON.stringify(value)
  return String(value)
}

function renderValue(container: HTMLElement, value: unknown) {
  if (value === null || value === undefined || value === '') {
    const empty = document.createElement('span')
    empty.className = 'cm-md-frontmatter-empty'
    empty.textContent = '—'
    container.append(empty)
    return
  }
  if (typeof value === 'boolean') {
    const badge = document.createElement('span')
    badge.className = 'cm-md-frontmatter-bool'
    badge.textContent = value ? 'true' : 'false'
    container.append(badge)
    return
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      const empty = document.createElement('span')
      empty.className = 'cm-md-frontmatter-empty'
      empty.textContent = '—'
      container.append(empty)
      return
    }
    const list = document.createElement('span')
    list.className = 'cm-md-frontmatter-tags'
    for (const item of value) {
      const tag = document.createElement('span')
      tag.className = 'cm-md-frontmatter-tag'
      tag.textContent = formatScalar(item)
      list.append(tag)
    }
    container.append(list)
    return
  }
  container.textContent = formatScalar(value)
}

export class FrontmatterWidget extends WidgetType {
  private constructor(
    readonly source: string,
    readonly entries: FrontmatterEntry[],
    readonly readOnly: boolean,
  ) {
    super()
  }

  /** 只有程序维护的属性时返回一个不占位置的组件：整块隐藏，不把 `---` 当成分隔线渲染。 */
  static from(source: string, readOnly: boolean): FrontmatterWidget | null {
    const entries = parseFrontmatterEntries(source)
    if (!entries) return null
    return new FrontmatterWidget(source, entries.filter(([key]) => !isInternalProperty(key)), readOnly)
  }

  eq(other: FrontmatterWidget) {
    return other.source === this.source && other.readOnly === this.readOnly
  }

  toDOM(view: EditorView) {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-frontmatter-wrap'
    if (!this.entries.length) { wrap.classList.add('is-hidden'); return wrap }

    const card = document.createElement('div')
    card.className = 'cm-md-frontmatter-card'
    card.setAttribute('aria-label', '文档属性')

    const header = document.createElement('div')
    header.className = 'cm-md-frontmatter-header'

    const title = document.createElement('span')
    title.className = 'cm-md-frontmatter-title'
    title.textContent = '属性'

    const count = document.createElement('span')
    count.className = 'cm-md-frontmatter-count'
    count.textContent = String(this.entries.length)
    title.append(count)
    header.append(title)

    const enterEdit = () => {
      if (view.state.readOnly) return
      const firstLineEnd = view.state.doc.line(1).to
      const anchor = Math.min(firstLineEnd + 1, view.state.doc.length)
      view.dispatch({ selection: { anchor }, effects: previewFocus(true) })
      view.focus()
    }

    if (!this.readOnly) {
      const editBtn = document.createElement('button')
      editBtn.type = 'button'
      editBtn.className = 'cm-md-frontmatter-edit'
      editBtn.textContent = '编辑源码'
      editBtn.addEventListener('mousedown', event => event.preventDefault())
      editBtn.addEventListener('click', enterEdit)
      header.append(editBtn)
      card.addEventListener('dblclick', enterEdit)
    }

    card.append(header)

    const list = document.createElement('div')
    list.className = 'cm-md-frontmatter-list'
    for (const [key, value] of this.entries) {
      const row = document.createElement('div')
      row.className = 'cm-md-frontmatter-row'

      const keyEl = document.createElement('div')
      keyEl.className = 'cm-md-frontmatter-key'
      keyEl.textContent = key
      keyEl.title = key

      const valEl = document.createElement('div')
      valEl.className = 'cm-md-frontmatter-value'
      renderValue(valEl, value)

      row.append(keyEl, valEl)
      list.append(row)
    }
    card.append(list)
    wrap.append(card)
    return wrap
  }

  ignoreEvent() { return true }
}

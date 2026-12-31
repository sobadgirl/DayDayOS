/*
 * 空间不够时的呈现（参考 Notion）：不常驻右侧卡片，只在有批注的行尾显示数量；点数量或高亮文字才弹出面板。
 * 面板里的卡片仍是上游的 Card，增删改走上游命令。
 */
import type { EditorState, StateEffect } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import type { TabHold } from '../file-tabs/tab-retention'
import { AUTHOR } from './author'
import { host } from './obsidian/host'
import {
  anchorRange, appendReply, Card, commentConfig, commentField, deleteComment, deleteEntry, editEntry, hasMarginAnchor,
  repairAnchors, setResolved, toggleReaction, type CardCallbacks, type ParsedComment,
} from './upstream'

/** 编辑区窄于这个宽度时，正文和 320px 的卡片列放不下。 */
export const COMPACT_BELOW = 1000

const ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></svg>'

type Options = {
  hold?: TabHold
  /** 这个编辑器当前是否收起卡片。 */
  compact: (view: EditorView) => boolean
  visible: () => { comments: boolean; resolved: boolean }
  /** 宽度变化需要切换时返回要发出的配置更新。 */
  resize: (view: EditorView, width: number) => StateEffect<unknown> | null
}

const shown = (state: EditorState, resolved: boolean): ParsedComment[] =>
  (state.field(commentField, false)?.comments ?? []).filter(comment => hasMarginAnchor(comment) && (resolved || comment.status !== 'resolved'))

// 上游只在提交后才把批注写入文档。输入期间保留宿主标签，卡片提交或关闭即解除。
function watchDrafts(root: HTMLElement, hold?: TabHold) {
  if (!hold) return
  let release: (() => void) | undefined
  const check = () => {
    const editing = Array.from(root.querySelectorAll<HTMLTextAreaElement>('.dc-field__input'))
      .some(node => node.value !== '' || node.closest('.dc-field--edit'))
    if (editing) {
      release ??= hold()
      observer.observe(root, { childList: true, subtree: true })
    } else {
      observer.disconnect()
      release?.()
      release = undefined
    }
  }
  const observer = new MutationObserver(check)
  const input = (event: Event) => {
    if (event.target instanceof HTMLTextAreaElement && event.target.matches('.dc-field__input')) check()
  }
  root.addEventListener('input', input, true)
  return () => {
    root.removeEventListener('input', input, true)
    observer.disconnect()
    release?.()
  }
}

export function compactComments(options: Options) {
  return ViewPlugin.fromClass(class {
    private layer = document.createElement('div')
    private popover: HTMLElement | null = null
    private ids: string[] = []
    private cards = new Map<string, Card>()
    private dispose: (() => void) | null = null
    private observer: ResizeObserver | null = null
    private stopDrafts?: () => void

    constructor(readonly view: EditorView) {
      this.stopDrafts = watchDrafts(view.dom.querySelector<HTMLElement>('.doc-comment-margin') ?? view.dom, options.hold)
      this.layer.className = 'dc-badges'
      view.dom.append(this.layer)
      const fit = () => setTimeout(() => {
        if (!view.dom.isConnected) return
        const effect = options.resize(view, view.dom.clientWidth)
        if (effect) view.dispatch({ effects: effect })
      })
      if (typeof ResizeObserver !== 'undefined') {
        this.observer = new ResizeObserver(fit)
        this.observer.observe(view.dom)
      }
      fit()
      view.contentDOM.addEventListener('click', this.onClick)
      view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true })
      this.measure()
    }

    private onScroll = () => { this.close(); this.measure() }

    private onClick = (event: MouseEvent) => {
      if (!options.compact(this.view) || !this.view.state.selection.main.empty) return
      const id = (event.target as HTMLElement).closest<HTMLElement>('.doc-comment-span[data-cid]')?.dataset.cid
      if (id && shown(this.view.state, options.visible().resolved).some(comment => comment.id === id)) this.open([id], event.clientX, event.clientY + 16)
    }

    update(update: ViewUpdate) {
      this.measure()
      if (this.popover && (update.docChanged || !options.compact(update.view))) {
        // 回复、解决等写入后刷新面板里的卡片；全部删除或解决隐藏后关闭。
        setTimeout(() => this.refresh())
      }
    }

    private measure() {
      this.view.requestMeasure({
        key: this,
        read: () => {
          const { view } = this
          const visible = options.visible()
          if (!options.compact(view) || !visible.comments) return []
          const lines = new Map<number, { ids: string[]; top: number }>()
          const editorTop = view.dom.getBoundingClientRect().top
          for (const comment of shown(view.state, visible.resolved)) {
            const range = anchorRange(comment)
            if (!range) continue
            const line = view.state.doc.lineAt(range.from)
            const rect = view.coordsAtPos(range.from)
            if (!rect) continue
            const entry = lines.get(line.number) ?? { ids: [], top: rect.top - editorTop }
            entry.ids.push(comment.id)
            lines.set(line.number, entry)
          }
          return [...lines.values()]
        },
        write: lines => {
          this.view.dom.toggleAttribute('data-dc-badges', lines.length > 0)
          this.layer.replaceChildren(...lines.map(({ ids, top }) => {
            const badge = document.createElement('button')
            badge.type = 'button'
            badge.className = 'dc-badge'
            badge.style.top = `${top}px`
            badge.setAttribute('aria-label', `${ids.length} 条批注`)
            badge.innerHTML = `${ICON}<span>${ids.length}</span>`
            badge.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
            badge.addEventListener('click', () => {
              const box = badge.getBoundingClientRect()
              this.open(ids, box.right, box.bottom + 6)
            })
            return badge
          }))
        },
      })
    }

    private callbacks(): CardCallbacks {
      const { view } = this
      const report = <T extends { isErr(): boolean }>(result: T) => {
        if (result.isErr()) host().notify(`无法保存批注：${(result as unknown as { error: string }).error}`)
        return result
      }
      return {
        getAuthor: () => view.state.facet(commentConfig).author(),
        onHover: () => {},
        onClickAnchor: () => {},
        onResize: () => {},
        reply: (id, text) => report(appendReply(view, id, text, AUTHOR)),
        setResolved: (id, resolved) => report(setResolved(view, id, resolved)),
        remove: id => report(deleteComment(view, id)),
        editEntry: (id, index, text) => report(editEntry(view, id, index, text)),
        deleteEntry: (id, index) => report(deleteEntry(view, id, index)),
        toggleReaction: ({ id, entry, emoji }) => report(toggleReaction({ view, id, entry, emoji, author: AUTHOR })),
        repairAnchor: id => report(repairAnchors(view, new Set([id]))),
      } as CardCallbacks
    }

    private open(ids: string[], x: number, y: number) {
      this.close()
      this.ids = ids
      const popover = this.popover = document.createElement('div')
      popover.className = 'dc-popover dc-scope cm-editor'
      popover.setAttribute('role', 'dialog')
      popover.setAttribute('aria-label', '批注')
      document.body.append(popover)
      this.refresh()
      if (!this.popover) return
      const width = popover.offsetWidth
      popover.style.left = `${Math.max(8, Math.min(x - width, window.innerWidth - width - 8))}px`
      popover.style.top = `${Math.max(8, Math.min(y, window.innerHeight - Math.min(popover.offsetHeight, window.innerHeight * .7) - 8))}px`
      // 只有一条时直接带出回复框。
      if (ids.length === 1) popover.querySelector('.doc-comment-card')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))

      const outside = (event: Event) => {
        if (!(event.target as HTMLElement).closest?.('.dc-popover, .dc-menu, .dc-badge')) this.close()
      }
      const keys = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) this.close() }
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('keydown', keys)
      const stopDrafts = watchDrafts(popover, options.hold)
      this.dispose = () => {
        stopDrafts?.()
        document.removeEventListener('mousedown', outside, true)
        document.removeEventListener('keydown', keys)
      }
    }

    private refresh() {
      const popover = this.popover
      if (!popover) return
      const comments = shown(this.view.state, options.visible().resolved).filter(comment => this.ids.includes(comment.id))
      if (!comments.length || !options.compact(this.view)) { this.close(); return }
      for (const [id, card] of this.cards) {
        if (comments.some(comment => comment.id === id)) continue
        card.destroy()
        card.el.parentElement?.remove()
        this.cards.delete(id)
      }
      for (const comment of comments) {
        const existing = this.cards.get(comment.id)
        if (existing) { existing.update(comment); continue }
        const card = new Card(comment, this.callbacks(), { sourcePath: () => '', collapsible: false, colorForAuthor: () => null })
        const item = document.createElement('div')
        item.className = 'dc-popover-item'
        const range = anchorRange(comment)
        const quote = document.createElement('blockquote')
        quote.textContent = range ? this.view.state.sliceDoc(range.from, range.to).replace(/<!--[\s\S]*?-->/g, '') : ''
        item.append(quote, card.el)
        popover.append(item)
        this.cards.set(comment.id, card)
      }
    }

    private close() {
      this.dispose?.()
      this.dispose = null
      for (const card of this.cards.values()) card.destroy()
      this.cards.clear()
      this.popover?.remove()
      this.popover = null
    }

    destroy() {
      this.stopDrafts?.()
      this.observer?.disconnect()
      this.view.contentDOM.removeEventListener('click', this.onClick)
      this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
      this.close()
      this.layer.remove()
    }
  })
}

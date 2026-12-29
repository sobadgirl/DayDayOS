import { createRefIcon, linkRefKind } from '../features/chat-messages/ref-icon'
import { withoutComments } from '../features/doc-comments/reading'
import { linkId } from '../features/doc-store/service'

export type CellRenderOptions = {
  readOnly?: boolean
  onToggleTask?: (lineIndex: number, nextChecked: boolean) => void
  onOpenLink?: (href: string, id?: string, options?: { newTab?: boolean }) => void
  /** 解析本地标准 Markdown 相对图片地址；返回 data URL，失败或越界则 reject。 */
  resolveImage?: (href: string, signal?: AbortSignal) => Promise<string>
  /** 点击已加载的图片时打开大图预览。 */
  onOpenImage?: (src: string, alt: string) => void
  signal?: AbortSignal
}

type ParsedLink = { label: string; href: string; id?: string; end: number }

const INLINE_SOURCE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_|\\([\\`*_{}[\]()#+\-.!|~])|!\[|\[)/.source

function findMatchingBracket(text: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) { i++; continue }
    if (ch === '\n') return -1
    if (ch === '`') {
      const start = i
      while (i < text.length && text[i] === '`') i++
      const ticks = i - start
      const close = text.indexOf('`'.repeat(ticks), i)
      if (close >= 0) { i = close + ticks - 1; continue }
      i--
      continue
    }
    if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function parseLinkDestination(text: string, openParen: number): { href: string; id?: string; end: number } | null {
  let i = openParen + 1
  const skipSpace = () => { while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++ }
  skipSpace()
  let href = ''
  if (text[i] === '<') {
    i++
    const start = i
    while (i < text.length && text[i] !== '>' && text[i] !== '\n') {
      if (text[i] === '\\' && i + 1 < text.length) { i += 2; continue }
      i++
    }
    if (text[i] !== '>') return null
    href = text.slice(start, i)
    i++
  } else {
    const start = i
    let depth = 0
    while (i < text.length) {
      const ch = text[i]
      if (ch === '\\' && i + 1 < text.length) { i += 2; continue }
      if (ch === ' ' || ch === '\t' || ch === '\n') break
      if (ch === '(') depth++
      else if (ch === ')') {
        if (depth === 0) break
        depth--
      }
      i++
    }
    if (i === start) return null
    href = text.slice(start, i)
  }
  skipSpace()
  let title: string | undefined
  if (text[i] === '"' || text[i] === "'" || text[i] === '(') {
    const closeChar = text[i] === '(' ? ')' : text[i]
    i++
    const start = i
    while (i < text.length && text[i] !== closeChar && text[i] !== '\n') {
      if (text[i] === '\\' && i + 1 < text.length) { i += 2; continue }
      i++
    }
    if (text[i] !== closeChar) return null
    title = text.slice(start, i)
    i++
    skipSpace()
  }
  if (text[i] !== ')') return null
  return { href, id: title ? linkId(title) : undefined, end: i + 1 }
}

function parseInlineLink(text: string, start: number, allowEmptyLabel = false): ParsedLink | null {
  if (text[start] !== '[') return null
  const labelEnd = findMatchingBracket(text, start)
  if (labelEnd < 0 || (!allowEmptyLabel && labelEnd <= start + 1) || text[labelEnd + 1] !== '(') return null
  const destination = parseLinkDestination(text, labelEnd + 1)
  if (!destination || !destination.href) return null
  return {
    label: text.slice(start + 1, labelEnd),
    href: destination.href,
    id: destination.id,
    end: destination.end,
  }
}

function appendCellLink(parent: HTMLElement, parsed: ParsedLink, options: CellRenderOptions) {
  const kind = linkRefKind(parsed.href)
  const link = document.createElement('a')
  link.className = kind ? 'cm-md-cell-link ref' : 'cm-md-cell-link'
  link.setAttribute('data-md-href', parsed.href)
  if (parsed.id) link.setAttribute('data-md-id', parsed.id)
  if (kind) {
    link.setAttribute('data-ref', kind)
    link.append(createRefIcon(kind))
  }
  link.append(parsed.label)
  const isWeb = /^https?:\/\//i.test(parsed.href)
  const isMail = /^mailto:/i.test(parsed.href)
  if (isWeb || isMail) {
    link.href = parsed.href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  } else {
    link.href = '#'
  }
  const fileRef = kind !== null && kind !== 'url'
  const canInvokeOpen = Boolean(options.onOpenLink)
  link.addEventListener('mousedown', event => {
    const open = event.button === 0
    const newTab = open && (event.altKey || event.shiftKey)
    const modOpen = open && (event.metaKey || event.ctrlKey)
    if (!open || !(options.readOnly || modOpen || newTab || fileRef)) return
    if (isMail || (isWeb && !canInvokeOpen)) {
      event.stopPropagation()
      return
    }
    if (!canInvokeOpen) return
    event.preventDefault()
    event.stopPropagation()
    options.onOpenLink?.(parsed.href, parsed.id, newTab ? { newTab: true } : undefined)
  })
  link.addEventListener('click', event => {
    if (!isWeb && !isMail) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const open = event.button === 0
    const newTab = open && (event.altKey || event.shiftKey)
    const modOpen = open && (event.metaKey || event.ctrlKey)
    if (isWeb && canInvokeOpen && open && (options.readOnly || modOpen || newTab)) {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  parent.append(link)
}

function appendInline(parent: HTMLElement, text: string, options: CellRenderOptions) {
  let last = 0
  const regex = new RegExp(INLINE_SOURCE, 'g')
  for (let match = regex.exec(text); match; match = regex.exec(text)) {
    if (match.index > last) parent.append(text.slice(last, match.index))
    const token = match[0]
    if (match[2]) {
      parent.append(match[2])
    } else if (token === '![') {
      const parsed = parseInlineLink(text, match.index + 1, true)
      if (!parsed) {
        parent.append(token)
        last = match.index + token.length
        continue
      }
      if (/\.dbase(?:#[^>]*)?$/i.test(parsed.href)) {
        const badge = document.createElement('span')
        badge.className = 'cm-md-cell-wiki'
        badge.textContent = parsed.label || parsed.href
        parent.append(badge)
      } else if (/^(https?:|data:image\/|blob:|\/)/i.test(parsed.href)) {
        const img = document.createElement('img')
        img.className = 'cm-md-cell-image'
        img.src = parsed.href
        img.alt = parsed.label
        img.loading = 'lazy'
        if (options.onOpenImage) {
          img.addEventListener('click', event => {
            event.stopPropagation()
            options.onOpenImage?.(img.src, parsed.label)
          })
        }
        parent.append(img)
      } else if (options.resolveImage) {
        const label = parsed.label || parsed.href
        const badge = document.createElement('span')
        badge.className = 'cm-md-cell-wiki cm-md-cell-image-placeholder'
        badge.textContent = label
        badge.title = `${parsed.href}（图片加载中）`
        parent.append(badge)
        const signal = options.signal
        void options.resolveImage(parsed.href, signal).then(url => {
          if (signal?.aborted || !badge.isConnected) return
          const img = document.createElement('img')
          img.className = 'cm-md-cell-image'
          img.src = url
          img.alt = parsed.label
          img.loading = 'lazy'
          if (options.onOpenImage) {
            img.addEventListener('click', event => {
              event.stopPropagation()
              options.onOpenImage?.(url, label)
            })
          }
          badge.replaceWith(img)
        }).catch(cause => {
          if (signal?.aborted || !badge.isConnected) return
          const reason = cause instanceof Error && cause.message === 'outside' ? '目录外图片' : '图片读取失败'
          badge.title = `${parsed.href}（${reason}）`
        })
      } else {
        const badge = document.createElement('span')
        badge.className = 'cm-md-cell-wiki'
        badge.textContent = parsed.label || parsed.href
        parent.append(badge)
      }
      last = parsed.end
      regex.lastIndex = parsed.end
      continue
    } else if (token === '[') {
      const parsed = parseInlineLink(text, match.index)
      if (!parsed) {
        parent.append(token)
        last = match.index + token.length
        continue
      }
      appendCellLink(parent, parsed, options)
      last = parsed.end
      regex.lastIndex = parsed.end
      continue
    } else if (token.startsWith('`')) {
      const code = document.createElement('code')
      code.textContent = token.slice(1, -1)
      parent.append(code)
    } else if (token.startsWith('**') || token.startsWith('__')) {
      const strong = document.createElement('strong')
      appendInline(strong, token.slice(2, -2), options)
      parent.append(strong)
    } else if (token.startsWith('~~')) {
      const del = document.createElement('del')
      appendInline(del, token.slice(2, -2), options)
      parent.append(del)
    } else if (token.startsWith('*') || token.startsWith('_')) {
      const em = document.createElement('em')
      appendInline(em, token.slice(1, -1), options)
      parent.append(em)
    }
    last = match.index + token.length
  }
  if (last < text.length) parent.append(text.slice(last))
}

/** 将单元格源码里的 `<br>` 拆分为逻辑行，供渲染与任务切换共用。 */
export function splitCellLines(source: string) {
  return source.split(/<br\s*\/?>|\r?\n/i)
}

/** 切换单元格指定行的任务勾选状态，返回新的单元格源码；非任务行返回 null。 */
export function toggleCellTask(source: string, lineIndex: number, nextChecked: boolean): string | null {
  const lines = splitCellLines(source)
  const target = lines[lineIndex]
  if (target === undefined) return null
  const match = /^(\s*[-*+]\s+\[)([ xX-])(\]\s*.*)$/.exec(target)
  if (!match) return null
  lines[lineIndex] = `${match[1]}${nextChecked ? 'x' : ' '}${match[3]}`
  return lines.join('<br>')
}

/** 渲染非编辑态单元格：支持多行、有序/无序列表、任务框、标题、引用及行内 Markdown。 */
export function renderCellContent(cell: HTMLElement, source: string, options: CellRenderOptions = {}) {
  cell.replaceChildren()
  const clean = withoutComments(source)
  if (!clean) return
  const lines = splitCellLines(clean)
  const multi = lines.length > 1
  // 按缩进推算列表层级，和编辑器里的嵌套显示一致。
  const indents: number[] = []
  const depthOf = (raw: string) => {
    const width = (/^[ \t]*/.exec(raw)![0]).replace(/\t/g, '    ').length
    while (indents.length && indents[indents.length - 1] > width) indents.pop()
    if (!indents.length || indents[indents.length - 1] < width) indents.push(width)
    return indents.length - 1
  }
  const BULLETS = ['•', '◦', '▪']

  lines.forEach((raw, index) => {
    const line = raw.trimEnd()
    if (!line.trim()) {
      if (multi) {
        const spacer = document.createElement('div')
        spacer.className = 'cm-md-cell-line is-blank'
        cell.append(spacer)
      }
      return
    }

    const taskMatch = /^\s*[-*+]\s+\[([ xX-])\]\s*(.*)$/.exec(line)
    if (taskMatch) {
      const row = document.createElement('div')
      row.className = 'cm-md-cell-li is-task'
      row.style.setProperty('--cell-depth', String(depthOf(raw)))
      const state = taskMatch[1].toLowerCase()
      const checked = state === 'x'
      const canceled = state === '-'
      const box = document.createElement('button')
      box.type = 'button'
      box.className = 'cm-md-task'
      box.setAttribute('role', 'checkbox')
      box.setAttribute('aria-checked', checked ? 'true' : 'false')
      if (canceled) box.dataset.state = 'canceled'
      box.disabled = Boolean(options.readOnly)
      box.tabIndex = -1
      box.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
      box.addEventListener('click', event => {
        event.stopPropagation()
        if (!options.readOnly) options.onToggleTask?.(index, !checked)
      })
      const body = document.createElement('span')
      body.className = 'cm-md-cell-li-body'
      if (checked) body.classList.add('cm-md-task-done')
      else if (canceled) body.classList.add('cm-md-task-canceled')
      appendInline(body, taskMatch[2], options)
      row.append(box, body)
      cell.append(row)
      return
    }

    const ulMatch = /^\s*[-*+]\s+(.*)$/.exec(line)
    if (ulMatch) {
      const row = document.createElement('div')
      row.className = 'cm-md-cell-li is-ul'
      const depth = depthOf(raw)
      row.style.setProperty('--cell-depth', String(depth))
      const marker = document.createElement('span')
      marker.className = 'cm-md-cell-marker'
      marker.setAttribute('aria-hidden', 'true')
      marker.textContent = BULLETS[depth % 3]
      const body = document.createElement('span')
      body.className = 'cm-md-cell-li-body'
      appendInline(body, ulMatch[1], options)
      row.append(marker, body)
      cell.append(row)
      return
    }

    const olMatch = /^\s*(\d+\.)\s+(.*)$/.exec(line)
    if (olMatch) {
      const row = document.createElement('div')
      row.className = 'cm-md-cell-li is-ol'
      row.style.setProperty('--cell-depth', String(depthOf(raw)))
      const marker = document.createElement('span')
      marker.className = 'cm-md-cell-marker'
      marker.setAttribute('aria-hidden', 'true')
      marker.textContent = olMatch[1]
      const body = document.createElement('span')
      body.className = 'cm-md-cell-li-body'
      appendInline(body, olMatch[2], options)
      row.append(marker, body)
      cell.append(row)
      return
    }

    const headingMatch = /^\s*(#{1,3})\s+(.*)$/.exec(line)
    if (headingMatch) {
      const row = document.createElement('div')
      row.className = `cm-md-cell-heading is-h${headingMatch[1].length}`
      appendInline(row, headingMatch[2], options)
      cell.append(row)
      return
    }

    const quoteMatch = /^\s*>\s?(.*)$/.exec(line)
    if (quoteMatch) {
      const row = document.createElement('div')
      row.className = 'cm-md-cell-quote'
      appendInline(row, quoteMatch[1], options)
      cell.append(row)
      return
    }

    if (multi) {
      const row = document.createElement('div')
      row.className = 'cm-md-cell-line'
      appendInline(row, line, options)
      cell.append(row)
    } else {
      appendInline(cell, line, options)
    }
  })
}

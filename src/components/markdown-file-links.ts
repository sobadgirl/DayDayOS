import { acceptCompletion, autocompletion, completionStatus, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { Prec, type EditorState, type Extension } from '@codemirror/state'
import { Decoration, keymap, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view'
import { makeDocLink, searchProjectDocs, type DocTarget } from '../features/doc-store/service'
import { baseName, decodePercent, isImagePath, linkDestination, markdownFileLink, relativePath, searchFiles, searchFolders } from '../features/file-links/file-links'
import type { WikiScopeValue } from '../features/wiki-links/wiki-links'
import { linkedFile } from './markdown-link-target'
import { createSlashSource, type SlashOption, type SubPageRequest, type UploadRequest } from './markdown-slash'

function inCode(state: EditorState, pos: number) {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (/^(FencedCode|CodeBlock|InlineCode)$/.test(node.name)) return true
  }
  return false
}

const MENTION = /@[^\s@[\]()<>`]*/
const PAGES = { name: '链接到文件', rank: 0 }
const FOLDERS = { name: '进入文件夹', rank: 1 }
type MentionOption = Completion & { kind: 'file' | 'image' | 'folder'; path: string }

/** 第二行显示所在位置；层级深时只留首尾。根目录下的文件显示工作目录名。 */
function location(relative: string, root: string) {
  const parts = relative.split('/').slice(0, -1)
  if (!parts.length) return baseName(root)
  return parts.length > 2 ? `${parts[0]} / … / ${parts.at(-1)}` : parts.join(' / ')
}

const ICONS: Record<MentionOption['kind'], string> = {
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8M8 17h8"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
}

function icon(completion: Completion) {
  const element = document.createElement('span')
  // 第二行会省略中间层级，悬停整行显示完整路径。图标渲染时还没挂到条目上，挂好后再设置。
  queueMicrotask(() => element.closest('li')?.setAttribute('title', (completion as MentionOption).path))
  element.className = 'cm-mention-icon'
  element.setAttribute('aria-hidden', 'true')
  const { glyph } = completion as Partial<SlashOption>
  if (glyph) { element.classList.add('is-glyph'); element.textContent = glyph; return element }
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[(completion as MentionOption).kind]}</svg>`
  return element
}

/** 弹出列表时给正在输入的 `@名称` 或 `/命令` 加底色。 */
const mentionPill = ViewPlugin.fromClass(class {
  decorations: DecorationSet = Decoration.none
  update(update: ViewUpdate) {
    const { state } = update
    const head = state.selection.main.head
    const line = state.doc.lineAt(head)
    const match = completionStatus(state) === null ? null : /[@/][^\s@[\]()<>`]*$/.exec(line.text.slice(0, head - line.from))
    this.decorations = match ? Decoration.set(Decoration.mark({ class: 'cm-mention-query' }).range(head - match[0].length, head)) : Decoration.none
  }
}, { decorations: plugin => plugin.decorations })

/** 计算两个文件所在目录的树距离（当前文档的伴生同名目录视为距离 0）。 */
export function directoryDistance(fromPath: string, targetPath: string): number {
  const fromParts = fromPath.replace(/\\/g, '/').split('/').filter(Boolean)
  const targetParts = targetPath.replace(/\\/g, '/').split('/').filter(Boolean)
  if (!fromParts.length) return Math.max(0, targetParts.length - 1)
  const fromName = fromParts.at(-1)!
  const fromDir = fromParts.slice(0, -1)
  const targetDir = targetParts.slice(0, -1)
  let shared = 0
  const limit = Math.min(fromDir.length, targetDir.length)
  while (shared < limit && fromDir[shared] === targetDir[shared]) shared++
  let dist = (fromDir.length - shared) + (targetDir.length - shared)
  const stem = fromName.replace(/\.(md|markdown|dbase)$/i, '')
  if (stem && dist > 0) {
    const companionDir = [...fromDir, stem]
    if (targetDir.length >= companionDir.length && companionDir.every((part, i) => targetDir[i] === part)) {
      dist -= 1
    }
  }
  return dist
}

/** 输入 `@` 后按文件名引用工作目录里的文件。邮箱地址和代码里的 `@` 不触发。 */
export function fileMentionSource(path: string, scope: () => WikiScopeValue | undefined, docs?: () => DocTarget | undefined) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const match = context.matchBefore(MENTION)
    const current = scope()
    if (!match || !current || context.state.readOnly || inCode(context.state, match.from)) return null
    if (/[A-Za-z0-9._%+-]/.test(context.state.sliceDoc(Math.max(0, match.from - 1), match.from))) return null
    const query = match.text.slice(1)
    const controller = new AbortController()
    // 文档一变动立刻取消上一轮未完成的查询，避免 `@画` 的慢请求阻塞或覆盖最新的 `@画板` 搜索。
    context.addEventListener('abort', () => controller.abort(), { onDocChange: true })
    const docTarget = docs?.()
    const root = current.root.replace(/\/+$/, '')
    let usedIndex = false
    const searchByIndex = async () => {
      if (!docTarget || !query || query.includes('/')) return null
      try {
        const result = await searchProjectDocs(docTarget, query, {
          content: false,
          limit: 60,
          fromPath: path,
          signal: controller.signal,
        })
        if (!result.indexReady || !result.items.length) return null
        usedIndex = true
        return result.items
          .filter(item => item.kind !== 'folder' && typeof item.path === 'string' && item.path.length > 0)
          .map(item => {
            const relative = item.path.startsWith(`${root}/`)
              ? item.path.slice(root.length + 1)
              : item.path.replace(/^\/+/, '')
            return { relative, path: `${root}/${relative}` }
          })
      } catch {
        return null
      }
    }
    const found = await Promise.all([
      searchByIndex().then(indexed => indexed ?? (controller.signal.aborted ? [] : searchFiles(current, query))),
      searchFolders(current, query),
    ]).catch(() => null)
    if (!found || context.aborted || controller.signal.aborted) return null
    const [rawFiles, folders] = found
    const files = usedIndex
      ? rawFiles
      : [...rawFiles].sort((a, b) => directoryDistance(path, a.path) - directoryDistance(path, b.path))
    // 选文件夹只是进到下一层，继续列它里面的内容。名字带空格等字符的目录无法作为 `@` 查询，不列出。
    const into: MentionOption[] = folders.filter(folder => !/[\s@[\]()<>`]/.test(folder)).map(folder => ({
      label: baseName(folder),
      detail: location(folder, current.root),
      section: FOLDERS,
      kind: 'folder',
      path: `${current.root.replace(/\/+$/, '')}/${folder}`,
      apply: (view, _, from, to) => {
        const insert = `@${folder}/`
        view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.complete' })
        startCompletion(view)
      },
    }))
    const options: MentionOption[] = files.filter(file => file.path !== path).map(file => ({
      label: baseName(file.relative),
      detail: location(file.relative, current.root),
      section: PAGES,
      kind: isImagePath(file.relative) ? 'image' : 'file',
      path: file.path,
      apply: (view, _, from, to) => {
        const link = markdownFileLink(path, file.path)
        // 后面补一个空格好继续写；本来就有空格时只把光标移过去。
        const spaced = view.state.sliceDoc(to, to + 1) === ' '
        view.dispatch({ changes: { from, to, insert: spaced ? link : `${link} ` }, selection: { anchor: from + link.length + 1 }, userEvent: 'input.complete' })
        const target = docs?.()
        if (target && /\.(md|markdown)$/i.test(file.path)) void withDocumentId(view, from, link, target, path, file.path)
      },
    }))
    // 后端已经按输入过滤和排序。
    const all = [...options, ...into]
    return all.length ? { from: match.from, options: all, filter: false } : null
  }
}

/**
 * 引用 Markdown 文档时再补上它的编号：`[文件名.md](路径 "id:编号")`，改名或移动后仍能找到。
 * 先写普通链接，不让输入等网络；编号回来时链接还在原处、原样没动才替换，否则放弃（链接照常可用）。
 */
async function withDocumentId(view: EditorView, from: number, written: string, target: DocTarget, source: string, to: string) {
  try {
    const label = baseName(to)
    const upgraded = await makeDocLink(target, source, to, label)
    if (!view.dom.isConnected || upgraded === written || view.state.sliceDoc(from, from + written.length) !== written) return
    view.dispatch({ changes: { from, to: from + written.length, insert: upgraded }, userEvent: 'input.complete' })
  } catch { /* 没有编号也是有效链接；整理时可以补 */ }
}

export function fileMention(path: string, scope: () => WikiScopeValue | undefined, onUpload?: () => UploadRequest | undefined, docs?: () => DocTarget | undefined, onSubPage?: () => SubPageRequest | undefined, options?: { inline?: boolean }): Extension {
  return [
    autocompletion({
      override: [fileMentionSource(path, scope, docs), createSlashSource(onUpload, onSubPage, options)],
      icons: false,
      tooltipClass: () => 'cm-mention-menu',
      addToOptions: [{ position: 20, render: icon }],
    }),
    mentionPill,
    Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
  ]
}

const unescapeLabel = (raw: string) => raw.replace(/\\([\\[\]])/g, '$1')
const escapeLabel = (label: string) => label.replace(/[\\[\]]/g, '\\$&')
const mdStem = (name: string) => name.replace(/\.(md|markdown)$/i, '')

/** 把文档里指向 `missing` 的链接改指向 `next`（使用原始中文路径；显示文字与旧文件名一致时同步更新），返回要做的改动。 */
export function relinkChanges(state: EditorState, document: string, missing: string, next: string) {
  const changes: { from: number; to: number; insert: string }[] = []
  const oldName = baseName(missing), newName = baseName(next)
  const oldStem = mdStem(oldName), newStem = mdStem(newName)
  ;(ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state)).iterate({
    enter: node => {
      if (node.name !== 'URL') return
      const written = state.sliceDoc(node.from, node.to)
      const angled = written.startsWith('<') && written.endsWith('>')
      const raw = angled ? written.slice(1, -1) : written
      if (linkedFile(raw, document) !== missing) return
      if (oldName !== newName && node.node.parent?.name === 'Link') {
        const marks = node.node.parent.getChildren('LinkMark')
        if (marks.length >= 2 && marks[1].from > marks[0].to) {
          const label = unescapeLabel(state.sliceDoc(marks[0].to, marks[1].from))
          const renamed = label === oldName ? newName : label === oldStem ? newStem : null
          if (renamed !== null && renamed !== label) {
            changes.push({ from: marks[0].to, to: marks[1].from, insert: escapeLabel(renamed) })
          }
        }
      }
      const fragment = raw.includes('#') ? decodePercent(raw.slice(raw.indexOf('#'))) : ''
      const relative = relativePath(document, next)
      const insert = angled
        ? `<${relative.replace(/[<>#]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`).replace(/%(?=[0-9A-Fa-f]{2})/g, '%25')}${fragment}>`
        : linkDestination(relative, fragment)
      changes.push({ from: node.from, to: node.to, insert })
    },
  })
  return changes
}

import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, indentOnInput, LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { getChunks, unifiedMergeView } from '@codemirror/merge'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { Annotation, Compartment, EditorState, Prec, Transaction, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view'
import { memo, useContext, useEffect, useRef } from 'react'
import { BaseScope } from '../features/bases/context'
import { FileDisplayRootsContext } from './FileEditor'
import { ProjectFileEditorState } from './file-editor-state'
import { tabSelection } from '../features/file-tabs/tab-view-state'
import { useTabHold } from '../features/file-tabs/tab-retention'
import { commentCommands, docComments, type CommentCommand } from '../features/doc-comments/editor'
import type { DocTarget } from '../features/doc-store/service'
import { EditorAssetContext } from '../features/editor-assets/service'
import { WikiScope } from '../features/wiki-links/wiki-links'
import { cmYjsSyncExtension } from '../features/collab/cm-yjs-sync'
import type { YjsCollabDoc } from '../features/collab/yjs-collab-doc'
import type { Relink } from '../features/file-links/BrokenLink'
import type { BodyEditorEngine } from '../features/doc-properties/split-body'
import type { LiveFileConflict } from '../features/live-file/sync-engine'
import { toDiskText, toEditorText, type TextFormat } from '../features/live-file/text-format'
import { fileMention, relinkChanges } from './markdown-file-links'
import { markdownLinkTarget } from './markdown-link-target'
import { markdownLists } from './markdown-lists'
import { markdownHighlight, markdownSyntax } from './markdown-syntax'
import { markdownLivePreview, previewFocus } from './markdown-live-preview'
import { selectionMenu } from './markdown-selection-menu'
import { wikiScopeChanged, wikiScopeKey } from './markdown-live-wiki'
import './live-file.css'
import './markdown-theme.css'

/** 由同步引擎写入的内容（外部修改、合并、冲突处理），不再回传给引擎。 */
const fromEngine = Annotation.define<boolean>()

/** 只读时连菜单、批注卡片这类程序化改动也拦下，只放行引擎载入的内容。 */
const readOnlyState = (readOnly: boolean): Extension => [
  EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
  readOnly ? EditorState.changeFilter.of(transaction => Boolean(transaction.annotation(fromEngine))) : [],
]

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'var(--panel)', fontSize: 'max(11px, calc(var(--editor-font-size) - 2px))' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '14px 0 48px', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0 18px 0 10px' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--faint)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 14px', minWidth: '34px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--hover)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-soft)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--warn-soft)' },
  '.cm-panels': { backgroundColor: 'var(--raise)', color: 'var(--ink)', borderColor: 'var(--line)' },
  '.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText': { backgroundColor: 'var(--bad-soft)' },
  '.cm-merge-b .cm-changedText, .cm-insertedLine .cm-changedText': { backgroundColor: 'var(--ok-soft)' },
  '.cm-deletedChunk': { backgroundColor: 'var(--bad-soft)', paddingLeft: '10px' },
  '.cm-insertedLine, .cm-changedLine': { backgroundColor: 'var(--ok-soft)' },
  '.cm-chunkButtons': { display: 'flex', gap: '6px', padding: '4px 0' },
  '.cm-chunkButtons button': {
    font: '12px/1.4 var(--font)', padding: '3px 10px', borderRadius: '999px', cursor: 'pointer',
    border: '1px solid var(--line-2)', background: 'var(--panel)', color: 'var(--ink-2)',
  },
  '.cm-chunkButtons button[name=accept]': { borderColor: 'var(--accent-line)', color: 'var(--accent)' },
  '.cm-chunkButtons button:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '1px' },
})

/** 冲突块按钮的文案：编辑器里是“我的”，对比的是外部版本。 */
const phrases = EditorState.phrases.of({ Accept: '保留我的', Reject: '用外部的' })

const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path
const markdownFile = (path: string) => /\.(md|markdown)$/i.test(path)

/**
 * 与官方 Desktop 编辑器相同：按文件名在 language-data 中匹配语言，按需加载。
 * Markdown 例外：直接用带 GFM（表格、任务列表、删除线）的解析，代码块按语言高亮，实时预览依赖这棵语法树。
 */
async function languageFor(path: string): Promise<Extension> {
  const description = LanguageDescription.matchFilename(languages, fileName(path).replace(/\.dbase$/i, '.yaml'))
  return description ? await description.load() : []
}
const proseFile = (path: string) => /\.(md|markdown|mdx|txt|rst|adoc)$/i.test(path) || !/\.[^/]+$/.test(path)

/** 把编辑器内容最小化地替换成 next，光标和滚动位置尽量不跳。 */
function replaceContent(view: EditorView, next: string) {
  const current = view.state.doc.toString()
  if (current === next) return
  let start = 0
  const limit = Math.min(current.length, next.length)
  while (start < limit && current.charCodeAt(start) === next.charCodeAt(start)) start++
  let endCurrent = current.length, endNext = next.length
  while (endCurrent > start && endNext > start && current.charCodeAt(endCurrent - 1) === next.charCodeAt(endNext - 1)) { endCurrent--; endNext-- }
  view.dispatch({
    changes: { from: start, to: endCurrent, insert: next.slice(start, endNext) },
    annotations: [fromEngine.of(true), Transaction.addToHistory.of(false)],
  })
}

type Props = {
  engine: BodyEditorEngine
  path: string
  format: TextFormat
  readOnly: boolean
  /** 阅读态（readOnly=true）但文件本身可写时，仍允许点击切换任务复选框。 */
  canToggleTask?: boolean
  conflict?: LiveFileConflict
  label: string
  /** Markdown 实时预览：按渲染样子显示，光标所在行露出源码。 */
  preview?: boolean
  onOpenLink?: (path: string, id?: string, options?: { newTab?: boolean }) => void
  /** 供链接修复改写当前文档。 */
  relinkRef?: { current: Relink | null }
  /** 供工具栏执行批注命令（命令 ID 与 Obsidian 插件一致）。 */
  commentRef?: { current: ((command: CommentCommand) => void) | null }
  /** 是否显示批注卡片列。 */
  commentCards?: boolean
  /** 供外层在标题与正文之间切换焦点。 */
  focusBodyRef?: { current: (() => void) | null }
  /** 供目录大纲平滑滚动到指定字符位置。 */
  scrollToPosRef?: { current: ((pos: number) => void) | null }
  /** 供目录大纲读取任意字符位置在视口中的 Y 坐标（不受虚拟滚动影响）。 */
  posTopRef?: { current: ((pos: number) => number | null) | null }
  /** 编辑器首次挂载或切换文件就绪时通知外层。 */
  onReady?: () => void
  onFocusTitle?: () => void
  /** 粘贴或拖拽文件到编辑器时触发上传。 */
  onUploadFiles?: (files: File[], pos?: number) => void
  /** 斜杠命令选择插入图片或附件时触发。 */
  onRequestUpload?: (kind: 'image' | 'file', pos: number) => void
  /** 斜杠命令选择创建子文档时触发。 */
  onRequestSubPage?: (pos: number) => void
  /** 供外层在异步上传完成后把链接插入编辑器。 */
  insertRef?: { current: ((text: string, pos?: number) => void) | null }
  /** 可选：项目绑定 Hub 协同房间时传入，启用 Y.Text 双向实时同步与远端光标。 */
  collab?: {
    doc: YjsCollabDoc
    userName?: string
    userColor?: string
    readOnly?: boolean
  }
}

/** CodeMirror 6 编辑器：每次输入交给同步引擎，引擎替换的内容在这里局部更新。 */
function LiveCodeEditor({ engine, path, format, readOnly, canToggleTask, conflict, label, preview = false, onOpenLink, relinkRef, commentRef, commentCards = true, focusBodyRef, scrollToPosRef, posTopRef, onReady, onFocusTitle, onUploadFiles, onRequestUpload, onRequestSubPage, insertRef, collab }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const tab = useContext(ProjectFileEditorState)?.tab
  const hold = useTabHold()
  const view = useRef<EditorView | null>(null)
  const readOnlySlot = useRef(new Compartment())
  const mergeSlot = useRef(new Compartment())
  const languageSlot = useRef(new Compartment())
  const previewSlot = useRef(new Compartment())
  const previewActive = useRef(preview)
  const labelSlot = useRef(new Compartment())
  const collabSlot = useRef(new Compartment())
  const openLinkRef = useRef(onOpenLink)
  openLinkRef.current = onOpenLink
  const canToggleTaskRef = useRef(canToggleTask ?? !readOnly)
  canToggleTaskRef.current = canToggleTask ?? !readOnly
  const onFocusTitleRef = useRef(onFocusTitle)
  onFocusTitleRef.current = onFocusTitle
  const uploadFilesRef = useRef(onUploadFiles)
  uploadFilesRef.current = onUploadFiles
  const uploadRequestRef = useRef(onRequestUpload)
  uploadRequestRef.current = onRequestUpload
  const subPageRequestRef = useRef(onRequestSubPage)
  subPageRequestRef.current = onRequestSubPage
  const baseScope = useContext(BaseScope)
  const baseScopeRef = useRef(baseScope)
  baseScopeRef.current = baseScope
  const wikiScope = useContext(WikiScope)
  const wikiScopeRef = useRef(wikiScope)
  wikiScopeRef.current = wikiScope
  const displayRoots = useContext(FileDisplayRootsContext)
  const displayRootsRef = useRef(displayRoots)
  displayRootsRef.current = displayRoots
  // 项目里引用文档时补上编号；文件视图没有项目，不补。
  const assetTarget = useContext(EditorAssetContext)
  const docsRef = useRef<DocTarget | undefined>(undefined)
  docsRef.current = assetTarget?.projectId ? { projectId: assetTarget.projectId, owner: assetTarget.owner } : undefined
  const wikiKey = wikiScopeKey(wikiScope)
  const previewExtension = useRef<Extension | null>(null)
  const livePreview = () => previewExtension.current ??= markdownLivePreview({
    path,
    wiki: {
      scope: () => wikiScopeRef.current,
      base: () => baseScopeRef.current,
      displayRoots: () => displayRootsRef.current,
      openFile: onOpenLink ? (target, options) => {
        if (options?.newTab) openLinkRef.current?.(target, undefined, options)
        else openLinkRef.current?.(target)
      } : undefined,
    },
    table: {
      save: () => { void engine.flush() },
      composing: active => { engine.setComposing(active) },
    },
    docs: () => docsRef.current,
    openLink: (href, id, options) => {
      const target = markdownLinkTarget(href, path)
      if (target?.kind === 'web') window.open(target.url, '_blank', 'noopener,noreferrer')
      else if (target?.kind === 'file') {
        if (id && options?.newTab) openLinkRef.current?.(target.path, id, options)
        else if (id) openLinkRef.current?.(target.path, id)
        else if (options?.newTab) openLinkRef.current?.(target.path, undefined, options)
        else openLinkRef.current?.(target.path)
      }
    },
    canToggleTask: () => canToggleTaskRef.current,
  })
  const conflictActive = useRef(false)
  const resolving = useRef(false)

  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const snapshot = tab?.path === path && !parent.closest('.is-embedded') ? tab.snapshot : undefined
    const doc = toEditorText(engine.getState().text, format)
    const editor = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: tabSelection(snapshot, preview, doc.length),
        extensions: [
          // 混合换行时按 \n 分行，\r 作为字符保留，写回逐字节一致。
          format.lineEnding === 'mixed' ? EditorState.lineSeparator.of('\n') : [],
          lineNumbers(), highlightActiveLineGutter(),
          // Markdown 里不标出零宽空格：批注插件用它保护行首标记。
          highlightSpecialChars(markdownFile(path) ? { specialChars: /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u00ad\u061c\u200e\u200f\u2028\u2029\u202d\u202e\u2066\u2067\u2069\ufeff\ufff9-\ufffc]/g } : {}),
          history(), drawSelection(),
          indentOnInput(), bracketMatching(), highlightActiveLine(), highlightSelectionMatches(),
          markdownHighlight, theme, phrases,
          proseFile(path) ? EditorView.lineWrapping : [],
          labelSlot.current.of(EditorView.contentAttributes.of({ 'aria-label': label })),
          keymap.of([
            { key: 'Mod-s', preventDefault: true, run: () => { void engine.flush(); return true } },
            ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab,
          ]),
          Prec.high(keymap.of([
            {
              key: 'ArrowUp',
              run: editorView => {
                if (!onFocusTitleRef.current) return false
                const range = editorView.state.selection.main
                if (!range.empty || editorView.state.doc.lineAt(range.head).number !== 1) return false
                onFocusTitleRef.current()
                return true
              },
            },
          ])),
          EditorView.domEventHandlers({
            compositionstart: () => { engine.setComposing(true) },
            compositionend: () => { engine.setComposing(false) },
            blur: () => { void engine.flush() },
            paste: (event, editorView) => {
              const files = event.clipboardData?.files
              if (editorView.state.readOnly || !uploadFilesRef.current || !files?.length) return false
              event.preventDefault()
              uploadFilesRef.current(Array.from(files), editorView.state.selection.main.from)
              return true
            },
            dragover: (event, editorView) => {
              if (editorView.state.readOnly || !uploadFilesRef.current || !event.dataTransfer?.types.includes('Files')) return false
              event.preventDefault()
              return true
            },
            drop: (event, editorView) => {
              const files = event.dataTransfer?.files
              if (editorView.state.readOnly || !uploadFilesRef.current || !files?.length) return false
              event.preventDefault()
              const pos = editorView.posAtCoords({ x: event.clientX, y: event.clientY }) ?? editorView.state.selection.main.from
              uploadFilesRef.current(Array.from(files), pos)
              return true
            },
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(fromEngine))) {
              engine.edit(toDiskText(update.state.doc.toString(), format))
            }
            // 冲突块全部处理完（或改到与外部版本一致）时，自动结束冲突并恢复自动保存。
            if (conflictActive.current && !resolving.current && getChunks(update.state)?.chunks.length === 0) {
              resolving.current = true
              queueMicrotask(() => engine.resolveConflict(toDiskText(update.view.state.doc.toString(), format)))
            }
          }),
          // Markdown 文档带文内批注（上游插件的代码，经 doc-comments 适配）。
          markdownFile(path) ? docComments(commentCards, hold) : [],
          // 列表缩进与自动编号。
          markdownFile(path) ? markdownLists : [],
          // 选中文字后的菜单。
          markdownFile(path) ? selectionMenu({ comment: view => { commentCommands['add-comment'](view) } }) : [],
          readOnlySlot.current.of(readOnlyState(readOnly)),
          mergeSlot.current.of([]),
          collabSlot.current.of(collab ? cmYjsSyncExtension({
            doc: collab.doc,
            externalAnnotation: fromEngine,
            userName: collab.userName,
            userColor: collab.userColor,
            readOnly: collab.readOnly ?? readOnly,
          }) : []),
          languageSlot.current.of(markdownFile(path) ? [markdownSyntax(), fileMention(path, () => wikiScopeRef.current, () => uploadRequestRef.current, () => docsRef.current, () => subPageRequestRef.current)] : []),
          previewSlot.current.of(preview ? livePreview() : []),
        ],
      }),
    })
    view.current = editor
    if (focusBodyRef) focusBodyRef.current = () => {
      editor.focus()
      editor.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
    }
    if (scrollToPosRef) scrollToPosRef.current = pos => {
      const clamped = Math.max(0, Math.min(pos, editor.state.doc.length))
      const dom = editor.domAtPos(clamped).node
      const line = (dom instanceof Element ? dom : dom.parentElement)?.closest('.cm-line')
      if (line) line.scrollIntoView({ behavior: 'smooth', block: 'start' })
      else editor.dispatch({ effects: EditorView.scrollIntoView(clamped, { y: 'start' }) })
    }
    if (posTopRef) posTopRef.current = pos => {
      const clamped = Math.max(0, Math.min(pos, editor.state.doc.length))
      return editor.documentTop + editor.lineBlockAt(clamped).top
    }
    onReady?.()
    if (commentRef) commentRef.current = command => {
      if (!editor.state.readOnly) commentCommands[command](editor)
    }
    if (insertRef) insertRef.current = (text, pos) => {
      if (editor.state.readOnly) return
      const anchor = pos === undefined ? editor.state.selection.main.from : Math.max(0, Math.min(pos, editor.state.doc.length))
      const to = pos === undefined ? editor.state.selection.main.to : anchor
      editor.dispatch({
        changes: { from: anchor, to, insert: text },
        selection: { anchor: anchor + text.length },
        userEvent: 'input.paste',
        scrollIntoView: true,
      })
      editor.focus()
    }
    if (relinkRef) relinkRef.current = (missing, next) => {
      if (editor.state.readOnly) return false
      const changes = relinkChanges(editor.state, path, missing, next)
      if (changes.length) editor.dispatch({ changes, userEvent: 'input' })
      return changes.length > 0
    }
    const offRemote = engine.onRemote(text => replaceContent(editor, toEditorText(text, format)))
    let canceled = false
    if (!markdownFile(path)) void languageFor(path).then(language => {
      if (!canceled) editor.dispatch({ effects: languageSlot.current.reconfigure(language) })
    }).catch(() => undefined)
    return () => {
      canceled = true
      offRemote()
      if (snapshot && !conflictActive.current) {
        const { anchor, head } = editor.state.selection.main
        snapshot.selection = { anchor, head, preview: previewActive.current }
      }
      editor.destroy()
      if (relinkRef) relinkRef.current = null
      if (commentRef) commentRef.current = null
      if (insertRef) insertRef.current = null
      if (focusBodyRef) focusBodyRef.current = null
      if (scrollToPosRef) scrollToPosRef.current = null
      if (posTopRef) posTopRef.current = null
      view.current = null
      previewExtension.current = null
    }
    // 编辑器的生命周期跟随引擎与文件；其余属性在下面单独更新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, path])

  useEffect(() => {
    const editor = view.current
    if (!editor) return
    previewActive.current = preview
    editor.dispatch({ effects: previewSlot.current.reconfigure(preview ? livePreview() : []) })
    if (preview && editor.hasFocus) editor.dispatch({ effects: previewFocus(true) })
    // livePreview 只依赖 ref，切换显示方式时不重建编辑器。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview])

  useEffect(() => { view.current?.dispatch({ effects: wikiScopeChanged.of(null) }) }, [wikiKey])

  useEffect(() => {
    view.current?.dispatch({ effects: readOnlySlot.current.reconfigure(readOnlyState(readOnly)) })
  }, [readOnly])

  useEffect(() => {
    view.current?.dispatch({ effects: labelSlot.current.reconfigure(EditorView.contentAttributes.of({ 'aria-label': label })) })
  }, [label])

  const collabDoc = collab?.doc ?? null
  const collabUserName = collab?.userName
  const collabUserColor = collab?.userColor
  const collabReadOnly = collab?.readOnly ?? readOnly
  useEffect(() => {
    view.current?.dispatch({
      effects: collabSlot.current.reconfigure(collabDoc ? cmYjsSyncExtension({
        doc: collabDoc,
        externalAnnotation: fromEngine,
        userName: collabUserName,
        userColor: collabUserColor,
        readOnly: collabReadOnly,
      }) : []),
    })
  }, [collabDoc, collabUserName, collabUserColor, collabReadOnly])

  useEffect(() => {
    const editor = view.current
    if (!editor) return
    conflictActive.current = Boolean(conflict)
    resolving.current = false
    editor.dispatch({
      effects: mergeSlot.current.reconfigure(conflict ? unifiedMergeView({
        original: toEditorText(conflict.theirs, format),
        mergeControls: true,
        highlightChanges: true,
        gutter: true,
        syntaxHighlightDeletions: true,
      }) : []),
    })
    if (conflict) {
      const first = getChunks(editor.state)?.chunks[0]
      if (first) editor.dispatch({ selection: { anchor: first.fromB }, effects: EditorView.scrollIntoView(first.fromB, { y: 'center' }) })
    }
  }, [conflict, format])

  return <div ref={host} className="live-code-editor" data-readonly={readOnly || undefined} />
}

export default memo(LiveCodeEditor)

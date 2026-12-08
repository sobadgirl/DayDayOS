import { useCallback, useLayoutEffect, useRef, type ClipboardEvent, type HTMLAttributes, type KeyboardEvent, type RefObject } from 'react'
import {
  caretOffsetInEditor, composerPlainText, deleteChipBeforeCaret, markEditorEmptiness, normalizeComposerEditorDom,
  placeCaretAtOffset, REF_RE, renderComposerContents, RICH_INPUT_SLOT
} from '../../vendor/hermes-desktop/app/chat/composer/rich-editor'
import '../chat-messages/refs.css'

/** The editor answers like a textarea (value and selection offsets count each chip as its wire text). */
export type RichInputElement = HTMLDivElement & {
  value: string
  disabled: boolean
  readonly selectionStart: number
  readonly selectionEnd: number
  setSelectionRange: (start: number, end: number) => void
}

/**
 * Paints `text` with chips while keeping it byte-for-byte: Desktop re-quotes a chip's value, but this
 * composer's drafts and file checks compare the exact string. A reference still ending the text is
 * being typed, so it stays editable.
 */
function paint(editor: HTMLElement, text: string) {
  renderComposerContents(editor, text)
  const refs = Array.from(text.matchAll(new RegExp(REF_RE.source, 'g')))
  editor.querySelectorAll<HTMLElement>('[data-ref-kind]').forEach((chip, index) => {
    const match = refs[index]
    if (!match) return
    const quoted = /^[`"']/.test(match[2])
    const wire = quoted ? match[0] : match[0].replace(/[,.;!?]+$/, '')
    const tail = match[0].slice(wire.length)
    if ((match.index ?? 0) + match[0].length === text.length) { chip.replaceWith(document.createTextNode(match[0])); return }
    chip.dataset.refText = wire
    if (tail) chip.after(document.createTextNode(tail))
  })
  markEditorEmptiness(editor)
}

/** The `composerPlainText` offset of one end of the current selection. */
function selectionOffset(editor: HTMLElement, end: boolean): number {
  const selection = window.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null
  if (!range || !editor.contains(range.commonAncestorContainer)) return composerPlainText(editor).length
  const before = range.cloneRange()
  before.selectNodeContents(editor)
  before.setEnd(end ? range.endContainer : range.startContainer, end ? range.endOffset : range.startOffset)
  const scratch = document.createElement('div')
  scratch.dataset.slot = RICH_INPUT_SLOT
  scratch.append(before.cloneContents())
  return composerPlainText(scratch).length
}

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> & {
  inputRef: RefObject<RichInputElement | null>
  value: string
  disabled?: boolean
  placeholder?: string
  onValueChange: (value: string, caret: number) => void
  onCaretChange: (caret: number) => void
}

export function RichInput({ inputRef, value, disabled = false, placeholder, onValueChange, onCaretChange, onKeyDown, onPaste, onCompositionStart, onCompositionEnd, className = '', ...rest }: Props) {
  const node = useRef<RichInputElement | null>(null)
  const composing = useRef(false)
  const change = useRef(onValueChange)
  change.current = onValueChange

  const emit = useCallback(() => {
    const editor = node.current
    if (!editor || composing.current) return
    normalizeComposerEditorDom(editor)
    const next = composerPlainText(editor)
    change.current(next, caretOffsetInEditor(editor))
  }, [])

  const attach = useCallback((element: HTMLDivElement | null) => {
    const editor = element as RichInputElement | null
    node.current = editor
    inputRef.current = editor
    if (!editor || Object.hasOwn(editor, 'value')) return
    Object.defineProperties(editor, {
      value: { configurable: true, get: () => composerPlainText(editor), set: (text: string) => { paint(editor, text); if (document.activeElement === editor) placeCaretAtOffset(editor, text.length) } },
      disabled: { configurable: true, get: () => editor.getAttribute('aria-disabled') === 'true' },
      selectionStart: { configurable: true, get: () => selectionOffset(editor, false) },
      selectionEnd: { configurable: true, get: () => selectionOffset(editor, true) },
      setSelectionRange: {
        configurable: true,
        value: (start: number, end: number) => {
          placeCaretAtOffset(editor, start)
          if (end === start) return
          const selection = window.getSelection()
          const from = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
          if (!selection || !from) return
          placeCaretAtOffset(editor, end)
          const to = selection.getRangeAt(0)
          from.setEnd(to.startContainer, to.startOffset)
          selection.removeAllRanges()
          selection.addRange(from)
        }
      }
    })
  }, [inputRef])

  // Native events: `change` covers programmatic fills, which React ignores on a contenteditable.
  useLayoutEffect(() => {
    const editor = node.current
    if (!editor) return
    editor.addEventListener('input', emit)
    editor.addEventListener('change', emit)
    return () => { editor.removeEventListener('input', emit); editor.removeEventListener('change', emit) }
  }, [emit])

  // Only outside changes repaint (completion, draft restore, history, send), never the user's own typing.
  useLayoutEffect(() => {
    const editor = node.current
    if (!editor || composing.current) return
    if (composerPlainText(editor) === value && editor.childNodes.length) return
    paint(editor, value)
    if (document.activeElement === editor) placeCaretAtOffset(editor, value.length)
  }, [value])

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    const editor = node.current
    if (!editor || event.defaultPrevented || event.nativeEvent.isComposing || composing.current) return
    if (event.key === 'Enter') {
      event.preventDefault()
      document.execCommand?.('insertLineBreak')
    } else if (event.key === 'Backspace' && !event.altKey && !event.metaKey && !event.ctrlKey && deleteChipBeforeCaret(editor)) {
      event.preventDefault()
      emit()
    }
  }

  // Plain text only: pasted markup never enters the editor.
  const paste = (event: ClipboardEvent<HTMLDivElement>) => {
    onPaste?.(event)
    if (event.defaultPrevented) return
    const text = event.clipboardData?.getData('text')
    event.preventDefault()
    if (text) document.execCommand?.('insertText', false, text)
  }

  const caret = () => { if (node.current && !composing.current) onCaretChange(selectionOffset(node.current, false)) }

  return <div {...rest} ref={attach} className={`composer-rich ${className}`} data-slot={RICH_INPUT_SLOT} role="textbox" aria-multiline="true"
    aria-disabled={disabled} contentEditable={!disabled} suppressContentEditableWarning spellCheck
    data-placeholder={placeholder} {...{ placeholder }} tabIndex={0}
    onKeyDown={keyDown} onPaste={paste} onKeyUp={caret} onMouseUp={caret} onSelect={caret}
    onCompositionStart={event => { composing.current = true; delete event.currentTarget.dataset.empty; onCompositionStart?.(event) }}
    onCompositionEnd={event => { composing.current = false; onCompositionEnd?.(event); emit() }}
    onBlur={() => { composing.current = false }} />
}

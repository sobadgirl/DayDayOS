import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useTabRetention } from '../features/file-tabs/tab-retention'

export function splitFileTitle(path: string) {
  const fileName = path.split('/').at(-1) ?? path
  const dot = fileName.lastIndexOf('.')
  return dot > 0
    ? { stem: fileName.slice(0, dot), ext: fileName.slice(dot) }
    : { stem: fileName, ext: '' }
}

export function countDocumentWords(text: string) {
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) ?? []).length
  const words = (text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ').trim().match(/\S+/g) ?? []).length
  return cjk + words
}

export function formatByteSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

/** 与独立 `.md` 标题下方完全一致的文档信息行：`字数 · 行数 · 体积 [· 最后保存 HH:MM]`。 */
export function formatDocumentMeta(text: string, savedAt?: number, activeStatusText?: string) {
  const wordCount = countDocumentWords(text)
  const lineCount = text ? text.split(/\r?\n/).length : 0
  const byteSize = new TextEncoder().encode(text).length
  const parts = [
    `${wordCount} 字`,
    `${lineCount} 行`,
    formatByteSize(byteSize),
  ]
  if (activeStatusText) parts.push(activeStatusText)
  else if (savedAt) parts.push(`最后保存 ${new Date(savedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`)
  return parts.join(' · ')
}

type Props = {
  path: string
  text: string
  savedAt?: number
  editable: boolean
  titleRef?: RefObject<HTMLTextAreaElement | null>
  onRename?: (nextFileName: string) => Promise<void>
  onFocusBody: () => void
}

/** Notion / Obsidian 风格的文档内联大标题：对应当前文件名（保留扩展名），失焦或回车重命名。 */
export function MarkdownInlineTitle({ path, text, savedAt, editable, titleRef, onRename, onFocusBody }: Props) {
  const { stem, ext } = splitFileTitle(path)
  const [draft, setDraft] = useState(stem)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useTabRetention(saving || draft !== stem)
  const localRef = useRef<HTMLTextAreaElement | null>(null)
  const inputRef = titleRef ?? localRef
  const committing = useRef(false)

  useEffect(() => {
    setDraft(stem)
    setError('')
  }, [path, stem])

  useLayoutEffect(() => {
    const element = inputRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
  }, [draft, inputRef])

  const commit = async () => {
    if (!editable || !onRename || saving || committing.current) return false
    const trimmed = draft.trim()
    if (!trimmed || trimmed === stem) {
      setDraft(stem)
      setError('')
      return true
    }
    if (trimmed === '.' || trimmed === '..' || /[\\/]/.test(trimmed)) {
      setError('标题不能包含路径分隔符。')
      return false
    }
    committing.current = true
    setSaving(true)
    setError('')
    try {
      await onRename(`${trimmed}${ext}`)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重命名失败。')
      setDraft(stem)
      return false
    } finally {
      committing.current = false
      setSaving(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      void commit().then(ok => { if (ok) onFocusBody() })
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      setDraft(stem)
      setError('')
      event.currentTarget.blur()
      return
    }
    if (event.key === 'ArrowDown') {
      const el = event.currentTarget
      if (el.selectionStart === el.selectionEnd && !el.value.slice(el.selectionEnd).includes('\n')) {
        event.preventDefault()
        onFocusBody()
      }
    }
  }

  return (
    <div className="md-inline-title-wrap">
      <textarea
        ref={inputRef}
        className="md-inline-title"
        rows={1}
        value={draft}
        readOnly={!editable || !onRename}
        aria-label="文档标题"
        placeholder="无标题"
        spellCheck={false}
        onChange={event => {
          setDraft(event.target.value.replace(/\r?\n/g, ''))
          if (error) setError('')
        }}
        onBlur={() => { void commit() }}
        onKeyDown={handleKeyDown}
      />
      <div className="md-inline-meta" aria-label="文档信息">{formatDocumentMeta(text, savedAt)}</div>
      {error && <p className="md-inline-title-error" role="alert">{error}</p>}
    </div>
  )
}

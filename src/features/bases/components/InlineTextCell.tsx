/* 数据库单元格的 Markdown 文本适配器：直接复用共享的 `MarkdownTextView` / `MarkdownTextField`。 */
import { useCallback } from 'react'
import { MarkdownTextField, MarkdownTextView } from '../../../components/MarkdownTextProperty'
import { parseInput } from '../model/properties'
import { useBase } from '../session'

function useRecordFileOpener() {
  const { vault, openFile } = useBase()
  const root = vault.root.replace(/\/+$/, '')
  const openPath = useCallback((target: string, _id?: string, options?: { newTab?: boolean }) => {
    const prefix = `${root}/`
    if (target.startsWith(prefix)) openFile(target.slice(prefix.length), options)
  }, [openFile, root])
  const openAbsolute = useCallback((target: string, options?: { newTab?: boolean }) => {
    const prefix = `${root}/`
    if (target.startsWith(prefix)) openFile(target.slice(prefix.length), options)
  }, [openFile, root])
  return { root, openPath, openAbsolute }
}

/** 只读/未聚焦态下将 `text` 属性渲染为 Markdown（与独立 `.md` 属性区共用同一组件）。 */
export function MarkdownCellText({
  text,
  recordPath,
  readOnly,
  onChange,
}: {
  text: string
  recordPath: string
  readOnly: boolean
  onChange?: (next: string) => void
}) {
  const { owner } = useBase()
  const { root, openPath } = useRecordFileOpener()
  return (
    <MarkdownTextView
      text={text}
      filePath={`${root}/${recordPath}`}
      root={root}
      profile={owner}
      readOnly={readOnly}
      onOpenLink={openPath}
      onChange={onChange}
    />
  )
}

export function InlineTextCell({
  label,
  value,
  recordPath,
  placeholder = '',
  fieldWarning,
  onCommit,
}: {
  label: string
  value: unknown
  recordPath: string
  placeholder?: string
  fieldWarning?: string
  onCommit: (next: unknown) => void
}) {
  const { owner } = useBase()
  const { root, openPath, openAbsolute } = useRecordFileOpener()
  return (
    <MarkdownTextField
      label={label}
      value={value}
      filePath={`${root}/${recordPath}`}
      root={root}
      profile={owner}
      placeholder={placeholder}
      fieldWarning={fieldWarning}
      overlayAnchorOnCell
      onOpenLink={openPath}
      onOpenFile={openAbsolute}
      onCommit={raw => onCommit(parseInput('text', raw))}
    />
  )
}

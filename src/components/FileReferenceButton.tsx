import { Check, FileInput, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { looksLikeSlashCommand } from '@hermes/shared'
import { prepareDraftInsertion } from '../app/hooks/useConversationDraft'
import { appendFileReference, fileReferenceIdentity, prepareFileReference, type FileReferenceInput } from '../features/file-reference'
import type { ComposerApi } from '../features/chat-composer/types'
import './file-reference-button.css'

const ADDED_FEEDBACK_MS = 2000

export function FileReferenceButton({ input, api, identityEpoch, disabled = false, onInserted }: {
  input: FileReferenceInput
  api: Pick<ComposerApi, 'completeReferences'>
  identityEpoch: number
  disabled?: boolean
  onInserted: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const operation = useRef(0), lock = useRef(false)
  const resetTimer = useRef<number | undefined>(undefined)
  const key = JSON.stringify([identityEpoch, fileReferenceIdentity(input)])
  const current = useRef({ key, disabled, onInserted }); current.current = { key, disabled, onInserted }
  const clearFeedback = () => {
    if (resetTimer.current !== undefined) {
      window.clearTimeout(resetTimer.current)
      resetTimer.current = undefined
    }
    setAdded(false)
  }
  useEffect(() => { clearFeedback(); setErrorMessage('') }, [key])
  useEffect(() => () => { operation.current++; clearFeedback() }, [])

  const insert = async () => {
    if (disabled || lock.current) return
    const request = ++operation.current, origin = key
    const apply = prepareDraftInsertion({ kind: 'session', profile: input.chat.profile,
      sessionId: input.chat.sessionId, scope: input.chat.draftScope })
    lock.current = true; setBusy(true); clearFeedback(); setErrorMessage('')
    try {
      const reference = await prepareFileReference(api, input)
      if (request !== operation.current || origin !== current.current.key || current.current.disabled) return
      if (reference.status === 'unavailable') { setErrorMessage(reference.message); return }
      const inserted = apply(draft => {
        if (looksLikeSlashCommand(draft.trim())) throw new Error('输入框里还有命令。请先执行或清除该命令，再加入文件引用。')
        return appendFileReference(draft, reference)
      })
      if (!inserted) { setErrorMessage('对话状态已变化，请重新选择文件和对话。'); return }
      setAdded(true)
      resetTimer.current = window.setTimeout(() => {
        resetTimer.current = undefined
        setAdded(false)
      }, ADDED_FEEDBACK_MS)
      current.current.onInserted()
    } catch (cause) {
      if (request === operation.current && origin === current.current.key) {
        setErrorMessage(cause instanceof Error ? cause.message : '暂时无法加入文件引用，请重试。')
      }
    } finally {
      lock.current = false
      if (request === operation.current) setBusy(false)
    }
  }
  return <div className="file-reference-action">
    <button type="button" className={`ghost-action${added ? ' is-added' : ''}`} disabled={disabled || busy} onClick={() => void insert()}
      title="只把文件引用加入当前对话草稿，发送时读取已保存内容">
      {busy ? <LoaderCircle size={14} className="hl-chat-spinner" /> : added ? <Check size={14} aria-hidden="true" /> : <FileInput size={14} />}
      {busy ? '正在核对…' : added ? '已加入对话' : '加入对话'}
    </button>
    {errorMessage && <small role="alert" className="is-error">{errorMessage}</small>}
  </div>
}

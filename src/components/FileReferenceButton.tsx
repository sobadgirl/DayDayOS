import { FileInput, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { looksLikeSlashCommand } from '@hermes/shared'
import { prepareDraftInsertion } from '../app/hooks/useConversationDraft'
import { appendFileReference, fileReferenceIdentity, prepareFileReference, type FileReferenceInput } from '../features/file-reference'
import type { ComposerApi } from '../features/chat-composer/types'
import './file-reference-button.css'

export function FileReferenceButton({ input, api, identityEpoch, disabled = false, onInserted }: {
  input: FileReferenceInput
  api: Pick<ComposerApi, 'completeReferences'>
  identityEpoch: number
  disabled?: boolean
  onInserted: () => void
}) {
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const [error, setError] = useState(false)
  const operation = useRef(0), lock = useRef(false)
  const key = JSON.stringify([identityEpoch, fileReferenceIdentity(input)])
  const current = useRef({ key, disabled, onInserted }); current.current = { key, disabled, onInserted }
  useEffect(() => { setNotice(''); setError(false) }, [key])
  useEffect(() => () => { operation.current++ }, [])

  const insert = async () => {
    if (disabled || lock.current) return
    const request = ++operation.current, origin = key
    const apply = prepareDraftInsertion({ kind: 'session', profile: input.chat.profile,
      sessionId: input.chat.sessionId, scope: input.chat.draftScope })
    lock.current = true; setBusy(true); setNotice(''); setError(false)
    try {
      const reference = await prepareFileReference(api, input)
      if (request !== operation.current || origin !== current.current.key || current.current.disabled) return
      if (reference.status === 'unavailable') { setNotice(reference.message); setError(true); return }
      const inserted = apply(draft => {
        if (looksLikeSlashCommand(draft.trim())) throw new Error('输入框里还有命令。请先执行或清除该命令，再加入文件引用。')
        return appendFileReference(draft, reference)
      })
      if (!inserted) { setNotice('对话状态已变化，请重新选择文件和对话。'); setError(true); return }
      setNotice(reference.notice)
      current.current.onInserted()
    } catch (cause) {
      if (request === operation.current && origin === current.current.key) {
        setNotice(cause instanceof Error ? cause.message : '暂时无法加入文件引用，请重试。'); setError(true)
      }
    } finally {
      lock.current = false
      if (request === operation.current) setBusy(false)
    }
  }
  return <div className="file-reference-action">
    <button type="button" className="ghost-action" disabled={disabled || busy} onClick={() => void insert()}
      title="只把文件引用加入当前对话草稿，发送时读取已保存内容">
      {busy ? <LoaderCircle size={14} className="hl-chat-spinner" /> : <FileInput size={14} />}
      {busy ? '正在核对…' : '加入对话'}
    </button>
    {notice && <small role={error ? 'alert' : 'status'} className={error ? 'is-error' : ''}>{notice}</small>}
  </div>
}

import { useRef, useState } from 'react'
import { randomUuid } from '@hermes/shared'
import type { QueuedPrompt } from '../../domain/types'
import './composer-controls.css'

export type QueueActions = {
  onRemove: (item: QueuedPrompt) => Promise<void>
  onSteer: (item: QueuedPrompt) => Promise<void>
  onReplace: (item: QueuedPrompt, text: string, requestId: string) => Promise<void>
}

/** Hermes owns the queue; this lists it and offers only the verbs the owner declares for each row. */
export function ComposerQueue({ items, running, actions }: { items: QueuedPrompt[]; running: boolean; actions: QueueActions }) {
  const [editing, setEditing] = useState<{ id: string; text: string }>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  // One identity per edited text, so retrying a lost reply cannot queue it twice.
  const request = useRef<{ key: string; id: string } | undefined>(undefined)
  if (!items.length) return null
  const run = async (id: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy(id); setError('')
    try { await action() }
    catch { setError('操作没有完成，队列可能已经变化。请核对后重试。') }
    finally { setBusy('') }
  }
  return <section className="composer-queue" aria-label="排队的消息">
    <h3>排队中 · {items.length}</h3>
    <ol>{items.map(item => <li key={item.admissionId}>
      {editing?.id === item.admissionId ? <>
        <textarea aria-label="编辑排队消息" value={editing.text} rows={2} onChange={event => setEditing({ id: item.admissionId, text: event.target.value })} />
        <button type="button" disabled={Boolean(busy) || !editing.text.trim()} onClick={() => void run(item.admissionId, async () => {
          const text = editing.text.trim(), key = JSON.stringify([item.admissionId, text])
          if (request.current?.key !== key) request.current = { key, id: randomUuid() }
          await actions.onReplace(item, text, request.current.id)
          setEditing(undefined)
        })}>保存</button>
        <button type="button" onClick={() => setEditing(undefined)}>取消</button>
      </> : <>
        <span title={item.text}>{item.text || '（附件）'}</span>
        {item.steering ? <small>正在引导进当前回复</small> : <>
          {running && item.controls.includes('steer') && <button type="button" disabled={Boolean(busy)} onClick={() => void run(item.admissionId, () => actions.onSteer(item))}>引导进回复</button>}
          {item.controls.includes('replace') && <button type="button" disabled={Boolean(busy)} onClick={() => setEditing({ id: item.admissionId, text: item.text })}>编辑</button>}
          <button type="button" disabled={Boolean(busy)} onClick={() => void run(item.admissionId, () => actions.onRemove(item))}>移除</button>
        </>}
      </>}
    </li>)}</ol>
    {error && <p role="alert">{error}</p>}
  </section>
}
